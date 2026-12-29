// @ts-nocheck
// @ts-nocheck
// @ts-nocheck
// Boundary shim: server environment settings atom. No server settings are
// loaded in the host, so snooze presets fall back to defaults upstream.

import * as Atom from "effect/reactivity/Atom";

export const serverEnvironment = {
  settingsValueAtom: (_environmentId: string) => Atom.make(null),
};
