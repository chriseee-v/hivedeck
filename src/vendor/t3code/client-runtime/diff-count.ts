// @ts-nocheck
// @ts-nocheck
// @ts-nocheck
// Boundary shim: diff count formatting for pull-request presentation.
// Host threads carry no PR diffs yet, so counts render as zero.

export function formatDiffCount(additions: number, deletions: number): string {
  const a = Number.isFinite(additions) ? Math.max(0, Math.round(additions)) : 0;
  const d = Number.isFinite(deletions) ? Math.max(0, Math.round(deletions)) : 0;
  return `+${a} -${d}`;
}
