// @ts-nocheck
// @ts-nocheck
// @ts-nocheck
// Boundary shim: pull-request link derivations. The host passes no PR links
// yet, so resolution is inert by construction, exactly as upstream behaves
// for a thread with no linked pull requests.

export type ThreadPullRequestBadge = {
  label: string;
  href: string;
  [key: string]: unknown;
};

export type PullRequestListLine = {
  href: string;
  label: string;
  [key: string]: unknown;
};

export function resolveThreadCurrentPullRequestLink(links) {
  if (!Array.isArray(links) || links.length === 0) return null;
  return links[links.length - 1] ?? null;
}

export function isThreadPullRequestDismissed() {
  return false;
}

export function openFirstPullRequestListLines() {
  return [];
}
