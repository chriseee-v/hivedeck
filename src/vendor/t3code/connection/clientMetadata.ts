// @ts-nocheck
// @ts-nocheck
// @ts-nocheck
// Boundary shim: client OS detection for overlay placement helpers.

export function browserClientOs(): string {
  if (typeof navigator === "undefined") return "unknown";
  const platform = navigator.platform ?? "";
  if (/mac/i.test(platform)) return "macos";
  if (/win/i.test(platform)) return "windows";
  if (/linux/i.test(platform)) return "linux";
  return "unknown";
}
