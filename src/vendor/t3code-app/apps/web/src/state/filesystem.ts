// @ts-nocheck
import {
  createFilesystemEnvironmentAtoms,
  resolveFilesystemReadAccess,
} from "@/vendor/t3code-app/packages/client-runtime/src/state/filesystem";
import type { EnvironmentId } from "@/vendor/t3code-app/packages/contracts/src/baseSchemas";

import { connectionAtomRuntime } from "../connection/runtime";
import { useMessages } from "gt-react";
import type { MessageResolver } from "../i18n/messages";
import { useEnvironmentConnection } from "./presentation";
import { useEnvironmentQuery } from "./query";
import { environmentSession } from "./session";

export const filesystemEnvironment = createFilesystemEnvironmentAtoms(connectionAtomRuntime);

export function useFilesystemReadAccess(
  environmentId: EnvironmentId | null,
  providedResolve?: MessageResolver,
) {
  const currentMessages = useMessages();
  const resolve = providedResolve ?? currentMessages;
  const session = useEnvironmentQuery(
    environmentId === null ? null : environmentSession.sessionStateAtom(environmentId),
    resolve,
  );
  const environment = useEnvironmentConnection(environmentId);
  return resolveFilesystemReadAccess(
    {
      isCatalogReady: environment.isReady,
      connection: environment.connection,
      session: session.data,
      sessionError: session.error,
    },
    resolve,
  );
}
