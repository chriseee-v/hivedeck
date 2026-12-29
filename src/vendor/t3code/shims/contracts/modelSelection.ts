// @ts-nocheck
// @ts-nocheck
// @ts-nocheck
// Boundary shim: model selection type for vendored T3 components.

export interface ModelSelection {
  instanceId: string;
  model: string;
  options?: Record<string, unknown>;
}
