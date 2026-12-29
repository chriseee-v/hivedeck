// @ts-nocheck
import { createGitEnvironmentAtoms } from "@/vendor/t3code-app/packages/client-runtime/src/state/git";

import { connectionAtomRuntime } from "../connection/runtime";

export const gitEnvironment = createGitEnvironmentAtoms(connectionAtomRuntime);
