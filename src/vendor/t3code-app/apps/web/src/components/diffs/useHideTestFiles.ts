// @ts-nocheck
import * as Schema from "effect/Schema";

import { useLocalStorage } from "@/vendor/t3code-app/apps/web/src/hooks/useLocalStorage";

const HIDE_TEST_FILES_STORAGE_KEY = "t3code.diffHideTestFiles";

export function useHideTestFiles() {
  return useLocalStorage(HIDE_TEST_FILES_STORAGE_KEY, false, Schema.Boolean);
}
