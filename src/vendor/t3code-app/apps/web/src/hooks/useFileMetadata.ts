// @ts-nocheck
import { AuthFilesystemReadScope } from "@/vendor/t3code-app/packages/contracts/src/auth";
import type { EnvironmentId } from "@/vendor/t3code-app/packages/contracts/src/baseSchemas";
import type { ScopedThreadRef } from "@/vendor/t3code-app/packages/contracts/src/environment";
import { FILESYSTEM_METADATA_PATH_MAX_LENGTH } from "@/vendor/t3code-app/packages/contracts/src/filesystem";
import {
  joinPath,
  parseFileUrlHref,
  resolvePathLinkTarget,
  splitFilePathPosition,
} from "@/vendor/t3code-app/packages/shared/src/fileLinks";
import {
  isAbsolutePath,
  isNetworkPath,
  isWindowsAbsolutePath,
  normalizeFileMetadataPath,
} from "@/vendor/t3code-app/packages/shared/src/path";
import { safeDecodeURIComponent } from "@/vendor/t3code-app/packages/shared/src/markdownLinks";
import { useContext } from "react";

import { useEnvironmentScope } from "../state/session";
import { projectEnvironment } from "../state/projects";
import { useEnvironmentQueryData } from "../state/query";
import { FileMetadataThreadContext } from "./FileMetadataThreadProvider";

export function getFileMetadataQueryAtom(
  environmentId: EnvironmentId,
  path: string,
  cwd?: string,
  threadRef?: ScopedThreadRef | null,
  literal = false,
) {
  const uri = /^file:\/\//iu.test(path) ? parseFileUrlHref(path) : null;
  const hostPath = literal ? path : splitFilePathPosition(path).path;
  const targetPath = normalizeFileMetadataPath(
    uri
      ? safeDecodeURIComponent(uri.path)
      : hostPath.startsWith("~/") || !cwd
        ? hostPath
        : // A POSIX name may end in `:<digits>`; Windows names cannot contain `:`.
          literal && !isWindowsAbsolutePath(cwd)
          ? isAbsolutePath(hostPath)
            ? hostPath
            : joinPath(cwd, hostPath.replace(/^(?:\.\/)+/, ""), "/")
          : resolvePathLinkTarget(hostPath, cwd),
  );
  const absolute = isAbsolutePath(targetPath) || targetPath.startsWith("~/");
  return (
    // Servers stat what they are asked about, and a network path leaks the
    // Windows user's NTLM credentials to its host before any chip is clicked.
    absolute &&
      !isNetworkPath(targetPath) &&
      targetPath.length <= FILESYSTEM_METADATA_PATH_MAX_LENGTH
      ? projectEnvironment.fileMetadata({
          environmentId,
          input: {
            path: targetPath,
            ...(threadRef?.environmentId === environmentId ? { threadId: threadRef.threadId } : {}),
          },
        })
      : null
  );
}

export function useFileMetadata(
  environmentId: EnvironmentId | null | undefined,
  path: string,
  cwd?: string,
) {
  const canRead = useEnvironmentScope(environmentId ?? null, AuthFilesystemReadScope);
  const threadRef = useContext(FileMetadataThreadContext);
  // Data only: a message can hold dozens of file links, and the full result re-renders each
  // one on every refetch's `waiting` and `timestamp` change.
  return useEnvironmentQueryData(
    environmentId && canRead
      ? getFileMetadataQueryAtom(environmentId, path, cwd, threadRef, true)
      : null,
  );
}
