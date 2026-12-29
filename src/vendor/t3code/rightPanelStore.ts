// @ts-nocheck
// @ts-nocheck
// @ts-nocheck
// Boundary shim: right-panel store. Host adapter point for opening the
// pull-request panel; inert until that panel exists.

export const useRightPanelStore = Object.assign(
  () => ({}),
  {
    getState: () => ({
      open: () => {},
    }),
  },
);
