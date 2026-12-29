import { lazy, Suspense, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import {
  Bot,
  ChevronDown,
  ChevronRight,
  Folder,
  FolderOpen,
  GitFork,
  LoaderCircle,
  Paperclip,
  PanelRightClose,
  Plus,
  Send,
  Server,
  Square,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { fetchModels, getBridge, isElectron, pickDefaultModel } from "@/lib/opencode";
import type { Thread, ThreadsApi } from "@/lib/threads";
// Exact upstream T3 Code thread row (vendored verbatim, preview mode).
import { SidebarThreadRow } from "@/vendor/t3code/components/sidebar/SidebarThreadRow";
import type { SidebarThreadSummary } from "@/vendor/t3code/client-runtime/state/shell";
import { DEFAULT_SIDEBAR_ROW_LAYOUT } from "@/vendor/t3code/client-runtime/threadRowLayout";
import { HOST_ENVIRONMENT_ID } from "@/vendor/t3code/state/environments";
import { I18nProvider } from "@/vendor/t3code/i18n/I18nProvider";
import { AppAtomRegistryProvider } from "@/vendor/t3code/rpc/atomRegistry";
import { collectAttachments, withAttachments, type Attachment } from "./attachments";
import "@/vendor/t3code/t3-theme.css";

const T3ModelPicker = lazy(() => import("./t3-model-picker"));

export const PROVIDER_ENTRIES = new Map([
  [
    "opencode",
    {
      instanceId: "opencode",
      driverKind: "opencode",
      enabled: true,
      displayName: "OpenCode",
      accentColor: null,
      acpRegistryAgentId: null,
      acpRegistryIconUrl: null,
      models: [],
    },
  ],
]);

const NOOP = () => {};
const NOOP_EVENT = (_event: unknown) => {};

function relTime(ts: number) {
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

/** Maps a host OpenCode thread onto the exact T3 sidebar row's shell shape. */
export function threadToSidebarShell(
  t: Thread,
  opts: { isActive: boolean; fallbackModel?: string; rootThreadId?: string },
): SidebarThreadSummary {
  const updatedIso = new Date(t.updatedAt).toISOString();
  const runStatus = t.status === "running" ? "running" : t.status === "error" ? "failed" : null;
  return {
    environmentId: HOST_ENVIRONMENT_ID,
    id: t.id,
    projectId: "hivedeck",
    title: t.title,
    providerInstanceId: "opencode",
    modelSelection: {
      instanceId: "opencode",
      model: t.model ?? opts.fallbackModel ?? "opencode-go/deepseek-v4.1-flash",
    },
    runtimeMode: "full-access",
    interactionMode: "default",
    branch: null,
    worktreePath: t.cwd ?? null,
    lineage: {
      parentThreadId: t.parentThreadId ?? null,
      relationshipToParent: null,
      rootThreadId: opts.rootThreadId ?? t.id,
    },
    forkedFrom: null,
    linkOrigin: null,
    delegatedFrom: null,
    handoff: null,
    workflowRun: null,
    activeProviderThreadId: t.sessionId ?? t.id,
    latestRun: runStatus
      ? {
          runId: `${t.id}-run`,
          status: runStatus,
          requestedAt: updatedIso,
          startedAt: updatedIso,
          completedAt: runStatus === "running" ? null : updatedIso,
          assistantMessageId: null,
        }
      : null,
    runtime: runStatus
      ? {
          status: runStatus,
          activeRunId: runStatus === "running" ? `${t.id}-run` : null,
          providerInstanceId: "opencode",
          providerName: "OpenCode",
          lastError: runStatus === "failed" ? "Run failed" : null,
          updatedAt: updatedIso,
        }
      : null,
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    hasActionableProposedPlan: false,
    pendingBackgroundTasks: [],
    providerInstanceHistory: [],
    goal: null,
    itemCount: t.messages.length,
    visibleItemCount: t.messages.length,
    createdAt: new Date(t.createdAt).toISOString(),
    updatedAt: updatedIso,
    archivedAt: null,
    settledOverride: null,
    settledAt: null,
    unsettledAt: null,
    snoozedUntil: null,
    pinnedAt: null,
    pinOrderKey: null,
    activeOrderKey: null,
    deletedAt: null,
    pullRequests: [],
    latestUserMessageAt: updatedIso,
    lastVisitedAt: opts.isActive ? updatedIso : null,
    source: {
      pendingRuntimeRequest: null,
      latestRunQuiet: false,
    } as unknown as SidebarThreadSummary["source"],
  };
}

function StatusDot({ status }: { status: Thread["status"] }) {
  if (status === "running")
    return (
      <span className="relative flex size-2.5 shrink-0">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-success opacity-60" />
        <span className="relative inline-flex size-2.5 rounded-full bg-success" />
      </span>
    );
  if (status === "error") return <span className="size-2.5 shrink-0 rounded-full bg-destructive" />;
  return <span className="size-2.5 shrink-0 rounded-full bg-muted-foreground/50" />;
}

/**
 * T3 Code-style right pane (adapted from t3code apps/web sidebar/thread UI):
 * parallel threads grouped Running now / Previous, live status indicators,
 * per-thread OpenCode session, model picker, abort, and a composer that
 * streams into the selected thread without disturbing the others.
 */
export function T3ThreadPane({
  api,
  open,
  onClose,
  activeThreadId,
  onSelectThread,
}: {
  api: ThreadsApi;
  open: boolean;
  onClose: () => void;
  activeThreadId: string | null;
  onSelectThread: (id: string) => void;
}) {
  const { threads, createThread, sendToThread, abortThread, removeThread, markRead } = api;
  const [draft, setDraft] = useState("");
  const [model, setModel] = useState<string>("");
  const [models, setModels] = useState<string[]>([]);
  const [modelsLive, setModelsLive] = useState(false);
  const [listOpen, setListOpen] = useState(true);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let alive = true;
    void fetchModels().then((r) => {
      if (!alive) return;
      setModels(r.models);
      setModelsLive(r.live);
      setModel((m) => m || pickDefaultModel(r.models));
    });
    return () => {
      alive = false;
    };
  }, []);

  const active = threads.find((t) => t.id === activeThreadId) ?? threads[0] ?? null;

  useEffect(() => {
    if (active?.model) setModel(active.model);
    // Only on thread switch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeThreadId]);
  const running = useMemo(
    () => threads.filter((t) => !t.parentThreadId && t.status === "running"),
    [threads],
  );
  const previous = useMemo(
    () => threads.filter((t) => !t.parentThreadId && t.status !== "running"),
    [threads],
  );
  const children = useMemo(
    () => (active ? threads.filter((t) => t.parentThreadId === active.id) : []),
    [threads, active],
  );

  useEffect(() => {
    if (active) markRead(active.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active?.id]);

  const [hostInfo, setHostInfo] = useState<{ hostname: string; username: string }>({
    hostname: "",
    username: "",
  });
  const [diffstat, setDiffstat] = useState<{ insertions: number; deletions: number } | null>(null);

  useEffect(() => {
    let alive = true;
    void getBridge()
      ?.hostInfo?.()
      .then((info) => {
        if (alive && info) setHostInfo(info);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    let alive = true;
    void getBridge()
      ?.gitDiffstat?.(active?.cwd)
      .then((d) => {
        if (alive) setDiffstat(d?.available ? d : null);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active?.id, active?.cwd]);

  const parentThread = active?.parentThreadId
    ? (threads.find((t) => t.id === active.parentThreadId) ?? null)
    : null;
  const rootIdOf = (t: Thread): string => {
    let cur = t;
    const seen = new Set<string>();
    while (cur.parentThreadId && !seen.has(cur.id)) {
      seen.add(cur.id);
      const p = threads.find((x) => x.id === cur.parentThreadId);
      if (!p) break;
      cur = p;
    }
    return cur.id;
  };
  const previousAgents = active
    ? threads.filter((t) => t.id !== active.id && rootIdOf(t) === rootIdOf(active)).length
    : 0;
  const projectName = active?.cwd
    ? (active.cwd.split(/[\\/]/).filter(Boolean).at(-1) ?? active.cwd)
    : "agent-workflow-hub";
  const contextTokens = (active?.tokensIn ?? 0) + (active?.tokensOut ?? 0);
  const modelChip = String(active?.model ?? model ?? "").split("/").pop() || "OpenCode";

  function newThread() {
    const id = createThread(model ? { model } : undefined);
    onSelectThread(id);
    toast.success("New OpenCode thread");
  }

  function send() {
    const text = draft.trim();
    if (!text) return;
    const prepared = withAttachments(text, attachments);
    if (!active) {
      const id = createThread({ ...(model ? { model } : {}) });
      onSelectThread(id);
      sendToThread(id, prepared.prompt, model || undefined, prepared.files);
    } else {
      sendToThread(active.id, prepared.prompt, model || undefined, prepared.files);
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

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  }

  const toShell = (t: Thread): SidebarThreadSummary => {
    const updatedIso = new Date(t.updatedAt).toISOString();
    const runStatus =
      t.status === "running" ? "running" : t.status === "error" ? "failed" : null;
    return {
      environmentId: HOST_ENVIRONMENT_ID,
      id: t.id,
      projectId: "hivedeck",
      title: t.title,
      providerInstanceId: "opencode",
      modelSelection: {
        instanceId: "opencode",
        model: t.model ?? model ?? "opencode-go/deepseek-v4.1-flash",
      },
      runtimeMode: "full-access",
      interactionMode: "default",
      branch: null,
      worktreePath: t.cwd ?? null,
      lineage: { parentThreadId: null, relationshipToParent: null, rootThreadId: t.id },
      forkedFrom: null,
      linkOrigin: null,
      delegatedFrom: null,
      handoff: null,
      workflowRun: null,
      activeProviderThreadId: t.sessionId ?? t.id,
      latestRun: runStatus
        ? {
            runId: `${t.id}-run`,
            status: runStatus,
            requestedAt: updatedIso,
            startedAt: updatedIso,
            completedAt: runStatus === "running" ? null : updatedIso,
            assistantMessageId: null,
          }
        : null,
      runtime: runStatus
        ? {
            status: runStatus,
            activeRunId: runStatus === "running" ? `${t.id}-run` : null,
            providerInstanceId: "opencode",
            providerName: "OpenCode",
            lastError: runStatus === "failed" ? "Run failed" : null,
            updatedAt: updatedIso,
          }
        : null,
      hasPendingApprovals: false,
      hasPendingUserInput: false,
      hasActionableProposedPlan: false,
      pendingBackgroundTasks: [],
      providerInstanceHistory: [],
      goal: null,
      itemCount: t.messages.length,
      visibleItemCount: t.messages.length,
      createdAt: new Date(t.createdAt).toISOString(),
      updatedAt: updatedIso,
      archivedAt: null,
      settledOverride: null,
      settledAt: null,
      unsettledAt: null,
      snoozedUntil: null,
      pinnedAt: null,
      pinOrderKey: null,
      activeOrderKey: null,
      deletedAt: null,
      pullRequests: [],
      latestUserMessageAt: updatedIso,
      lastVisitedAt: active?.id === t.id ? updatedIso : null,
      source: {
        pendingRuntimeRequest: null,
        latestRunQuiet: false,
      } as unknown as SidebarThreadSummary["source"],
    };
  };

  const threadRow = (t: Thread) => {
    const selected = active?.id === t.id;
    return (
      <div key={t.id} className="group relative">
        <SidebarThreadRow
          thread={toShell(t)}
          variant="slim"
          preview
          layout={DEFAULT_SIDEBAR_ROW_LAYOUT}
          section="active"
          variantAction="settle"
          settlementSupported={false}
          snoozeSupported={false}
          pinningSupported={false}
          multiplePullRequestsSupported={false}
          isPinned={false}
          dropVerb={null}
          dragOverPinned={false}
          sweepAction={null}
          snoozedUntil={null}
          wokeAt={null}
          isActive={selected}
          isRouteThread={selected}
          readOpensPullRequestsInRightPanel={() => false}
          jumpLabel={null}
          environmentLabel={null}
          environmentMachine="desktop"
          project={null}
          projectIconFallbacks={[]}
          projectDisplayName={t.cwd ?? null}
          providerEntryByInstanceId={PROVIDER_ENTRIES}
          timestampFormat="locale"
          onThreadClick={() => onSelectThread(t.id)}
          onThreadActivate={() => onSelectThread(t.id)}
          onStartRename={NOOP_EVENT}
          onRenameTitleChange={NOOP_EVENT}
          onCommitRename={NOOP_EVENT}
          onCancelRename={NOOP}
          isRenaming={false}
          renamingTitle=""
          onContextMenu={NOOP_EVENT}
          onSettle={NOOP_EVENT}
          onActionSweepStart={NOOP_EVENT}
          onUnsettle={NOOP_EVENT}
          onSnooze={NOOP_EVENT}
          onUnsnooze={NOOP_EVENT}
          onUnpin={NOOP_EVENT}
          onAcknowledgeWoke={NOOP_EVENT}
        />
        <button
          type="button"
          aria-label={`Delete thread ${t.title}`}
          onClick={() => removeThread(t.id)}
          className="absolute right-1 top-1 z-10 rounded p-1 text-muted-foreground opacity-0 transition-opacity hover:bg-destructive/10 hover:text-destructive group-hover:opacity-100"
        >
          <Trash2 className="size-3.5" />
        </button>
      </div>
    );
  };

  if (!open) return null;

  return (
    <AppAtomRegistryProvider>
      <I18nProvider>
        <aside
          aria-label="OpenCode threads"
          className="flex w-[380px] shrink-0 flex-col border-l bg-background max-lg:w-[320px]"
        >
      <div className="flex h-14 shrink-0 items-center justify-between border-b px-4">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <Bot className="size-4 text-primary" /> Threads
            {running.length > 0 && (
              <span className="rounded-full bg-success/15 px-2 py-0.5 text-[10px] font-medium text-success">
                {running.length} running
              </span>
            )}
          </h2>
          <p className="text-[11px] text-muted-foreground">
            OpenCode only · {isElectron() ? "live CLI" : "demo mode (Electron for live)"}
            {modelsLive ? "" : " · fallback models"}
          </p>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={newThread}
            aria-label="New thread"
            title="New thread"
            className="flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
          >
            <Plus className="size-4" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close threads pane"
            title="Close threads pane"
            className="flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
          >
            <PanelRightClose className="size-4" />
          </button>
        </div>
      </div>

      <div className="shrink-0 border-b">
        <button
          type="button"
          onClick={() => setListOpen((v) => !v)}
          className="flex w-full items-center justify-between px-4 py-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground"
          aria-expanded={listOpen}
        >
          All threads ({running.length + previous.length})
          <ChevronDown className={cn("size-3.5 transition-transform", !listOpen && "-rotate-90")} />
        </button>
        {listOpen && (
          <div className="max-h-56 overflow-y-auto px-2 pb-2">
            {running.length > 0 && (
              <>
                <p className="px-2 pb-1 pt-1 text-[10px] font-semibold uppercase tracking-wider text-success">
                  Running now
                </p>
                {running.map(threadRow)}
              </>
            )}
            {previous.length > 0 && (
              <>
                <p className="px-2 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Previous
                </p>
                {previous.map(threadRow)}
              </>
            )}
            {!threads.length && (
              <p className="px-2 py-3 text-xs text-muted-foreground">
                No threads yet. Start one below — several can run in parallel.
              </p>
            )}
          </div>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
        {!active ? (
          <div className="flex h-full flex-col items-center justify-center text-center">
            <Bot className="size-8 text-muted-foreground" />
            <p className="mt-3 text-sm font-medium">No thread selected</p>
            <p className="mt-1 max-w-[240px] text-xs text-muted-foreground">
              Select or create a thread to see its details.
            </p>
          </div>
        ) : (
          <div className="space-y-1">
            <div className="flex items-center gap-2.5 px-1 py-1.5 text-[13px]">
              <Server className="size-4 shrink-0 text-muted-foreground" />
              <span className="truncate">{hostInfo.username || hostInfo.hostname || "Local"}</span>
            </div>
            <div className="flex items-center gap-2.5 px-1 py-1.5 text-[13px]">
              <Folder className="size-4 shrink-0 text-muted-foreground" />
              <span>Local checkout</span>
            </div>
            <button
              type="button"
              onClick={() => void getBridge()?.hostOpenPath?.(active.cwd ?? ".")}
              className="flex w-full items-center gap-2.5 rounded-md px-1 py-1.5 text-left text-[13px] transition-colors hover:bg-secondary/60"
            >
              <FolderOpen className="size-4 shrink-0 text-amber-400" />
              <span>Open in File Explorer</span>
              <ChevronDown className="ml-auto size-4 shrink-0 text-muted-foreground" />
            </button>
            <button
              type="button"
              onClick={() => toast.info("Project scripts are configured per thread in thread settings")}
              className="flex w-full items-center gap-2.5 rounded-md px-1 py-1.5 text-left text-[13px] transition-colors hover:bg-secondary/60"
            >
              <Plus className="size-4 shrink-0 text-muted-foreground" />
              <span>Add project script</span>
            </button>
            <div className="mx-1 my-2 h-px bg-border" />
            <div className="flex items-center gap-2.5 px-1 py-1.5 text-[13px]">
              <Folder className="size-4 shrink-0 text-amber-400" />
              <span className="min-w-0 truncate">{projectName}</span>
              {diffstat && (
                <span className="ml-auto flex shrink-0 items-center gap-1.5 font-mono text-[11px]">
                  <span className="text-emerald-400">+{diffstat.insertions}</span>
                  <span className="text-red-400">-{diffstat.deletions}</span>
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => toast.info("One local checkout is attached to this thread")}
              className="flex w-full items-center gap-2.5 rounded-md px-1 py-1.5 text-left text-[13px] text-muted-foreground transition-colors hover:bg-secondary/60 hover:text-foreground"
            >
              <Plus className="size-4 shrink-0" />
              <span>Other repositories…</span>
            </button>
            <div className="mx-1 my-2 h-px bg-border" />
            <div className="flex items-center justify-between px-1 py-1">
              <span className="text-[11px] font-medium text-muted-foreground">Lineage</span>
              <GitFork className="size-3.5 text-muted-foreground" />
            </div>
            <button
              type="button"
              disabled={!parentThread}
              onClick={() => parentThread && onSelectThread(parentThread.id)}
              className="flex w-full items-center gap-2.5 rounded-md px-1 py-1.5 text-left text-[13px] transition-colors hover:bg-secondary/60 disabled:opacity-50"
            >
              <Bot className="size-4 shrink-0 text-muted-foreground" />
              <span>Previous agents</span>
              <span className="ml-auto flex items-center gap-1 text-muted-foreground">
                {previousAgents}
                <ChevronRight className="size-3.5" />
              </span>
            </button>
            {parentThread && (
              <p className="px-1 pb-1 text-[11px] text-muted-foreground">
                Spawned from: {parentThread.title}
              </p>
            )}
            {children.length > 0 && (
              <div>
                <p className="px-1 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Subagents ({children.length})
                </p>
                {children.map(threadRow)}
              </div>
            )}
            <div className="mx-1 my-2 h-px bg-border" />
            <div className="flex items-center gap-2.5 px-1 py-1.5 text-[13px]">
              <Bot className="size-4 shrink-0 text-muted-foreground" />
              <span>OpenCode</span>
              <span className="ml-auto truncate font-mono text-[11px] text-muted-foreground">
                {modelChip}
              </span>
            </div>
            <div className="px-1 py-1">
              <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                <span>Context</span>
                <span>{Math.round(contextTokens / 1000)}k / 1m</span>
              </div>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-secondary">
                <div
                  className="h-full rounded-full bg-foreground/70 transition-all"
                  style={{ width: `${Math.min(100, (contextTokens / 1_000_000) * 100)}%` }}
                />
              </div>
            </div>
            {active.status === "running" && (
              <p className="flex items-center gap-2 px-1 py-1.5 text-xs text-muted-foreground">
                <LoaderCircle className="size-3.5 animate-spin text-success" /> Running
              </p>
            )}
          </div>
        )}
      </div>
      <div className="shrink-0 border-t p-3">
        <div className="flex items-center gap-2 pb-2">
          <Suspense
            fallback={
              <span className="min-w-0 flex-1 truncate px-1 font-mono text-[11px] text-muted-foreground">
                {model || "model…"}
              </span>
            }
          >
            <T3ModelPicker models={models} model={model} onChange={setModel} />
          </Suspense>

        </div>
        <div className="rounded-xl border bg-background shadow-xs focus-within:border-primary/50 focus-within:ring-2 focus-within:ring-primary/10">
          {attachments.length > 0 && (
            <div className="flex flex-wrap gap-1.5 px-3 pt-2">
              {attachments.map((a, i) => (
                <span
                  key={`${a.name}-${i}`}
                  className="inline-flex items-center gap-1 rounded-md bg-secondary px-2 py-0.5 text-[11px] text-muted-foreground"
                >
                  <Paperclip className="size-3" />
                  <span className="max-w-32 truncate">{a.name}</span>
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
            aria-label="Message OpenCode thread"
            placeholder={
              active
                ? `Message ${active.title}… (Enter to send)`
                : "Start a new OpenCode thread…"
            }
            rows={3}
            className="max-h-36 min-h-16 w-full resize-none bg-transparent px-3.5 py-3 text-sm leading-5 outline-hidden placeholder:text-muted-foreground"
          />
          <div className="flex items-center justify-between border-t px-2 py-1.5">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              aria-label="Attach files"
              title="Attach files"
              className="flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
            >
              <Paperclip className="size-4" />
            </button>
            <span className="px-1 text-[10px] text-muted-foreground">
              {active?.status === "running"
                ? "Runs in background — switch threads freely"
                : "Enter to send · Shift+Enter for newline"}
            </span>
            <button
              type="button"
              onClick={send}
              disabled={!draft.trim()}
              aria-label="Send to OpenCode"
              className="flex size-8 items-center justify-center rounded-md bg-primary text-primary-foreground transition-colors hover:bg-primary/90 disabled:bg-muted disabled:text-muted-foreground"
            >
              <Send className="size-4" />
            </button>
          </div>
        </div>
        </div>
        </aside>
      </I18nProvider>
    </AppAtomRegistryProvider>
  );
}
