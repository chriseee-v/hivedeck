/**
 * Push payload contract and normalisation.
 *
 * This is the sender side of the wire format between server code that rings
 * the operator and the service worker (`src/sw/push.ts`) that renders it. The
 * shared wire constants and types live in `server/lib/push/wire.ts`; worker
 * code re-exports them through `src/push/contract.ts`.
 * See docs/PWA.md ("Web push") for the full contract.
 * @module
 */
import crypto from 'node:crypto';
import { CALL_ACTION_ANSWER, CALL_ACTION_DECLINE, CALL_ACTIONS, PUSH_KINDS, PUSH_PAYLOAD_VERSION, } from './wire.js';
export { CALL_ACTION_ANSWER, CALL_ACTION_DECLINE, CALL_ACTIONS, PUSH_KINDS, PUSH_PAYLOAD_VERSION, };
/** Raised for payloads that cannot be delivered; carries a 400-class meaning. */
export class PushPayloadError extends Error {
    constructor(message) {
        super(message);
        this.name = 'PushPayloadError';
    }
}
/** Per-kind delivery defaults. `call` rings: high urgency, short TTL. */
export const PUSH_KIND_DEFAULTS = {
    call: { ttl: 45, urgency: 'high' },
    // A cancel is only useful while the ring could still be pending or shown.
    'call-cancel': { ttl: 60, urgency: 'high' },
    notice: { ttl: 60 * 60, urgency: 'normal' },
};
export const MAX_TTL_SECONDS = 28 * 24 * 60 * 60;
export const MAX_TITLE_LENGTH = 100;
export const MAX_BODY_LENGTH = 300;
export const MAX_TAG_LENGTH = 100;
export const MAX_URL_LENGTH = 500;
export const MAX_ACTIONS = 2;
export const MAX_CALL_ID_LENGTH = 100;
/** Push services cap the encrypted payload near 4 KB; leave headroom. */
export const MAX_PAYLOAD_BYTES = 3500;
const URGENCIES = new Set(['very-low', 'low', 'normal', 'high']);
const ACTION_ID = /^[a-z0-9][a-z0-9_-]{0,31}$/;
const TOPIC_ALPHABET = /^[A-Za-z0-9_-]+$/;
const MAX_TOPIC_LENGTH = 32;
function truncate(value, max) {
    if (value.length <= max)
        return value;
    return `${value.slice(0, max - 1).trimEnd()}…`;
}
function requireString(value, field) {
    if (typeof value !== 'string')
        throw new PushPayloadError(`${field} must be a string`);
    return value;
}
function normalizeUrl(value) {
    if (value === undefined)
        return '/';
    const url = requireString(value, 'url');
    // Same-origin paths only: the worker resolves this against its own origin.
    if (!url.startsWith('/') || url.startsWith('//') || url.includes('\\') || /[\r\n]/.test(url)) {
        throw new PushPayloadError('url must be a same-origin path starting with a single "/"');
    }
    if (url.length > MAX_URL_LENGTH)
        throw new PushPayloadError('url is too long');
    return url;
}
function normalizeActions(kind, value) {
    if (kind === 'call') {
        // The call contract is fixed so the app and worker can rely on it.
        return [
            { action: CALL_ACTION_ANSWER, title: 'Answer' },
            { action: CALL_ACTION_DECLINE, title: 'Decline' },
        ];
    }
    if (kind === 'call-cancel' || value === undefined)
        return undefined;
    if (!Array.isArray(value))
        throw new PushPayloadError('actions must be an array');
    if (value.length > MAX_ACTIONS) {
        throw new PushPayloadError(`actions allows at most ${MAX_ACTIONS} buttons`);
    }
    const actions = value.map((entry, index) => {
        const record = entry;
        if (!record || typeof record.action !== 'string' || typeof record.title !== 'string') {
            throw new PushPayloadError(`actions[${index}] needs string action and title`);
        }
        if (!ACTION_ID.test(record.action)) {
            throw new PushPayloadError(`actions[${index}].action must match ${ACTION_ID}`);
        }
        return { action: record.action, title: truncate(record.title.trim() || record.action, 40) };
    });
    return actions.length > 0 ? actions : undefined;
}
function normalizeData(kind, value, expiresAt) {
    if (value !== undefined && (typeof value !== 'object' || value === null || Array.isArray(value))) {
        throw new PushPayloadError('data must be an object');
    }
    const data = value === undefined ? undefined : { ...value };
    if (kind !== 'call')
        return data;
    const callId = data?.callId;
    if (typeof callId !== 'string' || callId.length === 0 || callId.length > MAX_CALL_ID_LENGTH) {
        throw new PushPayloadError('call payloads need data.callId (a non-empty string)');
    }
    // The deadline on the server's clock. Neither the worker nor the app compares it with the device clock; the server refuses a stale Answer.
    return { ...data, expiresAt: typeof data?.expiresAt === 'number' ? data.expiresAt : expiresAt };
}
/**
 * A Web Push `Topic` must be at most 32 characters of the URL-safe base64
 * alphabet. Tags are free-form, so anything outside that is hashed.
 */
