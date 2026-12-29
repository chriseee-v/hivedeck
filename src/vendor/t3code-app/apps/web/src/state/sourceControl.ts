// @ts-nocheck
import { createSourceControlEnvironmentAtoms } from "@/vendor/t3code-app/packages/client-runtime/src/state/source-control";

import { connectionAtomRuntime } from "../connection/runtime";

export const sourceControlEnvironment = createSourceControlEnvironmentAtoms(connectionAtomRuntime);
