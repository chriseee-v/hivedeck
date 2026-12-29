// @ts-nocheck
// @ts-nocheck
// @ts-nocheck
// Boundary shim: runtime atoms are inert in the host.

import * as Atom from "effect/reactivity/Atom";

export const threadRuntimeAtom = Atom.make(null);
