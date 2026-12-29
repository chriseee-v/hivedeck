// @ts-nocheck
// @ts-nocheck
// @ts-nocheck
// Boundary shim: unsent-draft detection. Host drafts live in pane-local
// state, so no thread reports an unsent draft to the row.

export function useThreadHasUnsentDraft(): boolean {
  return false;
}
