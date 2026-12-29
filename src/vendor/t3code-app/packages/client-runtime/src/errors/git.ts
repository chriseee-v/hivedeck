// @ts-nocheck
// @ts-nocheck
import { GitCommandError } from "@/vendor/t3code-app/packages/contracts/src/git";
import * as Schema from "effect/Schema";

const isGitCommandError = Schema.is(GitCommandError);

// Toasts clamp to a line or a few, so a Git failure shows its detail and reason
// rather than the message's internal operation and cwd prefix.
export function gitCommandErrorDetail(error: unknown): string | null {
  if (!isGitCommandError(error)) return null;
  return error.reason === undefined ? error.detail : `${error.detail} (${error.reason})`;
}
