// @ts-nocheck
import type { AtomCommandResult } from "@/vendor/t3code-app/packages/client-runtime/src/state/runtime";
import type { EnvironmentId } from "@/vendor/t3code-app/packages/contracts/src/baseSchemas";
import type { ScopedThreadRef } from "@/vendor/t3code-app/packages/contracts/src/environment";
import type { PreviewCloseInput, PreviewSessionSnapshot } from "@/vendor/t3code-app/packages/contracts/src/preview";

import { rendersServerTabNatively } from "@/vendor/t3code-app/apps/web/src/browser/previewRuntime";
import { useClosedViewStore } from "@/vendor/t3code-app/apps/web/src/closedViewStore";
import {
  beginPreviewSessionClose,
  cancelPreviewSessionClose,
  markPreviewSessionClosing,
} from "@/vendor/t3code-app/apps/web/src/previewStateStore";
import { appAtomRegistry } from "@/vendor/t3code-app/apps/web/src/rpc/atomRegistry";
import { primaryEnvironmentIdAtom } from "@/vendor/t3code-app/apps/web/src/state/primaryEnvironment";

interface ClosePreviewSessionInput<E> {
  readonly closePreview: (input: {
    readonly environmentId: EnvironmentId;
    readonly input: PreviewCloseInput;
  }) => Promise<AtomCommandResult<void, E>>;
  readonly snapshot: PreviewSessionSnapshot | null;
  readonly tabId: string;
  readonly threadRef: ScopedThreadRef;
}

export async function closePreviewSession<E>(
  input: ClosePreviewSessionInput<E>,
): Promise<AtomCommandResult<void, E>> {
  // Unmounting a webview destroys its page, so a tab this window renders stays mounted until the
  // server has unloaded it.
  const keepMounted = rendersServerTabNatively(
    input.threadRef.environmentId,
    appAtomRegistry.get(primaryEnvironmentIdAtom),
    input.snapshot,
  );
  let fallbackTabId: string | undefined;
  if (keepMounted) markPreviewSessionClosing(input.threadRef, input.tabId);
  else fallbackTabId = beginPreviewSessionClose(input.threadRef, input.tabId);
  const result = await input.closePreview({
    environmentId: input.threadRef.environmentId,
    input: { threadId: input.threadRef.threadId, tabId: input.tabId },
  });
  if (result._tag === "Failure") {
    cancelPreviewSessionClose(input.threadRef, input.snapshot, input.tabId, fallbackTabId);
    return result;
  }
  if (keepMounted) beginPreviewSessionClose(input.threadRef, input.tabId);
  if (input.snapshot) {
    useClosedViewStore.getState().remember({
      kind: "browser",
      threadRef: input.threadRef,
      snapshot: input.snapshot,
    });
  }
  return result;
}
