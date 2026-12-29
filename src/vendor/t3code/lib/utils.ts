// @ts-nocheck
// @ts-nocheck
// @ts-nocheck
// Vendored cn() from upstream apps/web/src/lib/utils.ts (lines 11-28 logic),
// severed from that module's composerDraftStore hub import. Platform helpers
// keep the upstream implementations inline below.

import { type CxOptions, cx } from "class-variance-authority";
import { extendTailwindMerge } from "tailwind-merge";

const twMerge = extendTailwindMerge({
  extend: {
    theme: { text: ["2xs", "3xs", "4xs", "5xs"] },
    classGroups: { "bg-image": [{ bg: ["composer-seam-below", "composer-seam-above"] }] },
  },
});

export function cn(...inputs: CxOptions) {
  return twMerge(cx(inputs));
}

export function isMacPlatform(platform: string): boolean {
  return /mac/i.test(platform);
}

export function isWindowsPlatform(platform: string): boolean {
  return /^win(dows)?/i.test(platform);
}

export function normalizeSearchText(text: string): string {
  return (text ?? "").trim().toLocaleLowerCase();
}
