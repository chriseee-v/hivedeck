// @ts-nocheck
// @ts-nocheck
// @ts-nocheck
// Boundary shim: thread/project shell types for the vendored T3 components.
// Field shapes mirror upstream EnvironmentThreadShell; the host constructs
// these from OpenCode sessions (see the pane adapter).

import type { EnvironmentId, ProjectId, ThreadId } from "@/vendor/t3code/shims/contracts/baseSchemas";
import type { ModelSelection } from "@/vendor/t3code/shims/contracts/modelSelection";
import type { ProviderInstanceId } from "@/vendor/t3code/shims/contracts/providerInstance";
import type {
  OrchestrationV2LimitRecovery,
  OrchestrationV2ProviderGoal,
  OrchestrationV2ThreadOpens,
  OrchestrationV2ThreadShell,
  ThreadGroup,
} from "@/vendor/t3code/shims/contracts/orchestrationV2";
import type { ThreadPullRequestLink } from "@/vendor/t3code/shims/contracts/threadPullRequest";

export type ThreadRunStatus =
  | "preparing"
  | "queued"
  | "starting"
  | "running"
  | "waiting"
  | "completed"
  | "interrupted"
  | "failed"
  | "cancelled"
  | "rolled_back";

export interface ThreadRunSummary {
  runId: string;
  status: ThreadRunStatus;
  requestedAt: string;
  startedAt: string | null;
  completedAt: string | null;
  assistantMessageId: string | null;
  turnEnded?: boolean;
  providerStartingLabel?: string | null;
  providerStarting?: { instanceId: string; driver: string } | null;
  sourcePlanRef?: unknown;
}

export interface ThreadRuntimeSummary {
  status: ThreadRunStatus | "idle";
  activeRunId: string | null;
  activityStartedAt?: string | null;
  providerInstanceId: ProviderInstanceId;
  providerName: string | null;
  lastError: string | null;
  lastErrorClass?: string | null;
  lastErrorCode?: string | null;
  lastErrorSource?: string | null;
  usageLimitResetAt?: string | null;
  updatedAt: string;
}

export interface EnvironmentThreadShell {
  environmentId: EnvironmentId;
  id: ThreadId;
  projectId: ProjectId;
  title: string;
  providerInstanceId: ProviderInstanceId;
  modelSelection: ModelSelection;
  runtimeMode: string;
  interactionMode: string;
  branch: string | null;
  worktreePath: string | null;
  lineage: {
    parentThreadId: ThreadId | null;
    relationshipToParent: "fork" | "subagent" | null;
    rootThreadId: ThreadId;
    sideChat?: boolean;
    sideChatContextThreadId?: ThreadId | null;
    workflowStep?: unknown;
  };
  forkedFrom: unknown;
  linkOrigin: unknown;
  delegatedFrom: unknown;
  handoff: unknown;
  workflowRun: unknown;
  activeProviderThreadId: string | null;
  latestRun: ThreadRunSummary | null;
  runtime: ThreadRuntimeSummary | null;
  hasPendingApprovals: boolean;
  hasPendingUserInput: boolean;
  hasActionableProposedPlan: boolean;
  pendingBackgroundTasks: ReadonlyArray<unknown>;
  providerInstanceHistory: ReadonlyArray<ProviderInstanceId>;
  goal: OrchestrationV2ProviderGoal | null;
  blockedOnThreadWait?: boolean;
  itemCount: number;
  visibleItemCount: number;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
  settledOverride: "settled" | "active" | null;
  settledAt: string | null;
  unsettledAt: string | null;
  snoozedUntil: string | null;
  pinnedAt: string | null;
  pinOrderKey: string | null;
  activeOrderKey: string | null;
  deletedAt: string | null;
  pullRequests: ReadonlyArray<ThreadPullRequestLink>;
  latestUserMessageAt: string | null;
  source: OrchestrationV2ThreadShell;
  connectionPhase?: string;
  remoteWorking?: boolean;
  lastVisitedAt?: string | null;
  latestUserAuthoredMessageAt?: string | null;
  pendingUserInputAt?: string | null;
  pendingSubagentRequest?: "approval" | "user_input" | null;
  pendingGuestMessageCount?: number;
  runningSubagentCount?: number;
  limitRecovery?: OrchestrationV2LimitRecovery | null;
  group?: ThreadGroup;
  linkedPullRequest?: unknown;
  branchPullRequest?: unknown;
  issues?: unknown;
  opens?: OrchestrationV2ThreadOpens;
  titleRegeneration?: { requestId: string; startedAt: string } | null;
}

export type SidebarThreadSummary = EnvironmentThreadShell;
export type ThreadShell = EnvironmentThreadShell;

export interface EnvironmentProject {
  environmentId: EnvironmentId;
  id: ProjectId;
  title: string;
  workspaceRoot: string;
  trackedFolders?: ReadonlyArray<string>;
  faviconPath?: string | null;
  projectIcon?: unknown;
  isScratch?: boolean;
  [key: string]: unknown;
}
