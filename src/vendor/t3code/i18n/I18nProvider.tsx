// @ts-nocheck
// @ts-nocheck
import { GTProvider, initializeGT } from "gt-react";
import { useSyncExternalStore, type ReactNode } from "react";

import { getFormattingLocale, subscribeI18n } from "./runtime";

// Host boundary: gt-react v12 requires an explicit initializeGT() call
// before GTProvider reads locale config (upstream T3 does this in its
// app entry). English-only host, initialized once at module load.
try {
  initializeGT({ defaultLocale: "en" });
} catch {
  // Already initialized by a previous module instance (HMR).
}

export function useFormattingLocale(): string | undefined {
  return useSyncExternalStore(subscribeI18n, getFormattingLocale);
}

export function I18nProvider({ children }: { readonly children: ReactNode }) {
  return <GTProvider>{children}</GTProvider>;
}
