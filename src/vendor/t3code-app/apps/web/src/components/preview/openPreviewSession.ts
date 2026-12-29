// @ts-nocheck
import type { EnvironmentId } from "@/vendor/t3code-app/packages/contracts/src/baseSchemas";
import type { ScopedThreadRef } from "@/vendor/t3code-app/packages/contracts/src/environment";
import type {
  PreviewAppearancePreference,
  PreviewOpenInput,
  PreviewRuntime,
  PreviewSessionSnapshot,
  PreviewViewportSetting,
  PreviewZoomFactor,
} from "@/vendor/t3code-app/packages/contracts/src/preview";
import type { AtomCommandResult } from "@/vendor/t3code-app/packages/client-runtime/src/state/runtime";
import * as Cause from "effect/Cause";
import * as AsyncResult from "effect/reactivity/AsyncResult";

import { resolveBrowserDefaults } from "@/vendor/t3code-app/apps/web/src/browser/browserDefaults";
import { BrowserSettingsReadError, isBrowserSettingsReadError } from "@/vendor/t3code-app/apps/web/src/browser/openFileInPreview";
import { previewRuntimeFor } from "@/vendor/t3code-app/apps/web/src/browser/previewRuntime";
import { applyPreviewServerSnapshot, rememberPreviewUrl } from "@/vendor/t3code-app/apps/web/src/previewStateStore";

interface OpenPreviewSessionInput<E> {
  openPreview: (input: {
    readonly environmentId: EnvironmentId;
    readonly input: PreviewOpenInput;
  }) => Promise<AtomCommandResult<PreviewSessionSnapshot, E>>;
  threadRef: ScopedThreadRef;
  url?: string;
  viewport?: PreviewViewportSetting;
  profileId?: string;
  zoomFactor?: PreviewZoomFactor;
  colorScheme?: PreviewAppearancePreference;
  runtime?: PreviewRuntime;
}

export async function openPreviewSession<E>(
  input: OpenPreviewSessionInput<E>,
): Promise<AtomCommandResult<PreviewSessionSnapshot, E | BrowserSettingsReadError>> {
  // Wait for settings hydration so new tabs cannot retain uncorrected schema defaults.
  const defaults = await resolveBrowserDefaults().catch(
    (cause: unknown) => new BrowserSettingsReadError({ cause }),
  );
  if (isBrowserSettingsReadError(defaults)) {
    return AsyncResult.failure(Cause.fail(defaults));
  }
  const runtime = input.runtime ?? previewRuntimeFor(input.threadRef.environmentId);
  const result = await input.openPreview({
    environmentId: input.threadRef.environmentId,
    input: {
      threadId: input.threadRef.threadId,
      ...(input.url === undefined ? {} : { url: input.url }),
      viewport: input.viewport ?? defaults.viewport,
      profileId: input.profileId ?? defaults.profileId,
      ...(runtime === undefined || runtime === "desktop"
        ? {}
        : {
            runtime,
            zoomFactor: input.zoomFactor ?? defaults.zoomFactor,
            colorScheme: input.colorScheme ?? defaults.appearance,
          }),
    },
  });
  if (result._tag === "Failure") {
    return result;
  }
  const snapshot = result.value;
  applyPreviewServerSnapshot(input.threadRef, snapshot);
  if (input.url !== undefined) {
    rememberPreviewUrl(
      input.threadRef,
      snapshot.navStatus._tag === "Idle" ? input.url : snapshot.navStatus.url,
    );
  }
  return result;
}
