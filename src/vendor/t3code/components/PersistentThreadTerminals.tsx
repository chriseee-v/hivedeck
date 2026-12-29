// @ts-nocheck
// @ts-nocheck
// @ts-nocheck
// Boundary shim: persistent thread terminals are not mounted in the host.
// Preload is inert; the host adapter point is the terminal pane.

export function PersistentThreadTerminals(): null {
  return null;
}

export function preloadThreadTerminalDrawer(): void {}
