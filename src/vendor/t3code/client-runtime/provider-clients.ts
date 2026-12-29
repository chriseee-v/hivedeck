// @ts-nocheck
// @ts-nocheck
// @ts-nocheck
// Boundary shim: model short-name resolution for vendored T3 components.

export function resolveModelShortName(model) {
  if (!model || typeof model !== "object") return undefined;
  return typeof model.shortName === "string" ? model.shortName : undefined;
}
