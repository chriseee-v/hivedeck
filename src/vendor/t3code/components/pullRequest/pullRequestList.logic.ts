// @ts-nocheck
// @ts-nocheck
// @ts-nocheck
// Boundary shim: PR list derivations are inert (no linked PRs in host).

export function resolvePullRequestListLines(): [] {
  return [];
}

export function pullRequestLabelColor(color: string | null): string | null {
  const hex = color?.trim().replace(/^#/, "") ?? "";
  return /^[0-9a-fA-F]{6}$/.test(hex) ? `#${hex}` : null;
}
