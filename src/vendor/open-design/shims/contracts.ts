// @ts-nocheck
// @ts-nocheck
// Boundary shim for the vendored Open Design tree.
// Upstream @open-design/contracts root barrel carries the comment-identity
// bridge script and collab contract types. The preview bridge is unused
// unless comment mode is enabled, so the helper string is empty here and
// the collab type is structural only.

export const COMMENT_IDENTITY_HELPERS = '';

export const ANNOTATED_SELECTOR_HELPERS = '';

export interface WorkspaceCollabContext {
  [key: string]: unknown;
}
