/**
 * Hourly agent activity for the Attention page's facade.
 *
 * For one local day (`start`, the day's midnight in ms) this counts, per agent, the transcript
 * entries that are agent work (assistant messages and tool traffic) in each of the day's 24
 * hours. Only counts leave this module, never message content.
 *
 * Sessions come from `sessions.list`; those with activity since `start` (and that are not cron
 * runs or the server's one-shot model runs) are read with `sessions.usage.logs`, which returns
 * the newest entries of a transcript (timestamps in ms, oldest first). A full page means the
 * transcript was cut off, so the hours before its oldest entry are unknown: that is reported as
 * `coveredFrom`. A session that could not be read counts as no data, never as quiet.
 *
 * Counted sessions are cached by their last activity, so an unchanged session costs no gateway
 * call. Failed reads are never cached.
 * @module
 */
import { agentIdOf } from './attention-summaries.js';
export const HOUR_MS = 3_600_000;
const HOURS = 24;
const SESSION_LIST_LIMIT = 1000;
const LOGS_TIMEOUT_MS = 15_000;
const WORK_ROLES = new Set(['assistant', 'tool', 'toolResult']);
function num(value) {
    return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}
/** A transcript timestamp as ms: ms or seconds as a number, or an ISO string. NaN when unreadable. */
export function parseTimestamp(value) {
    if (typeof value === 'number' && Number.isFinite(value))
        return value < 1e12 ? value * 1000 : value;
    if (typeof value === 'string' && value.trim()) {
        const asNumber = Number(value);
        if (Number.isFinite(asNumber))
            return asNumber < 1e12 ? asNumber * 1000 : asNumber;
        return Date.parse(value);
    }
    return Number.NaN;
}
function keyOf(session) {
    if (!session || typeof session !== 'object')
        return null;
    const s = session;
    if (typeof s.sessionKey === 'string' && s.sessionKey.trim())
        return s.sessionKey;
    if (typeof s.key === 'string' && s.key.trim())
        return s.key;
    return null;
}
function listSessions(result) {
    const raw = Array.isArray(result)
        ? result
        : result?.sessions;
    if (!Array.isArray(raw))
        throw new Error('sessions.list returned no sessions');
    const out = [];
    for (const session of raw) {
        const key = keyOf(session);
        if (!key)
            continue;
        const s = session;
        out.push({ key, stamp: Math.max(num(s.lastActivityAt), num(s.updatedAt)) });
    }
    return out;
}
function count(logs, start, limit) {
    if (!Array.isArray(logs))
        throw new Error('sessions.usage.logs returned no logs');
    const hours = new Array(HOURS).fill(0);
    let oldest = Number.POSITIVE_INFINITY;
    for (const entry of logs) {
        if (!entry || typeof entry !== 'object')
            continue;
        const { timestamp, role } = entry;
        const ts = parseTimestamp(timestamp);
        if (!Number.isFinite(ts))
            continue;
        if (ts < oldest)
            oldest = ts;
        if (typeof role !== 'string' || !WORK_ROLES.has(role))
            continue;
        const bucket = Math.floor((ts - start) / HOUR_MS);
        if (bucket >= 0 && bucket < HOURS)
            hours[bucket] += 1;
    }
    const truncated = logs.length >= limit && Number.isFinite(oldest) && oldest >= start;
    return { hours, coveredFrom: truncated ? oldest : null };
}
/** Runs `task` over `items`, at most `limit` at a time. */
async function pool(items, limit, task) {
    let next = 0;
    const worker = async () => {
        while (next < items.length) {
            const item = items[next++];
            await task(item);
        }
    };
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}
export function createAttentionActivity(options) {
    const { rpc } = options;
    const now = options.now ?? Date.now;
    const logLimit = options.logLimit ?? 1000;
    const concurrency = Math.max(1, options.concurrency ?? 3);
    const cache = new Map();
    const inFlight = new Map();
    /** Counts one session, or null when it could not be read. */
    function read(session, start) {
        const id = `${session.key}\n${session.stamp}\n${start}`;
        const pending = inFlight.get(id);
        if (pending)
            return pending;
        const run = (async () => {
            try {
                const result = await rpc('sessions.usage.logs', { key: session.key, limit: logLimit }, LOGS_TIMEOUT_MS);
                const counted = count(result?.logs, start, logLimit);
                cache.set(session.key, { ...counted, start, stamp: session.stamp });
                return counted;
            }
            catch {
                return null;
            }
            finally {
                inFlight.delete(id);
            }
        })();
        inFlight.set(id, run);
        return run;
    }
    async function get(start) {
        const requestedAt = now();
        const listed = listSessions(await rpc('sessions.list', { limit: SESSION_LIST_LIMIT }));
        const seen = new Set(listed.map((s) => s.key));
        for (const key of cache.keys())
            if (!seen.has(key))
                cache.delete(key);
        const kept = listed.filter((s) => s.stamp >= start && !s.key.includes(':cron:') && !s.key.includes(':explicit:'));
        const byAgent = new Map();
        const agentOf = (key) => {
            const agentId = agentIdOf(key);
            let agent = byAgent.get(agentId);
            if (!agent) {
                agent = { agentId, hours: new Array(HOURS).fill(0), coveredFrom: null };
                byAgent.set(agentId, agent);
            }
            return agent;
        };
        const add = (key, counted) => {
            const agent = agentOf(key);
            counted.hours.forEach((n, i) => { agent.hours[i] += n; });
            if (counted.coveredFrom !== null) {
                agent.coveredFrom = Math.max(agent.coveredFrom ?? 0, counted.coveredFrom);
            }
        };
        const toRead = [];
        for (const session of kept) {
            const hit = cache.get(session.key);
            if (hit && hit.stamp === session.stamp && hit.start === start)
                add(session.key, hit);
            else
                toRead.push(session);
        }
        await pool(toRead, concurrency, async (session) => {
            const counted = await read(session, start);
            add(session.key, counted ?? { hours: new Array(HOURS).fill(0), coveredFrom: requestedAt });
        });
        const agents = [...byAgent.values()].sort((a, b) => (a.agentId < b.agentId ? -1 : a.agentId > b.agentId ? 1 : 0));
        return { agents };
    }
    return { get };
}
