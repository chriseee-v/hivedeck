import { useEffect, useState } from "react";
import AuthenticatedApp from "@/vendor/nerve/src/features/auth/AuthenticatedApp";
import { ErrorBoundary } from "@/vendor/nerve/src/components/ErrorBoundary";
import { BackNavigationProvider } from "@/vendor/nerve/src/pwa/BackNavigationProvider";
import { applyTheme, loadStoredTheme } from "@/vendor/nerve/src/lib/themes";
import { loadPlexFonts } from "@/vendor/nerve/src/lib/fonts";
// Static (not effect-dynamic): a rejected dynamic CSS import in Electron
// left Nerve permanently unstyled (raw stacked text). Static import rides
// the chunk and applies before first paint, like OD's globals.
import "@/vendor/nerve/src/index.css";
import { getGatewayHost, setGatewayHost } from "@/vendor/nerve/src/contexts/GatewayContext";
import { fetchModelCatalog, fetchModels, type ModelCatalogEntry } from "@/lib/opencode";
import OD_SKILLS_INDEX from "@/vendor/open-design-data/skills.json";
import { uid } from "@/lib/store";
import type { ThreadsApi } from "@/lib/threads";

// Full upstream Nerve application (exact App + providers + theme), mounted
// in-process. Transport boundary only:
// - GatewayContext: OpenCode CLI threads behind the OpenClaw RPC surface
// - fetch interceptor below: Nerve server REST (/api/*) over local state

type LocalCard = {
  id: string;
  title: string;
  detail?: string;
  lane: "backlog" | "doing" | "review" | "done";
  source: string;
};

type LocalCron = {
  id: string;
  name: string;
  prompt: string;
  preset: "hourly" | "daily9" | "weekday9" | "weeklyMon9";
  enabled: boolean;
  lastRun?: number;
  nextRun?: number;
};

const LANE_TO_STATUS: Record<LocalCard["lane"], string> = {
  backlog: "backlog",
  doing: "in-progress",
  review: "review",
  done: "done",
};
const STATUS_TO_LANE: Record<string, LocalCard["lane"]> = {
  backlog: "backlog",
  todo: "backlog",
  "in-progress": "doing",
  review: "review",
  done: "done",
  cancelled: "backlog",
};

function loadCards(): LocalCard[] {
  try {
    const raw = localStorage.getItem("hd.kanban.v1");
    return raw ? (JSON.parse(raw) as LocalCard[]) : [];
  } catch {
    return [];
  }
}
function saveCards(cards: LocalCard[]) {
  try {
    localStorage.setItem("hd.kanban.v1", JSON.stringify(cards));
  } catch {}
}
function loadCrons(): LocalCron[] {
  try {
    const raw = localStorage.getItem("hd.crons.v1");
    return raw ? (JSON.parse(raw) as LocalCron[]) : [];
  } catch {
    return [];
  }
}
function saveCrons(crons: LocalCron[]) {
  try {
    localStorage.setItem("hd.crons.v1", JSON.stringify(crons));
  } catch {}
}

