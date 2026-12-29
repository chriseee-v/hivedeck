// @ts-nocheck
// @ts-nocheck
// @ts-nocheck
// Boundary shim: thread pull-request list derivations. Identity behavior
// matches upstream for threads without linked pull requests.

export function threadSearchPullRequests(links) {
  return Array.isArray(links) ? links : [];
}

export function visibleThreadPullRequests(links) {
  return Array.isArray(links) ? links : [];
}
