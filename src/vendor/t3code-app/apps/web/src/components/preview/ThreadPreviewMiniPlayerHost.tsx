// @ts-nocheck
import type { ScopedThreadRef } from "@/vendor/t3code-app/packages/contracts/src/environment";
import { lazy, Suspense } from "react";

import { preloadChunk, trackRequiredChunkLoad } from "@/vendor/t3code-app/apps/web/src/lib/chunkReloadGuard";
import type { PreviewMiniPlayerState } from "@/vendor/t3code-app/apps/web/src/previewMiniPlayerStore";

const loadThreadPreviewMiniPlayer = () =>
  import("./ThreadPreviewMiniPlayer").then((module) => ({
    default: module.ThreadPreviewMiniPlayer,
  }));

const LazyThreadPreviewMiniPlayer = lazy(() => trackRequiredChunkLoad(loadThreadPreviewMiniPlayer));

export function preloadThreadPreviewMiniPlayer(): void {
  preloadChunk(loadThreadPreviewMiniPlayer);
}

interface Props {
  readonly threadRef: ScopedThreadRef;
  readonly miniPlayer: PreviewMiniPlayerState;
}

export function ThreadPreviewMiniPlayerHost({ threadRef, miniPlayer }: Props) {
  return (
    <Suspense fallback={null}>
      <LazyThreadPreviewMiniPlayer threadRef={threadRef} miniPlayer={miniPlayer} />
    </Suspense>
  );
}
