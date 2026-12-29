// @ts-nocheck
import { currentThreadGroup } from "@/vendor/t3code-app/packages/client-runtime/src/state/thread-groups";
import type { EnvironmentId } from "@/vendor/t3code-app/packages/contracts/src/baseSchemas";
import type { ThreadGroup } from "@/vendor/t3code-app/packages/contracts/src/orchestrationV2";

import { readEnvironmentThreadGroupsEnabled, readThreadShells } from "../state/entities";

/**
 * The group a group draft's first send starts its thread in, under the group's current name.
 * Undefined when the draft has no group or the machine it sends to has Thread groups off.
 */
export function draftSendGroup(
  group: ThreadGroup | undefined,
  environmentId: EnvironmentId,
): ThreadGroup | undefined {
  if (!group || !readEnvironmentThreadGroupsEnabled(environmentId)) return undefined;
  return currentThreadGroup(group, readThreadShells());
}
