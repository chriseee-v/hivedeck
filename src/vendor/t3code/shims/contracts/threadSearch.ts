// @ts-nocheck
// Boundary shim: thread search contract types for vendored T3 components.

export type ThreadSearchMatch = {
  threadId: string;
  [key: string]: unknown;
};

export type ThreadSearchQuery = {
  text: string;
  [key: string]: unknown;
};

export const THREAD_SEARCH_QUERY_MAX_LENGTH = 200;
