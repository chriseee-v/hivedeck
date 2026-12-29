// @ts-nocheck
// @ts-nocheck
// @ts-nocheck
// Boundary shim: running terminal ids per thread. The host adapter point
// for real terminal sessions; empty until the terminal pane lands.

const EMPTY: readonly string[] = [];

export function useThreadRunningTerminalIds(): readonly string[] {
  return EMPTY;
}
