// @ts-nocheck
import { ORCHESTRATION_V2_WS_METHODS } from "@/vendor/t3code-app/packages/contracts/src/orchestrationV2";
import { createOrchestrationEnvironmentAtoms } from "@/vendor/t3code-app/packages/client-runtime/src/state/orchestration";
import { createEnvironmentRpcCommand } from "@/vendor/t3code-app/packages/client-runtime/src/state/runtime";

import { connectionAtomRuntime } from "../connection/runtime";
import { environmentShell } from "./shell";

export const orchestrationEnvironment = createOrchestrationEnvironmentAtoms(connectionAtomRuntime, {
  shellState: environmentShell.stateValueAtom,
});

export const threadTitlesRead = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "environment-data:orchestration:thread-titles-read",
  tag: ORCHESTRATION_V2_WS_METHODS.getThreadTitles,
});
