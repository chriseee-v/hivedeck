// @ts-nocheck
// @ts-nocheck
// @ts-nocheck
// Boundary shim: thread list atoms are inert; the pane adapter owns threads.

import * as Atom from "effect/reactivity/Atom";

export const threadListAtom = Atom.make([]);
