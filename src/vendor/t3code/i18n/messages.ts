// @ts-nocheck
// @ts-nocheck
// @ts-nocheck
// Boundary shim: message resolver types. With real gt-react installed,
// resolvers are gt-react's own; the host only needs the type surface.

import type { Msg } from "gt-react";

export type MessageResolver = (message: Msg | string) => string;

export type Unresolved = Msg | string;
