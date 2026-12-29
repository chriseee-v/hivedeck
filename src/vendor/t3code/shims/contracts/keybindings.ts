// @ts-nocheck
// @ts-nocheck
// @ts-nocheck
// Boundary shim: keybinding types for vendored T3 components.

export type KeybindingId = string;

export interface Keybinding {
  id: string;
  keys: string[];
  [key: string]: unknown;
}
