/**
 * Native push delivery: seal a message per device, send it through the
 * provider, drop devices whose token is dead, and record outcomes.
 *
 * {@link createNativeCallNotifier} adapts this to the call-request store's
 * notifier hooks (`onIncomingCall`, `onCallRequestEnded`).
 * @module
 */
import { decodePayloadKey, sealPayload } from './crypto.js';
import { agentDisplayName, buildCallEndedMessage, buildIncomingCallMessage, deliveryFor, NATIVE_MESSAGE_VERSION, } from './payload.js';
/** The FCM `data` map for a sealed message. Values must be strings. */
export function sealedData(device, message) {
    const key = decodePayloadKey(device.key);
    if (!key)
        throw new Error('Device payload key is invalid');
    const sealed = sealPayload(key, device.id, JSON.stringify(message));
    return { nerve: String(NATIVE_MESSAGE_VERSION), d: device.id, n: sealed.n, c: sealed.c };
}
export class NativePushDelivery {
    store;
    provider;
    now;
    constructor(options) {
        this.store = options.store;
        this.provider = options.provider;
        this.now = options.now ?? Date.now;
    }
    async sendToDevice(device, message) {
        const { ttlSeconds, collapseKey } = deliveryFor(message, this.now());
        let result;
        try {
            result = await this.provider.send(device.token, sealedData(device, message), {
                ttlSeconds,
                collapseKey,
                priority: 'high',
            });
        }
        catch (err) {
            result = { ok: false, tokenInvalid: false, error: `Send failed: ${err.message}` };
        }
        return this.finish(device, result);
    }
    /**
     * Apply a send result to the record. `device` is the snapshot the send used;
     * the app may have re-registered with a new token meanwhile, so the record
     * changes only while it still holds the token that was sent to.
     */
    finish(device, result) {
        if (result.ok) {
            this.store.recordDelivery(device.id, { ok: true }, this.now(), device.token);
            return { deviceId: device.id, ok: true, removed: false };
        }
        if (result.tokenInvalid) {
            const removed = this.store.removeIfToken(device.id, device.token);
            if (removed) {
                console.warn(`[native-push] Removed device ${device.id} (${device.name ?? 'unnamed'}): ${result.error}`);
            }
            else {
                console.warn(`[native-push] Delivery to ${device.id} failed with a token it no longer uses: ${result.error}`);
            }
            return { deviceId: device.id, ok: false, removed, error: result.error };
        }
        this.store.recordDelivery(device.id, { ok: false, error: result.error }, this.now(), device.token);
        console.warn(`[native-push] Delivery to ${device.id} failed: ${result.error}`);
        return { deviceId: device.id, ok: false, removed: false, error: result.error };
    }
    async sendToAll(message) {
        const devices = this.store.list();
        const results = await Promise.all(devices.map((device) => this.sendToDevice(device, message)));
        return {
            attempted: devices.length,
            delivered: results.filter((result) => result.ok).length,
            failed: results.filter((result) => !result.ok).length,
            removed: results.filter((result) => result.removed).length,
            results,
        };
    }
}
/**
 * Ring registered phones when a call request starts ringing, and stop them
 * when it ends. Register with `addCallRequestNotifier(...)`.
 */
export function createNativeCallNotifier(delivery, options = {}) {
    const now = options.now ?? Date.now;
    const nameFor = async (agentId) => (await options.resolveAgentName?.(agentId).catch(() => undefined)) ?? agentDisplayName(agentId);
    // Serialize sends per call id so a ring cannot overtake or overwrite a call-ended push in FCM.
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
    // Ends are recorded synchronously before queuing, so a ring still awaiting its
    // name lookup sees that the call is over and never rings the phone.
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
            // A request that has already stopped ringing must not ring a phone.
            if (request.state !== 'ringing')
                return Promise.resolve();
            if (request.ringUntil <= now()) {
                recordRingStatus(request.id, 'skipped');
                return Promise.resolve();
            }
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
                if (request.ringUntil <= now()) {
                    recordRingStatus(request.id, 'skipped');
                    return;
                }
                recordRingStatus(request.id, 'sent');
                await delivery.sendToAll(buildIncomingCallMessage(request, now(), agentName));
            });
        },
        onCallRequestEnded(request) {
            endedCalls.add(request.id);
            return inOrder(request.id, async () => {
                try {
                    if (ringStatus.get(request.id) === 'skipped')
                        return;
                    const agentName = await nameFor(request.agentId);
                    await delivery.sendToAll(buildCallEndedMessage(request, now(), agentName));
                }
                finally {
                    endedCalls.delete(request.id);
                    ringStatus.delete(request.id);
                }
            });
        },
    };
}
