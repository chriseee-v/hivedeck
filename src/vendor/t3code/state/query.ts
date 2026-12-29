// @ts-nocheck
// @ts-nocheck
// @ts-nocheck
// Boundary shim: environment query hook. No live git/PR queries run in the
// host, matching upstream preview mode where every query stays inert.

const INERT = {
  data: null,
  error: null,
  failure: null,
  isPending: false,
  isSuccess: false,
  dataUpdatedAt: 0,
  refresh: () => {},
};

export function useEnvironmentQuery(): typeof INERT {
  return INERT;
}
