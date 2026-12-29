// @ts-nocheck
// @ts-nocheck
// @ts-nocheck
// Boundary shim: upstream @/vendor/t3code/client-runtime/environment is a barrel
// over environment scoping. The host only needs the pure ref scopers, which
// are vendored exact in ./environment/scoped.

export * from "./environment/scoped";
