// @ts-nocheck
// @ts-nocheck
// @ts-nocheck
// Boundary shim: project types for vendored T3 components.

export type ProjectIconColor = string;

export interface EnvironmentProject {
  environmentId: string;
  id: string;
  title: string;
  workspaceRoot: string;
  trackedFolders?: readonly string[];
  faviconPath?: string | null;
  projectIcon?: unknown;
  isScratch?: boolean;
  [key: string]: unknown;
}
