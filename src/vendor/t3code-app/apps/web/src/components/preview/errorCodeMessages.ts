// @ts-nocheck
import { mSource, msg } from "gt-react";

import type { MessageResolver } from "@/vendor/t3code-app/apps/web/src/i18n/messages";
import { PREVIEW_ERROR_CODE_MESSAGES } from "./previewConstants";

/** Components pass `useMessages()` so the message follows a language switch. */
export function describePreviewError(
  description: string,
  resolve: MessageResolver = mSource,
): string {
  const friendly = PREVIEW_ERROR_CODE_MESSAGES[description];
  if (friendly) return resolve(friendly);
  if (description.length > 0) return description;
  return resolve(msg("Network error"));
}
