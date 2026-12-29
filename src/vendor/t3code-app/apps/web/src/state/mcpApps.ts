// @ts-nocheck
import { createMcpAppEnvironmentAtoms } from "@/vendor/t3code-app/packages/client-runtime/src/state/mcpApps";

import { connectionAtomRuntime } from "../connection/runtime";

export const mcpAppEnvironment = createMcpAppEnvironmentAtoms(connectionAtomRuntime);
