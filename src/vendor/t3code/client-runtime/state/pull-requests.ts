// @ts-nocheck
// @ts-nocheck
// @ts-nocheck
// Boundary shim: PR detail to VCS status mapping for vendored T3 components.

export function pullRequestDetailToVcsStatus(summary) {
  if (!summary) return null;
  return {
    number: summary.number,
    url: summary.url,
    title: summary.title,
    state: summary.state,
    isDraft: summary.isDraft,
    headRef: summary.headRef,
    baseRef: summary.baseRef,
  };
}
