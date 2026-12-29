// @ts-nocheck
import { createMcpAppEnvironmentAtoms } from "@/vendor/t3code-app/packages/client-runtime/src/state/mcp-apps";

import { connectionAtomRuntime } from "../connection/runtime";

export const mcpAppEnvironment = createMcpAppEnvironmentAtoms(connectionAtomRuntime);