function toTask(card: LocalCard, index: number) {
  return {
    id: card.id,
    title: card.title,
    ...(card.detail ? { description: card.detail } : {}),
    status: LANE_TO_STATUS[card.lane],
    priority: "normal",
    createdBy: "operator",
    createdAt: 0,
    updatedAt: 0,
    version: 1,
    assignee:
      card.source === "You"
        ? "operator"
        : card.source === "Design Critic"
          ? "agent:design-critic"
          : card.source === "Workflow Scout"
            ? "agent:workflow-scout"
            : "agent:opencode",
    labels: [] as string[],
    columnOrder: index,
    feedback: [] as unknown[],
  };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

async function modelSettingsView() {
  const { models } = await fetchModels();
  const catalog = getGatewayHost()?.modelCatalog;
  const defaultModel = models[0] ?? null;
  const choice = (model: string | null) => ({ model, effort: null });
  return {
    everyone: { main: choice(defaultModel), sub: choice(null) },
    agents: [
      { id: "opencode", name: "OpenCode", main: choice(defaultModel), sub: choice(null), chat: null, modelEfforts: {} },
      { id: "design-critic", name: "Design Critic", main: choice(defaultModel), sub: choice(null), chat: null, modelEfforts: {} },
      { id: "workflow-scout", name: "Workflow Scout", main: choice(defaultModel), sub: choice(null), chat: null, modelEfforts: {} },
    ],
    crons: loadCrons().map((c) => ({
      id: c.id,
      name: c.name,
      agentId: "opencode",
      enabled: c.enabled,
      running: false,
      lastStatus: null,
      schedule: { kind: "every", expr: c.preset },
      nextRunAtMs: c.enabled ? (c.nextRun ?? null) : null,
      model: defaultModel,
      effort: null,
    })),
    otherCrons: 0,
    models: (catalog?.length ? catalog : models.map((id) => ({ id }))).map((m) => {
      const entry = m as ModelCatalogEntry;
      const bare = "label" in entry && entry.label ? entry.label : entry.id.split("/").pop() ?? entry.id;
      return {
        id: entry.id,
        label: bare,
        ...(entry.name ? { name: entry.name } : {}),
        ...("provider" in entry && entry.provider ? { provider: entry.provider } : {}),
        ...(entry.providerName ? { providerName: entry.providerName } : {}),
        ...(entry.runtime ? { runtime: entry.runtime } : {}),
        levels: (entry.thinkingLevels ?? []).map((l) => l.id).filter((l) => l !== "off"),
        ...(entry.thinkingDefault ? { thinkingDefault: entry.thinkingDefault } : {}),
      };
    }),
    modelEfforts: {},
    settled: true,
    partial: false,
  };
}

async function handleApi(url: string, init?: RequestInit): Promise<Response | null> {
  const u = new URL(url, window.location.origin);
  const path = u.pathname;
  if (!path.startsWith("/api/")) return null;
  const method = (init?.method ?? "GET").toUpperCase();
  interface ApiBody {
    title?: string;
    description?: string;
    status?: string;
    targetStatus?: string;
    enabled?: boolean;
    changes?: unknown[];
    [key: string]: unknown;
  }
  const body: ApiBody = (() => {
    try {
      return init?.body ? (JSON.parse(String(init.body)) as ApiBody) : {};
    } catch {
      return {};
    }
  })();

  if (path.endsWith("/api/auth/status")) {
    return json({ authEnabled: false, authenticated: true, ok: true });
  }
  if (path.includes("/api/auth/")) {
    return json({ ok: true, authenticated: true });
  }
  if (path.endsWith("/api/server-info")) {
    return json({ ok: true, version: "hivedeck-host", gatewayVersion: "host" });
  }
  if (path.includes("/api/gateway/models")) {
    // Served locally in Nerve's gateway catalog shape from the OpenCode
    // provider catalog (the real nerve server would ask the absent
    // OpenClaw gateway for these).
    const catalog = getGatewayHost()?.modelCatalog;
    if (catalog?.length) {
      return json({
        models: catalog.map((m) => ({
          id: m.id,
          label: m.label,
          ...(m.name ? { name: m.name } : {}),
          provider: m.provider,
          ...(m.providerName ? { providerName: m.providerName } : {}),
          ...(m.runtime ? { runtime: m.runtime } : {}),
          ...(m.thinkingLevels?.length ? { thinkingLevels: m.thinkingLevels } : {}),
          ...(m.thinkingDefault ? { thinkingDefault: m.thinkingDefault } : {}),
          reasoning: m.reasoning ?? false,
        })),
      });
    }
    const { models } = await fetchModels();
    return json({
      models: models.map((id) => ({
        id,
        label: id.split("/").pop() ?? id,
        provider: id.split("/")[0] ?? "",
        runtime: { id: "opencode", label: "OpenCode" },
      })),
    });
  }
  if (path.includes("/api/gateway/session-info")) {
    const { models } = await fetchModels();
    return json({ model: models[0], modelProvider: "opencode", thinking: "" });
  }
  if (path.endsWith("/api/model-settings")) {
    if (method === "POST") {
      const changes = Array.isArray(body.changes) ? body.changes : [];
      return json({ ok: true, results: changes.map(() => ({ ok: true })) });
    }
    return json({ ok: true, ...(await modelSettingsView()) });
  }
  if (path.startsWith("/api/kanban/tasks")) {
    const cards = loadCards();
    const idMatch = path.match(/\/api\/kanban\/tasks\/([^/]+)(?:\/(.+))?$/);
    if (method === "GET" && !idMatch) {
      const items = cards.map(toTask);
      return json({
        items,
        hasMore: false,
        total: items.length,
        offset: 0,
        config: {
          columns: [
            { key: "backlog", title: "Backlog", visible: true },
            { key: "todo", title: "To do", visible: true },
            { key: "in-progress", title: "In progress", visible: true },
            { key: "review", title: "Review", visible: true },
            { key: "done", title: "Done", visible: true },
          ],
          defaults: { status: "todo", priority: "normal" },
          proposalPolicy: "confirm",
        },
      });
    }
    if (method === "POST" && !idMatch) {
      const card: LocalCard = {
        id: uid("card"),
        title: String(body.title ?? "Untitled task"),
        ...(typeof body.description === "string" && body.description
          ? { detail: body.description }
          : {}),
        lane:
          STATUS_TO_LANE[String(body.status ?? "todo")] === "backlog"
            ? "backlog"
            : (STATUS_TO_LANE[String(body.status ?? "backlog")] ?? "backlog"),
        source: "You",
      };
      const next = [card, ...cards];
      saveCards(next);
      return json(toTask(card, 0), 201);
    }
    if (idMatch) {
      const id = decodeURIComponent(idMatch[1] ?? "");
      const action = idMatch[2] ?? "";
      const card = cards.find((c) => c.id === id);
      if (!card) return json({ error: "task not found" }, 404);
      if (action === "reorder" && method === "POST") {
        const lane = STATUS_TO_LANE[String(body.targetStatus ?? card.lane)] ?? card.lane;
        const next = cards.map((c) => (c.id === id ? { ...c, lane } : c));
        saveCards(next);
        return json(toTask({ ...card, lane }, 0));
      }
      if (action === "execute" && method === "POST") {
        const api = getGatewayHost()?.threadsApi;
        if (api) {
          api.createThread({
            title: card.title,
            prompt: card.detail ?? card.title,
          });
        }
        const next = cards.map((c) => (c.id === id ? { ...c, lane: "doing" as const } : c));
        saveCards(next);
        return json(toTask({ ...card, lane: "doing" }, 0));
      }
      if (action === "approve" && method === "POST") {
        const next = cards.map((c) => (c.id === id ? { ...c, lane: "done" as const } : c));
        saveCards(next);
        return json(toTask({ ...card, lane: "done" }, 0));
      }
      if (action === "reject" && method === "POST") {
        const next = cards.map((c) => (c.id === id ? { ...c, lane: "backlog" as const } : c));
        saveCards(next);
        return json(toTask({ ...card, lane: "backlog" }, 0));
      }
      if (method === "GET") return json(toTask(card, 0));
      if (method === "DELETE") {
        saveCards(cards.filter((c) => c.id !== id));
        return json({ ok: true });
      }
      if (method === "PATCH" || method === "POST") {
        const updated: LocalCard = {
          ...card,
          ...(typeof body.title === "string" ? { title: body.title } : {}),
          ...(typeof body.description === "string"
            ? { detail: body.description }
            : {}),
          ...(typeof body.status === "string"
            ? { lane: STATUS_TO_LANE[body.status] ?? card.lane }
            : {}),
        };
        saveCards(cards.map((c) => (c.id === id ? updated : c)));
        return json(toTask(updated, 0));
      }
    }
    return json({ items: [], hasMore: false, total: 0, offset: 0 });
  }
  if (path.startsWith("/api/kanban/proposals")) {
    return json({ items: [], hasMore: false, total: 0, offset: 0 });
  }
  if (path.startsWith("/api/crons")) {
    const crons = loadCrons();
    const runMatch = path.match(/\/api\/crons\/([^/]+)\/(run|toggle)$/);
    if (runMatch && method === "POST") {
      const cron = crons.find((c) => c.id === decodeURIComponent(runMatch[1] ?? ""));
      if (cron) {
        if (runMatch[2] === "run") {
          getGatewayHost()?.threadsApi.createThread({
            title: cron.name,
            prompt: cron.prompt,
          });
          saveCrons(
            crons.map((c) =>
              c.id === cron.id ? { ...c, lastRun: Date.now() } : c,
            ),
          );
        } else {
          saveCrons(
            crons.map((c) =>
              c.id === cron.id
                ? { ...c, enabled: typeof body.enabled === "boolean" ? body.enabled : !c.enabled }
                : c,
            ),
          );
        }
      }
      return json({ ok: true });
    }
    return json({
      ok: true,
      result: crons.map((c) => ({
        id: c.id,
        name: c.name,
        enabled: c.enabled,
        scheduleKind: "cron",
        schedule: c.preset,
        payloadKind: "agentTurn",
        runsAgent: true,
        message: c.prompt,
        agentId: "opencode",
        effectiveAgentId: "opencode",
        nextRun: c.nextRun ? new Date(c.nextRun).toISOString() : undefined,
        lastRun: c.lastRun ? new Date(c.lastRun).toISOString() : undefined,
      })),
    });
  }
  if (path.includes("/api/sessions/hidden")) return json({ hidden: [], ok: true });
  if (path.includes("/api/workspace/identity")) return json({});
  if (path.includes("/api/attention/summaries")) return json({ summaries: {} });
  if (path.includes("/api/attention/day-summary")) return json({ summary: "" });
  if (path.includes("/api/attention/later")) return json({ items: [], ok: true });
  if (path.includes("/api/attention/seen")) return json({ seen: [] });
  if (path.includes("/api/skills")) {
    // Real server shells out to the absent `openclaw` CLI for these; serve
    // the Open Design skill registry in Nerve's skills shape instead.
    const skills = (OD_SKILLS_INDEX as unknown as Array<Record<string, unknown>>).map((s) => ({
      name: String(s["name"] ?? s["id"] ?? ""),
      description: String(s["description"] ?? ""),
      emoji: "",
      eligible: true,
      disabled: false,
      blockedByAllowlist: false,
      source: "open-design",
      bundled: true,
    }));
    return json({ ok: true, skills });
  }
  if (path.includes("/api/notes") || path.includes("/api/scratchpad")) return json([]);
  if (path.includes("/api/files") || path.includes("/api/workspace")) return json({ files: [], entries: [] });
  if (path.includes("/api/calls")) return json({ ok: true, calls: [] });
  return json({ error: "not available in host" }, 404);
}

export function NerveFullApp({ threadsApi }: { threadsApi: ThreadsApi }) {
  // Upstream Nerve reads the bare __APP_VERSION__ global their Vite config
  // defines; provide it on window before the exact app renders.
  if (typeof window !== "undefined") {
    (window as unknown as { __APP_VERSION__?: string }).__APP_VERSION__ ??= "hivedeck-1.0.0";
  }
  const [models, setModels] = useState<string[]>([]);

  const [modelCatalog, setModelCatalog] = useState<ModelCatalogEntry[]>([]);

  useEffect(() => {
    let alive = true;
    void fetchModels().then((r) => {
      if (alive) setModels(r.models);
    });
    void fetchModelCatalog().then((c) => {
      if (alive) setModelCatalog(c);
    });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    // Nerve server starts lazily on first Agents/Activity visit rather
    // than at app launch (saves its ~74 MB baseline when unused).
    const bridge = (
      window as unknown as { hiveDeck?: { ensureNerveServer?: () => Promise<unknown> } }
    ).hiveDeck;
    void bridge?.ensureNerveServer?.()?.catch(() => undefined);
  }, []);

  useEffect(() => {
    const model = threadsApi.threads[0]?.model ?? models[0];
    setGatewayHost({
      threadsApi,
      ...(model ? { model } : {}),
      models,
      modelCatalog,
    });
  }, [models, threadsApi, modelCatalog]);

  useEffect(() => {
    applyTheme(loadStoredTheme());
    // applyTheme also writes data-theme/world + color-scheme on <html>.
    // Host tokens are !important-shielded against its inline vars, but
    // data-theme would flip the vendored Open Design theme (its dark tokens
    // key off [data-theme="dark"]) — keep those attributes host-owned.
    delete document.documentElement.dataset["theme"];
    delete document.documentElement.dataset["world"];
    document.documentElement.style.removeProperty("color-scheme");
    loadPlexFonts();

    const originalFetch = window.fetch.bind(window);
    const patched = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const rawUrl =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.href
            : input.url;
      let parsed: URL | null = null;
      try {
        parsed = new URL(rawUrl, window.location.origin);
      } catch {}
      const apiPath = parsed?.pathname ?? "";
      const activeView = (
        window as unknown as { __hdActiveView?: string }
      ).__hdActiveView;
      const nerveActive = activeView === "automations" || activeView === "activity";
      const designActive = activeView === "design";
      const isApi = apiPath.startsWith("/api/");
      // Clearly Open Design paths (Nerve's frontend never HTTP-fetches
      // these — it uses gateway RPC): always pass through to the Vite
      // proxy / OD daemon, whatever tab is active. Without this, hidden
      // OD polls while Agents is active hit the Nerve server and poison
      // OD's cached lists with Nerve-shaped records (undefined titles ->
      // OD home crashed in inlineMentionToken on return to Design).
      const OD_ONLY_PREFIXES = [
        "/api/projects",
        "/api/runs",
        "/api/plugins",
        "/api/design-systems",
        "/api/design-templates",
        "/api/templates",
        "/api/library",
        "/api/brands",
        "/api/marketplaces",
        "/api/live-artifacts",
        "/api/connectors",
        "/api/mcp",
        "/api/media",
        "/api/routines",
        "/api/integrations",
        "/api/app-config",
        "/api/agents",
        "/api/memory",
        "/api/touchpoints",
      ];
      if (isApi && OD_ONLY_PREFIXES.some((p) => apiPath.startsWith(p))) {
        return originalFetch(input as never, init);
      }
      if (designActive && isApi) {
        // Design active: the OD daemon owns /api (shared paths like
        // /api/workspace and /api/skills included). Only Nerve-only
        // background polls — which OD never calls — get local stubs.
        const NERVE_BACKGROUND_ONLY = [
          "/api/calls",
          "/api/auth/",
          "/api/connect-defaults",
          "/api/transcribe/",
          "/api/upload-config",
          "/api/push/",
          "/api/attention/",
          "/api/voice",
          "/api/tokens",
        ];
        if (!NERVE_BACKGROUND_ONLY.some((p) => apiPath.startsWith(p))) {
          return originalFetch(input as never, init);
        }
      }
      // While Agents is the active tab, Nerve's HTTP backend is the real
      // upstream server (spawned by Electron main on 39217). OD keeps the
      // Vite proxy to its own daemon; catalog endpoints stay local because
      // the nerve server would ask the absent OpenClaw gateway for them.
      const localCatalogPath =
        apiPath.includes("/api/gateway/models") ||
        apiPath.includes("/api/model-settings") ||
        apiPath.includes("/api/skills") ||
        apiPath.startsWith("/api/crons") ||
        // Vendored frontend expects the older kanban shape (with config);
        // the current upstream server returns a leaner one and crashes it.
        apiPath.startsWith("/api/kanban/");
      if (nerveActive && isApi && !localCatalogPath) {
        try {
          const target = `http://localhost:39217${apiPath}${parsed?.search ?? ""}`;
          return await originalFetch(target, init);
        } catch {
          // Server unreachable: fall through to local shim responses.
        }
      }
      if (!nerveActive && isApi) {
        // Hidden Nerve (keep-alive) keeps polling its own routes; those
        // must never fall through to the Vite proxy (OD daemon) — they
        // 502/404 there and spam the console. Nerve-only prefixes get
        // quiet local stub answers; shared/OD routes pass through.
        const NERVE_ONLY_PREFIXES = [
          "/api/calls",
          "/api/auth/",
          "/api/connect-defaults",
          "/api/transcribe/",
          "/api/upload-config",
          "/api/workspace",
          "/api/attention/",
          "/api/crons",
          "/api/kanban/",
          "/api/memories",
          "/api/scratchpad",
          "/api/notes",
          "/api/beads",
          "/api/channels",
          "/api/tokens",
          "/api/chat-attachment",
          "/api/gateway/",
          "/api/files/",
          "/api/push/",
          "/api/model-settings",
          "/api/server-info",
          "/api/sessions",
          "/api/skills",
          "/api/voice",
        ];
        if (!NERVE_ONLY_PREFIXES.some((p) => apiPath.startsWith(p))) {
          return originalFetch(input as never, init);
        }
      }
      try {
        const handled = await handleApi(rawUrl, init);
        if (handled) return handled;
      } catch {
        // Fall through to the real fetch.
      }
      return originalFetch(input as never, init);
    };
    window.fetch = patched as typeof window.fetch;
    return () => {
      window.fetch = originalFetch;
      setGatewayHost(null);
    };
  }, []);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ErrorBoundary>
        <BackNavigationProvider>
          <AuthenticatedApp />
        </BackNavigationProvider>
      </ErrorBoundary>
    </div>
  );
}
