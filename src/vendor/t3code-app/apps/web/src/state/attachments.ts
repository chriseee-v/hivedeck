// @ts-nocheck
import { createAttachmentEnvironmentAtoms } from "@/vendor/t3code-app/packages/client-runtime/src/state/attachments";

import { connectionAtomRuntime } from "../connection/runtime";

export const attachmentEnvironment = createAttachmentEnvironmentAtoms(connectionAtomRuntime);
