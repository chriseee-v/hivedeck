import { useMemo, useRef, useState } from "react";
import {
  Code2,
  Download,
  LayoutTemplate,
  LoaderCircle,
  Monitor,
  Palette,
  Send,
  Smartphone,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { uid, useStored } from "@/lib/store";
import { isElectron, runPrompt } from "@/lib/opencode";
// Exact upstream Open Design preview modal (vendored verbatim). Its global
// CSS (tokens/primitives/composio/tools) is loaded lazily on Preview open so
// bare-element rules in those sheets never restyle the host app.
import { PreviewModal } from "@/vendor/open-design/apps/web/src/components/PreviewModal";

function loadPreviewCss() {
  return Promise.all([
    import("@/vendor/open-design/src/styles/tokens.css"),
    import("@/vendor/open-design/src/styles/primitives.css"),
    import("@/vendor/open-design/src/styles/share-tokens.css"),
    import("@/vendor/open-design/src/styles/entrance.css"),
    import("@/vendor/open-design/src/styles/viewer/composio.css"),
    import("@/vendor/open-design/src/styles/viewer/tools.css"),
  ]);
}

// Open Design tab (nexu-io/open-design), adapted to OpenCode-only:
// pick a design system + template + skill, prompt the local OpenCode CLI,
// get a single-file HTML artifact, preview it sandboxed, and export it.

const DESIGN_SYSTEMS = [
  "default",
  "linear-app",
  "vercel",
  "stripe",
  "supabase",
  "notion",
  "figma",
  "github",
  "raycast",
  "apple",
  "airbnb",
  "spotify",
  "discord",
  "slack",
  "shopify",
  "coinbase",
  "claude",
  "cursor",
  "openai",
  "opencode-ai",
  "minimal",
  "modern",
  "dashboard",
  "enterprise",
  "brutalism",
  "glassmorphism",
  "neon",
  "editorial",
  "luxury",
  "agentic",
] as const;

const TEMPLATES = [
  { id: "saas-landing", label: "SaaS landing", mode: "prototype" },
  { id: "open-design-landing", label: "Open Design landing", mode: "prototype" },
  { id: "kami-landing", label: "Kami landing", mode: "prototype" },
  { id: "pricing-page", label: "Pricing page", mode: "prototype" },
  { id: "waitlist-page", label: "Waitlist page", mode: "prototype" },
  { id: "dashboard", label: "Dashboard", mode: "prototype" },
  { id: "live-dashboard", label: "Live dashboard", mode: "prototype" },
  { id: "github-dashboard", label: "GitHub dashboard", mode: "prototype" },
  { id: "mobile-app", label: "Mobile app", mode: "prototype" },
  { id: "mobile-onboarding", label: "Mobile onboarding", mode: "prototype" },
  { id: "web-prototype", label: "Web prototype", mode: "prototype" },
  { id: "wireframe-greybox", label: "Wireframe (greybox)", mode: "prototype" },
  { id: "kanban-board", label: "Kanban board", mode: "prototype" },
  { id: "invoice", label: "Invoice", mode: "template" },
  { id: "blog-post", label: "Blog post", mode: "template" },
  { id: "docs-page", label: "Docs page", mode: "template" },
  { id: "team-okrs", label: "Team OKRs", mode: "template" },
  { id: "weekly-update", label: "Weekly update", mode: "template" },
  { id: "meeting-notes", label: "Meeting notes", mode: "template" },
  { id: "email-marketing", label: "Email marketing", mode: "template" },
] as const;

const SKILLS = [
  "critique",
  "tweaks",
  "web-prototype",
  "saas-landing",
  "dashboard",
  "live-artifact",
] as const;

export type DesignProject = {
  id: string;
  name: string;
  system: string;
  template: string;
  skill: string;
  prompt: string;
  html: string;
  createdAt: number;
};

function extractHtml(text: string): string | null {
  const fenced = text.match(/```html\s*([\s\S]*?)```/i);
  if (fenced?.[1]?.includes("<")) return fenced[1].trim();
  const doc = text.match(/<!doctype html[\s\S]*$/i) ?? text.match(/<html[\s\S]*$/i);
  return doc ? doc[0].trim() : null;
}

function fallbackHtml(args: { system: string; template: string; prompt: string }) {
  const title = args.prompt.replace(/</g, "&lt;").slice(0, 90);
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title>
<style>
body{font-family:Inter,system-ui,sans-serif;margin:0;background:#0b0b10;color:#f4f4f5}
main{max-width:760px;margin:0 auto;padding:72px 24px}
.kicker{font-family:monospace;font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:#a78bfa}
h1{font-size:42px;line-height:1.08;margin:16px 0}
p{color:#a1a1aa;line-height:1.6}
.card{border:1px solid #27272a;border-radius:16px;padding:28px;margin-top:32px;background:#131318}
button{background:#7c3aed;color:#fff;border:0;border-radius:10px;padding:12px 20px;font-weight:600}
</style></head>
<body><main>
<p class="kicker">${args.system} · ${args.template}</p>
<h1>${title}</h1>
<p>Demo artifact — open this app in Electron and generate again to get a live OpenCode artifact in the ${args.system} design system.</p>
<div class="card"><button type="button">Get started</button></div>
</main></body></html>`;
}

export function OpenDesignTab() {
  const [projects, setProjects] = useStored<DesignProject[]>("hd.designProjects", []);
  const [activeId, setActiveId] = useStored<string>("hd.designActive", "");
  const [system, setSystem] = useState<string>("linear-app");
  const [template, setTemplate] = useState<string>("saas-landing");
  const [skill, setSkill] = useState<string>("saas-landing");
  const [prompt, setPrompt] = useState("");
  const [generating, setGenerating] = useState(false);
  const [device, setDevice] = useState<"desktop" | "mobile">("desktop");
  const [showCode, setShowCode] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const cancelRef = useRef<(() => void) | null>(null);

  const active = projects.find((p) => p.id === activeId) ?? projects[0] ?? null;
  const templateLabel = useMemo(
    () => TEMPLATES.find((t) => t.id === (active?.template ?? template))?.label ?? template,
    [active?.template, template],
  );

  function generate() {
    const text = prompt.trim();
    if (!text || generating) return;
    setGenerating(true);
    const t = TEMPLATES.find((x) => x.id === template);
    const orchestration = [
      `You are Open Design's generator. Build ONE complete, self-contained HTML file (inline CSS/JS only, no external assets) for this brief:`,
      ``,
      `Brief: ${text}`,
      `Design system: ${system} (follow its palette, type and spacing conventions)`,
      `Template: ${t?.label ?? template} (${t?.mode ?? "prototype"})`,
      `Skill: ${skill}`,
      ``,
      `Reply with ONLY a single \`\`\`html code block containing the full document. No explanation before or after.`,
    ].join("\n");

    let collected = "";
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      const html = extractHtml(collected) ?? fallbackHtml({ system, template, prompt: text });
      const project: DesignProject = {
        id: uid("design"),
        name: text.slice(0, 56),
        system,
        template,
        skill,
        prompt: text,
        html,
        createdAt: Date.now(),
      };
      setProjects((prev) => [project, ...prev]);
      setActiveId(project.id);
      setPrompt("");
      setGenerating(false);
      toast.success("Artifact generated — preview updated");
    };

    const handle = runPrompt(orchestration, { title: `Design · ${text.slice(0, 36)}` }, (e) => {
      if (e.type === "text" && e.text) collected += e.text;
      if (e.type === "error") {
        toast.error(e.error ?? "Generation failed");
        setGenerating(false);
        finished = true;
      }
      if (e.type === "done") finish();
    });
    cancelRef.current = handle.cancel;

    let lastLen = -1;
    let quiet = 0;
    const timer = window.setInterval(() => {
      if (finished) {
        window.clearInterval(timer);
        return;
      }
      if (collected.length > 0 && collected.length === lastLen) {
        quiet += 1;
        if (quiet >= 5) {
          window.clearInterval(timer);
          finish();
        }
      } else {
        quiet = 0;
      }
      lastLen = collected.length;
    }, 900);
  }

  function download() {
    if (!active) return;
    const blob = new Blob([active.html], { type: "text/html" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${active.name.replace(/[^a-z0-9-]+/gi, "-").toLowerCase() || "design"}.html`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function copyCode() {
    if (!active) return;
    try {
      await navigator.clipboard.writeText(active.html);
      toast.success("HTML copied");
    } catch {
      toast.error("Clipboard unavailable");
    }
  }

  const selectCls =
    "h-9 w-full rounded-md border bg-background px-2 text-sm outline-none focus:ring-2 focus:ring-ring";

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex h-16 shrink-0 flex-wrap items-center justify-between gap-3 border-b px-4 sm:px-5">
        <div>
          <h1 className="flex items-center gap-2 text-[15px] font-semibold">
            <Palette className="size-4 text-primary" /> Design
          </h1>
          <p className="text-[11px] text-muted-foreground">
            Open Design · {DESIGN_SYSTEMS.length} systems · {TEMPLATES.length} templates · artifact
            preview{isElectron() ? "" : " (demo generation in web)"}
          </p>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setDevice("desktop")}
            aria-label="Desktop preview"
            className={cn(
              "grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-secondary",
              device === "desktop" && "bg-primary/10 text-primary",
            )}
          >
            <Monitor className="size-4" />
          </button>
          <button
            type="button"
            onClick={() => setDevice("mobile")}
            aria-label="Mobile preview"
            className={cn(
              "grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-secondary",
              device === "mobile" && "bg-primary/10 text-primary",
            )}
          >
            <Smartphone className="size-4" />
          </button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <aside
          className="hidden w-80 shrink-0 flex-col border-r bg-sidebar md:flex"
          aria-label="Design projects"
        >
          <div className="border-b p-3">
            <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
              <Sparkles className="size-3.5 text-primary" /> New artifact
            </p>
            <label className="mt-3 block text-[11px] font-medium text-muted-foreground" htmlFor="od-system">
              Design system
            </label>
            <select
              id="od-system"
              value={system}
              onChange={(e) => setSystem(e.target.value)}
              className={cn(selectCls, "mt-1")}
            >
              {DESIGN_SYSTEMS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <label className="mt-3 block text-[11px] font-medium text-muted-foreground" htmlFor="od-template">
              Template
            </label>
            <select
              id="od-template"
              value={template}
              onChange={(e) => setTemplate(e.target.value)}
              className={cn(selectCls, "mt-1")}
            >
              {TEMPLATES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label} · {t.mode}
                </option>
              ))}
            </select>
            <label className="mt-3 block text-[11px] font-medium text-muted-foreground" htmlFor="od-skill">
              Skill
            </label>
            <select
              id="od-skill"
              value={skill}
              onChange={(e) => setSkill(e.target.value)}
              className={cn(selectCls, "mt-1")}
            >
              {SKILLS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Describe what to design — e.g. a landing page for a habit app with pricing section…"
              aria-label="Design brief"
              rows={4}
              className="mt-3 w-full resize-none rounded-md border bg-background px-2.5 py-2 text-sm outline-none placeholder:text-muted-foreground focus:ring-2 focus:ring-ring"
            />
            {generating ? (
              <button
                type="button"
                onClick={() => {
                  cancelRef.current?.();
                  setGenerating(false);
                }}
                className="mt-2 inline-flex h-10 w-full items-center justify-center gap-2 rounded-md border border-destructive/40 text-sm font-semibold text-destructive"
              >
                <LoaderCircle className="size-4 animate-spin" /> Generating… stop
              </button>
            ) : (
              <button
                type="button"
                disabled={!prompt.trim()}
                onClick={generate}
                className="mt-2 inline-flex h-10 w-full items-center justify-center gap-2 rounded-md bg-primary text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
              >
                <Send className="size-4" /> Generate artifact
              </button>
            )}
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto p-2">
            <p className="flex items-center gap-1.5 px-2 py-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
              <LayoutTemplate className="size-3.5" /> Projects ({projects.length})
            </p>
            {projects.length === 0 && (
              <p className="px-2 py-3 text-xs text-muted-foreground">
                No artifacts yet. Generate your first design.
              </p>
            )}
            {projects.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setActiveId(p.id)}
                className={cn(
                  "mb-1 block w-full rounded-md px-2.5 py-2 text-left transition-colors hover:bg-secondary",
                  active?.id === p.id && "bg-channel-active",
                )}
              >
                <span className="block truncate text-[13px] font-medium">{p.name}</span>
                <span className="block truncate font-mono text-[10px] text-muted-foreground">
                  {p.system} · {p.template}
                </span>
              </button>
            ))}
          </div>
        </aside>

        <section className="flex min-w-0 flex-1 flex-col" aria-label="Artifact preview">
          <div className="flex h-12 shrink-0 items-center justify-between gap-3 border-b px-4">
            <p className="min-w-0 truncate text-sm">
              <span className="font-semibold">{active?.name ?? "No artifact selected"}</span>{" "}
              <span className="text-muted-foreground">
                {active ? `${active.system} · ${templateLabel}` : "generate one from the panel"}
              </span>
            </p>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                disabled={!active}
                onClick={() => {
                  void loadPreviewCss().then(() => setPreviewOpen(true));
                }}
                className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-2.5 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-40"
              >
                <Monitor className="size-3.5" /> Preview
              </button>
              <button
                type="button"
                onClick={() => setShowCode((v) => !v)}
                className={cn(
                  "inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-muted-foreground hover:bg-secondary hover:text-foreground",
                  showCode && "bg-primary/10 text-primary",
                )}
              >
                <Code2 className="size-3.5" /> Code
              </button>
              <button
                type="button"
                onClick={() => void copyCode()}
                disabled={!active}
                className="inline-flex h-8 items-center rounded-md px-2.5 text-xs font-medium text-muted-foreground hover:bg-secondary hover:text-foreground disabled:opacity-40"
              >
                Copy
              </button>
              <button
                type="button"
                onClick={download}
                disabled={!active}
                className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-2.5 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-40"
              >
                <Download className="size-3.5" /> Export .html
              </button>
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-auto bg-secondary/40 p-4">
            {active ? (
              <div
                className={cn(
                  "mx-auto h-full overflow-hidden rounded-xl border bg-background shadow-xs transition-all",
                  device === "mobile" ? "max-w-[390px]" : "max-w-none",
                )}
              >
                {showCode ? (
                  <pre className="h-full overflow-auto p-4 font-mono text-[11px] leading-5">
                    {active.html}
                  </pre>
                ) : (
                  <iframe
                    key={active.id + device}
                    title={`Preview of ${active.name}`}
                    sandbox="allow-scripts"
                    srcDoc={active.html}
                    className="h-full w-full bg-background"
                  />
                )}
              </div>
            ) : (
              <div className="flex h-full flex-col items-center justify-center text-center">
                <Palette className="size-10 text-muted-foreground" />
                <h2 className="mt-4 text-sm font-semibold">Start from a template</h2>
                <p className="mt-1 max-w-sm text-sm text-muted-foreground">
                  Pick a design system and template, describe the brief, and OpenCode will render a
                  complete HTML artifact here — sandboxed, exportable, yours.
                </p>
              </div>
            )}
          </div>

          <div className="border-t p-3 md:hidden">
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Describe what to design…"
              aria-label="Design brief (mobile)"
              rows={2}
              className="w-full resize-none rounded-md border bg-background px-2.5 py-2 text-sm outline-none focus:ring-2 focus:ring-ring"
            />
            <button
              type="button"
              disabled={generating || !prompt.trim()}
              onClick={generate}
              className="mt-2 inline-flex h-10 w-full items-center justify-center gap-2 rounded-md bg-primary text-sm font-semibold text-primary-foreground disabled:opacity-50"
            >
              {generating ? (
                <LoaderCircle className="size-4 animate-spin" />
              ) : (
                <Send className="size-4" />
              )}
              Generate artifact
            </button>
          </div>
        </section>
      </div>

      {previewOpen && active && (
        <PreviewModal
          title={active.name}
          subtitle={`${active.system} · ${templateLabel}`}
          views={[{ id: "main", label: "Preview", html: active.html }]}
          exportTitleFor={() => active.name}
          onClose={() => setPreviewOpen(false)}
          designWidth={device === "mobile" ? 390 : 1280}
        />
      )}
    </div>
  );
}
