// @ts-nocheck
// @ts-nocheck
// @ts-nocheck
// Boundary shim: source-control client registry. The host has no forge
// clients yet, so lookups fall back to the default GitHub presentation,
// which is also upstream's behavior for unknown providers.

export const sourceControlClients = {
  get(kind) {
    return {
      kind: kind ?? "github",
      label: "GitHub",
      changeRequest: { singular: "pull request", plural: "pull requests" },
    };
  },
  findByChangeRequestUrl() {
    return undefined;
  },
  parseChangeRequestUrl() {
    return null;
  },
};
