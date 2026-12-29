// @ts-nocheck
// @ts-nocheck
// @ts-nocheck
// Boundary shim: issue link type for vendored T3 components.

export interface ThreadIssueLink {
  provider: string;
  number: number;
  url: string;
  title?: string;
  state?: string;
  [key: string]: unknown;
}
