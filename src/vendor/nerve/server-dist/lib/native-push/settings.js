/**
 * Native push settings: which provider is on and the Firebase credentials it
 * needs. Read from `config.nativePush` (env) and the files it points at.
 *
 * - The service-account JSON is a secret: only `fcm.ts` uses it, to sign the
 *   OAuth assertion. Nothing from it is ever sent to a client.
 * - The client settings (project id, app id, API key, sender id) are public
 *   identifiers. The Android app fetches them from `GET /api/native/config` and
 *   starts Firebase in code, so the APK needs no `google-services.json`.
 * @module
 */
import { createPrivateKey } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
export class NativePushConfigError extends Error {
    constructor(message) {
        super(message);
        this.name = 'NativePushConfigError';
    }
}
const GOOGLE_TOKEN_URI = 'https://oauth2.googleapis.com/token';
const GOOGLE_TOKEN_ORIGIN = 'https://oauth2.googleapis.com';
/**
 * The service account's private key, signed with RS256 to get access tokens.
 * Parse it now so a truncated or mangled PEM reads as misconfigured at
 * startup instead of failing every send.
 */
function checkPrivateKey(privateKey) {
    let keyType;
    try {
        keyType = createPrivateKey(privateKey).asymmetricKeyType;
    }
    catch {
        throw new NativePushConfigError('The service-account private_key is not a valid PEM private key');
    }
    if (keyType !== 'rsa') {
        throw new NativePushConfigError(`The service-account private_key must be an RSA key (got ${keyType ?? 'unknown'})`);
    }
}
/**
 * The OAuth endpoint the signed assertion is posted to. It receives a bearer
 * credential, so only Google's token endpoint is accepted.
 */
function checkTokenUri(tokenUri) {
    let url;
    try {
        url = new URL(tokenUri);
    }
    catch {
        throw new NativePushConfigError('The service-account token_uri is not a URL');
    }
    if (url.protocol !== 'https:')
        throw new NativePushConfigError('The service-account token_uri must be https');
    if (url.origin !== GOOGLE_TOKEN_ORIGIN || url.username || url.password) {
        throw new NativePushConfigError(`The service-account token_uri must be on ${GOOGLE_TOKEN_ORIGIN}/`);
    }
}
function str(value) {
    return typeof value === 'string' ? value.trim() : '';
}
/** Validate a Firebase service-account key file's contents. */
export function parseServiceAccount(json) {
    const data = (json && typeof json === 'object' ? json : {});
    if (str(data.type) && str(data.type) !== 'service_account') {
        throw new NativePushConfigError('NERVE_FCM_SERVICE_ACCOUNT is not a service-account key (type is not "service_account")');
    }
    const projectId = str(data.project_id);
    const clientEmail = str(data.client_email);
    // Keys pasted through some editors arrive with literal "\n" sequences.
    const privateKey = (typeof data.private_key === 'string' ? data.private_key : '').replace(/\\n/g, '\n');
    const tokenUri = str(data.token_uri) || GOOGLE_TOKEN_URI;
    if (!projectId)
        throw new NativePushConfigError('The service-account key has no project_id');
    if (!clientEmail)
        throw new NativePushConfigError('The service-account key has no client_email');
    if (!privateKey.includes('PRIVATE KEY'))
        throw new NativePushConfigError('The service-account key has no private_key');
    checkPrivateKey(privateKey);
    checkTokenUri(tokenUri);
    return { projectId, clientEmail, privateKey, tokenUri };
}
/**
 * Read the client settings for `packageName` from a `google-services.json`
 * (Firebase console → Project settings → Your apps → Android).
 */
