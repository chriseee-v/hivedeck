// @ts-nocheck
// @ts-nocheck
// @ts-nocheck
// Boundary shim: formatting locale is always English in the host.

export function getFormattingLocale(): string {
  return "en";
}

export function subscribeI18n(): () => void {
  return () => {};
}
