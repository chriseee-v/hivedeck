// @ts-nocheck
// @ts-nocheck
import { makePackageManagedProviderMaintenanceResolver } from "@/vendor/t3code-app/packages/provider-core/src/server/maintenanceResolver";

import { COPILOT_PROVIDER, COPILOT_UPDATE_ARGS } from "./sdk.ts";

export const CopilotMaintenanceResolver = makePackageManagedProviderMaintenanceResolver({
  provider: COPILOT_PROVIDER,
  npmPackageName: "@github/copilot",
  mise: { tool: "copilot" },
  nativeUpdate: { args: COPILOT_UPDATE_ARGS },
});
