// @ts-nocheck
import { createAuthEnvironmentAtoms } from "@/vendor/t3code-app/packages/client-runtime/src/state/auth";

import { connectionAtomRuntime } from "../connection/runtime";

export const authEnvironment = createAuthEnvironmentAtoms(connectionAtomRuntime);
