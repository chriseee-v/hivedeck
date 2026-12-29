// @ts-nocheck
import { toServerClock } from "@/vendor/t3code-app/packages/client-runtime/src/clock";
import type { EnvironmentId } from "@/vendor/t3code-app/packages/contracts/src/baseSchemas";
import { formatWholeSecondsDuration } from "@/vendor/t3code-app/packages/shared/src/orchestrationTimingCopy";
import type { M } from "gt-react";

export function formatWorkingTimerNow(
  startIso: string,
  environmentId: EnvironmentId,
  m: M,
): string {
  const startedAtMs = Date.parse(startIso);
  return formatWholeSecondsDuration(toServerClock(environmentId, Date.now()) - startedAtMs, m);
}
