// @ts-nocheck
import { createIssueTrackerEnvironmentAtoms } from "@/vendor/t3code-app/packages/client-runtime/src/state/issueTrackers";

import { connectionAtomRuntime } from "../connection/runtime";

export const issueTrackerEnvironment = createIssueTrackerEnvironmentAtoms(connectionAtomRuntime);
