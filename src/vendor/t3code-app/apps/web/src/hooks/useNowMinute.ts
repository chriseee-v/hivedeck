// @ts-nocheck
import { minuteTick } from "@/vendor/t3code-app/packages/client-runtime/src/clock";
import { useSyncExternalStore } from "react";

export function useNowMinute(): string {
  return useSyncExternalStore(minuteTick.subscribe, minuteTick.getSnapshot, minuteTick.getSnapshot);
}
