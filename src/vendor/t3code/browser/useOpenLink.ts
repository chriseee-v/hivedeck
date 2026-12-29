// @ts-nocheck
// @ts-nocheck
// @ts-nocheck
// Boundary shim: external links open in a new browser tab in the host.

export function useOpenLink() {
  return (url: string) => {
    if (typeof url === "string" && url) {
      window.open(url, "_blank", "noopener");
    }
  };
}
