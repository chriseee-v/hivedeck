/**
 * Registered native devices (the Android app), one per app installation.
 *
 * Stored in `${NERVE_DATA_DIR:-~/.nerve}/native/devices.json` with mode 0600:
 * each record holds an FCM token and the device's payload key. Writes are
 * atomic (temp file + rename) and serialised.
 * @module
 */
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
export const MAX_NATIVE_DEVICES = 10;
const STORE_VERSION = 1;
export const DEVICE_ID_RE = /^dev_[A-Za-z0-9_-]{8,64}$/;
export function toPublicDevice(device) {
    return {
        id: device.id,
        platform: device.platform,
        provider: device.provider,
        ...(device.name ? { name: device.name } : {}),
        ...(device.appVersion ? { appVersion: device.appVersion } : {}),
        createdAt: device.createdAt,
        updatedAt: device.updatedAt,
        ...(device.lastDeliveredAt ? { lastDeliveredAt: device.lastDeliveredAt } : {}),
        ...(device.lastError ? { lastError: device.lastError, lastErrorAt: device.lastErrorAt } : {}),
    };
}
function isDevice(value) {
    const d = value;
    return Boolean(d)
        && typeof d.id === 'string' && DEVICE_ID_RE.test(d.id)
        && typeof d.installationId === 'string' && d.installationId.length > 0
        && d.platform === 'android'
        && d.provider === 'fcm'
        && typeof d.token === 'string' && d.token.length > 0
        && typeof d.key === 'string' && d.key.length > 0
        && typeof d.createdAt === 'number'
        && typeof d.updatedAt === 'number';
}
export class NativeDeviceStore {
    filePath;
    devices = new Map();
    writeChain = Promise.resolve();
    /** @param dataDir directory for `devices.json`; omit for a memory-only store. */
    constructor(dataDir) {
        this.filePath = dataDir ? path.join(dataDir, 'devices.json') : null;
        this.load();
    }
    list() {
        return [...this.devices.values()]
            .sort((a, b) => a.createdAt - b.createdAt)
            .map((device) => ({ ...device }));
    }
    get(id) {
        const device = this.devices.get(id);
        return device ? { ...device } : null;
    }
    /** Register a new installation or refresh an existing one. */
    upsert(input, now = Date.now()) {
        // A token belongs to one installation; a stale record holding it would get
        // every push twice (or for the wrong key).
        for (const [id, device] of this.devices) {
            if (device.token === input.token && device.installationId !== input.installationId)
                this.devices.delete(id);
        }
        const existing = [...this.devices.values()].find((device) => device.installationId === input.installationId);
        let device;
        if (existing) {
            device = {
                ...existing,
                platform: input.platform,
                provider: input.provider,
                token: input.token,
                key: input.key,
                name: input.name ?? existing.name,
                appVersion: input.appVersion ?? existing.appVersion,
                updatedAt: now,
            };
            // A fresh token clears the previous delivery error.
            if (existing.token !== input.token) {
                delete device.lastError;
                delete device.lastErrorAt;
            }
        }
        else {
            device = {
                id: `dev_${randomBytes(12).toString('base64url')}`,
                installationId: input.installationId,
                platform: input.platform,
                provider: input.provider,
                token: input.token,
                key: input.key,
                ...(input.name ? { name: input.name } : {}),
                ...(input.appVersion ? { appVersion: input.appVersion } : {}),
                createdAt: now,
                updatedAt: now,
            };
        }
        this.devices.set(device.id, device);
        this.evictOverflow(device.id);
        this.persist();
        return { device: { ...device }, created: !existing };
    }
    remove(id) {
        const removed = this.devices.delete(id);
        if (removed)
            this.persist();
        return removed;
    }
    /**
     * Remove a device only while it still holds `token`. Delivery drops a device
     * when FCM rejects its token, but the app may have re-registered with a
     * fresh token while that send was in flight; the fresh registration stays.
     */
    removeIfToken(id, token) {
        if (this.devices.get(id)?.token !== token)
            return false;
        return this.remove(id);
    }
    /**
     * Record a delivery outcome for the device list. With `sentToken`, the
     * outcome is dropped if the device has re-registered with another token
     * since the send started, so an old token's error can't land on a new one.
     */
    recordDelivery(id, outcome, now = Date.now(), sentToken) {
        const device = this.devices.get(id);
        if (!device)
            return;
        if (sentToken !== undefined && device.token !== sentToken)
            return;
        if (outcome.ok) {
            device.lastDeliveredAt = now;
            delete device.lastError;
            delete device.lastErrorAt;
        }
        else {
            device.lastError = outcome.error.slice(0, 300);
            device.lastErrorAt = now;
        }
        this.persist();
    }
    /** Wait for pending writes (tests, shutdown). */
    flush() {
        return this.writeChain;
    }
    evictOverflow(keepId) {
        if (this.devices.size <= MAX_NATIVE_DEVICES)
            return;
        const oldestFirst = [...this.devices.values()]
            .filter((device) => device.id !== keepId)
            .sort((a, b) => a.updatedAt - b.updatedAt);
        for (const device of oldestFirst) {
            if (this.devices.size <= MAX_NATIVE_DEVICES)
                break;
            this.devices.delete(device.id);
        }
    }
    load() {
        if (!this.filePath)
            return;
        let parsed = null;
        try {
            parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
        }
        catch (err) {
            if (err.code !== 'ENOENT') {
                console.warn('[native-push] Could not read registered devices; starting empty:', err.message);
            }
            return;
        }
        const entries = Array.isArray(parsed?.devices) ? parsed.devices : [];
        for (const entry of entries) {
            if (isDevice(entry))
                this.devices.set(entry.id, { ...entry });
        }
    }
    persist() {
        const filePath = this.filePath;
        if (!filePath)
            return;
        const body = JSON.stringify({ version: STORE_VERSION, devices: this.list() }, null, 2);
        this.writeChain = this.writeChain
            .then(async () => {
            await fs.promises.mkdir(path.dirname(filePath), { recursive: true, mode: 0o700 });
            const tmp = `${filePath}.${process.pid}.tmp`;
            await fs.promises.writeFile(tmp, body, { mode: 0o600 });
            await fs.promises.rename(tmp, filePath);
        })
            .catch((err) => {
            console.warn('[native-push] Could not save registered devices:', err.message);
        });
    }
}
