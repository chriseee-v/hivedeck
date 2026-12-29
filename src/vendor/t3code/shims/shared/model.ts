// @ts-nocheck
// Boundary shim: upstream @/vendor/t3code/shims/shared/model also defines Effect Schema
// model slugs decoded against contracts/model. The vendored row only needs
// the display formatter, reimplemented here with the same presentation
// (provider aliases then title-cased slug segments).

import { MODEL_SLUG_ALIASES_BY_PROVIDER } from "@/vendor/t3code/shims/contracts/model";

export function formatModelSlugName(providerId: string, slug: string): string {
  const aliases = MODEL_SLUG_ALIASES_BY_PROVIDER[providerId] ?? {};
  const aliased = aliases[slug] ?? slug;
  return aliased
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}
