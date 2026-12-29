// @ts-nocheck
import { parseAssistantCitationHref } from "@/vendor/t3code-app/packages/shared/src/assistantCitations";
import { parseComposerContextHref } from "@/vendor/t3code-app/packages/shared/src/composerContextReferences";
import {
  isWindowsDrivePathHref,
  parseMarkdownSandboxFileLink,
} from "@/vendor/t3code-app/packages/shared/src/markdownLinks";
import { parseThreadLinkHref } from "@/vendor/t3code-app/packages/shared/src/threadLinks";

import { isLocalEditorFileHref, rewriteMarkdownFileUriHref } from "../../markdown-links";

// react-markdown's defaultUrlTransform: relative URLs, and absolute ones with a safe protocol.
const SAFE_PROTOCOL = /^(?:https?|ircs?|mailto|xmpp)$/i;
function safeUrl(value: string): string {
  const colon = value.indexOf(":");
  const before = (character: string) => {
    const at = value.indexOf(character);
    return at !== -1 && colon > at;
  };
  return colon === -1 ||
    before("/") ||
    before("?") ||
    before("#") ||
    SAFE_PROTOCOL.test(value.slice(0, colon))
    ? value
    : "";
}

/** The URL ChatMarkdown may load or open for `href`, empty for an unsafe protocol. */
export function markdownUrlTransform(href: string) {
  if (parseAssistantCitationHref(href)) return href;
  if (parseComposerContextHref(href)) return href;
  if (parseThreadLinkHref(href)) return href;
  if (isWindowsDrivePathHref(href)) return href;
  if (isLocalEditorFileHref(href)) return href;
  if (parseMarkdownSandboxFileLink(href)) return href;
  return rewriteMarkdownFileUriHref(href) ?? safeUrl(href);
}
