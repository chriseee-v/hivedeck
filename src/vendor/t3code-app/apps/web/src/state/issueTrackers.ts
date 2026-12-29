// @ts-nocheck
import { createIssueTrackerEnvironmentAtoms } from "@/vendor/t3code-app/packages/client-runtime/src/state/issue-trackers";

import { connectionAtomRuntime } from "../connection/runtime";

export const issueTrackerEnvironment = createIssueTrackerEnvironmentAtoms(connectionAtomRuntime);
