/**
 * Finding the OpenClaw gateway process on the machine Nerve runs on.
 *
 * Every Node process names its main thread `MainThread` on some hosts, so the process
 * name alone cannot tell the gateway from Nerve or from any other Node program. The
 * reliable mark is the port in the gateway URL: the gateway is the process that listens
 * on it. On Linux that is the LISTEN socket's inode in `/proc/net/tcp` and `tcp6`, matched
 * against the sockets a process holds open (`/proc/<pid>/fd`). On macOS it is
 * `lsof -iTCP:<port> -sTCP:LISTEN`. A gateway on another host has no local process, so a
 * URL that is not loopback finds nothing.
 *
 * Only a PID comes out. No command line, argument or environment is read.
 * @module
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
/** The gateway's own process name where it sets one (the kernel keeps 15 characters). */
export const GATEWAY_COMM_PREFIX = 'openclaw-gatewa';
/** The port the gateway listens on when its URL points at this machine, else `null`. */
export function gatewayPortFromUrl(url) {
    if (!url)
        return null;
    let parsed;
    try {
        parsed = new URL(url);
    }
    catch {
        return null;
    }
    const host = parsed.hostname.replace(/^\[|\]$/g, '');
    const local = host === 'localhost' || host === '::1' || host === '0.0.0.0' || /^127(\.\d{1,3}){3}$/.test(host);
    if (!local)
        return null;
    const secure = parsed.protocol === 'https:' || parsed.protocol === 'wss:';
    const port = parsed.port ? Number(parsed.port) : secure ? 443 : 80;
    return Number.isInteger(port) && port > 0 && port < 65536 ? port : null;
}
/** The socket inodes that listen on a port, from the text of `/proc/net/tcp` or `/proc/net/tcp6`. */
export function parseListeningInodes(text, port) {
    const out = [];
    for (const line of text.split('\n')) {
        const fields = line.trim().split(/\s+/);
        // sl local_address rem_address st tx_queue rx_queue tr tm->when retrnsmt uid timeout inode
        if (fields.length < 10 || fields[3] !== '0A')
            continue;
        const local = fields[1];
        const listening = parseInt(local.slice(local.lastIndexOf(':') + 1), 16);
        if (listening === port)
            out.push(fields[9]);
    }
    return out;
}
/** `p<pid>` lines of `lsof -F`; the first process listening is the answer. */
export function parseLsofPid(text) {
    for (const line of text.split('\n')) {
        const match = /^p(\d+)$/.exec(line.trim());
        if (match)
            return Number(match[1]);
    }
    return null;
}
/** The processes worth looking inside: Node programs and anything named like the gateway. */
export function isGatewayCandidate(name) {
    return /^(MainThread|node|openclaw)/.test(name);
}
export const realLookupDeps = {
    readFile: (path) => fs.promises.readFile(path, 'utf8'),
    readdir: (path) => fs.promises.readdir(path),
    readlink: (path) => fs.promises.readlink(path),
    exec: (file, args) => new Promise((resolve, reject) => {
        execFile(file, args, { timeout: 3000 }, (err, stdout) => (err ? reject(err) : resolve(stdout)));
    }),
    isAlive: (pid) => {
        try {
            process.kill(pid, 0);
            return true;
        }
        catch (err) {
            return err.code === 'EPERM';
        }
    },
};
async function attempt(read) {
    try {
        return await read();
    }
    catch {
        return null;
    }
}
async function listCandidates(deps) {
    const entries = (await attempt(() => deps.readdir('/proc'))) ?? [];
    const pids = entries.filter((name) => /^\d+$/.test(name));
    const named = await Promise.all(pids.map(async (pid) => {
        const comm = await attempt(() => deps.readFile(`/proc/${pid}/comm`));
        return comm !== null && isGatewayCandidate(comm.trim()) ? Number(pid) : null;
    }));
    return named.filter((pid) => pid !== null);
}
/** The PID whose open sockets include one listening on `port`, scanning only `candidates` (or every Node-like process). */
export async function findListeningPidLinux(port, deps, candidates) {
    const inodes = new Set();
    for (const file of ['/proc/net/tcp', '/proc/net/tcp6']) {
        const text = await attempt(() => deps.readFile(file));
        if (text)
            for (const inode of parseListeningInodes(text, port))
                inodes.add(inode);
    }
    if (inodes.size === 0)
        return null;
    for (const pid of candidates ?? await listCandidates(deps)) {
        // Another user's /proc/<pid>/fd cannot be listed; those processes are skipped.
        const fds = await attempt(() => deps.readdir(`/proc/${pid}/fd`));
        if (!fds)
            continue;
        const links = await Promise.all(fds.map((fd) => attempt(() => deps.readlink(`/proc/${pid}/fd/${fd}`))));
        for (const link of links) {
            if (link && link.startsWith('socket:[') && inodes.has(link.slice('socket:['.length, -1)))
                return pid;
        }
    }
    return null;
}
export async function findListeningPidDarwin(port, deps) {
    const text = await attempt(() => deps.exec('/usr/sbin/lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-Fp']));
    return text ? parseLsofPid(text) : null;
}
/**
 * A lookup that remembers its answer: the PID is kept until that process stops existing,
 * and a miss is kept for a minute, so the scan stays rare.
 */
export function createGatewayLocator({ port, deps = realLookupDeps, platform = process.platform, now = Date.now, missTtlMs = 60_000 }) {
    let pid = null;
    let missedAt = 0;
    let inflight = null;
    async function lookup(candidates) {
        if (port === null)
            return null;
        if (platform === 'linux') {
            return findListeningPidLinux(port, deps, candidates?.filter((c) => isGatewayCandidate(c.name)).map((c) => c.pid));
        }
        if (platform === 'darwin')
            return findListeningPidDarwin(port, deps);
        return null;
    }
    return {
        async find(candidates) {
            if (port === null)
                return null;
            if (pid !== null) {
                if (deps.isAlive(pid))
                    return pid;
                pid = null;
            }
            else if (missedAt !== 0 && now() - missedAt < missTtlMs) {
                return null;
            }
            inflight ??= lookup(candidates).then((found) => {
                pid = found;
                missedAt = found === null ? now() : 0;
                return found;
            }).finally(() => { inflight = null; });
            return inflight;
        },
    };
}
