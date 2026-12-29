// @ts-nocheck
// @ts-nocheck
import type { ProviderDriverKind } from "@/vendor/t3code-app/packages/contracts/src/providerInstance";
import type { ServerProvider } from "@/vendor/t3code-app/packages/contracts/src/server";

import type { ProviderInstance } from "@/vendor/t3code-app/packages/provider-core/src/server/driver";
import type { ServerProviderDraft } from "@/vendor/t3code-app/packages/provider-core/src/server/snapshotProbe";

export const withInstanceIdentity =
  (input: {
    readonly instanceId: ProviderInstance["instanceId"];
    readonly driverKind: ProviderDriverKind;
    readonly displayName: string | undefined;
    readonly accentColor: string | undefined;
    readonly continuationGroupKey: string;
  }) =>
  (snapshot: ServerProviderDraft): ServerProvider => ({
    ...snapshot,
    instanceId: input.instanceId,
    driver: input.driverKind,
    ...(input.displayName ? { displayName: input.displayName } : {}),
    ...(input.accentColor ? { accentColor: input.accentColor } : {}),
    continuation: { groupKey: input.continuationGroupKey },
  });
