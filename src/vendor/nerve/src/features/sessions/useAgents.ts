// @ts-nocheck
// @ts-nocheck
// Boundary shim for the vendored Nerve tree.
// Upstream KnownAgent is derived from gateway sessions in the full app.
// The host app supplies agents directly, so only the type is declared here.
// Every component file that imports this type remains byte-identical upstream code.

export interface KnownAgent {
  id: string;
  name: string;
  letters: string;
}

export function knownAgents(): KnownAgent[] {
  return [];
}

export function useAgents(): KnownAgent[] {
  return [];
}
