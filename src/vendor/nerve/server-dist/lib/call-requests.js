/**
 * Agent → operator call requests ("the agent is calling you").
 *
 * A request rings for a fixed window, then becomes `missed`. The operator can
 * answer or decline it, and the calling agent can cancel it. State lives in
 * memory and is written through to `${NERVE_DATA_DIR:-~/.nerve}/calls/requests.json`
 * so missed calls and the per-agent rate limit survive a restart.
 *
 * Safety policy, applied when a request is created:
 * - one ringing request at a time (a second caller gets `busy`);
 * - per-agent rate limit over a rolling hour;
 * - quiet hours in a configured time zone, unless `urgency` is `critical`.
 *
 * Delivery is pluggable: {@link addCallRequestNotifier} registers listeners
 * for `onIncomingCall` / `onCallRequestEnded`. Nerve wires the SSE stream as
 * one notifier (see routes/calls.ts); web push can register another.
 * @module
 */
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { config } from './config.js';
// ── Defaults and parsing ─────────────────────────────────────────────
export const DEFAULT_RING_SECONDS = 45;
export const DEFAULT_MAX_CALLS_PER_HOUR = 3;
export const DEFAULT_QUIET_HOURS = '23:00-08:00';
const MIN_RING_SECONDS = 10;
const MAX_RING_SECONDS = 120;
const HOUR_MS = 60 * 60 * 1000;
const RETENTION_MS = 14 * 24 * HOUR_MS;
const RECENT_MS = 7 * 24 * HOUR_MS;
const MAX_STORED = 200;
const MAX_RECENT = 50;
const STORE_VERSION = 1;
export const CALL_ID_RE = /^call_[A-Za-z0-9_-]{8,64}$/;
/** An operator client's opaque id, sent with answer and decline. */
export const CLIENT_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
/** Parse `HH:MM-HH:MM`. `off`, `none`, empty or an equal start and end disable quiet hours. */
export function parseQuietHours(value) {
    const raw = (value ?? '').trim().toLowerCase();
    if (!raw || raw === 'off' || raw === 'none' || raw === 'false')
        return null;
    const match = /^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})$/.exec(raw);
    if (!match) {
        console.warn(`[calls] Invalid quiet hours "${value?.trim()}"; quiet hours disabled (expected HH:MM-HH:MM)`);
        return null;
    }
    const [sh, sm, eh, em] = match.slice(1).map(Number);
    if (sh > 23 || eh > 23 || sm > 59 || em > 59) {
        console.warn(`[calls] Invalid quiet hours "${value?.trim()}"; quiet hours disabled (expected HH:MM-HH:MM)`);
        return null;
    }
    const start = sh * 60 + sm;
    const end = eh * 60 + em;
    if (start === end)
        return null;
    return { start, end };
}
/** A valid IANA zone, falling back to the server's own zone. */
export function resolveTimeZone(value) {
    const candidate = (value ?? '').trim();
    if (candidate) {
        try {
            new Intl.DateTimeFormat('en-US', { timeZone: candidate });
            return candidate;
        }
        catch {
            console.warn(`[calls] Unknown time zone "${candidate}"; using the server time zone for quiet hours`);
        }
    }
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}
/** Minutes after local midnight in `timeZone`. */
export function localMinutes(at, timeZone) {
    const parts = new Intl.DateTimeFormat('en-US', {
        timeZone,
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
    }).formatToParts(new Date(at));
    const hour = Number(parts.find((part) => part.type === 'hour')?.value ?? 0) % 24;
    const minute = Number(parts.find((part) => part.type === 'minute')?.value ?? 0);
    return hour * 60 + minute;
}
export function isWithinQuietHours(at, quietHours, timeZone) {
    if (!quietHours)
        return false;
    const minutes = localMinutes(at, timeZone);
    const { start, end } = quietHours;
    // A window such as 23:00-08:00 wraps midnight.
    return start < end ? minutes >= start && minutes < end : minutes >= start || minutes < end;
}
export function buildCallPolicy(input) {
    const ringSeconds = Number.isFinite(input.ringSeconds) && (input.ringSeconds ?? 0) > 0
        ? Math.min(MAX_RING_SECONDS, Math.max(MIN_RING_SECONDS, Math.round(input.ringSeconds)))
        : DEFAULT_RING_SECONDS;
    const maxPerHour = Number.isInteger(input.maxPerHour) && (input.maxPerHour ?? 0) > 0
        ? input.maxPerHour
        : DEFAULT_MAX_CALLS_PER_HOUR;
    return {
        ringMs: ringSeconds * 1000,
        maxPerHour,
        quietHours: parseQuietHours(input.quietHours ?? DEFAULT_QUIET_HOURS),
        timeZone: resolveTimeZone(input.timeZone),
    };
}
/** Deep link a push notification opens to act on a request. */
export function buildCallDeepLink(id, action) {
    return `/?call=${encodeURIComponent(id)}&action=${action}`;
}
// ── Notifier registry ────────────────────────────────────────────────
const notifiers = new Set();
/** Register delivery hooks. Returns an unregister function. */
export function addCallRequestNotifier(notifier) {
    notifiers.add(notifier);
    return () => {
        notifiers.delete(notifier);
    };
}
function emit(hook, request) {
    const snapshot = { ...request };
    for (const notifier of notifiers) {
        const fn = notifier[hook];
        if (!fn)
            continue;
        try {
            const result = fn.call(notifier, snapshot);
            if (result && typeof result.catch === 'function') {
                result.catch((error) => {
                    console.warn(`[calls] ${hook} notifier failed:`, error);
                });
            }
        }
        catch (error) {
            console.warn(`[calls] ${hook} notifier failed:`, error);
        }
    }
}
function newCallId() {
    return `call_${randomBytes(12).toString('base64url')}`;
}
function isTerminal(state) {
    return state !== 'ringing';
}
export class CallRequestStore {
    filePath;
    policy;
    requests = new Map();
    /** Accepted calls in the last hour. `prune` trims `requests`, so the limit counts these instead. */
    rateLog = [];
    ringTimer = null;
    ringTimerId = null;
    waiters = new Map();
    writeChain = Promise.resolve();
    constructor(options) {
        this.filePath = options.dataDir ? path.join(options.dataDir, 'requests.json') : null;
        this.policy = options.policy;
        this.load();
    }
    getPolicy() {
        return this.policy;
    }
    /** Test/config hook. */
    setPolicy(policy) {
        this.policy = policy;
    }
    // ── Queries ────────────────────────────────────────────────────────
    get(id) {
        this.reconcileOverdue(Date.now());
        const request = this.requests.get(id);
        return request ? { ...request } : null;
    }
    /** The request ringing now, if any. */
    getActive(now = Date.now()) {
        this.reconcileOverdue(now);
        for (const request of this.requests.values()) {
            if (request.state === 'ringing')
                return { ...request };
        }
        return null;
    }
    /** Missed calls for the operator's list, newest first. */
    listMissed(now = Date.now()) {
        this.reconcileOverdue(now);
        return [...this.requests.values()]
            .filter((request) => (request.state === 'missed' || request.state === 'expired')
            && !request.dismissedAt
            && now - request.createdAt <= RECENT_MS)
            .sort((a, b) => b.createdAt - a.createdAt)
            .slice(0, MAX_RECENT)
            .map((request) => ({ ...request }));
    }
    unseenMissedCount(now = Date.now()) {
        return this.listMissed(now).filter((request) => !request.seenAt).length;
    }
    // ── Create ─────────────────────────────────────────────────────────
    create(input, now = Date.now()) {
        const urgency = input.urgency === 'critical' ? 'critical' : 'normal';
        const policy = this.policy;
        if (urgency !== 'critical' && isWithinQuietHours(now, policy.quietHours, policy.timeZone)) {
            return {
                ok: false,
                code: 'quiet_hours',
                message: 'It is quiet hours for the operator. Send a message instead, or use urgency "critical" for a real emergency.',
            };
        }
        const active = this.getActive(now);
        if (active) {
            return {
                ok: false,
                code: 'busy',
                message: active.agentId === input.agentId
                    ? 'Your previous call is still ringing.'
                    : 'The operator already has a call ringing. Try again later or send a message.',
                active,
            };
        }
        const windowStart = now - HOUR_MS;
        this.rateLog = this.rateLog.filter((entry) => entry.at > windowStart);
        const recentFromAgent = this.rateLog
            .filter((entry) => entry.agentId === input.agentId)
            .sort((a, b) => a.at - b.at);
        if (recentFromAgent.length >= policy.maxPerHour) {
            const oldest = recentFromAgent[0];
            return {
                ok: false,
                code: 'rate_limited',
                message: `You already called ${recentFromAgent.length} times in the last hour. Send a message instead.`,
                retryAfterMs: Math.max(1000, oldest.at + HOUR_MS - now),
            };
        }
        const request = {
            id: newCallId(),
            agentId: input.agentId,
            sessionKey: input.sessionKey,
            reason: input.reason.trim(),
            urgency,
            createdAt: now,
            ringUntil: now + policy.ringMs,
            state: 'ringing',
            updatedAt: now,
        };
        this.requests.set(request.id, request);
        this.rateLog.push({ agentId: input.agentId, at: now });
        this.prune(now);
        this.armRingTimer(request);
        this.persist();
        emit('onIncomingCall', request);
        return { ok: true, request: { ...request } };
    }
    // ── Transitions ────────────────────────────────────────────────────
    answer(id, now = Date.now(), resolvedBy) {
        return this.endRinging(id, 'answered', now, resolvedBy);
    }
    decline(id, now = Date.now(), resolvedBy) {
        return this.endRinging(id, 'declined', now, resolvedBy);
    }
    cancel(id, now = Date.now()) {
        return this.endRinging(id, 'cancelled', now);
    }
    /** Mark every unseen missed call as seen. Returns the changed requests. */
    markMissedSeen(now = Date.now()) {
        // A call whose ring window just closed is missed too, even if its timer has not fired.
        this.reconcileOverdue(now);
        const changed = [];
        for (const request of this.requests.values()) {
            if ((request.state === 'missed' || request.state === 'expired') && !request.seenAt && !request.dismissedAt) {
                request.seenAt = now;
                request.updatedAt = now;
                changed.push({ ...request });
            }
        }
        if (changed.length) {
            this.persist();
            for (const request of changed)
                emit('onCallRequestUpdated', request);
        }
        return changed;
    }
    /** Remove a missed call from the operator's list. */
    dismiss(id, now = Date.now()) {
        // An overdue call is missed, not ringing: it can be dismissed.
        this.reconcileOverdue(now);
        const request = this.requests.get(id);
        if (!request)
            return { ok: false, code: 'not_found' };
        if (request.state === 'ringing')
            return { ok: false, code: 'not_ringing', request: { ...request } };
        if (!request.dismissedAt) {
            request.dismissedAt = now;
            request.seenAt = request.seenAt ?? now;
            request.updatedAt = now;
            this.persist();
            emit('onCallRequestUpdated', request);
        }
        return { ok: true, request: { ...request } };
    }
    /**
     * Resolve when the request leaves `ringing`, when `signal` aborts, or with
     * its current state after `timeoutMs`. Resolves `null` for an unknown id.
     */
    waitForResolution(id, timeoutMs, signal) {
        this.reconcileOverdue(Date.now());
        const request = this.requests.get(id);
        if (!request)
            return Promise.resolve(null);
        if (isTerminal(request.state) || timeoutMs <= 0 || signal?.aborted)
            return Promise.resolve({ ...request });
        return new Promise((resolve) => {
            let settled = false;
            const finish = (value) => {
                if (settled)
                    return;
                settled = true;
                clearTimeout(timer);
                signal?.removeEventListener('abort', onAbort);
                const set = this.waiters.get(id);
                set?.delete(onResolved);
                if (set && set.size === 0)
                    this.waiters.delete(id);
                resolve(value);
            };
            const onResolved = (resolved) => finish(resolved);
            const onAbort = () => finish(this.get(id));
            const timer = setTimeout(() => finish(this.get(id)), timeoutMs);
            timer.unref?.();
            signal?.addEventListener('abort', onAbort, { once: true });
            let set = this.waiters.get(id);
            if (!set) {
                set = new Set();
                this.waiters.set(id, set);
            }
            set.add(onResolved);
        });
    }
    endRinging(id, state, now, resolvedBy) {
        const request = this.requests.get(id);
        if (!request)
            return { ok: false, code: 'not_found' };
        if (request.state !== 'ringing')
            return { ok: false, code: 'not_ringing', request: { ...request } };
        if (state !== 'missed' && now > request.ringUntil) {
            // The ring window closed before this action arrived (a late timer): the
            // call was missed, and an answer sent after the deadline does not count.
            this.settle(request, 'missed', now);
            return { ok: false, code: 'not_ringing', request: { ...request } };
        }
        return { ok: true, request: this.settle(request, state, now, resolvedBy) };
    }
    /** End every ringing request whose window has closed, even if its timer has not fired yet. */
    reconcileOverdue(now) {
        for (const request of this.requests.values()) {
            if (request.state === 'ringing' && now > request.ringUntil)
                this.settle(request, 'missed', now);
        }
    }
    /** Move a ringing request to `state`, persist it and notify. */
    settle(request, state, now, resolvedBy) {
        const id = request.id;
        request.state = state;
        if (resolvedBy)
            request.resolvedBy = resolvedBy;
        request.endedAt = now;
        request.updatedAt = now;
        if (this.ringTimerId === id)
            this.clearRingTimer();
        this.persist();
        const snapshot = { ...request };
        const waiting = this.waiters.get(id);
        if (waiting) {
            this.waiters.delete(id);
            for (const resolve of waiting)
                resolve({ ...snapshot });
        }
        emit('onCallRequestEnded', snapshot);
        return snapshot;
    }
    // ── Ring timer ─────────────────────────────────────────────────────
    armRingTimer(request) {
        this.clearRingTimer();
        const delay = Math.max(0, request.ringUntil - Date.now());
        this.ringTimerId = request.id;
        this.ringTimer = setTimeout(() => {
            this.ringTimer = null;
            this.ringTimerId = null;
            this.endRinging(request.id, 'missed', Date.now());
        }, delay);
        this.ringTimer.unref?.();
    }
    clearRingTimer() {
        if (this.ringTimer)
            clearTimeout(this.ringTimer);
        this.ringTimer = null;
        this.ringTimerId = null;
    }
    /** Stop timers and release waiters (tests, shutdown). */
    dispose() {
        this.clearRingTimer();
        for (const [id, set] of this.waiters) {
            const current = this.get(id);
            for (const resolve of set)
                if (current)
                    resolve(current);
        }
        this.waiters.clear();
    }
    // ── Persistence ────────────────────────────────────────────────────
    load() {
        if (!this.filePath)
            return;
        let parsed = null;
        try {
            parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf-8'));
        }
        catch (error) {
            if (error.code !== 'ENOENT') {
                console.warn('[calls] Could not read call requests; starting empty:', error.message);
            }
            return;
        }
        const now = Date.now();
        const loaded = Array.isArray(parsed?.requests) ? parsed.requests : [];
        const expired = [];
        let ringing = null;
        for (const entry of loaded) {
            if (!entry || typeof entry.id !== 'string' || !CALL_ID_RE.test(entry.id))
                continue;
            const request = { ...entry };
            if (request.state === 'ringing') {
                // Nerve was down for (part of) the ring window. A request that should
                // have finished ringing is `expired`; at most one keeps ringing.
                if (request.ringUntil <= now || ringing) {
                    request.state = 'expired';
                    request.endedAt = now;
                    request.updatedAt = now;
                    expired.push(request);
                }
                else {
                    ringing = request;
                }
            }
            this.requests.set(request.id, request);
        }
        this.rateLog = Array.isArray(parsed?.rateLog)
            ? parsed.rateLog.filter((entry) => entry && typeof entry.agentId === 'string' && Number.isFinite(entry.at))
            // A file written before the rate log existed: rebuild it from the requests.
            : loaded
                .filter((entry) => entry && typeof entry.agentId === 'string' && Number.isFinite(entry.createdAt))
                .map((entry) => ({ agentId: entry.agentId, at: entry.createdAt }));
        this.rateLog = this.rateLog.filter((entry) => entry.at > now - HOUR_MS);
        this.prune(now);
        if (ringing)
            this.armRingTimer(ringing);
        if (expired.length) {
            this.persist();
            for (const request of expired)
                emit('onCallRequestEnded', request);
        }
    }
    prune(now) {
        for (const [id, request] of this.requests) {
            if (request.state !== 'ringing' && now - request.createdAt > RETENTION_MS)
                this.requests.delete(id);
        }
        if (this.requests.size <= MAX_STORED)
            return;
        const oldestFirst = [...this.requests.values()]
            .filter((request) => request.state !== 'ringing')
            .sort((a, b) => a.createdAt - b.createdAt);
        for (const request of oldestFirst) {
            if (this.requests.size <= MAX_STORED)
                break;
            this.requests.delete(request.id);
        }
    }
    persist() {
        const filePath = this.filePath;
        if (!filePath)
            return;
        const data = {
            version: STORE_VERSION,
            requests: [...this.requests.values()].sort((a, b) => a.createdAt - b.createdAt),
            rateLog: this.rateLog,
        };
        const body = JSON.stringify(data, null, 2);
        this.writeChain = this.writeChain
            .then(async () => {
            await fs.promises.mkdir(path.dirname(filePath), { recursive: true, mode: 0o700 });
            const tmp = `${filePath}.${process.pid}.tmp`;
            await fs.promises.writeFile(tmp, body, { mode: 0o600 });
            await fs.promises.rename(tmp, filePath);
        })
            .catch((error) => {
            console.warn('[calls] Could not save call requests:', error.message);
        });
    }
    /** Wait for pending writes (tests, shutdown). */
    flush() {
        return this.writeChain;
    }
}
// ── Singleton ────────────────────────────────────────────────────────
let singleton = null;
/** The shared store, built from `config.calls` on first use. */
export function getCallRequestStore() {
    if (!singleton) {
        singleton = new CallRequestStore({
            dataDir: config.calls.dataDir,
            policy: buildCallPolicy({
                ringSeconds: config.calls.ringSeconds,
                maxPerHour: config.calls.maxPerHour,
                quietHours: config.calls.quietHours,
                timeZone: config.calls.timeZone,
            }),
        });
    }
    return singleton;
}
/** Test hook: drop the shared store and its timers. */
export function resetCallRequestStore() {
    singleton?.dispose();
    singleton = null;
}
