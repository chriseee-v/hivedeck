// @ts-nocheck
import { secondTick } from "@/vendor/t3code-app/packages/client-runtime/src/clock";
import { useSyncExternalStore } from "react";

import { useOwnerWindow } from "../lib/ownerWindow";
import { visibleClock } from "../lib/visibleClock";

export function useNowSecond(): number {
  const clock = visibleClock(secondTick, useOwnerWindow());
  return useSyncExternalStore(clock.subscribe, clock.getSnapshot, clock.getSnapshot);
}
