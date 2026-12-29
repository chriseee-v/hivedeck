// @ts-nocheck
import { type ClockStore, durationClock, secondTick } from "@/vendor/t3code-app/packages/client-runtime/src/clock";
import type { EnvironmentId } from "@/vendor/t3code-app/packages/contracts/src/baseSchemas";
import { formatLiveDuration } from "@/vendor/t3code-app/packages/shared/src/orchestrationTimingCopy";
import type { MessageResolver } from "@/vendor/t3code-app/apps/web/src/i18n/messages";
import { visibleClock } from "./visibleClock";

/** Counts up from a start stamped by the environment's host. */
export function tickLiveDuration(
  environmentId: EnvironmentId,
  startedAtMs: number,
  resolve: MessageResolver,
  locale: string | undefined,
) {
  return tickTextContent(
    (nowMs) => formatLiveDuration(nowMs - startedAtMs, resolve, locale),
    true,
    durationClock(environmentId, startedAtMs),
  );
}

/**
 * Ref callback that writes the formatted time into a node and, while `live`,
 * rewrites it on the shared clock. Running timers update through the DOM
 * so a ticking label never re-renders the timeline or composer around it.
 */
export function tickTextContent(
  format: (nowMs: number) => string,
  live: boolean,
  clock?: ClockStore<number>,
) {
  return (node: HTMLElement | null) => {
    if (!node) return;
    const write = () => {
      const text = format(clock?.getSnapshot() ?? Date.now());
      if (node.textContent !== text) node.textContent = text;
    };
    write();
    if (!live) return undefined;
    return visibleClock(clock ?? secondTick, node.ownerDocument.defaultView ?? window).subscribe(
      write,
    );
  };
}
