// @ts-nocheck
import type { EnvironmentId } from "@/vendor/t3code-app/packages/contracts/src/baseSchemas";
import type { OrchestrationV2ThreadTranscript } from "@/vendor/t3code-app/packages/contracts/src/orchestrationV2";
import { splitsSurrogatePair } from "@/vendor/t3code-app/packages/shared/src/assistantCitations";
import { toKindScopedComposerContextId } from "@/vendor/t3code-app/packages/shared/src/composerContextReferences";
import { threadTranscriptHeader } from "@/vendor/t3code-app/packages/shared/src/threadTranscript";
import * as DateTime from "effect/DateTime";

export function threadContextAttachment(
  environmentId: EnvironmentId,
  transcript: OrchestrationV2ThreadTranscript,
): File {
  const updatedAt = DateTime.formatIso(transcript.updatedAt);
  const name = toKindScopedComposerContextId(
    "thread",
    `${environmentId}:${transcript.threadId}:${updatedAt}`,
  );
  const sanitized = transcript.title.replace(/[^\p{L}\p{M}\p{N}._ -]/gu, "_");
  const title = sanitized.slice(0, splitsSurrogatePair(sanitized, 64) ? 63 : 64) || "Thread";
  return new File(
    [
      threadTranscriptHeader(environmentId, transcript),
      ...transcript.items.map((row) => `${JSON.stringify(row)}\n`),
    ],
    `${title}-${name.slice(-16)}.jsonl`,
    { type: "application/x-ndjson" },
  );
}
