// @ts-nocheck
import type { ScopedThreadRef } from "@/vendor/t3code-app/packages/contracts/src/environment";
import type { DiscoveredLocalServer } from "@/vendor/t3code-app/packages/contracts/src/preview";
import {
  mapAtomCommandResult,
  type AtomCommandResult,
} from "@/vendor/t3code-app/packages/client-runtime/src/state/runtime";

import { resolveDiscoveredServerUrl } from "@/vendor/t3code-app/apps/web/src/browser/browserTargetResolver";
import type { BrowserSettingsReadError, OpenPreviewMutation } from "@/vendor/t3code-app/apps/web/src/browser/openFileInPreview";
import { recordVisitForThread } from "@/vendor/t3code-app/apps/web/src/browserHistoryStore";
import { startPanelOpen, useRightPanelStore } from "@/vendor/t3code-app/apps/web/src/rightPanelStore";
import { openPreviewSession } from "./openPreviewSession";
import { previewRuntimeFor } from "@/vendor/t3code-app/apps/web/src/browser/previewRuntime";

export async function openDiscoveredPort<E>(input: {
  readonly threadRef: ScopedThreadRef;
  readonly port: DiscoveredLocalServer;
  readonly openPreview: OpenPreviewMutation<E>;
}): Promise<AtomCommandResult<void, E | BrowserSettingsReadError>> {
  const openPanel = startPanelOpen();
  const resolvedUrl =
    previewRuntimeFor(input.threadRef.environmentId) === "server"
      ? input.port.url
      : resolveDiscoveredServerUrl(input.threadRef.environmentId, input.port.url);
  const result = await openPreviewSession({
    openPreview: input.openPreview,
    threadRef: input.threadRef,
    url: resolvedUrl,
  });
  return mapAtomCommandResult(result, (snapshot) => {
    recordVisitForThread(input.threadRef, input.port.url);
    openPanel(() => useRightPanelStore.getState().openBrowser(input.threadRef, snapshot.tabId));
  });
}
