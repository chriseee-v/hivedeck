// @ts-nocheck
import type { ScopedThreadRef } from "@/vendor/t3code-app/packages/contracts/src/environment";

import { browserMiniPlayerSource, usePreviewMiniPlayerStore } from "@/vendor/t3code-app/apps/web/src/previewMiniPlayerStore";
import { whenPreviewTabKnown } from "@/vendor/t3code-app/apps/web/src/previewStateStore";
import { startPanelOpen, useRightPanelStore } from "@/vendor/t3code-app/apps/web/src/rightPanelStore";

export function showPreviewPopup(
  threadRef: ScopedThreadRef,
  popupTabId: string,
  from: "panel" | "floating",
): void {
  const openPanel = startPanelOpen();
  whenPreviewTabKnown(threadRef, popupTabId, () => {
    if (from === "floating") {
      usePreviewMiniPlayerStore.getState().open(threadRef, browserMiniPlayerSource(popupTabId));
    } else {
      openPanel(() => useRightPanelStore.getState().openBrowser(threadRef, popupTabId));
    }
  });
}
