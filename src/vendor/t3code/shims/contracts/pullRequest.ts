// @ts-nocheck
// @ts-nocheck
// @ts-nocheck
// Boundary shim: pull request summary type for vendored T3 components.

export interface PullRequestSummary {
  provider: string;
  number: number;
  url: string;
  title: string;
  state: string;
  isDraft: boolean;
  headRef?: string;
  baseRef?: string;
  host?: string;
  [key: string]: unknown;
}
