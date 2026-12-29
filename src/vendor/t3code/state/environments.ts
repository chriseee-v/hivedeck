// @ts-nocheck
// @ts-nocheck
// @ts-nocheck
// Boundary shim: environment identity hooks. The host is one local OpenCode
// environment; its id must match the shells the pane adapter constructs.

export const HOST_ENVIRONMENT_ID = "opencode-local";

export function usePrimaryEnvironmentId(): string {
  return HOST_ENVIRONMENT_ID;
}

export function useEnvironmentLabel(): null {
  return null;
}

export function useEnvironmentMachineKind(): string {
  return "desktop";
}
