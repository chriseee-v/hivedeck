// @ts-nocheck
// @ts-nocheck
// @ts-nocheck
// Boundary shim: intent prefetch handlers are static no-ops in the host.

const STATIC_HANDLERS = {
  onPointerEnter: undefined,
  onPointerLeave: undefined,
  onPointerDown: undefined,
} as const;

export function useThreadIntentPrefetch(): typeof STATIC_HANDLERS {
  return STATIC_HANDLERS;
}
