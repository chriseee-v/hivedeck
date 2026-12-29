// @ts-nocheck
// @ts-nocheck
// @ts-nocheck
// Boundary shim: UI state store reads default empty maps; the shell's own
// lastVisitedAt (server watermark) drives visit state in the row.

export function useUiStateStore<T>(selector: (state: { threadLastVisitedAtById: Record<string, string> }) => T): T {
  return selector({ threadLastVisitedAtById: {} });
}
