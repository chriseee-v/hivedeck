// @ts-nocheck
// @ts-nocheck
// @ts-nocheck
// Boundary shim: issue glyph/presentation for vendored T3 components.

import { CircleDotIcon } from "lucide-react";

export const IssueGlyph = CircleDotIcon;

export function issueStatePresentation(state: { name?: string } | null | undefined) {
  return {
    Icon: CircleDotIcon,
    toneClassName: "text-muted-foreground",
    label: state?.name ?? "",
  };
}
