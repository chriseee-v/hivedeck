// @ts-nocheck
/**
 * Web push contract shared by the service worker and the app.
 *
 * Shared wire constants and types come from `server/lib/push/wire.ts`, while
 * sender validation stays in `server/lib/push/payload.ts`. This module adds the
 * client and worker specific constants and types. Pure types and constants with
 * no DOM or worker globals, so it compiles under both the app and the worker
 * tsconfig. Full description: docs/PWA.md ("Web push").
 */

// Inlined from server/lib/push/wire.ts (identical values): the host's
// TanStack import-protection denies client imports from **/server/**.
export const PUSH_PAYLOAD_VERSION = 1;
export const PUSH_KINDS = ['call', 'notice', 'call-cancel'] as const;
export type PushKind = (typeof PUSH_KINDS)[number];
export const CALL_ACTION_ANSWER = 'answer';
export const CALL_ACTION_DECLINE = 'decline';
export const CALL_ACTIONS = [CALL_ACTION_ANSWER, CALL_ACTION_DECLINE] as const;
export type CallAction = (typeof CALL_ACTIONS)[number];
export interface PushAction {
  action: string;
  title: string;
}
export interface PushMessage {
  kind: PushKind;
  title: string;
  body: string;
  tag: string;
  url: string;
  data?: Record<string, unknown>;
  actions?: PushAction[];
  v: number;
  sentAt?: number;
}

// (Constants/types above are exported directly; no re-export block.)

/**
 * Message the worker posts to an open Nerve window on `notificationclick`.
 * The app applies it in place instead of reloading.
 */
export const PUSH_ACTION_MESSAGE_TYPE = 'nerve:push-action';

export interface PushActionMessage {
  type: typeof PUSH_ACTION_MESSAGE_TYPE;
  /** `answer` / `decline` for calls, the custom action id, or `default` for a body click. */
  action: string;
  kind: PushKind;
  tag: string;
  /** Present for `kind: 'call'`. */
  callId?: string;
  /** The absolute URL the worker would have opened (carries `?call=&action=`). */
  url: string;
  data?: Record<string, unknown>;
}

/** Query parameters the worker adds to the opened URL for a call. */
export const CALL_QUERY_PARAM = 'call';
export const CALL_ACTION_QUERY_PARAM = 'action';
