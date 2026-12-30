/**
 * Web push delivery for agent call requests.
 *
 * Registers with the call-request store's `addCallRequestNotifier`, next to the
 * SSE stream and the native (FCM) notifier. A ringing request becomes a `call`
 * push (title, reason, Answer / Decline) with tag `call:<id>`; every way a call
 * can stop ringing sends a `call-cancel` with the same tag, so the notification
 * closes on answer, decline, cancel, timeout and expiry. The store emits
 * `onCallRequestEnded` exactly once per request, so a cancel is never sent
 * twice for one transition.
 *
 * Web push needs no opt-in: `sendPush` generates a VAPID keypair on first use
 * and resolves with zero attempts when no device is subscribed. A malformed
 * `NERVE_VAPID_*` configuration makes it reject; this module logs that and
 * never lets it reach the call lifecycle (the same rule the store applies to
 * every notifier).
 * @module
 */
import { lookupAgentDisplayName } from '../agent-names.js';
import { agentDisplayName } from '../native-push/payload.js';
import { sendPush } from './send.js';
/** Notification identity shared by a ring and its cancel. */
export function callTag(id) {
    return `call:${id}`;
}
/** The in-app path a ring notification opens; the worker adds `action` on a button click. */
export function callUrl(id) {
    return `/?call=${encodeURIComponent(id)}`;
}
/**
 * A cancel must outlive a phone that was offline while its ring was shown.
 * Match the native FCM channel's ten-minute call-ended TTL.
 */
export const CALL_CANCEL_TTL_SECONDS = 10 * 60;
/** The push that rings the operator's PWAs. */
export function buildIncomingCallPush(request, agentName) {
    return {
        kind: 'call',
        title: `${agentName} wants to talk`,
        body: request.reason,
        tag: callTag(request.id),
        url: callUrl(request.id),
        data: {
            callId: request.id,
            // The request's own deadline (server clock), not the send time. The
            // server refuses a late Answer; this carries the same deadline to the
            // client for a slow or queued push.
            expiresAt: request.ringUntil,
        },
        actions: [
            { action: 'answer', title: 'Answer' },
            { action: 'decline', title: 'Decline' },
        ],
    };
}
function endedBody(request, agentName) {
    switch (request.state) {
        case 'answered':
            return `${agentName}'s call was answered.`;
        case 'declined':
            return `${agentName}'s call was declined.`;
        case 'missed':
            return `Missed call from ${agentName}.`;
        case 'cancelled':
            return `${agentName} cancelled the call.`;
        case 'expired':
            return `${agentName}'s call expired.`;
        default:
            return `The call from ${agentName} ended.`;
    }
}
/** The push that closes the ring on every device. */
export function buildCallEndedPush(request, agentName) {
    return {
        kind: 'call-cancel',
        title: 'Call ended',
        body: endedBody(request, agentName),
        tag: callTag(request.id),
        url: callUrl(request.id),
    };
}
async function deliver(send, payload, phase, options) {
    try {
        const result = await send(payload, options);
        const pruned = result.pruned > 0 ? `, ${result.pruned} pruned` : '';
        // `sendPush` reports per-device failures on the result instead of throwing,
        // so a ring that reaches no device would otherwise leave no trace.
        if (result.failed > 0) {
            const detail = result.failures.map((failure) => `${failure.host}: ${failure.message}`).join('; ');
            console.warn(`[push] Could not deliver the call ${phase} to ${result.failed} of ${result.attempted} subscriptions${pruned}:`, detail);
        }
        else if (result.delivered === 0 && (result.attempted > 0 || result.pruned > 0)) {
            // Every subscription was pruned (gone at the push service, or created
            // under an old VAPID key): nothing was sent, and nothing failed either.
            console.warn(`[push] The call ${phase} reached no device (${result.delivered} delivered of ${result.attempted} attempted${pruned}).`);
        }
    }
    catch (error) {
        // A bad VAPID configuration, an invalid payload or an unreadable
        // subscription store: the call goes on, the operator just does not get a push.
        const detail = error instanceof Error ? error.message : String(error);
        console.warn(`[push] Could not send the call ${phase}:`, detail);
    }
}
/**
 * The call-request store hooks for web push. Register the result with
 * `addCallRequestNotifier`.
 */
export function createWebPushCallNotifier(options = {}) {
    const send = options.send ?? sendPush;
    const now = options.now ?? Date.now;
    const resolve = options.resolveAgentName ?? lookupAgentDisplayName;
    const nameFor = async (agentId) => (await resolve(agentId).catch(() => undefined)) || agentDisplayName(agentId);
    // Sends for one call go out in the order they were queued. The store emits
    // the ring before the end, but two push-service round trips can finish out of
    // order: a cancel that overtook its ring would close nothing and leave the
    // ring on screen.
    const tails = new Map();
    const inOrder = (id, task) => {
        const previous = tails.get(id) ?? Promise.resolve();
        const next = previous.then(task, task);
        tails.set(id, next);
        const done = () => {
            if (tails.get(id) === next)
                tails.delete(id);
        };
        void next.then(done, done);
        return next;
    };
    // Ends are recorded synchronously, before the cancel is queued, so a ring
    // still waiting on its name lookup can see that the call is over. The
    // cancel's finally removes the id once its own send has settled.
    const endedCalls = new Set();
    const ringStatus = new Map();
    const recordRingStatus = (id, status) => {
        ringStatus.set(id, status);
        if (ringStatus.size > 500) {
            const oldest = ringStatus.keys().next().value;
            if (oldest !== undefined)
                ringStatus.delete(oldest);
        }
    };
    return {
        onIncomingCall(request) {
            // The store emits after committing `ringing`; a request that is already
            // over (or ends while the name lookup runs) must not ring.
            if (request.state !== 'ringing')
                return Promise.resolve();
            return inOrder(request.id, async () => {
                if (endedCalls.has(request.id)) {
                    recordRingStatus(request.id, 'skipped');
                    return;
                }
                const agentName = await nameFor(request.agentId);
                if (endedCalls.has(request.id)) {
                    recordRingStatus(request.id, 'skipped');
                    return;
                }
                const remainingMs = request.ringUntil - now();
                if (remainingMs <= 0) {
                    recordRingStatus(request.id, 'skipped');
                    return;
                }
                const ttl = Math.max(1, Math.ceil(remainingMs / 1000));
                recordRingStatus(request.id, 'sent');
                await deliver(send, buildIncomingCallPush(request, agentName), 'ring', { ttl });
            });
        },
        onCallRequestEnded(request) {
            endedCalls.add(request.id);
            return inOrder(request.id, async () => {
                try {
                    if (ringStatus.get(request.id) === 'skipped')
                        return;
                    const agentName = await nameFor(request.agentId);
                    await deliver(send, buildCallEndedPush(request, agentName), 'cancel', { ttl: CALL_CANCEL_TTL_SECONDS });
                }
                finally {
                    endedCalls.delete(request.id);
                    ringStatus.delete(request.id);
                }
            });
        },
    };
}
/**
 * Ring the operator's subscribed PWAs for an agent call and close the
 * notification when it ends. Returns the unregister function.
 *
 * Nothing is sent while no device is subscribed, and a misconfigured VAPID
 * environment is logged per send rather than thrown into the call lifecycle.
 */
export function registerWebPushCallNotifier(addNotifier, options = {}) {
    return addNotifier(createWebPushCallNotifier(options));
}
