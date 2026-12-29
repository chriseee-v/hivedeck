// @ts-nocheck
// @ts-nocheck
// @ts-nocheck
// Boundary shim: thread environment atoms. Pending-sync state is empty in
// the host (no server sync), which is the same state upstream shows locally.

import * as Atom from "effect/reactivity/Atom";

const EMPTY_SET: ReadonlySet<string> = new Set();

export const threadEnvironment = {
  pendingSyncAtom: (_environmentId: string) => Atom.make(EMPTY_SET),
};

export function useBranchPullRequestLinkedElsewhere(): boolean {
  return false;
}
