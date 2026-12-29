// @ts-nocheck
// @ts-nocheck
import {
  normalizeMarkdownLinkDestination,
  splitMarkdownLinkSearchAndHash,
} from "@/vendor/t3code-app/packages/shared/src/markdownLinks";

export {
  classifyMarkdownImageSource,
  type MarkdownImageSource,
} from "@/vendor/t3code-app/packages/shared/src/markdownLinks";

export function markdownImageSourceFragment(source: string): string {
  return splitMarkdownLinkSearchAndHash(normalizeMarkdownLinkDestination(source)).hash;
}
