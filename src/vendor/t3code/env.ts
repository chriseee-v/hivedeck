// @ts-nocheck
// @ts-nocheck
// @ts-nocheck
// Boundary shim: Electron detection for window-control overlay helpers.
// The host IS Electron, so overlay behavior follows the desktop path.

export function isElectron(): boolean {
  return typeof window !== "undefined" && Boolean(window.hiveDeck);
}

export const isMac = typeof navigator !== "undefined" && /mac/i.test(navigator.platform ?? "");
