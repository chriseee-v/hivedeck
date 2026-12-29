// @ts-nocheck
// @ts-nocheck
// @ts-nocheck
// Boundary shim: git status result type for vendored T3 components.

export interface VcsStatusResult {
  refName?: string | null;
  pr?: unknown;
  sourceControlProvider?: string;
  isRepo?: boolean;
  [key: string]: unknown;
}
