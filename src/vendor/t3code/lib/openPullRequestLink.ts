// @ts-nocheck
// @ts-nocheck
// @ts-nocheck
// Boundary shim: PR links open in a new browser tab in the host.

export function useOpenPrLink() {
  return (_event: unknown, url?: string) => {
    if (typeof url === "string" && url) {
      window.open(url, "_blank", "noopener");
    }
    return false;
  };
}
