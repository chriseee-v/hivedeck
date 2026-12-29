// @ts-nocheck
// @ts-nocheck
import * as AzureDevOps from "@/vendor/t3code-app/packages/source-control-azure-devops/src/shared/definition";
import * as Bitbucket from "@/vendor/t3code-app/packages/source-control-bitbucket/src/shared/definition";
import * as BitbucketDataCenter from "@/vendor/t3code-app/packages/source-control-bitbucket-data-center/src/shared/definition";
import { makeSourceControlDefinitionRegistry } from "@/vendor/t3code-app/packages/source-control-core/src/shared/definition";
import * as CursorOrigin from "@/vendor/t3code-app/packages/source-control-cursor-origin/src/shared/definition";
import * as Forgejo from "@/vendor/t3code-app/packages/source-control-forgejo/src/shared/definition";
import * as GitCafe from "@/vendor/t3code-app/packages/source-control-gitcafe/src/shared/definition";
import * as GitHub from "@/vendor/t3code-app/packages/source-control-github/src/shared/definition";
import * as GitLab from "@/vendor/t3code-app/packages/source-control-gitlab/src/shared/definition";
import * as TanStackSource from "@/vendor/t3code-app/packages/source-control-tanstack-source/src/shared/definition";

export { canonicalizePullRequestUrl as canonicalizeGitCafePullRequestUrl } from "@/vendor/t3code-app/packages/source-control-gitcafe/src/shared/definition";

/**
 * GitHub comes first as the client default for unknown hosts. GitCafe, TanStack Source and Origin
 * claim URLs first: GitHub and Forgejo accept the same routes on any hostname. GitLab's `/-/` routes
 * claim before GitHub's, which a nested project path can also match. TanStack Source is a
 * private beta: every reader knows its URLs, and only a server with its flag on offers the forge.
 */
export const builtInSourceControlDefinitions = makeSourceControlDefinitionRegistry(
  [
    GitHub.definition,
    CursorOrigin.definition,
    GitLab.definition,
    GitCafe.definition,
    TanStackSource.definition,
    Forgejo.definition,
    Bitbucket.definition,
    BitbucketDataCenter.definition,
    AzureDevOps.definition,
  ],
  {
    claimChangeRequestUrlsFirst: [
      GitCafe.definition.kind,
      TanStackSource.definition.kind,
      CursorOrigin.definition.kind,
      AzureDevOps.definition.kind,
      GitLab.definition.kind,
    ],
    recognizeRemotesIn: [
      GitCafe.definition.kind,
      TanStackSource.definition.kind,
      CursorOrigin.definition.kind,
      Forgejo.definition.kind,
      GitHub.definition.kind,
      GitLab.definition.kind,
      AzureDevOps.definition.kind,
      // Bitbucket Cloud also claims self-hosted names, for a server too old to tell them apart.
      BitbucketDataCenter.definition.kind,
      Bitbucket.definition.kind,
    ],
  },
);
