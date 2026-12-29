import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type KeyboardEvent,
} from "react";
import {
  Bot,
  ChevronDown,
  ChevronRight,
  LoaderCircle,
  Palette,
  Paperclip,
  PanelRight,
  Send,
  Square,
  Wrench,
  X,
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { cn } from "@/lib/utils";
import { fetchModels, isElectron, pickDefaultModel } from "@/lib/opencode";
import type { PendingQuestion, ThreadMessage, ThreadsApi } from "@/lib/threads";
import { collectAttachments, withAttachments, type Attachment } from "./attachments";
import { startDesignDelegation } from "./design-delegate";

const T3ModelPicker = lazy(() => import("./t3-model-picker"));

const mdComponents = {
  pre: ({ children }: ComponentPropsWithoutRef<"pre">) => (
    <pre className="my-2 overflow-x-auto rounded-lg bg-secondary/70 p-3 font-mono text-xs leading-5">
      {children}
    </pre>
  ),
  code: ({ className, children }: ComponentPropsWithoutRef<"code">) => {
    const block = /language-/.test(className ?? "");
    return (
      <code className={block ? undefined : "rounded bg-secondary px-1 py-0.5 font-mono text-[12px]"}>
        {children}
      </code>
    );
  },
  a: ({ href, children }: ComponentPropsWithoutRef<"a">) => (
    <a
      href={href}
      className="text-primary underline underline-offset-2"
      onClick={(e) => {
        if (href) {
          e.preventDefault();
          window.open(href, "_blank");
        }
      }}
    >
      {children}
    </a>
  ),
  p: ({ children }: ComponentPropsWithoutRef<"p">) => <p className="my-1.5 leading-6">{children}</p>,
  h1: ({ children }: ComponentPropsWithoutRef<"h1">) => (
    <h1 className="mb-1.5 mt-3 text-[15px] font-semibold">{children}</h1>
  ),
  h2: ({ children }: ComponentPropsWithoutRef<"h2">) => (
    <h2 className="mb-1.5 mt-3 text-sm font-semibold">{children}</h2>
  ),
  h3: ({ children }: ComponentPropsWithoutRef<"h3">) => (
    <h3 className="mb-1 mt-2.5 text-[13px] font-semibold">{children}</h3>
  ),
  ul: ({ children }: ComponentPropsWithoutRef<"ul">) => (
    <ul className="my-1.5 list-disc space-y-0.5 pl-5">{children}</ul>
  ),
  ol: ({ children }: ComponentPropsWithoutRef<"ol">) => (
    <ol className="my-1.5 list-decimal space-y-0.5 pl-5">{children}</ol>
  ),
  li: ({ children }: ComponentPropsWithoutRef<"li">) => <li className="leading-6">{children}</li>,
  blockquote: ({ children }: ComponentPropsWithoutRef<"blockquote">) => (
    <blockquote className="my-2 border-l-2 border-border pl-3 text-muted-foreground">{children}</blockquote>
  ),
};

/**
 * T3-style chat page: conversation timeline (thinking / tool / text
 * streaming from the OpenCode backend), docked composer with the exact
 * T3 model/provider picker. Subagents are spawned by the main agent
 * itself (its task tool / child sessions become child threads).
 * The conversation list lives on the left; details on the right.
 */
/** Interactive agent question (OpenCode serve form): options + custom answer. */
function QuestionCard({
  pending,
  onSubmit,
  onDismiss,
}: {
  pending: PendingQuestion;
  onSubmit: (answer: Record<string, string | string[]>) => void;
  onDismiss: () => void;
}) {
  const [selected, setSelected] = useState<Record<string, string[]>>({});
  const [custom, setCustom] = useState<Record<string, string>>({});
  const toggle = (key: string, value: string, multi: boolean) =>
    setSelected((prev) =>
      multi
        ? {
            ...prev,
            [key]: prev[key]?.includes(value)
              ? prev[key].filter((v) => v !== value)
              : [...(prev[key] ?? []), value],
          }
        : { ...prev, [key]: [value] },
    );
  const submit = () => {
    const answer: Record<string, string | string[]> = {};
    for (const f of pending.fields) {
      const c = (custom[f.key] ?? "").trim();
      if (c) answer[f.key] = c;
      else {
        const s = selected[f.key] ?? [];
        if (s.length) answer[f.key] = f.type === "multiselect" ? s : s.join(", ");
      }
    }
    onSubmit(answer);
  };
  return (
    <div className="mb-3 space-y-4 rounded-xl border border-primary/40 bg-card p-4 shadow-xs">
      <div className="flex items-center gap-2">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-primary">
          Agent question
        </span>
        <span className="min-w-0 flex-1" />
        <button
          type="button"
          aria-label="Dismiss question"
          onClick={onDismiss}
          className="flex size-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
        >
          <X className="size-3.5" />
        </button>
      </div>
      {pending.fields.map((f) => {
        const multi = f.type === "multiselect";
        const showCustom = f.custom === true || (f.options ?? []).length === 0;
        return (
          <div key={f.key} className="space-y-2">
            {f.header && (
              <span className="inline-block rounded-md bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-primary">
                {f.header}
              </span>
            )}
            <p className="text-sm font-medium text-foreground">{f.question}</p>
            {(f.options ?? []).length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {(f.options ?? []).map((o) => {
                  const isSel = (selected[f.key] ?? []).includes(o.value);
                  return (
                    <button
                      key={o.value}
                      type="button"
                      aria-pressed={isSel}
                      onClick={() => toggle(f.key, o.value, multi)}
                      className={cn(
                        "rounded-lg border px-3 py-1.5 text-left text-sm transition-colors",
                        isSel
                          ? "border-primary bg-primary/10 text-primary"
                          : "border-border bg-background text-foreground hover:bg-secondary",
                      )}
                    >
                      <span className="font-medium">{o.label}</span>
                      {o.description && o.description !== o.label && (
                        <span className="block text-xs text-muted-foreground">{o.description}</span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
            {showCustom && (
              <input
                value={custom[f.key] ?? ""}
                onChange={(e) => setCustom((prev) => ({ ...prev, [f.key]: e.target.value }))}
                placeholder="Type your own answer…"
                aria-label={`Custom answer for ${f.header || f.question}`}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm outline-hidden placeholder:text-muted-foreground focus:border-primary/50 focus:ring-2 focus:ring-primary/10"
              />
            )}
          </div>
        );
      })}
      <div className="flex items-center gap-2 pt-1">
        <button
          type="button"
          onClick={submit}
          className="h-9 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90"
        >
          Send answers
        </button>
        <button
          type="button"
          onClick={onDismiss}
          className="h-9 rounded-lg px-3 text-sm font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
        >
          Skip
        </button>
      </div>
    </div>
  );
}

export function T3ChatView({
  threadsApi,
  activeThreadId,
  onSelectThread,
  threadsOpen,
  onToggleThreads,
  runningNow,
}: {
  threadsApi: ThreadsApi;
  activeThreadId: string | null;
  onSelectThread: (id: string) => void;
  threadsOpen: boolean;
  onToggleThreads: () => void;
  runningNow: number;
}) {
  const {
    threads,
    createThread,
    sendToThread,
    abortThread,
    appendThreadMessage,
    replyToQuestion,
    rejectQuestion,
  } = threadsApi;
  const [draft, setDraft] = useState("");
  const [model, setModel] = useState("");
  const [models, setModels] = useState<string[]>([]);
  const [openThinking, setOpenThinking] = useState<ReadonlySet<string>>(new Set());
  const [closedThinking, setClosedThinking] = useState<ReadonlySet<string>>(new Set());
  const [expandedTools, setExpandedTools] = useState<ReadonlySet<string>>(new Set());
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [designMode, setDesignMode] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const scrollRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let alive = true;
    void fetchModels().then((r) => {
      if (!alive) return;
      setModels(r.models);
      setModel((m) => m || pickDefaultModel(r.models));
    });
    return () => {
      alive = false;
    };
  }, []);

  const active =
    threads.find((t) => t.id === activeThreadId) ??
    threads.find((t) => t.source !== "nerve" && !t.parentThreadId) ??
    null;
  const children = active ? threads.filter((t) => t.parentThreadId === active.id) : [];

  useEffect(() => {
    if (active?.model) setModel(active.model);
    // Only on thread switch, not on every model change within the thread.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeThreadId]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [active?.messages.length, active?.messages.at(-1)?.text]);

  const isRunning = active?.status === "running";
  useEffect(() => {
    if (!isRunning) return;
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [isRunning]);

  function send() {
    const text = draft.trim();
    if (!text) return;
    // Design deliverables (poster, logo, landing page, …) go straight to
    // the Open Design agent instead of the main chat agent improvising one.
    const DESIGN_INTENT =
      /\b(poster|flyer|banner|logo|landing page|mockup|thumbnail|invitation|pitch deck|slide deck|cover art)\b/i;
    const designBrief = designMode
      ? text
      : text.startsWith("/design ")
        ? text.slice("/design ".length).trim()
        : attachments.length === 0 && DESIGN_INTENT.test(text)
          ? text
          : null;
    if (designBrief) {
      const targetId = active?.id ?? createThread({ ...(model ? { model } : {}) });
      if (!active) onSelectThread(targetId);
      appendThreadMessage(targetId, "user", designBrief);
      appendThreadMessage(targetId, "tool", "Open Design");
      startDesignDelegation(designBrief, ({ projectName, html }) => {
        appendThreadMessage(
          targetId,
          "system",
          html
            ? `Open Design created "${projectName}" - open the Design tab to view it.`
            : `Open Design failed for "${projectName}".`,
        );
      });
      setDraft("");
      setAttachments([]);
      setDesignMode(false);
      return;
    }
    const prepared = withAttachments(text, attachments);
    if (active) {
      sendToThread(active.id, prepared.prompt, model || undefined, prepared.files);
    } else {
      const id = createThread({ ...(model ? { model } : {}) });
      onSelectThread(id);
      sendToThread(id, prepared.prompt, model || undefined, prepared.files);
    }
    setDraft("");
    setAttachments([]);
  }

  function onFiles(chosen: FileList | null) {
    if (!chosen || chosen.length === 0) return;
    void collectAttachments(chosen).then((atts) =>
      setAttachments((prev) => [...prev, ...atts]),
    );
  }

  function stopAll() {
    for (const t of threads) {
      if (t.status === "running") abortThread(t.id);
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  }

  function toggleThinking(id: string, currentlyCollapsed: boolean) {
    if (currentlyCollapsed) {
      setOpenThinking((prev) => new Set(prev).add(id));
      setClosedThinking((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    } else {
      setClosedThinking((prev) => new Set(prev).add(id));
      setOpenThinking((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  }

  function toggleTool(id: string) {
    setExpandedTools((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const renderMessage = (m: ThreadMessage) => {
    if (m.role === "tool") {
      const expanded = expandedTools.has(m.id);
      return (
        <div key={m.id}>
          <div
            className={cn(
              "flex items-center gap-2 rounded-md border bg-secondary/60 px-2.5 py-1.5 font-mono text-[11px] text-muted-foreground",
              m.output && "cursor-pointer",
            )}
            onClick={m.output ? () => toggleTool(m.id) : undefined}
            role={m.output ? "button" : undefined}
            aria-expanded={m.output ? expanded : undefined}
          >
            <Wrench className="size-3.5 shrink-0" />
            <span className="truncate">{m.text}</span>
            {m.output &&
              (expanded ? (
                <ChevronDown className="ml-auto size-3.5 shrink-0" />
              ) : (
                <ChevronRight className="ml-auto size-3.5 shrink-0" />
              ))}
            <span className={cn("shrink-0", m.output && "ml-0")}>{m.time}</span>
          </div>
          {expanded && m.output && (
            <pre className="mt-1 max-h-64 overflow-auto whitespace-pre-wrap rounded-md bg-secondary/40 px-2.5 py-2 font-mono text-[11px] leading-5 text-muted-foreground">
              {m.output}
            </pre>
          )}
        </div>
      );
    }
    if (m.role === "system") {
      // Legacy stored step markers are not conversation content.
      if (m.text.startsWith("step_")) return null;
      return (
        <p key={m.id} className="font-mono text-[11px] text-muted-foreground">
          {m.text}
        </p>
      );
    }
    if (m.role === "thinking") {
      const settled = m.endedAt !== undefined;
      const collapsed = settled ? !openThinking.has(m.id) : closedThinking.has(m.id);
      const durSec = m.ts ? Math.max(0, Math.round(((m.endedAt ?? now) - m.ts) / 1000)) : null;
      const label = settled
        ? `Thought for ${durSec ?? 0}s`
        : `Thinking${durSec !== null && durSec > 0 ? ` · ${durSec}s` : "…"}`;
      return (
        <div key={m.id} className="rounded-md px-2.5 py-2 text-muted-foreground">
          <button
            type="button"
            onClick={() => toggleThinking(m.id, collapsed)}
            aria-expanded={!collapsed}
            className="mb-1 flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider hover:text-foreground"
          >
            {collapsed ? <ChevronRight className="size-3" /> : <ChevronDown className="size-3" />}
            {label}
          </button>
          {!collapsed && (
            <p className="whitespace-pre-wrap text-[12px] italic leading-5">{m.text}</p>
          )}
        </div>
      );
    }
    if (m.role === "user") {
      return (
        <article key={m.id} className="text-right">
          <p className="mb-0.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            You · {m.time}
          </p>
          <p className="inline-block whitespace-pre-wrap rounded-lg bg-primary/10 px-3 py-2 text-left text-[13px] leading-5">
            {m.text}
          </p>
        </article>
      );
    }
    return (
      <article key={m.id} className="text-[13px] leading-6 text-foreground/90">
        <ReactMarkdown remarkPlugins={[remarkGfm]} components={mdComponents}>
          {m.text}
        </ReactMarkdown>
      </article>
    );
  };

  return (
    <>
      <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b px-4 sm:px-5">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-channel-active text-primary">
            <Bot className="size-4.5" />
          </span>
          <div className="min-w-0">
            <h1 className="truncate text-[15px] font-semibold">{active?.title ?? "New conversation"}</h1>
            <p className="hidden truncate text-[11px] text-muted-foreground sm:block">
              OpenCode only · {isElectron() ? "live CLI" : "demo mode (Electron for live)"}
              {active ? ` · ${active.status}` : ""}
              {children.length > 0 ? ` · ${children.length} subagent${children.length === 1 ? "" : "s"}` : ""}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {runningNow > 0 && (
            <button
              type="button"
              onClick={stopAll}
              className="flex h-8 items-center gap-1.5 rounded-md border border-destructive/40 px-2.5 text-xs font-medium text-destructive transition-colors hover:bg-destructive/10"
            >
              <Square className="size-3.5" />
              Stop all ({runningNow})
            </button>
          )}
          <button
            type="button"
            onClick={onToggleThreads}
            aria-pressed={threadsOpen}
            className={cn(
              "flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-primary transition-colors hover:bg-primary/10",
              threadsOpen && "bg-primary/10",
            )}
          >
            <PanelRight className="size-4" />
            Details
          </button>
        </div>
      </header>

      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-5 sm:px-6">
          {!active || active.messages.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-24 text-center">
              <span className="flex size-12 items-center justify-center rounded-xl bg-secondary text-muted-foreground">
                <Bot className="size-5" />
              </span>
              <h2 className="mt-4 text-base font-semibold">What should we build?</h2>
              <p className="mt-1 max-w-sm text-sm text-muted-foreground">
                Start a conversation with the local OpenCode agent. Pick a model below — the agent
                can spawn subagents in parallel when a task needs them.
              </p>
            </div>
          ) : (
            active.messages.map(renderMessage)
          )}
          {active?.status === "running" && (
            <p className="flex items-center gap-2 text-xs text-muted-foreground">
              <LoaderCircle className="size-3.5 animate-spin text-success" /> OpenCode is running…
            </p>
          )}
        </div>
      </div>

      <div className="shrink-0 px-4 pb-4 pt-2 sm:px-6">
        <div className="mx-auto w-full max-w-3xl">
          {active?.pendingQuestion && (
            <QuestionCard
              pending={active.pendingQuestion}
              onSubmit={(answer) => replyToQuestion(active.id, answer)}
              onDismiss={() => rejectQuestion(active.id)}
            />
          )}
          <div className="rounded-xl border bg-background shadow-xs focus-within:border-primary/50 focus-within:ring-2 focus-within:ring-primary/10">
            {attachments.length > 0 && (
              <div className="flex flex-wrap gap-1.5 px-3 pt-2">
                {attachments.map((a, i) => (
                  <span
                    key={`${a.name}-${i}`}
                    className="inline-flex items-center gap-1 rounded-md bg-secondary px-2 py-0.5 text-[11px] text-muted-foreground"
                  >
                    <Paperclip className="size-3" />
                    <span className="max-w-40 truncate">{a.name}</span>
                    <button
                      type="button"
                      aria-label={`Remove ${a.name}`}
                      onClick={() => setAttachments((prev) => prev.filter((_, j) => j !== i))}
                      className="hover:text-foreground"
                    >
                      <X className="size-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              aria-label="Attach files"
              onChange={(e) => {
                onFiles(e.target.files);
                e.target.value = "";
              }}
            />
            <textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={onKeyDown}
              aria-label="Message OpenCode"
              placeholder={
                designMode
                  ? "Describe the design task… (Enter sends it to the Open Design agent)"
                  : active
                    ? `Message ${active.title}… (Enter to send)`
                    : "Start a new conversation… (Enter to send)"
              }
              rows={2}
              className="max-h-36 min-h-14 w-full resize-none bg-transparent px-3.5 py-3 text-sm leading-5 outline-hidden placeholder:text-muted-foreground"
            />
            <div className="flex items-center gap-1.5 border-t px-2 py-1.5">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                aria-label="Attach files"
                title="Attach files"
                className="flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
              >
                <Paperclip className="size-4" />
              </button>
              <button
                type="button"
                onClick={() => setDesignMode((v) => !v)}
                aria-pressed={designMode}
                title="Send this message to the Open Design agent instead of chat"
                className={cn(
                  "flex h-7 items-center gap-1.5 rounded-md px-2 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground",
                  designMode && "bg-primary/10 text-primary hover:bg-primary/10 hover:text-primary",
                )}
              >
                <Palette className="size-3.5" />
                Design
              </button>
              <Suspense
                fallback={<span className="px-1 font-mono text-[11px] text-muted-foreground">{model || "model…"}</span>}
              >
                <T3ModelPicker models={models} model={model} onChange={setModel} />
              </Suspense>
              <span className="min-w-0 flex-1 truncate px-1 text-right text-[10px] text-muted-foreground">
                {active?.status === "running"
                  ? "Runs in background — switch threads freely"
                  : "Enter to send · Shift+Enter for newline"}
              </span>
              {active?.status === "running" ? (
                <button
                  type="button"
                  onClick={() => abortThread(active.id)}
                  aria-label="Stop run"
                  className="flex size-8 shrink-0 items-center justify-center rounded-md bg-destructive text-white transition-colors hover:bg-destructive/90"
                >
                  <Square className="size-3.5" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={send}
                  disabled={!draft.trim()}
                  aria-label="Send to OpenCode"
                  className="flex size-8 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground transition-colors hover:bg-primary/90 disabled:bg-muted disabled:text-muted-foreground"
                >
                  <Send className="size-4" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
