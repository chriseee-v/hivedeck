// @ts-nocheck
// @ts-nocheck
// @ts-nocheck
// Boundary shim: orchestration shell types read (optionally) by the vendored
// T3 row/status components. The host constructs a minimal shell cast through
// this shape; every other field is optional and unread by the row.

export interface OrchestrationV2ThreadShell {
  pendingRuntimeRequest?: { id: string; kind: string; createdAt: unknown } | null;
  latestRunQuiet?: boolean;
  lastResultAt?: { epochMilliseconds: number } | null;
  latestRunPermissionDenied?: boolean;
  latestVisibleMessage?: unknown;
  hasActionableProposedPlan?: boolean;
  itemCount?: number;
  status?: string;
  [key: string]: unknown;
}

export interface ThreadGroup {
  id: string;
  name?: string | null;
  icon?: string | null;
  color?: string | null;
}

export interface OrchestrationV2ProviderGoal {
  status: string;
  [key: string]: unknown;
}

export interface OrchestrationV2LimitRecovery {
  [key: string]: unknown;
}

export interface OrchestrationV2ThreadOpens {
  [key: string]: unknown;
}

export interface OrchestrationV2Actor {
  [key: string]: unknown;
}

export type OrchestrationV2WorkStatus = "pending" | "running" | "waiting";

export function isOrchestrationV2WorkActive(status: string): boolean {
  return status === "pending" || status === "running" || status === "waiting";
}
