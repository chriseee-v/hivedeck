/**
 * Shared Web Push wire constants and message shapes.
 *
 * Pure TypeScript with no Node or DOM globals so it compiles under the server,
 * app and service-worker tsconfigs. Sender-side validation stays in
 * `server/lib/push/payload.ts`; the worker parses messages in `src/sw/push.ts`.
 * See docs/PWA.md ("Web push") for the full contract.
 * @module
 */
export const PUSH_PAYLOAD_VERSION = 1;
export const PUSH_KINDS = ['call', 'notice', 'call-cancel'];
export const CALL_ACTION_ANSWER = 'answer';
export const CALL_ACTION_DECLINE = 'decline';
/** Action ids the worker understands for `kind: 'call'`. */
export const CALL_ACTIONS = [CALL_ACTION_ANSWER, CALL_ACTION_DECLINE];
