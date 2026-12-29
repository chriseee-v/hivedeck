// @ts-nocheck
import { createRelayEnvironmentDiscoveryAtoms } from "@/vendor/t3code-app/packages/client-runtime/src/state/relayDiscovery";

import { connectionAtomRuntime } from "../connection/runtime";

export const relayEnvironmentDiscovery: ReturnType<typeof createRelayEnvironmentDiscoveryAtoms> =
  createRelayEnvironmentDiscoveryAtoms(connectionAtomRuntime);
