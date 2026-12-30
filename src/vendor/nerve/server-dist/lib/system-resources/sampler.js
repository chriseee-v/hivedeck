/**
 * The one shared sampler behind `GET /api/system/resources`.
 *
 * It starts on the first read, ticks every two seconds while somebody keeps
 * reading, and stops by itself when nobody has read for a while, so an idle Nerve
 * costs nothing. Every reader gets the same cached sample; the work does not grow
 * with the number of open tabs. Rates and percentages come from the delta between
 * two ticks over the time that really passed, and a short history ring feeds the
 * sparklines.
 *
 * The costlier groups run at their own pace: the process table only while a
 * reader asked for the detail view, mounts and temperatures every ten seconds.
 * @module
 */
import { counterRate, cpuDelta, processCpuPercent } from './calc.js';
import { createCollector } from './collectors.js';
import { MAC_DATA_VOLUME } from './darwin-parsers.js';
import { GATEWAY_COMM_PREFIX } from '../gateway-process.js';
export const TICK_MS = 2000;
/** The first delta follows the baseline quickly so a fresh reader gets real percentages. */
const PRIME_MS = 500;
/** Longer than the slowest client poll (performance mode), so a steady reader never meets a cold sampler. */
export const IDLE_STOP_MS = 30_000;
export const HISTORY_WINDOW_MS = 15 * 60 * 1000;
const DISKS_EVERY_MS = 10_000;
const TOP_COUNT = 5;
const MAX_INTERFACES = 6;
/** A process using less than this is idle for a top-by-CPU list. */
const MIN_TOP_CPU = 0.1;
/** The names the two known processes carry in every list, whatever their program calls itself. */
export const NERVE_PROCESS_NAME = 'Nerve';
export const GATEWAY_PROCESS_NAME = 'OpenClaw gateway';
/** Slack so a group due "every 4 s" runs on every second 2 s tick despite timer jitter. */
const DUE_SLACK_MS = 250;
const READY_TIMEOUT_MS = 1500;
/** The disk the status bar reports: the root filesystem, or the Data volume on a Mac. */
export function primaryDisk(mounts) {
    return mounts.find((m) => m.mount === MAC_DATA_VOLUME) ?? mounts.find((m) => m.mount === '/') ?? null;
}
function sumRates(values) {
    const known = values.filter((v) => v !== null);
    return known.length > 0 ? known.reduce((a, b) => a + b, 0) : null;
}
function toProcessInfo(sample, cpuPercent) {
    return { pid: sample.pid, name: sample.name, cpuPercent, memoryBytes: sample.rssBytes };
}
export function createSampler(options = {}) {
    const collector = options.collector ?? createCollector();
    const ownPid = options.pid ?? process.pid;
    const gatewayLocator = options.gatewayLocator ?? null;
    const tickMs = options.tickMs ?? TICK_MS;
    const idleStopMs = options.idleStopMs ?? IDLE_STOP_MS;
    const historySize = Math.max(1, Math.round(HISTORY_WINDOW_MS / tickMs));
    let timer = null;
    let running = false;
    let ticking = false;
    let lastReadAt = 0;
    let detailUntil = 0;
    let ticks = 0;
    let generation = 0;
    let readyWaiters = [];
    // Raw counters of the previous reading of each group, for deltas.
    let prevCpu = null;
    let prevNet = null;
    let prevIo = null;
    let prevProc = null;
    let lastMeteredAt = 0;
    let lastIoAt = 0;
    let lastDisksAt = 0;
    let lastProcAt = 0;
    let procRunsSinceDemand = 0;
    // The latest derived values.
    let staticInfo = null;
    let light = null;
    let cpuInfo = null;
    let memory = null;
    let network = null;
    let diskRates = { read: null, write: null };
    let mounts = null;
    let ramMounts = null;
    let processes = null;
    let temperatures = null;
    let sampledAt = 0;
    const history = [];
    /**
     * The sparklines show the last window and nothing older: points past it are dropped, so a sampler
     * that slept overnight does not hand back yesterday's points next to today's. The count only bounds memory.
     */
    function trimHistory(now) {
        const oldestAllowed = now - HISTORY_WINDOW_MS;
        let drop = 0;
        while (drop < history.length && history[drop].t < oldestAllowed)
            drop++;
        drop = Math.max(drop, history.length - historySize);
        if (drop > 0)
            history.splice(0, drop);
    }
    function resetState() {
        prevCpu = null;
        prevNet = null;
        prevIo = null;
        prevProc = null;
        lastMeteredAt = 0;
        lastIoAt = 0;
        lastDisksAt = 0;
        lastProcAt = 0;
        procRunsSinceDemand = 0;
        light = null;
        cpuInfo = null;
        memory = null;
        network = null;
        diskRates = { read: null, write: null };
        mounts = null;
        ramMounts = null;
        processes = null;
        temperatures = null;
        ticks = 0;
    }
    function stop() {
        running = false;
        generation++;
        if (timer)
            clearTimeout(timer);
        timer = null;
        resetState();
        releaseWaiters();
    }
    function releaseWaiters() {
        const waiters = readyWaiters;
        readyWaiters = [];
        for (const wake of waiters)
            wake();
    }
    function applyCpu(reading, t) {
        if (!reading) {
            cpuInfo = null;
            return;
        }
        const delta = prevCpu ? cpuDelta(prevCpu.value.total, reading.total) : null;
        let perCore = null;
        if (prevCpu && prevCpu.value.cores.length === reading.cores.length) {
            const deltas = reading.cores.map((core, i) => cpuDelta(prevCpu.value.cores[i], core));
            if (deltas.every((d) => d !== null))
                perCore = deltas.map((d) => d.percent);
        }
        cpuInfo = {
            percent: delta?.percent ?? null,
            perCore,
            cores: reading.cores.length || staticInfo?.cores || 0,
            model: staticInfo?.cpuModel ?? null,
            load: light?.load ?? null,
            iowait: delta?.iowait ?? null,
            steal: delta?.steal ?? null,
        };
        prevCpu = { t, value: reading };
    }
    /** A previous reading older than a few rounds of its group says nothing about the last moments (the group was not being read). */
    function fresh(prev, everyMs, t) {
        return prev !== null && t - prev.t <= everyMs * 3 + tickMs;
    }
    function applyNet(counters, t) {
        if (!counters) {
            network = null;
            prevNet = null;
            return;
        }
        const previous = fresh(prevNet, collector.meteredEveryMs, t) ? prevNet : null;
        const interfaces = counters
            .filter((c) => c.rxBytes + c.txBytes > 0)
            .map((c) => {
            const before = previous?.value.get(c.name);
            const elapsed = previous ? t - previous.t : 0;
            return {
                name: c.name,
                rxBytesPerSec: before ? counterRate(before.rxBytes, c.rxBytes, elapsed) : null,
                txBytesPerSec: before ? counterRate(before.txBytes, c.txBytes, elapsed) : null,
            };
        })
            .sort((a, b) => ((b.rxBytesPerSec ?? 0) + (b.txBytesPerSec ?? 0)) - ((a.rxBytesPerSec ?? 0) + (a.txBytesPerSec ?? 0)))
            .slice(0, MAX_INTERFACES);
        network = { interfaces };
        prevNet = { t, value: new Map(counters.map((c) => [c.name, c])) };
    }
    function applyDiskIo(io, t) {
        if (!io) {
            diskRates = { read: null, write: null };
            prevIo = null;
            return;
        }
        const previous = fresh(prevIo, collector.diskIoEveryMs, t) ? prevIo : null;
        diskRates = previous
            ? { read: counterRate(previous.value.readBytes, io.readBytes, t - previous.t), write: counterRate(previous.value.writeBytes, io.writeBytes, t - previous.t) }
            : { read: null, write: null };
        prevIo = { t, value: io };
    }
    async function sampleProcesses(t) {
        const table = await collector.readProcesses();
        if (!table) {
            processes = null;
            return;
        }
        const previous = fresh(prevProc, collector.processesEveryMs, t) ? prevProc : null;
        const elapsed = previous ? t - previous.t : 0;
        const infos = table.map((sample) => {
            const before = previous?.value.get(sample.pid);
            return toProcessInfo(sample, before === undefined ? null : processCpuPercent(before, sample.cpuSeconds, elapsed));
        });
        // The gateway by its process name where it sets one (cheap), else by the port it listens on.
        let gatewayPid = infos.find((p) => p.name.startsWith(GATEWAY_COMM_PREFIX))?.pid ?? null;
        if (gatewayPid === null && gatewayLocator) {
            try {
                gatewayPid = await gatewayLocator.find(infos.map((p) => ({ pid: p.pid, name: p.name })));
            }
            catch {
                gatewayPid = null;
            }
        }
        // Nerve and the gateway keep one label in every list; other programs keep their own name.
        const named = infos.map((p) => (p.pid === ownPid ? { ...p, name: NERVE_PROCESS_NAME }
            : p.pid === gatewayPid ? { ...p, name: GATEWAY_PROCESS_NAME }
                : p));
        processes = {
            nerve: named.find((p) => p.pid === ownPid) ?? null,
            gateway: gatewayPid === null ? null : named.find((p) => p.pid === gatewayPid) ?? null,
            topCpu: named
                .filter((p) => p.cpuPercent !== null && p.cpuPercent >= MIN_TOP_CPU)
                .sort((a, b) => b.cpuPercent - a.cpuPercent)
                .slice(0, TOP_COUNT),
            topMemory: [...named].sort((a, b) => b.memoryBytes - a.memoryBytes).slice(0, TOP_COUNT),
        };
        prevProc = { t, value: new Map(table.map((sample) => [sample.pid, sample.cpuSeconds])) };
        lastProcAt = t;
        procRunsSinceDemand++;
    }
    function due(lastAt, everyMs, t) {
        return lastAt === 0 || t - lastAt >= everyMs - DUE_SLACK_MS;
    }
    async function sampleOnce(gen) {
        if (!staticInfo)
            staticInfo = await collector.readStatic();
        const lightReading = await collector.readLight();
        if (gen !== generation)
            return;
        let t = Date.now();
        light = lightReading;
        applyCpu(lightReading.cpu, t);
        // The second tick is the quick one that completes the first deltas, so it reads every group.
        const prime = ticks === 1;
        const detail = t < detailUntil;
        if (prime || due(lastMeteredAt, collector.meteredEveryMs, t)) {
            const metered = await collector.readMetered({ detail });
            if (gen !== generation)
                return;
            t = Date.now();
            memory = metered.memory ? { ...metered.memory, tmpfs: ramMounts } : null;
            applyNet(metered.net, t);
            lastMeteredAt = t;
        }
        if (detail && (prime || due(lastIoAt, collector.diskIoEveryMs, t))) {
            const io = await collector.readDiskIo();
            if (gen !== generation)
                return;
            t = Date.now();
            applyDiskIo(io, t);
            lastIoAt = t;
        }
        if (due(lastDisksAt, DISKS_EVERY_MS, t)) {
            const [disks, temps] = await Promise.all([
                collector.readDisks(),
                detail ? collector.readTemperatures() : Promise.resolve(temperatures),
            ]);
            if (gen !== generation)
                return;
            t = Date.now();
            mounts = disks?.mounts ?? null;
            ramMounts = disks?.ramMounts ?? null;
            if (memory)
                memory = { ...memory, tmpfs: ramMounts };
            temperatures = temps;
            lastDisksAt = t;
        }
        if (t < detailUntil && (procRunsSinceDemand < 2 || due(lastProcAt, collector.processesEveryMs, t))) {
            await sampleProcesses(Date.now());
            if (gen !== generation)
                return;
        }
        t = Date.now();
        sampledAt = t;
        history.push({
            t,
            cpu: cpuInfo?.percent ?? null,
            mem: memory?.usedPercent ?? null,
            rx: sumRates(network?.interfaces.map((i) => i.rxBytesPerSec) ?? []),
            tx: sumRates(network?.interfaces.map((i) => i.txBytesPerSec) ?? []),
        });
        trimHistory(t);
        ticks++;
        if (ticks >= 2)
            releaseWaiters();
    }
    async function tick() {
        if (ticking || !running)
            return;
        ticking = true;
        const gen = generation;
        try {
            await sampleOnce(gen);
        }
        catch {
            // A failed read leaves the previous values in place; the next tick tries again.
        }
        finally {
            ticking = false;
        }
        if (!running)
            return;
        // Stopped and started again while this tick was in flight: carry on with the new run.
        if (gen !== generation)
            schedule(PRIME_MS);
        else if (Date.now() - lastReadAt > idleStopMs)
            stop();
        else
            schedule(ticks < 2 ? PRIME_MS : tickMs);
    }
    function schedule(delayMs) {
        if (timer)
            clearTimeout(timer);
        timer = setTimeout(() => { void tick(); }, delayMs);
        timer.unref();
    }
    function start() {
        running = true;
        void tick();
    }
    function snapshot(now) {
        const detail = now < detailUntil;
        const host = {
            hostname: staticInfo?.hostname ?? null,
            os: staticInfo?.os ?? null,
            kernel: staticInfo?.kernel ?? null,
            uptimeSeconds: light?.uptimeSeconds ?? null,
            nodeVersion: process.version,
            temperatures: detail ? temperatures : null,
        };
        const disks = mounts || diskRates.read !== null || diskRates.write !== null
            ? { mounts: mounts ?? [], readBytesPerSec: diskRates.read, writeBytesPerSec: diskRates.write }
            : null;
        return {
            platform: collector.platform,
            sampledAt,
            intervalMs: tickMs,
            historyWindowMs: HISTORY_WINDOW_MS,
            cpu: cpuInfo,
            memory,
            disks,
            network,
            processes: detail ? processes : null,
            host,
        };
    }
    return {
        async read({ detail }) {
            const now = Date.now();
            lastReadAt = now;
            const detailWasOff = now >= detailUntil;
            if (detail) {
                detailUntil = now + idleStopMs;
                if (detailWasOff) {
                    // Groups that only the detail view reads start over, so its first numbers are not a stale average.
                    procRunsSinceDemand = 0;
                    lastMeteredAt = 0;
                    lastIoAt = 0;
                    lastDisksAt = 0;
                }
            }
            const wasRunning = running;
            if (!running)
                start();
            // The detail view opened on a warm sampler: take the process baseline now, not at the next tick.
            if (detail && detailWasOff && wasRunning && ticks >= 2) {
                try {
                    await sampleProcesses(Date.now());
                }
                catch {
                    /* the next tick tries again */
                }
            }
            // A reader that arrives on a cold sampler waits for the first delta, so it never sees a missing CPU figure.
            if (ticks < 2) {
                await new Promise((resolve) => {
                    const give = setTimeout(resolve, READY_TIMEOUT_MS);
                    give.unref();
                    readyWaiters.push(() => { clearTimeout(give); resolve(); });
                });
            }
            const at = Date.now();
            trimHistory(at);
            const snap = snapshot(at);
            const disk = primaryDisk(snap.disks?.mounts ?? []);
            return {
                snapshot: snap,
                summary: {
                    sampledAt: snap.sampledAt,
                    cpuPercent: snap.cpu?.percent ?? null,
                    memoryPercent: snap.memory?.usedPercent ?? null,
                    disk: disk ? { mount: disk.mount, percent: disk.usedPercent } : null,
                },
                history: [...history],
            };
        },
        stop,
        isRunning: () => running,
    };
}
