import { useEffect, useState } from "react";

/** localStorage-backed state, safe during SSR (hydrates with initial value). */
export function useStored<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(initial);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(key);
      if (raw != null) setValue(JSON.parse(raw) as T);
    } catch {
      /* storage unavailable */
    }
    setHydrated(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* storage full/blocked */
    }
  }, [key, value, hydrated]);

  return [value, setValue] as const;
}

/**
 * Mirror a generated OD artifact to the dev/SSR server so OD's preview
 * iframe (real navigation to /api/projects/:id/raw/…, which bypasses the
 * renderer fetch shim) can be served the HTML. Fire-and-forget; silently
 * no-ops when there is no server (production file:// mode).
 */
export function beaconArtifact(projectId: string, html: string) {
  try {
    navigator.sendBeacon(
      `/__hd/artifacts/${encodeURIComponent(projectId)}`,
      new Blob([html], { type: "text/html" }),
    );
  } catch {
    /* no server in this runtime */
  }
}

export const uid = (prefix = "id") =>
  `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export const nowTime = () =>
  new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" }).format(new Date());
