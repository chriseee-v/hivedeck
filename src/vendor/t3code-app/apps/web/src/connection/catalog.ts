// @ts-nocheck
import { createEnvironmentCatalogAtoms } from "@/vendor/t3code-app/packages/client-runtime/src/state/connections";

import { connectionAtomRuntime } from "./runtime";

export const environmentCatalog = createEnvironmentCatalogAtoms(connectionAtomRuntime);
