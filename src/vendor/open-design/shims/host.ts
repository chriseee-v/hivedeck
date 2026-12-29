// @ts-nocheck
// @ts-nocheck
// Boundary shim for the vendored Open Design tree.
// Upstream @/vendor/open-design/shims/host bridges to the packaged Electron host page.
// This host app is itself Electron, so host-page capture/print/download
// hooks are reported unavailable and exports fall back to in-iframe
// snapshot capture and the browser print/jsPDF paths, exactly as upstream
// handles a missing host.

export function isOpenDesignHostAvailable(): boolean {
  return false;
}

export async function captureHostPage(): Promise<unknown> {
  return { ok: false };
}

export async function printHostPdf(): Promise<unknown> {
  return { ok: false };
}

export function subscribeHostDownloads(): unknown {
  return null;
}

export function getOpenDesignHost(): unknown {
  return null;
}
