// @ts-nocheck
// @ts-nocheck
// @ts-nocheck
// Boundary shim: palette search helpers for vendored T3 components.
// Search folding is the upstream pure behavior; lookups are inert because
// the host passes empty PR lists.

export function foldSearchQuery(query: string): string {
  return (query ?? "").trim().toLocaleLowerCase();
}

export function findNamedThreadPullRequest() {
  return undefined;
}

export function referencesNameLink(url: string, ref: string): boolean {
  return typeof url === "string" && url.includes(ref);
}
