// @ts-nocheck
import { createTerminalEnvironmentAtoms } from "@/vendor/t3code-app/packages/client-runtime/src/state/terminal";

import { connectionAtomRuntime } from "../connection/runtime";

export const terminalEnvironment = createTerminalEnvironmentAtoms(connectionAtomRuntime);
