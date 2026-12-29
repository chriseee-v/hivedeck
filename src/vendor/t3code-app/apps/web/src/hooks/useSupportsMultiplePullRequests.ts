// @ts-nocheck
import type { EnvironmentId } from "@/vendor/t3code-app/packages/contracts/src/baseSchemas";
import { useServerConfigEnvironmentIds } from "@/vendor/t3code-app/apps/web/src/state/entities";

export function useSupportsMultiplePullRequests(environmentId: EnvironmentId | null): boolean {
  const configuredEnvironmentIds = useServerConfigEnvironmentIds();
  return environmentId !== null && configuredEnvironmentIds.has(environmentId);
}
