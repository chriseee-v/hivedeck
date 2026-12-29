// @ts-nocheck
import { DpopProof, ManagedRelay } from "@/vendor/t3code-app/packages/client-runtime/src/relay";
import { RelayWebClientId } from "@/vendor/t3code-app/packages/contracts/src/relay";
import * as Layer from "effect/Layer";

import { loadOrCreateProofKey } from "./dpop";

const layerRelayDpopSigner = DpopProof.layerSigner({
  keyStore: "indexed-db",
  loadOrCreateKey: loadOrCreateProofKey(),
});

export const layer = (relayUrl: string) =>
  ManagedRelay.layer({ relayUrl, clientId: RelayWebClientId }).pipe(
    Layer.provideMerge(layerRelayDpopSigner),
  );
