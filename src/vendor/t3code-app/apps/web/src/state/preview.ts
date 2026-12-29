// @ts-nocheck
import { createPreviewEnvironmentAtoms } from "@/vendor/t3code-app/packages/client-runtime/src/state/preview";

import { connectionAtomRuntime } from "../connection/runtime";

export const previewEnvironment = createPreviewEnvironmentAtoms(connectionAtomRuntime);
