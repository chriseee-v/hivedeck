// @ts-nocheck
// @ts-nocheck
// @ts-nocheck
// Boundary shim: pull-request link types for vendored T3 components.

export interface ThreadPullRequestLink {
  host: string;
  repository: string;
  number: number;
  url: string;
  stack?: unknown;
  snapshot?: unknown;
  source?: unknown;
  [key: string]: unknown;
}

export interface ThreadLinkedPullRequest {
  url: string;
  number?: number;
  title?: string;
  state?: string;
  isDraft?: boolean;
  [key: string]: unknown;
}
