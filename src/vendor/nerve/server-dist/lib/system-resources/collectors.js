/**
 * Platform collectors: read the raw counters and gauges of one host and hand
 * them to the sampler as plain values. Linux reads `/proc` and `/sys` directly;
 * macOS runs a few fixed system tools; any other platform gets what Node's `os`
 * module knows. The sampler does all arithmetic on deltas, so a collector only
 * reports what the host says right now.
 *
 * Reading processes covers names, PIDs, CPU time and resident memory only. No
 * collector reads a command line, an argument or an environment.
 * @module
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import { percentOf } from './calc.js';
import { parseProcStat, parseMeminfo, parseLoadavg, parseUptime, parseVmstat, parseNetDev, parseDiskstats, parseMounts, selectDiskMounts, selectRamMounts, diskFromStatfs, parsePidStat, procSampleFromPidStat, parseOsRelease, temperature, isUserFacingInterface, isRamFs, MIN_TMPFS_BYTES, } from './linux-parsers.js';
import { parseVmStat, memoryFromVmStat, parseSwapUsage, parseDfDarwin, selectDarwinDisks, parseNetstatIb, isUserFacingDarwinInterface, parsePsTable, parseIoregStatistics, } from './darwin-parsers.js';
const EXEC_TIMEOUT_MS = 2000;
const STATFS_TIMEOUT_MS = 1500;
const MAX_TMPFS_ROWS = 6;
const MAX_TEMPERATURES = 6;
export const realDeps = {
    readFile: (path) => fs.promises.readFile(path, 'utf8'),
    readFileSync: (path) => fs.readFileSync(path, 'utf8'),
    readlinkSync: (path) => fs.readlinkSync(path),
    readdir: (path) => fs.promises.readdir(path),
    statfs: (path) => fs.promises.statfs(path),
    exec: (file, args) => new Promise((resolve, reject) => {
        execFile(file, args, {
            timeout: EXEC_TIMEOUT_MS,
            maxBuffer: 16 * 1024 * 1024,
            env: { ...process.env, LC_ALL: 'C', LANG: 'C' },
        }, (err, stdout) => {
            if (err)
                reject(err);
            else
                resolve(stdout);
        });
    }),
    os,
};
async function attempt(read) {
    try {
        return await read();
    }
    catch {
        return null;
    }
}
function withTimeout(promise, ms) {
    let timer;
    const timeout = new Promise((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('timed out')), ms);
        timer.unref();
    });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
function cpuTimesFromOs(times) {
    return { user: times.user, nice: times.nice, system: times.sys, idle: times.idle, irq: times.irq, iowait: null, softirq: null, steal: null };
}
function baseStatic(deps, osName) {
    const cpus = deps.os.cpus();
    return {
        hostname: deps.os.hostname() || null,
        os: osName,
        kernel: `${deps.os.type()} ${deps.os.release()}`,
        cpuModel: cpus[0]?.model?.trim() || null,
        cores: cpus.length,
    };
}
function lightFromOs(deps) {
    const cpus = deps.os.cpus();
    const load = deps.os.loadavg();
    const cores = cpus.map((c) => cpuTimesFromOs(c.times));
    const total = cores.reduce((sum, c) => sum ? {
        user: sum.user + c.user, nice: sum.nice + c.nice, system: sum.system + c.system, idle: sum.idle + c.idle,
        irq: sum.irq + c.irq, iowait: null, softirq: null, steal: null,
    } : c, null);
    return {
        cpu: total ? { total, cores } : null,
        load: load.every((v) => Number.isFinite(v)) ? [load[0], load[1], load[2]] : null,
        uptimeSeconds: deps.os.uptime(),
    };
}
/** What Node's `os` module knows: enough for CPU, load and plain memory anywhere. */
export function createGenericCollector(deps = realDeps) {
    return {
        platform: deps.os.type().toLowerCase(),
        meteredEveryMs: 2000,
        diskIoEveryMs: 2000,
        processesEveryMs: 4000,
        readStatic: async () => baseStatic(deps, `${deps.os.type()} ${deps.os.release()}`),
        readLight: async () => lightFromOs(deps),
        readMetered: async () => {
            const total = deps.os.totalmem();
            const available = deps.os.freemem();
            const used = Math.max(0, total - available);
            return {
                memory: total > 0 ? {
                    totalBytes: total, usedBytes: used, availableBytes: available, usedPercent: percentOf(used, total),
                    cachedBytes: null, wiredBytes: null, compressedBytes: null, swap: null, tmpfs: null, oomKills: null,
                } : null,
                net: null,
            };
        },
        readDiskIo: async () => null,
        readDisks: async () => null,
        readProcesses: async () => null,
        readTemperatures: async () => null,
    };
}
// ---------------------------------------------------------------- Linux
function memoryFromMeminfo(info, oomKills) {
    const total = info['MemTotal'];
    if (!(total > 0))
        return null;
    const buffers = info['Buffers'] ?? 0;
    const cached = info['Cached'] ?? 0;
    const reclaimable = info['SReclaimable'] ?? 0;
    const available = info['MemAvailable'] ?? ((info['MemFree'] ?? 0) + buffers + cached);
    const used = Math.max(0, total - available);
    const swapTotal = info['SwapTotal'] ?? 0;
    const swapUsed = Math.max(0, swapTotal - (info['SwapFree'] ?? 0));
    const swap = swapTotal > 0
        ? { totalBytes: swapTotal, usedBytes: swapUsed, usedPercent: percentOf(swapUsed, swapTotal) }
        : null;
    return {
        totalBytes: total,
        usedBytes: used,
        availableBytes: available,
        usedPercent: percentOf(used, total),
        cachedBytes: buffers + cached + reclaimable,
        wiredBytes: null,
        compressedBytes: null,
        swap,
        tmpfs: null,
        oomKills,
    };
}
async function mountUsage(deps, entry) {
    try {
        return diskFromStatfs(entry, await withTimeout(deps.statfs(entry.mount), STATFS_TIMEOUT_MS));
    }
    catch {
        return null;
    }
}
/**
 * Node names its main thread `MainThread` on some hosts, so the name in `/proc/<pid>/stat`
 * says nothing there. The program's file name (`node`) comes from the `exe` link instead:
 * its basename only, never the directory it sits in.
 */
