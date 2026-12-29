// @ts-nocheck
import type { ThreadSyncPhase } from "@/vendor/t3code-app/packages/client-runtime/src/state/threads";
import { mSource, msg } from "gt-react";

import type { MessageResolver } from "./i18n/messages";

export function threadSyncLabel(
  phase: ThreadSyncPhase,
  resolve: MessageResolver = mSource,
): string {
  switch (phase) {
    case "loading":
      return resolve(msg("Loading messages..."));
    case "syncing":
      return resolve(msg("Syncing messages..."));
    case "failed":
      return resolve(msg("Could not sync messages"));
  }
}
