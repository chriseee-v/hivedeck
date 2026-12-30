/**
 * Native push for the Nerve Android app: a delivery channel next to web push.
 *
 * Off unless `NERVE_NATIVE_PUSH=fcm`. See docs/ANDROID-APP.md.
 *
 * Agent calls ring phones through {@link registerNativeCallNotifier}, which
 * `server/routes/calls.ts` calls with the call-request store's
 * `addCallRequestNotifier`, next to the store's other notifiers. It does
 * nothing while native push is off. The server entry point calls
 * {@link checkNativePushAtBoot} so a misconfiguration shows in the startup log.
 * @module
 */
import { lookupAgentDisplayName } from '../agent-names.js';
import { config } from '../config.js';
import { NativeDeviceStore } from './devices.js';
import { createNativeCallNotifier, NativePushDelivery } from './delivery.js';
import { FcmSender } from './fcm.js';
import { resolveNativePushStatus } from './settings.js';
export { createNativeCallNotifier, NativePushDelivery } from './delivery.js';
let status = null;
let store = null;
let delivery;
/** Provider status from env, resolved once. Logs a misconfiguration once. */
export function getNativePushStatus() {
    if (!status) {
        status = resolveNativePushStatus(config.nativePush);
        if (!status.enabled && config.nativePush.provider && config.nativePush.provider !== 'off') {
            console.warn(`[native-push] ${status.reason}`);
        }
    }
    return status;
}
/**
 * Resolve the status at startup when `NERVE_NATIVE_PUSH` is set, so a broken
 * setup is logged when Nerve starts rather than at the first call. Returns
 * null (and reads nothing) while the variable is unset.
 */
export function checkNativePushAtBoot() {
    if (!config.nativePush.provider)
        return null;
    const current = getNativePushStatus();
    if (current.enabled)
        console.log('[native-push] FCM is on: agent calls ring registered Android phones.');
    return current;
}
/** The device registry. Exists even when push is off, so devices can be listed and removed. */
export function getNativeDeviceStore() {
    if (!store)
        store = new NativeDeviceStore(config.nativePush.dataDir);
    return store;
}
/** The delivery channel, or null when native push is off or misconfigured. */
export function getNativePushDelivery() {
    if (delivery !== undefined)
        return delivery;
    const current = getNativePushStatus();
    delivery = current.enabled
        ? new NativePushDelivery({
            store: getNativeDeviceStore(),
            provider: new FcmSender({ serviceAccount: current.fcm.serviceAccount }),
        })
        : null;
    return delivery;
}
/**
 * Ring registered phones when an agent call starts, and stop them when it
 * ends. Returns the unregister function, or null (and registers nothing)
 * while native push is off or misconfigured.
 */
export function registerNativeCallNotifier(addNotifier, nativeDelivery = getNativePushDelivery()) {
    if (!nativeDelivery)
        return null;
    return addNotifier(createNativeCallNotifier(nativeDelivery, { resolveAgentName: lookupAgentDisplayName }));
}
/** Test hook: forget the cached status, store and delivery. */
export function resetNativePush() {
    status = null;
    store = null;
    delivery = undefined;
}
