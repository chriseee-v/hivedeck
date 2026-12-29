// @ts-nocheck
// @ts-nocheck
// @ts-nocheck
// Boundary shim: environment reference types for vendored T3 components.

import type { EnvironmentId, ProjectId, ThreadId } from "./baseSchemas";

export interface ScopedThreadRef {
  environmentId: EnvironmentId;
  threadId: ThreadId;
}

export interface ScopedProjectRef {
  environmentId: EnvironmentId;
  projectId: ProjectId;
}

export type EnvironmentMachineKind =
  | "server"
  | "cloud"
  | "linux"
  | "desktop"
  | "laptop"
  | "mac-mini"
  | "mac-studio";

export interface WorktreeSubmodules {
  [path: string]: unknown;
}
