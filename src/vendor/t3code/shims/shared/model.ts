// @ts-nocheck
// Boundary shim: pure model-slug formatting vendored verbatim from upstream
// @t3tools/shared/model (formatModelSlugName, codexModelFamily and the
// normalize helpers). The schema-decoding half of that module is not needed
// by the vendored row components.

import { MODEL_SLUG_ALIASES_BY_PROVIDER } from "@/vendor/t3code/shims/contracts/model";

export function codexModelFamily(slug: string): string {
  return slug.startsWith("openai.gpt-") ? slug.slice("openai.".length) : slug;
}

export function formatModelSlugName(slug: string): string {
  if (typeof slug !== "string" || !slug) return "";
  const separator = slug.lastIndexOf("/") + 1;
  const prefix = slug.slice(0, separator);
  const name = slug.slice(separator);
  if (/^gpt-\d/i.test(name)) {
    return (
      prefix + name.replace(/^gpt/i, "GPT").replace(/-([a-z])/g, (_, c) => "-" + c.toUpperCase())
    );
  }
  if (!/^(claude-(opus|sonnet|haiku|fable)|gemini|grok|composer)-\d/i.test(name)) return slug;
  return (
    prefix +
    name
      .replace(/^(claude-[a-z]+-\d+)-(\d{1,2})(?=-|\[|$)/i, "$1.$2")
      .split("-")
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(" ")
  );
}

export function normalizeCustomModelSlug(model: string | null | undefined): string | null {
  if (typeof model !== "string") {
    return null;
  }
  return model.trim() || null;
}

export function normalizeModelSlug(
  model: string | null | undefined,
  provider: string = "opencode",
): string | null {
  const trimmed = normalizeCustomModelSlug(model);
  if (!trimmed) {
    return null;
  }
  const aliases = MODEL_SLUG_ALIASES_BY_PROVIDER[provider] ?? {};
  const aliased = Object.prototype.hasOwnProperty.call(aliases, trimmed)
    ? aliases[trimmed]
    : undefined;
  return typeof aliased === "string" ? aliased : trimmed;
}
