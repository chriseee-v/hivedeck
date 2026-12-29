import { useEffect, useState } from "react";
import AuthenticatedApp from "@/vendor/nerve/src/features/auth/AuthenticatedApp";
import { ErrorBoundary } from "@/vendor/nerve/src/components/ErrorBoundary";
import { BackNavigationProvider } from "@/vendor/nerve/src/pwa/BackNavigationProvider";
import { applyTheme, loadStoredTheme } from "@/vendor/nerve/src/lib/themes";
import { loadPlexFonts } from "@/vendor/nerve/src/lib/fonts";
import { getGatewayHost, setGatewayHost } from "@/vendor/nerve/src/contexts/GatewayContext";
import { fetchModels } from "@/lib/opencode";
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
    models: models.map((id) => ({ id, label: id.split("/").pop() ?? id, levels: [] as string[] })),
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
    const { models } = await fetchModels();
    return json({
      models: models.map((id) => ({
        id,
        label: id.split("/").pop() ?? id,
        provider: id.split("/")[0] ?? "",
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
  if (path.includes("/api/skills")) return json({ skills: [] });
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

  useEffect(() => {
    let alive = true;
    void fetchModels().then((r) => {
      if (alive) setModels(r.models);
    });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const model = threadsApi.threads[0]?.model ?? models[0];
    setGatewayHost({
      threadsApi,
      ...(model ? { model } : {}),
      models,
    });
  }, [models, threadsApi]);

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
    void import("@/vendor/nerve/src/index.css");

    const originalFetch = window.fetch.bind(window);
    const patched = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      try {
        const rawUrl =
          typeof input === "string"
            ? input
            : input instanceof URL
              ? input.href
              : input.url;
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
