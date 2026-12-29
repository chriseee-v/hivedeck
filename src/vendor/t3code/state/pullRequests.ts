// @ts-nocheck
// @ts-nocheck
// @ts-nocheck
// Boundary shim: shared pull-request badge hooks. Host threads carry no PR
// links yet, so every badge resolves to null, as upstream does with none.

import * as Atom from "effect/reactivity/Atom";

export const linkedPullRequestDetailAtom = Atom.make(null);

export function useSharedThreadPullRequestBadge(): null {
  return null;
}

export function useSharedPullRequestSummary(): null {
  return null;
}

export function useLinkedThreadPullRequestSummary(): null {
  return null;
}
