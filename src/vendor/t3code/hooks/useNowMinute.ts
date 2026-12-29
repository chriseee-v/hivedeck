// @ts-nocheck
// @ts-nocheck
import { minuteTick } from "@/vendor/t3code/client-runtime/clock";
import { useSyncExternalStore } from "react";

export function useNowMinute(): string {
  return useSyncExternalStore(minuteTick.subscribe, minuteTick.getSnapshot, minuteTick.getSnapshot);
}
