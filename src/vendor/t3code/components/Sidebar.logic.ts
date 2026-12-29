// @ts-nocheck
// @ts-nocheck
// @ts-nocheck
// Boundary shim for the vendored T3 Code components.
// Pure derivations below are verbatim from upstream
// apps/web/src/components/Sidebar.logic.ts (subscription lease, file-drag
// clearing, retained values, row accessibility, working-started resolution
// and the status pill). Store-bound exports of that module (navigation,
// snooze clocks, search highlighting) are inert here because the host
// mounts rows in preview mode with triage actions disabled.

import * as React from "react";
import * as sortableModule from "@dnd-kit/sortable";
import type { AnimateLayoutChanges } from "@dnd-kit/sortable";

const defaultAnimateLayoutChanges: AnimateLayoutChanges =
  sortableModule.animateLayoutChanges ??
  (sortableModule as { default?: { animateLayoutChanges?: AnimateLayoutChanges } }).default
    ?.animateLayoutChanges ??
  (() => false);
import { msg } from "gt-react";
import { observeIntersection } from "@/vendor/t3code/lib/observeIntersection";
import {
  backgroundWorkHoldsCompletion,
  resolveThreadConnectionStatus,
  resolveThreadWorkingStartedAt,
} from "@/vendor/t3code/client-runtime/state/models";
import {
  hasUnseenCompletion,
  resolveThreadListRowStatus,
  waitsOnlyOnUserAction,
} from "@/vendor/t3code/client-runtime/state/threadStatus";
import { hasUnseenPermissionDenial } from "@/vendor/t3code/client-runtime/state/threadSettled";

export type SidebarSection = "pinned" | "active" | "working" | "snoozed" | "settled";
export type SidebarDropVerb = "pin" | "unpin" | "settle" | "unsettle" | "wake";

export interface ThreadStatusPill {
  label: string;
  colorClass: string;
  dotClass: string;
  pulse: boolean;
}

function isLatestRunSettled(latestRun, runtime) {
  if (latestRun === null) return false;
  if (
    latestRun.status === "preparing" ||
    latestRun.status === "queued" ||
    latestRun.status === "starting" ||
    latestRun.status === "running" ||
    latestRun.status === "waiting"
  )
    return false;
  return runtime?.activeRunId !== latestRun.runId;
}

export function resolveSidebarRowAccessibility(input) {
  return {
    label: [input.title, input.statusLabel, input.projectDisplayName].filter(Boolean).join(", "),
    current: input.isActive ? "page" : undefined,
  };
}

const SIDEBAR_ROW_SUBSCRIPTION_OVERSCAN_PX = 160;

export function useSidebarRowSubscriptionLease(isActive) {
  const [isNearViewport, setIsNearViewport] = React.useState(isActive);
  if (isActive && !isNearViewport) setIsNearViewport(true);
  const canObserve = typeof IntersectionObserver !== "undefined";

  return {
    leaseLiveStatus: isActive || isNearViewport || !canObserve,
    rowRef: (row) => {
      if (row === null || isActive || !canObserve) return undefined;
      return observeIntersection(row, (entry) => setIsNearViewport(entry.isIntersecting), {
        root: row.closest('[data-slot="scroll-area-viewport"]'),
        rootMargin: `${SIDEBAR_ROW_SUBSCRIPTION_OVERSCAN_PX}px 0px`,
      });
    },
  };
}

const fileDragClears = new Set();

function clearFileDrags() {
  const clears = [...fileDragClears];
  fileDragClears.clear();
  for (const clear of clears) clear(false);
}

export function setFileDragActive(setActive, active) {
  setActive(active);
  if (typeof window === "undefined") return;
  if (!active) {
    if (fileDragClears.delete(setActive) && fileDragClears.size === 0) {
      window.removeEventListener("dragend", clearFileDrags);
    }
    return;
  }
  if (fileDragClears.size === 0) window.addEventListener("dragend", clearFileDrags, { once: true });
  fileDragClears.add(setActive);
}

export function withoutRemovedCheckout(thread, gitStatus, project) {
  if (gitStatus?.isRepo !== false) return thread;
  if (thread.worktreePath !== null && (project?.trackedFolders?.length ?? 0) > 0) return thread;
  return { ...thread, branch: null, worktreePath: null };
}

