// @ts-nocheck
// @ts-nocheck
// @ts-nocheck
// Boundary shim: provider instance id/driver types for vendored T3 components.

const mk = (s: string) => s;

export const ProviderInstanceId = { make: mk };
export const ProviderDriverKind = { make: mk };

export type ProviderInstanceId = string;
export type ProviderDriverKind = string;
