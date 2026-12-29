// @ts-nocheck
// @ts-nocheck
// @ts-nocheck
// Boundary shim: VCS environment atoms. Branch revalidation is inert in the
// host; the environment query shim likewise never runs these atoms.

import * as Atom from "effect/reactivity/Atom";

export const vcsEnvironment = {
  branch: () => null,
  status: () => null,
};

export const vcsBranchRevalidation = (_target: unknown) => Atom.make(null);
