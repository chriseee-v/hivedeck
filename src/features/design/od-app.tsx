import { useEffect } from "react";
import { App } from "@/vendor/open-design/apps/web/src/App";
import { I18nProvider } from "@/vendor/open-design/apps/web/src/i18n";
import { AnalyticsProvider } from "@/vendor/open-design/apps/web/src/analytics/provider";
import { fetchModels, runPrompt } from "@/lib/opencode";
import { uid } from "@/lib/store";

// Full upstream Open Design web app (exact App + providers + theme CSS),
// mounted in-process. Transport boundary only: the daemon REST surface
// (/api/*) is served from local state, and generation runs execute through
// the local OpenCode CLI. Every component is byte-identical upstream code.

interface LocalProject {
  id: string;
  name: string;
  kind: string;
  createdAt: string;
  updatedAt: string;
  metadata?: Record<string, unknown>;
}

const SEED_PROJECT: LocalProject = {
  id: "demo-homepage",
  name: "Homepage redesign — V3",
  kind: "web",
  createdAt: new Date(Date.now() - 86400e3).toISOString(),
  updatedAt: new Date().toISOString(),
  metadata: {},
};

const SEED_HTML = `<!doctype html><html><head><meta charset="utf-8"><style>body{font-family:system-ui;margin:0;background:#0d212c;color:#fff}main{max-width:880px;margin:0 auto;padding:64px 24px}h1{font-size:40px}button{background:#351d22;color:#fff;border:1px solid #ff4438;border-radius:5px;padding:12px 40px}</style></head><body><main><h1>Homepage redesign — V3</h1><p>Seed artifact in Open Design. Generate from chat to replace it.</p><button type="button">Get started</button></main></body></html>`;

function loadProjects(): LocalProject[] {
  try {
    const raw = localStorage.getItem("hd.od.projects");
    if (raw) return JSON.parse(raw) as LocalProject[];
  } catch {}
  return [SEED_PROJECT];
}

function saveProjects(projects: LocalProject[]) {
  try {
    localStorage.setItem("hd.od.projects", JSON.stringify(projects));
  } catch {}
}

interface LocalRun {
  id: string;
  status: "running" | "completed" | "failed";
  output: string;
  error?: string | undefined;
}

interface ApiBody {
  name?: string;
  kind?: string;
  title?: string;
  content?: string;
  text?: string;
  message?: string;
  prompt?: string;
  input?: string;
  [key: string]: unknown;
}
const runs = new Map<string, LocalRun>();

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

const SKILL_CATALOG = [
  { id: "critique", name: "Critique", description: "Review and improve an artifact" },
  { id: "tweaks", name: "Tweaks", description: "Apply focused design iterations" },
  { id: "saas-landing", name: "SaaS landing", description: "Landing page prototype" },
  { id: "dashboard", name: "Dashboard", description: "Data dashboard prototype" },
  { id: "live-artifact", name: "Live artifact", description: "Interactive artifact" },
];