export function topicFromTag(tag) {
    if (tag.length <= MAX_TOPIC_LENGTH && TOPIC_ALPHABET.test(tag))
        return tag;
    return crypto.createHash('sha256').update(tag).digest('base64url').slice(0, MAX_TOPIC_LENGTH);
}
function normalizeTopic(value) {
    if (value.length === 0 || value.length > MAX_TOPIC_LENGTH || !TOPIC_ALPHABET.test(value)) {
        throw new PushPayloadError('topic must be 1-32 URL-safe base64 characters');
    }
    return value;
}
/**
 * Validate a payload and resolve delivery options.
 *
 * Defaults per kind (override with `options`):
 * - `call`:        urgency `high`, TTL 45 s, Answer / Decline actions.
 * - `call-cancel`: urgency `high`, TTL 60 s.
 * - `notice`:      urgency `normal`, TTL 1 h.
 *
 * `call` and `call-cancel` use a Topic derived from the tag, so a cancel
 * replaces a still-queued ring at the push service instead of racing it.
 */
export function buildPushMessage(payload, options = {}, now = Date.now()) {
    const kind = payload.kind;
    if (!PUSH_KINDS.includes(kind)) {
        throw new PushPayloadError(`kind must be one of ${PUSH_KINDS.join(', ')}`);
    }
    const title = truncate(requireString(payload.title, 'title').trim(), MAX_TITLE_LENGTH);
    if (!title)
        throw new PushPayloadError('title must not be empty');
    const body = truncate(requireString(payload.body ?? '', 'body').trim(), MAX_BODY_LENGTH);
    const tag = requireString(payload.tag, 'tag').trim();
    if (!tag)
        throw new PushPayloadError('tag must not be empty');
    if (tag.length > MAX_TAG_LENGTH)
        throw new PushPayloadError(`tag is longer than ${MAX_TAG_LENGTH} characters`);
    const defaults = PUSH_KIND_DEFAULTS[kind];
    const ttl = options.ttl ?? defaults.ttl;
    if (!Number.isInteger(ttl) || ttl < 0 || ttl > MAX_TTL_SECONDS) {
        throw new PushPayloadError(`ttl must be an integer between 0 and ${MAX_TTL_SECONDS} seconds`);
    }
    const urgency = options.urgency ?? defaults.urgency;
    if (!URGENCIES.has(urgency))
        throw new PushPayloadError('urgency must be very-low, low, normal or high');
    const topic = options.topic !== undefined
        ? normalizeTopic(options.topic)
        : kind === 'notice'
            ? undefined
            : topicFromTag(tag);
    const message = {
        v: PUSH_PAYLOAD_VERSION,
        kind,
        title,
        body,
        tag,
        url: normalizeUrl(payload.url),
        sentAt: now,
    };
    const data = normalizeData(kind, payload.data, now + ttl * 1000);
    if (data)
        message.data = data;
    const actions = normalizeActions(kind, payload.actions);
    if (actions)
        message.actions = actions;
    let serialized;
    try {
        serialized = JSON.stringify(message);
    }
    catch {
        throw new PushPayloadError('payload is not JSON-serialisable');
    }
    if (Buffer.byteLength(serialized, 'utf8') > MAX_PAYLOAD_BYTES) {
        throw new PushPayloadError(`payload exceeds ${MAX_PAYLOAD_BYTES} bytes`);
    }
    return { body: serialized, ttl, urgency, topic, message };
}
