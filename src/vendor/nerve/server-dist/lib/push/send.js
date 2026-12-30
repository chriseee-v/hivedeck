/**
 * Server-side push sender.
 *
 * `sendPush(payload, options)` is the one entry point other server code calls
 * to notify the operator's devices. It fans out to every stored subscription
 * (or one, via `options.endpoint`), uses VAPID keys from {@link getVapidConfig},
 * prunes subscriptions the push service reports as gone (404/410) or that were
 * created under a different VAPID key, and never throws for delivery failures:
 * the result says what happened.
 * @module
 */
import { sendNotification, WebPushError } from 'web-push';
import { getVapidConfig } from './vapid.js';
import { getSubscriptionStore } from './subscriptions.js';
import { buildPushMessage } from './payload.js';
/** Per-request ceiling; a ring that cannot reach the push service in this window is moot. */
const SEND_TIMEOUT_MS = 10_000;
function hostOf(endpoint) {
    try {
        return new URL(endpoint).host;
    }
    catch {
        return 'unknown';
    }
}
/** True when the push service says this subscription will never work again. */
export function isGoneStatus(statusCode) {
    return statusCode === 404 || statusCode === 410;
}
export async function sendPushWith(deps, payload, options = {}) {
    const { endpoint, ...sendOptions } = options;
    // Validate before touching the network so a bad payload fails loudly and early.
    const resolved = buildPushMessage(payload, sendOptions);
    const vapid = deps.vapid();
    const all = await deps.store.list();
    const result = { attempted: 0, delivered: 0, pruned: 0, failed: 0, failures: [] };
    const doomed = [];
    const candidates = [];
    for (const subscription of all) {
        if (endpoint !== undefined && subscription.endpoint !== endpoint)
            continue;
        if (subscription.vapidPublicKey !== vapid.publicKey) {
            // Subscribed under another key: the push service will always refuse it.
            doomed.push(subscription.endpoint);
            continue;
        }
        candidates.push(subscription);
    }
    const outcomes = await Promise.all(candidates.map(async (subscription) => {
        try {
            await deps.send({
                endpoint: subscription.endpoint,
                keys: subscription.keys,
                expirationTime: subscription.expirationTime,
            }, resolved.body, {
                TTL: resolved.ttl,
                urgency: resolved.urgency,
                ...(resolved.topic ? { topic: resolved.topic } : {}),
                timeout: SEND_TIMEOUT_MS,
                vapidDetails: {
                    subject: vapid.subject,
                    publicKey: vapid.publicKey,
                    privateKey: vapid.privateKey,
                },
            });
            return { endpoint: subscription.endpoint, ok: true };
        }
        catch (err) {
            const statusCode = err instanceof WebPushError ? err.statusCode : undefined;
            const message = err instanceof Error ? err.message : String(err);
            return { endpoint: subscription.endpoint, ok: false, statusCode, message };
        }
    }));
    const records = [];
    for (const outcome of outcomes) {
        result.attempted += 1;
        if (outcome.ok) {
            result.delivered += 1;
            records.push({ endpoint: outcome.endpoint, ok: true });
        }
        else if (isGoneStatus(outcome.statusCode)) {
            doomed.push(outcome.endpoint);
        }
        else {
            result.failed += 1;
            result.failures.push({
                host: hostOf(outcome.endpoint),
                statusCode: outcome.statusCode,
                message: outcome.message,
            });
            records.push({ endpoint: outcome.endpoint, ok: false, error: outcome.message });
        }
    }
    // The notifications are already out. A store failure after this point must
    // not reject the call (callers would treat the send as unattempted and may
    // retry it), so each bookkeeping step is reported on the result instead.
    if (doomed.length > 0) {
        try {
            result.pruned = await deps.store.removeMany(doomed);
        }
        catch (err) {
            noteStoreFailure(result, 'prune gone subscriptions', err);
        }
    }
    try {
        await deps.store.recordResults(records);
    }
    catch (err) {
        noteStoreFailure(result, 'record delivery results', err);
    }
    return result;
}
function noteStoreFailure(result, step, err) {
    const code = err?.code;
    const detail = err instanceof Error ? err.message : String(err);
    console.warn(`[push] Sent, but could not ${step}:`, detail);
    // The response is client-visible: name the step and error code, not paths.
    result.storeError ??= `Notifications were sent, but the subscription store could not be updated (${step}${code ? `, ${code}` : ''}).`;
}
/**
 * Send a push notification to the operator's subscribed devices.
 *
 * Resolves with a delivery summary; rejects only for an invalid payload
 * (`PushPayloadError`) or unusable VAPID configuration (`VapidConfigError`).
 */
export function sendPush(payload, options = {}) {
    return sendPushWith({ store: getSubscriptionStore(), send: sendNotification, vapid: getVapidConfig }, payload, options);
}
