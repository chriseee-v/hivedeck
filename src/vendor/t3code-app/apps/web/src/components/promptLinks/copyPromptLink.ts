// @ts-nocheck
import { thrownErrorMessage } from "@/vendor/t3code-app/packages/client-runtime/src/errors";
import { promptLinkSourceControl } from "@/vendor/t3code-app/packages/client-runtime/src/prompt-links";
import { sourceControlClients } from "@/vendor/t3code-app/packages/client-runtime/src/source-control-clients";
import type { EnvironmentProject } from "@/vendor/t3code-app/packages/client-runtime/src/state/shell";
import {
  isAttachmentOnlyBootstrapPrompt,
  replaceComposerContextReferences,
} from "@/vendor/t3code-app/packages/shared/src/composerContextReferences";
import { repositoryGroupingKeyOf } from "@/vendor/t3code-app/packages/contracts/src/environment";
import type { ModelSelection } from "@/vendor/t3code-app/packages/contracts/src/modelSelection";
import type { ServerProvider } from "@/vendor/t3code-app/packages/contracts/src/server";
import { trimMessageText } from "@/vendor/t3code-app/packages/shared/src/model";
import {
  buildNewThreadLink,
  PROMPT_LINK_MAX_PROMPT_LENGTH,
  type PromptLinkRepository,
  sanitizeLinkedPrompt,
} from "@/vendor/t3code-app/packages/shared/src/promptLinks";

import { type ComposerThreadTarget, useComposerDraftStore } from "@/vendor/t3code-app/apps/web/src/composerDraftStore";
import { writeTextToClipboard } from "@/vendor/t3code-app/apps/web/src/hooks/useCopyToClipboard";
import { configuredHostedAppUrl } from "@/vendor/t3code-app/apps/web/src/hostedPairing";
import { draftModelSelectionApplies } from "@/vendor/t3code-app/apps/web/src/lib/chatThreadActions";

import { stackedThreadToast, toastManager } from "../ui/toast";
import { getMessages, msg } from "gt-react";

/** A shareable link to a prompt on the hosted app, or null when the prompt cannot fit in one. */
export function promptLinkFor(
  prompt: string,
  context?: {
    readonly repository: PromptLinkRepository | null;
    readonly provider: string | null;
    readonly model: string | null;
  },
): string | null {
  const trimmed = isAttachmentOnlyBootstrapPrompt(prompt) ? "" : trimMessageText(prompt);
  if (trimmed.length > PROMPT_LINK_MAX_PROMPT_LENGTH) return null;
  if (sanitizeLinkedPrompt(trimmed).text.length === 0) return null;
  return buildNewThreadLink({ prompt: trimmed, ...context, origin: configuredHostedAppUrl() });
}

export function promptLinkRepositoryOf(
  project: Pick<EnvironmentProject, "repositoryIdentity"> | undefined,
): PromptLinkRepository | null {
  const identity = project?.repositoryIdentity;
  if (identity == null) return null;
  const key = sourceControlClients.canonicalRepositoryKey(repositoryGroupingKeyOf(identity));
  return promptLinkSourceControl.repository(`https://${key}`);
}

export function composerPromptLink(input: {
  readonly target: ComposerThreadTarget;
  readonly project: EnvironmentProject | undefined;
  readonly providers: ReadonlyArray<ServerProvider>;
  readonly threadModelSelection: ModelSelection | null;
  readonly threadStarted: boolean;
  readonly withContext: boolean;
}): string | null {
  const draft = useComposerDraftStore.getState().getComposerDraft(input.target);
  if (!draft) return null;
  // A link carries plain text, so context chips become their labels, as on a sent message.
  const prompt = replaceComposerContextReferences(draft.prompt, (reference) => reference.label);
  if (!input.withContext) return promptLinkFor(prompt);
  const selection =
    (draft.activeProvider && draftModelSelectionApplies(draft, input.threadStarted)
      ? draft.modelSelectionByProvider[draft.activeProvider]
      : undefined) ?? input.threadModelSelection;
  const provider = selection
    ? (input.providers.find((candidate) => candidate.instanceId === selection.instanceId)?.driver ??
      null)
    : null;
  return promptLinkFor(prompt, {
    repository: promptLinkRepositoryOf(input.project),
    provider,
    model: provider === null ? null : (selection?.model ?? null),
  });
}

export async function copyPromptLink(link: string): Promise<void> {
  const m = await getMessages();
  try {
    await writeTextToClipboard(link);
  } catch (error) {
    toastManager.add(
      stackedThreadToast({
        type: "error",
        title: m(msg("Could not copy the prompt link")),
        description: thrownErrorMessage(error, m) ?? m(msg("An error occurred.")),
      }),
    );
  }
}