async function handleApi(url: string, init?: RequestInit): Promise<Response | null> {
  const u = new URL(url, window.location.origin);
  const path = u.pathname;
  if (!path.startsWith("/api/")) return null;
  const method = (init?.method ?? "GET").toUpperCase();
  const body: ApiBody = (() => {
    try {
      return init?.body ? (JSON.parse(String(init.body)) as ApiBody) : {};
    } catch {
      return {};
    }
  })();

  if (path === "/api/health") return json({ ok: true, version: "hivedeck-host" });

  if (path === "/api/projects") {
    if (method === "POST") {
      const project: LocalProject = {
        id: uid("project"),
        name: String(body.name ?? "Untitled project"),
        kind: String(body.kind ?? "web"),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        metadata: {},
      };
      saveProjects([project, ...loadProjects()]);
      return json(project, 201);
    }
    return json({ projects: loadProjects() });
  }

  const projectMatch = path.match(/^\/api\/projects\/([^/]+)(?:\/(.+))?$/);
  if (projectMatch) {
    const id = decodeURIComponent(projectMatch[1] ?? "");
    const rest = projectMatch[2] ?? "";
    const projects = loadProjects();
    const project = projects.find((p) => p.id === id);
    if (!rest && method === "GET") {
      return project ? json(project) : json({ error: "project not found" }, 404);
    }
    if (rest === "files" && method === "GET") {
      return json({
        files: [
          { name: "index.html", path: "index.html", type: "file", size: SEED_HTML.length },
        ],
      });
    }
    if ((rest.startsWith("raw/") || rest.includes("/files/")) && method === "GET") {
      return new Response(SEED_HTML, {
        status: 200,
        headers: { "Content-Type": "text/html; charset=utf-8" },
      });
    }
    if (rest === "conversations" && method === "GET") return json({ conversations: [] });
    if (rest === "conversations" && method === "POST") {
      return json({
        id: uid("conv"),
        projectId: id,
        title: String(body.title ?? "New conversation"),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }, 201);
    }
    if (rest.endsWith("/messages") && method === "GET") return json({ messages: [] });
    if (rest.endsWith("/messages") && method === "POST") {
      return json(
        {
          id: uid("msg"),
          role: "user",
          content: String(body.content ?? body.text ?? ""),
          createdAt: new Date().toISOString(),
        },
        201,
      );
    }
    if (rest === "deployments") return json({ deployments: [] });
    if (rest === "media/tasks") return json({ tasks: [] });
    return json({});
  }

  if (path.startsWith("/api/skills")) {
    return json({ skills: SKILL_CATALOG });
  }
  if (path.startsWith("/api/design-templates") || path.startsWith("/api/templates")) {
    const templates = SKILL_CATALOG.map((s) => ({ ...s, mode: "prototype" }));
    return json({ templates, skills: templates });
  }
  if (path.startsWith("/api/design-systems")) {
    const systems = [
      "linear-app", "vercel", "stripe", "supabase", "notion", "figma", "github",
      "default", "minimal", "modern", "dashboard", "enterprise", "brutalism",
      "glassmorphism", "editorial", "luxury", "claude", "cursor", "openai",
      "opencode-ai", "nvidia", "ollama", "huggingface", "raycast", "mintlify",
    ].map((id) => ({ id, name: id, description: `${id} design system` }));
    return json({ systems, designSystems: systems });
  }
  if (path.startsWith("/api/brands")) return json({ brands: [] });
  if (path.startsWith("/api/library")) return json({ items: [], assets: [] });
  if (path.startsWith("/api/memory")) return json({ items: [], memories: [] });
  if (path.startsWith("/api/agents")) {
    return json({ agents: [{ id: "opencode", name: "OpenCode", available: true }] });
  }
  if (path.startsWith("/api/models") || path.includes("/gateway/models")) {
    const { models } = await fetchModels();
    return json({
      models: models.map((id) => ({
        id,
        label: id.split("/").pop() ?? id,
        provider: id.split("/")[0] ?? "",
      })),
    });
  }
  if (path.startsWith("/api/settings") || path.startsWith("/api/config")) {
    return json({ settings: {}, config: {} });
  }
  if (path.startsWith("/api/runs")) {
    const runMatch = path.match(/\/api\/runs\/([^/]+)/);
    if (method === "POST" && !runMatch) {
      const id = uid("run");
      const prompt = String(body.prompt ?? body.message ?? body.input ?? "");
      const run: LocalRun = { id, status: "running", output: "" };
      runs.set(id, run);
      runPrompt(
        [
          "You are Open Design's generator. Create ONE complete self-contained HTML file for this brief and reply with ONLY a ```html code block:",
          "",
          prompt,
        ].join("\n"),
        { title: "Open Design run" },
        (e) => {
          if (e.type === "text" && e.text) run.output += e.text;
          if (e.type === "done") run.status = "completed";
          if (e.type === "error") {
            run.status = "failed";
            run.error = e.error;
          }
        },
      );
      return json({ id, runId: id, status: "running", run }, 201);
    }
    if (runMatch) {
      const run = runs.get(decodeURIComponent(runMatch[1] ?? ""));
      if (run) return json(run);
    }
    return json({ runs: [...runs.values()] });
  }
  if (path.startsWith("/api/chat")) {
    const prompt = String(body.message ?? body.prompt ?? body.content ?? "");
    const text = await new Promise<string>((resolve) => {
      let out = "";
      runPrompt(prompt || "Hello", {}, (e) => {
        if (e.type === "text" && e.text) out += e.text;
        if (e.type === "done" || e.type === "error") resolve(out);
      });
    });
    return json({
      message: { role: "assistant", content: [{ type: "text", text }] },
      text,
    });
  }
  if (method === "GET") return json({});
  return json({ ok: true });
}

export function ODFullApp() {
  // Upstream EntryShell defaults its nav rail collapsed (0-wide track, labels
  // hidden). Seed its persisted preference open before first mount so the
  // Design tab opens with the full Open Design sidebar, as upstream shows it.
  try {
    window.localStorage.setItem("od.entry.railOpen", "true");
  } catch {}
  useEffect(() => {
    // Same stylesheet set as upstream app/layout.tsx globals.
    void Promise.all([
      import("@excalidraw/excalidraw/index.css"),
      import("@/vendor/open-design/apps/web/src/index.css"),
      import("@/vendor/open-design/apps/web/src/styles/home/index.css"),
      import("@/vendor/open-design/apps/web/src/components/TestCampaignModal.module.css"),
      import("@/vendor/open-design/apps/web/src/components/HoverTouchpointOverlay.module.css"),
      import("@/vendor/open-design/apps/web/src/components/ProductionCampaignBadge.module.css"),
      import("@/vendor/open-design/apps/web/src/components/OnboardingWelcome.module.css"),
    ]).catch(() => undefined);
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
    };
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
