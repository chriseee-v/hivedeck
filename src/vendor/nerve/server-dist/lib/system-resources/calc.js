/**
 * The arithmetic behind the readouts: percentages from CPU counter deltas and
 * rates from byte counters. Pure, so it is tested without a host.
 * @module
 */
/** Counters of one CPU summed to a total, idle included. */
export function cpuTotal(t) {
    return t.user + t.nice + t.system + t.idle + t.irq + (t.iowait ?? 0) + (t.softirq ?? 0) + (t.steal ?? 0);
}
function clampPercent(value) {
    if (!Number.isFinite(value))
        return 0;
    return Math.min(100, Math.max(0, value));
}
/**
 * Busy, iowait and steal percent between two readings of one CPU's counters.
 * Returns `null` when no time passed or a counter went backwards (a reset).
 */
export function cpuDelta(prev, cur) {
    const total = cpuTotal(cur) - cpuTotal(prev);
    const idle = cur.idle - prev.idle;
    if (!(total > 0) || idle < 0)
        return null;
    const iowait = cur.iowait !== null && prev.iowait !== null ? cur.iowait - prev.iowait : null;
    if (iowait !== null && iowait < 0)
        return null;
    const steal = cur.steal !== null && prev.steal !== null ? cur.steal - prev.steal : null;
    if (steal !== null && steal < 0)
        return null;
    const busy = total - idle - (iowait ?? 0);
    return {
        percent: clampPercent((busy / total) * 100),
        iowait: iowait === null ? null : clampPercent((iowait / total) * 100),
        steal: steal === null ? null : clampPercent((steal / total) * 100),
    };
}
/**
 * Bytes per second between two readings of a counter, over the time that really
 * passed. `null` when the counter went backwards (a reset) or no time passed.
 */
export function counterRate(prev, cur, elapsedMs) {
    if (!(elapsedMs > 0) || cur < prev)
        return null;
    return ((cur - prev) * 1000) / elapsedMs;
}
/** Percent of one core a process used between two readings of its cumulative CPU seconds. */
export function processCpuPercent(prevSeconds, curSeconds, elapsedMs) {
    if (!(elapsedMs > 0) || curSeconds < prevSeconds)
        return null;
    return ((curSeconds - prevSeconds) * 1000 * 100) / elapsedMs;
}
/** `part / whole` as a percent, 0 when the whole is empty. */
export function percentOf(part, whole) {
    return whole > 0 ? clampPercent((part / whole) * 100) : 0;
}
/** df's Capacity: used over used plus what an unprivileged program can still take. */
export function dfPercent(usedBytes, availableBytes) {
    return percentOf(usedBytes, usedBytes + availableBytes);
}
