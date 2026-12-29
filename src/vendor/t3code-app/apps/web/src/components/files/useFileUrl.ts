// @ts-nocheck
import { squashAtomCommandFailure } from "@/vendor/t3code-app/packages/client-runtime/src/state/runtime";
import { AuthFilesystemReadScope } from "@/vendor/t3code-app/packages/contracts/src/auth";
import type { EnvironmentId } from "@/vendor/t3code-app/packages/contracts/src/baseSchemas";
import { useGT } from "gt-react";

import { resolveAssetUrl } from "@/vendor/t3code-app/apps/web/src/assets/assetUrls";

import { assetEnvironment } from "@/vendor/t3code-app/apps/web/src/state/assets";
import { readPreparedConnection, useEnvironmentScope } from "@/vendor/t3code-app/apps/web/src/state/session";
import { useAtomQueryRunner } from "@/vendor/t3code-app/apps/web/src/state/use-atom-query-runner";

/** Mints a URL that serves a host file's bytes; null when this connection cannot read files. */
export function useFileUrl(environmentId: EnvironmentId | null) {
  const gt = useGT();
  const canReadFiles = useEnvironmentScope(environmentId, AuthFilesystemReadScope);
  const createUrl = useAtomQueryRunner(assetEnvironment.createUrl, {
    reportFailure: false,
    refresh: true,
  });
  if (!canReadFiles || environmentId === null) return null;
  return async (cwd: string, path: string) => {
    const httpBaseUrl = readPreparedConnection(environmentId)?.httpBaseUrl;
    if (!httpBaseUrl) throw new Error(gt`Reconnect to the environment and try again.`);
    const result = await createUrl({
      environmentId,
      input: { resource: { _tag: "draft-workspace-file", cwd, path, disposition: "attachment" } },
    });
    if (result._tag === "Failure") throw squashAtomCommandFailure(result);
    const url = resolveAssetUrl(httpBaseUrl, result.value.relativeUrl);
    if (!url) throw new Error(gt`The file could not be loaded. Try again.`);
    return url;
  };
}
