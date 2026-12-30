import { useEffect } from "react";
// Static global styles (same set as upstream app/layout.tsx). Dynamic
// imports in an effect painted unstyled HTML first on every mount.
import "@excalidraw/excalidraw/index.css";
import "@/vendor/open-design/apps/web/src/index.css";
import "@/vendor/open-design/apps/web/src/styles/home/index.css";
import "@/vendor/open-design/apps/web/src/components/TestCampaignModal.module.css";
import "@/vendor/open-design/apps/web/src/components/HoverTouchpointOverlay.module.css";
import "@/vendor/open-design/apps/web/src/components/ProductionCampaignBadge.module.css";
import "@/vendor/open-design/apps/web/src/components/OnboardingWelcome.module.css";
import { App } from "@/vendor/open-design/apps/web/src/App";
import { I18nProvider } from "@/vendor/open-design/apps/web/src/i18n";
import { AnalyticsProvider } from "@/vendor/open-design/apps/web/src/analytics/provider";

// Full upstream Open Design web app (exact App + providers + theme CSS),
// mounted in-process. Backend is the REAL upstream daemon: Electron main
// spawns it from the vendored workspace (apps/daemon dist) on port 7456,
// and the Vite dev server proxies /api, /artifacts and /frames to it —
// the same topology as upstream's own next.config.ts rewrites. No fetch
// interception, no shimmed APIs: projects, runs, agents, skills, design
// systems and plugins are all served by the daemon itself.

function toBase64Utf8(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

export function ODFullApp() {
  // Upstream EntryShell defaults its nav rail collapsed (0-wide track, labels
  // hidden). Seed its persisted preference open before first mount so the
  // Design tab opens with the full Open Design sidebar, as upstream shows it.
  try {
    window.localStorage.setItem("od.entry.railOpen", "true");
    // Seed OD's persisted config as onboarded with OpenCode selected, so
    // first paint skips both the "Loading workspace…" gate and the
    // first-run Local Agent onboarding (which dead-ended on "No agents
    // detected yet" before the agents stream settled).
    const raw = window.localStorage.getItem("open-design:config");
    const existing = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    window.localStorage.setItem(
      "open-design:config",
      JSON.stringify({
        ...existing,
        onboardingCompleted: true,
        agentId:
          typeof existing["agentId"] === "string" && existing["agentId"]
            ? existing["agentId"]
            : "opencode",
      }),
    );
  } catch {}
  useEffect(() => {
    // One-time migration: projects/artifacts created by earlier builds in
    // localStorage (hd.od.*) are imported into the real daemon so existing
    // delegated work shows up in the Design tab.
    void (async () => {
      try {
        if (localStorage.getItem("hd.od.migrated-v2")) return;
        const locals = JSON.parse(localStorage.getItem("hd.od.projects") || "[]") as Array<{
          id: string;
          name: string;
          metadata?: Record<string, unknown>;
        }>;
        if (!Array.isArray(locals) || !locals.length) return;
        const listResp = await fetch("/api/projects");
        if (!listResp.ok) return;
        const lj = (await listResp.json().catch(() => null)) as Record<string, unknown> | null;
        const existingList = (lj?.["projects"] ?? lj?.["data"] ?? []) as Array<{
          name?: string;
        }>;
        const existingNames = new Set(existingList.map((p) => p?.name).filter(Boolean));
        let failed = false;
        for (const p of locals) {
          if (!p?.name || existingNames.has(p.name)) continue;
          const cr = await fetch("/api/projects", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id: p.id, name: p.name, metadata: p.metadata || { via: "chat" } }),
          });
          if (!cr.ok) {
            failed = true;
            continue;
          }
          const cj = (await cr.json().catch(() => null)) as Record<string, unknown> | null;
          const proj = (cj?.["project"] ?? cj?.["data"] ?? cj) as
            | Record<string, unknown>
            | undefined;
          const daemonId = typeof proj?.["id"] === "string" ? proj["id"] : undefined;
          const html = localStorage.getItem(`hd.od.files.${p.id}`);
          if (daemonId && html) {
            await fetch(`/api/projects/${daemonId}/files`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                name: "index.html",
                content: toBase64Utf8(html),
                encoding: "base64",
              }),
            }).catch(() => null);
          }
        }
        // Only mark done when every import landed; failures retry next mount.
        if (!failed) localStorage.setItem("hd.od.migrated-v2", new Date().toISOString());
      } catch {}
    })();
  }, []);

  return (
    <div className="od-host-root flex min-h-0 flex-1 flex-col overflow-hidden">
      <I18nProvider>
        <AnalyticsProvider>
          <App />
        </AnalyticsProvider>
      </I18nProvider>
    </div>
  );
}
