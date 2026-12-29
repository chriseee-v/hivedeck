// @ts-nocheck
// @ts-nocheck
// @ts-nocheck
// Boundary shim: thread selection store reads an empty selection.

const EMPTY_SET: ReadonlySet<string> = new Set();

export function useThreadSelectionStore<T>(selector: (state: { selectedThreadKeys: ReadonlySet<string> }) => T): T {
  return selector({ selectedThreadKeys: EMPTY_SET });
}
