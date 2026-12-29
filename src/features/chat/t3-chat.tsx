import { lazy, Suspense, useEffect, useRef, useState, type KeyboardEvent } from "react";
import {
  Bot,
  ChevronDown,
  ChevronRight,
  LoaderCircle,
  PanelRight,
  Send,
  Square,
  Wrench,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { fetchModels, isElectron, pickDefaultModel } from "@/lib/opencode";
import type { ThreadMessage, ThreadsApi } from "@/lib/threads";

const T3ModelPicker = lazy(() => import("./t3-model-picker"));

/**
 * T3-style chat page: conversation timeline (thinking / tool / text
 * streaming from the OpenCode backend), docked composer with the exact
 * T3 model/provider picker, and subagent spawning. The threads pane
 * stays on the right (exact T3 thread rows, running vs previous).
 */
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
  const { threads, createThread, sendToThread, abortThread, spawnSubagent } = threadsApi;
  const [draft, setDraft] = useState("");
  const [model, setModel] = useState("");
  const [models, setModels] = useState<string[]>([]);
  const [subagentMode, setSubagentMode] = useState(false);
  const [collapsedThinking, setCollapsedThinking] = useState<ReadonlySet<string>>(new Set());
  const scrollRef = useRef<HTMLDivElement>(null);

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

  const active = threads.find((t) => t.id === activeThreadId) ?? threads[0] ?? null;
  const children = active ? threads.filter((t) => t.parentThreadId === active.id) : [];

  useEffect(() => {
    if (active?.model) setModel(active.model);
    // Only on thread switch, not on every model change within the thread.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeThreadId]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [active?.messages.length, active?.messages.at(-1)?.text]);

  function send() {
    const text = draft.trim();
    if (!text) return;
    if (subagentMode && active) {
      const childId = spawnSubagent(active.id, text, model || undefined);
      onSelectThread(childId);
      setSubagentMode(false);
    } else if (active) {
      sendToThread(active.id, text, model || undefined);
    } else {
      const id = createThread({ prompt: text, ...(model ? { model } : {}) });
      onSelectThread(id);
    }
    setDraft("");
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  }

  function toggleThinking(id: string) {
    setCollapsedThinking((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const renderMessage = (m: ThreadMessage) => {
    if (m.role === "tool") {
      return (
        <div
          key={m.id}
          className="flex items-center gap-2 rounded-md border bg-secondary/60 px-2.5 py-1.5 font-mono text-[11px] text-muted-foreground"
        >
          <Wrench className="size-3.5 shrink-0" />
          <span className="truncate">{m.text}</span>
          <span className="ml-auto shrink-0">{m.time}</span>
        </div>
      );
    }
    if (m.role === "system") {
      return (
        <p key={m.id} className="font-mono text-[11px] text-muted-foreground">
          {m.text}
        </p>
      );
    }
    if (m.role === "thinking") {
      const collapsed = collapsedThinking.has(m.id);
      return (
        <div key={m.id} className="rounded-md px-2.5 py-2 text-muted-foreground">
          <button
            type="button"
            onClick={() => toggleThinking(m.id)}
            aria-expanded={!collapsed}
            className="mb-1 flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider hover:text-foreground"
          >
            {collapsed ? <ChevronRight className="size-3" /> : <ChevronDown className="size-3" />}
            Thinking · {m.time}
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
      <article key={m.id}>
        <p className="whitespace-pre-wrap text-[13px] leading-5 text-foreground/90">{m.text}</p>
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
        <button
          type="button"
          onClick={onToggleThreads}
          aria-pressed={threadsOpen}
          className={cn(
            "flex h-8 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-primary transition-colors hover:bg-primary/10",
            threadsOpen && "bg-primary/10",
          )}
        >
          <PanelRight className="size-4" />
          Threads
          {runningNow > 0 && (
            <span className="rounded-full bg-success px-1.5 py-px text-[9px] font-bold text-white">
              {runningNow}
            </span>
          )}
        </button>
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
                Start a conversation with the local OpenCode agent. Pick a model below, or spawn a
                subagent to work in parallel.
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
          <div className="rounded-xl border bg-background shadow-xs focus-within:border-primary/50 focus-within:ring-2 focus-within:ring-primary/10">
            <textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={onKeyDown}
              aria-label="Message OpenCode"
              placeholder={
                subagentMode
                  ? "Describe the subagent's task… (Enter spawns it)"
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
                onClick={() => setSubagentMode((v) => !v)}
                aria-pressed={subagentMode}
                disabled={!active}
                title="Spawn a subagent thread from this conversation"
                className={cn(
                  "flex h-7 items-center gap-1.5 rounded-md px-2 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:opacity-40",
                  subagentMode && "bg-primary/10 text-primary hover:bg-primary/10 hover:text-primary",
                )}
              >
                <Bot className="size-3.5" />
                Subagent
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
