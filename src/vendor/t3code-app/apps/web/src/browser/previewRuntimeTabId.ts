// @ts-nocheck
import type { ScopedThreadRef } from "@/vendor/t3code-app/packages/contracts/src/environment";

/** Desktop ids must distinguish environments and server restarts; server tab ids are process-local. */
export function previewRuntimeTabId(
  threadRef: ScopedThreadRef,
  serverEpoch: string | null,
  tabId: string,
): string {
  return JSON.stringify([threadRef.environmentId, threadRef.threadId, serverEpoch, tabId]);
}
