// @ts-nocheck
import { createReviewEnvironmentAtoms } from "@/vendor/t3code-app/packages/client-runtime/src/state/review";

import { connectionAtomRuntime } from "../connection/runtime";

export const reviewEnvironment = createReviewEnvironmentAtoms(connectionAtomRuntime);
