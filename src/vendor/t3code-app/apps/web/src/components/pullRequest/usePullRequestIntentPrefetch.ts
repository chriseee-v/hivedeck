// @ts-nocheck
import { useAtomMount } from "@effect/atom-react";
import type { EnvironmentId, ProjectId } from "@/vendor/t3code-app/packages/contracts/src/baseSchemas";
import * as Atom from "effect/reactivity/Atom";

import { useIntentTarget } from "@/vendor/t3code-app/apps/web/src/hooks/useIntentTarget";
import { pullRequestEnvironment } from "@/vendor/t3code-app/apps/web/src/state/pullRequests";

import { pullRequestPanelReference } from "./usePullRequestDetail";

const EMPTY_PREFETCH_ATOM = Atom.make(undefined);

interface PullRequestIntentTarget {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly host: string;
  readonly repository: string;
  readonly number: number;
}

/**
 * Reads the detail a row's panel will ask for once the pointer or focus rests on it, so the click
 * paints from it without eagerly fetching full activity payloads on row hover.
 */
export function usePullRequestIntentPrefetch(
  isListed: (target: PullRequestIntentTarget) => boolean,
) {
  const [target, setIntent] = useIntentTarget(isListed);
  const reference =
    target === null
      ? null
      : pullRequestPanelReference({ ...target, host: target.host.toLowerCase() });
  useAtomMount(
    target === null || reference === null
      ? EMPTY_PREFETCH_ATOM
      : pullRequestEnvironment.detail({
          environmentId: target.environmentId,
          input: { ...reference, allowStale: false },
        }),
  );
  return setIntent;
}