export function useRetainedValue(key, value) {
  const [retained, setRetained] = React.useState(null);
  if (key !== null && value !== null && (retained?.key !== key || retained.value !== value)) {
    setRetained({ key, value });
  }
  if (value !== null) return value;
  return key !== null && retained?.key === key ? retained.value : null;
}

export const animateSidebarLayoutChanges: AnimateLayoutChanges = (args) =>
  args.isSorting ? defaultAnimateLayoutChanges(args) : false;

export function resolveThreadLastVisitedAt(server, local) {
  return server === undefined ? local : (server ?? undefined);
}

export function pullRequestMatchesSearchQuery() {
  return false;
}

export function resolveWorkingStartedAt(thread) {
  return resolveThreadWorkingStartedAt(thread);
}

export function resolveThreadStatusPill(input) {
  const { thread, goal } = input;

  if (thread.hasPendingApprovals || thread.pendingSubagentRequest === "approval") {
    return {
      label: msg("Pending Approval"),
      colorClass: "text-amber-600 dark:text-amber-300/90",
      dotClass: "bg-amber-500 dark:bg-amber-300/90",
      pulse: false,
    };
  }

  const needsYou = {
    label: msg("Needs you"),
    colorClass: "text-indigo-600 dark:text-indigo-300/90",
    dotClass: "bg-indigo-500 dark:bg-indigo-300/90",
    pulse: false,
  };
  if (thread.hasPendingUserInput || thread.pendingSubagentRequest === "user_input") {
    return waitsOnlyOnUserAction(thread) ? needsYou : { ...needsYou, label: msg("Awaiting Input") };
  }

  if ((thread.pendingGuestMessageCount ?? 0) > 0) {
    return {
      label: msg("Guest Request"),
      colorClass: "text-guest-foreground",
      dotClass: "bg-guest",
      pulse: false,
    };
  }

  const connectionStatus = resolveThreadConnectionStatus(thread);
  if (connectionStatus !== null) {
    return {
      label:
        connectionStatus === "connecting"
          ? msg("Connecting")
          : connectionStatus === "reconnecting"
            ? msg("Reconnecting")
            : msg("Offline"),
      colorClass: "text-sidebar-muted-foreground",
      dotClass: "bg-sidebar-muted-foreground",
      pulse: false,
    };
  }

  const status = resolveThreadListRowStatus(thread);
  if (status === "preparing" || status === "working") {
    return {
      label:
        status === "preparing"
          ? msg("Setting up")
          : goal === true
            ? msg({ context: "thread status: working on a goal" })`Goal`
            : msg("Working"),
      colorClass: "text-sky-600 dark:text-sky-300/80",
      dotClass: "bg-sky-500 dark:bg-sky-300/80",
      pulse: true,
    };
  }

  if (status === "limited") {
    return {
      label: msg({ context: "thread status: usage limited" })`Limited`,
      colorClass: "text-warning-foreground",
      dotClass: "bg-warning",
      pulse: false,
    };
  }

  const waiting = {
    label: msg("Waiting"),
    colorClass: "text-sidebar-muted-foreground",
    dotClass: "bg-sidebar-muted-foreground",
    pulse: false,
  };
  if (status === "waiting") return waiting;

  if (status === "failed") {
    return {
      label: msg("Failed"),
      colorClass: "text-red-600 dark:text-red-300/90",
      dotClass: "bg-red-500 dark:bg-red-300/90",
      pulse: false,
    };
  }

  if (hasUnseenPermissionDenial(thread)) return needsYou;

  if (backgroundWorkHoldsCompletion(thread.pendingBackgroundTasks ?? [])) return waiting;

  const hasPlanReadyPrompt =
    !thread.hasPendingUserInput &&
    thread.interactionMode === "plan" &&
    isLatestRunSettled(thread.latestRun, thread.runtime) &&
    thread.hasActionableProposedPlan;
  if (hasPlanReadyPrompt) {
    return {
      label: msg("Plan Ready"),
      colorClass: "text-violet-600 dark:text-violet-300/90",
      dotClass: "bg-violet-500 dark:bg-violet-300/90",
      pulse: false,
    };
  }

  if (hasUnseenCompletion(thread)) {
    return {
      label: msg("Completed"),
      colorClass: "text-emerald-600 dark:text-emerald-300/90",
      dotClass: "bg-emerald-500 dark:bg-emerald-300/90",
      pulse: false,
    };
  }

  return null;
}