export function parseGoogleServices(json, packageName) {
    const data = (json && typeof json === 'object' ? json : {});
    const info = (data.project_info ?? {});
    const clients = Array.isArray(data.client) ? data.client : [];
    const client = clients.find((entry) => {
        const clientInfo = (entry.client_info ?? {});
        const android = (clientInfo.android_client_info ?? {});
        return str(android.package_name) === packageName;
    });
    if (!client) {
        throw new NativePushConfigError(`google-services.json has no Android app with package name ${packageName}`);
    }
    const clientInfo = (client.client_info ?? {});
    const apiKeys = Array.isArray(client.api_key) ? client.api_key : [];
    const result = {
        projectId: str(info.project_id),
        applicationId: str(clientInfo.mobilesdk_app_id),
        apiKey: str(apiKeys[0]?.current_key),
        senderId: str(info.project_number),
    };
    validateClientConfig(result);
    return result;
}
export function validateClientConfig(client) {
    if (!client.projectId)
        throw new NativePushConfigError('Firebase client settings have no project id');
    if (!/^1:\d+:android:[0-9a-f]+$/i.test(client.applicationId)) {
        throw new NativePushConfigError('Firebase app id must look like 1:<number>:android:<hex>');
    }
    if (!client.apiKey)
        throw new NativePushConfigError('Firebase client settings have no API key');
    if (!/^\d+$/.test(client.senderId))
        throw new NativePushConfigError('Firebase sender id must be the numeric project number');
}
const defaultReadFile = (filePath) => fs.readFileSync(filePath, 'utf8');
/** `.env` values aren't shell-expanded, so expand a leading `~/` here. */
export function expandHome(filePath) {
    return filePath === '~' || filePath.startsWith('~/') ? path.join(os.homedir(), filePath.slice(1)) : filePath;
}
function readJsonFile(filePath, label, readFile) {
    let raw;
    try {
        raw = readFile(expandHome(filePath));
    }
    catch (err) {
        throw new NativePushConfigError(`Could not read ${label} (${filePath}): ${err.code ?? err.message}`);
    }
    try {
        return JSON.parse(raw);
    }
    catch {
        throw new NativePushConfigError(`${label} (${filePath}) is not valid JSON`);
    }
}
/** Resolve the native push status from env settings. Never throws. */
export function resolveNativePushStatus(env, readFile = defaultReadFile) {
    const provider = env.provider.trim().toLowerCase();
    if (!provider || provider === 'off' || provider === 'false' || provider === 'none') {
        return { enabled: false, reason: 'Native push is off. Set NERVE_NATIVE_PUSH=fcm to turn it on.' };
    }
    if (provider !== 'fcm') {
        return { enabled: false, reason: `Unknown NERVE_NATIVE_PUSH provider "${env.provider}". Supported: fcm.` };
    }
    try {
        if (!env.fcmServiceAccountFile) {
            throw new NativePushConfigError('NERVE_FCM_SERVICE_ACCOUNT is not set');
        }
        const serviceAccount = parseServiceAccount(readJsonFile(env.fcmServiceAccountFile, 'NERVE_FCM_SERVICE_ACCOUNT', readFile));
        let client;
        if (env.fcmClientConfigFile) {
            client = parseGoogleServices(readJsonFile(env.fcmClientConfigFile, 'NERVE_FCM_CLIENT_CONFIG', readFile), env.androidPackage);
        }
        else if (env.fcmAppId || env.fcmApiKey || env.fcmSenderId) {
            client = {
                projectId: serviceAccount.projectId,
                applicationId: env.fcmAppId.trim(),
                apiKey: env.fcmApiKey.trim(),
                senderId: env.fcmSenderId.trim(),
            };
            validateClientConfig(client);
        }
        else {
            throw new NativePushConfigError('Set NERVE_FCM_CLIENT_CONFIG to the app\'s google-services.json, or NERVE_FCM_APP_ID, NERVE_FCM_API_KEY and NERVE_FCM_SENDER_ID');
        }
        if (client.projectId !== serviceAccount.projectId) {
            throw new NativePushConfigError(`The service account belongs to project ${serviceAccount.projectId}, but the app settings are for ${client.projectId}`);
        }
        return { enabled: true, provider: 'fcm', fcm: { client, serviceAccount } };
    }
    catch (err) {
        return { enabled: false, reason: `Native push is misconfigured: ${err.message}` };
    }
}