const THREAD_NAME_ONLY = 'MainThread';
function executableBasename(link) {
    const path = link.replace(/ \(deleted\)$/, '');
    const name = path.slice(path.lastIndexOf('/') + 1);
    return name || null;
}
export function createLinuxCollector(deps = realDeps) {
    let pageSize = null;
    let ticksPerSecond = null;
    /** Program names of processes whose own name is only `MainThread`, by PID; a PID that is gone is forgotten. */
    const exeNames = new Map();
    function programName(pid, comm) {
        if (comm !== THREAD_NAME_ONLY)
            return comm;
        if (!exeNames.has(pid)) {
            let name = null;
            try {
                name = executableBasename(deps.readlinkSync(`/proc/${pid}/exe`));
            }
            catch {
                // Another user's process: its exe link cannot be read, so the thread name stays.
            }
            exeNames.set(pid, name);
        }
        return exeNames.get(pid) ?? comm;
    }
    async function getconf(name, fallback) {
        const text = await attempt(() => deps.exec('getconf', [name]));
        const value = Number(text?.trim());
        return Number.isFinite(value) && value > 0 ? value : fallback;
    }
    return {
        platform: 'linux',
        meteredEveryMs: 2000,
        diskIoEveryMs: 2000,
        processesEveryMs: 2000,
        async readStatic() {
            const release = await attempt(() => deps.readFile('/etc/os-release'));
            return baseStatic(deps, (release && parseOsRelease(release)) || 'Linux');
        },
        async readLight() {
            const [stat, load, uptime] = await Promise.all([
                attempt(() => deps.readFile('/proc/stat')),
                attempt(() => deps.readFile('/proc/loadavg')),
                attempt(() => deps.readFile('/proc/uptime')),
            ]);
            return {
                cpu: stat ? parseProcStat(stat) : null,
                load: load ? parseLoadavg(load) : null,
                uptimeSeconds: uptime ? parseUptime(uptime) : null,
            };
        },
        async readMetered() {
            // Small file reads inside this process: cheap, so every reader gets everything.
            const [meminfo, vmstat, netDev] = await Promise.all([
                attempt(() => deps.readFile('/proc/meminfo')),
                attempt(() => deps.readFile('/proc/vmstat')),
                attempt(() => deps.readFile('/proc/net/dev')),
            ]);
            const oom = vmstat ? parseVmstat(vmstat)['oom_kill'] : undefined;
            return {
                memory: meminfo ? memoryFromMeminfo(parseMeminfo(meminfo), oom ?? null) : null,
                net: netDev ? parseNetDev(netDev).filter((c) => isUserFacingInterface(c.name)) : null,
            };
        },
        async readDiskIo() {
            const diskstats = await attempt(() => deps.readFile('/proc/diskstats'));
            return diskstats ? parseDiskstats(diskstats) : null;
        },
        async readDisks() {
            const text = await attempt(() => deps.readFile('/proc/mounts'));
            if (!text)
                return null;
            const entries = parseMounts(text);
            const [mounts, ram] = await Promise.all([
                Promise.all(selectDiskMounts(entries).map((entry) => mountUsage(deps, entry))),
                Promise.all(selectRamMounts(entries).map((entry) => mountUsage(deps, entry))),
            ]);
            const ramMounts = ram
                .filter((m) => m !== null && isRamFs(m.fsType ?? '') && m.totalBytes >= MIN_TMPFS_BYTES)
                .sort((a, b) => b.usedBytes - a.usedBytes)
                .slice(0, MAX_TMPFS_ROWS);
            return {
                mounts: mounts.filter((m) => m !== null).sort((a, b) => (a.mount === '/' ? -1 : b.mount === '/' ? 1 : a.mount.localeCompare(b.mount))),
                ramMounts,
            };
        },
        async readProcesses() {
            const entries = await attempt(() => deps.readdir('/proc'));
            if (!entries)
                return null;
            pageSize ??= await getconf('PAGESIZE', 4096);
            ticksPerSecond ??= await getconf('CLK_TCK', 100);
            const out = [];
            const seen = new Set();
            for (const name of entries) {
                if (!/^\d+$/.test(name))
                    continue;
                let text;
                try {
                    text = deps.readFileSync(`/proc/${name}/stat`);
                }
                catch {
                    continue;
                }
                const stat = parsePidStat(text);
                // A kernel thread has no resident pages; leave it out of the lists.
                if (!stat || !(stat.rssPages > 0))
                    continue;
                seen.add(stat.pid);
                const sample = procSampleFromPidStat(stat, ticksPerSecond, pageSize);
                out.push({ ...sample, name: programName(stat.pid, sample.name) });
            }
            for (const pid of exeNames.keys())
                if (!seen.has(pid))
                    exeNames.delete(pid);
            return out;
        },
        async readTemperatures() {
            const found = [];
            const zones = (await attempt(() => deps.readdir('/sys/class/thermal'))) ?? [];
            for (const zone of zones.filter((name) => /^thermal_zone\d+$/.test(name))) {
                const [type, temp] = await Promise.all([
                    attempt(() => deps.readFile(`/sys/class/thermal/${zone}/type`)),
                    attempt(() => deps.readFile(`/sys/class/thermal/${zone}/temp`)),
                ]);
                const reading = temp ? temperature(type?.trim() || zone, temp) : null;
                if (reading)
                    found.push(reading);
            }
            const chips = (await attempt(() => deps.readdir('/sys/class/hwmon'))) ?? [];
            for (const chip of chips.filter((name) => /^hwmon\d+$/.test(name))) {
                const dir = `/sys/class/hwmon/${chip}`;
                const files = (await attempt(() => deps.readdir(dir))) ?? [];
                const name = (await attempt(() => deps.readFile(`${dir}/name`)))?.trim() || chip;
                for (const file of files.filter((f) => /^temp\d+_input$/.test(f))) {
                    const prefix = file.replace('_input', '');
                    const [label, temp] = await Promise.all([
                        attempt(() => deps.readFile(`${dir}/${prefix}_label`)),
                        attempt(() => deps.readFile(`${dir}/${file}`)),
                    ]);
                    const reading = temp ? temperature(`${name} ${label?.trim() || prefix}`, temp) : null;
                    if (reading)
                        found.push(reading);
                }
            }
            return found.length > 0 ? found.slice(0, MAX_TEMPERATURES) : null;
        },
    };
}
// ---------------------------------------------------------------- macOS
export function createDarwinCollector(deps = realDeps) {
    let version;
    return {
        platform: 'darwin',
        // Each reading below starts a system tool (ps about 40 ms of CPU, ioreg about 20, the others about 3),
        // so the groups run at their own slow pace to keep the sampler near 1% of a core.
        meteredEveryMs: 4000,
        diskIoEveryMs: 10_000,
        processesEveryMs: 10_000,
        async readStatic() {
            if (version === undefined)
                version = (await attempt(() => deps.exec('/usr/bin/sw_vers', ['-productVersion'])))?.trim() || null;
            return baseStatic(deps, version ? `macOS ${version}` : 'macOS');
        },
        async readLight() {
            return lightFromOs(deps);
        },
        async readMetered({ detail }) {
            // The status bar needs only memory, which is vm_stat alone.
            const [vmText, swapText, netText] = await Promise.all([
                attempt(() => deps.exec('/usr/bin/vm_stat', [])),
                detail ? attempt(() => deps.exec('/usr/sbin/sysctl', ['vm.swapusage'])) : Promise.resolve(null),
                detail ? attempt(() => deps.exec('/usr/sbin/netstat', ['-ibn'])) : Promise.resolve(null),
            ]);
            const vm = vmText ? parseVmStat(vmText) : null;
            const swap = swapText ? parseSwapUsage(swapText) : null;
            return {
                memory: vm ? memoryFromVmStat(vm, deps.os.totalmem(), swap) : null,
                net: netText ? parseNetstatIb(netText).filter((c) => isUserFacingDarwinInterface(c.name)) : null,
            };
        },
        async readDiskIo() {
            const text = await attempt(() => deps.exec('/usr/sbin/ioreg', ['-c', 'IOBlockStorageDriver', '-r', '-w0', '-d1']));
            return text ? parseIoregStatistics(text) : null;
        },
        async readDisks() {
            const text = await attempt(() => deps.exec('/bin/df', ['-kl']));
            if (!text)
                return null;
            return { mounts: selectDarwinDisks(parseDfDarwin(text)), ramMounts: null };
        },
        async readProcesses() {
            const text = await attempt(() => deps.exec('/bin/ps', ['-axo', 'pid=,time=,rss=,comm=']));
            return text ? parsePsTable(text) : null;
        },
        readTemperatures: async () => null,
    };
}
/** The collector for the platform this server runs on. */
export function createCollector(platform = process.platform, deps = realDeps) {
    if (platform === 'linux')
        return createLinuxCollector(deps);
    if (platform === 'darwin')
        return createDarwinCollector(deps);
    return createGenericCollector(deps);
}
