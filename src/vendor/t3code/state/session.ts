// @ts-nocheck
// @ts-nocheck
// @ts-nocheck
// Boundary shim: environment scope hooks. The local OpenCode environment is
// always fully operable, so scope checks pass and nothing is denied.

export function useEnvironmentScope(): boolean {
  return true;
}

export function useEnvironmentScopeDenied(): boolean {
  return false;
}

export function readEnvironmentScope(): boolean {
  return true;
}
