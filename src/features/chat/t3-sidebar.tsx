import { useEffect, useMemo, useState } from "react";
import { Bot, Plus, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { fetchStatus, getBridge, isElectron } from "@/lib/opencode";
import type { Thread, ThreadsApi } from "@/lib/threads";
import { SidebarThreadRow } from "@/vendor/t3code/components/sidebar/SidebarThreadRow";
import { DEFAULT_SIDEBAR_ROW_LAYOUT } from "@/vendor/t3code/client-runtime/threadRowLayout";
import { I18nProvider } from "@/vendor/t3code/i18n/I18nProvider";
import { AppAtomRegistryProvider } from "@/vendor/t3code/rpc/atomRegistry";
import { PROVIDER_ENTRIES, threadToSidebarShell } from "./t3-thread-pane";

const NOOP = () => {};
const NOOP_EVENT = (_event: unknown) => {};

/**
 * Left conversation pane, T3 sidebar style: searchable thread list
 * (Running now / Previous) with exact upstream `SidebarThreadRow`s.
 * Subagent threads live under their parent in the details pane.
 */
export function T3Sidebar({
  threadsApi,
  activeThreadId,
  onSelectThread,
}: {
  threadsApi: ThreadsApi;
  activeThreadId: string | null;
  onSelectThread: (id: string) => void;
}) {
  const { threads, createThread, removeThread } = threadsApi;
  const [query, setQuery] = useState("");
  const [hostLabel, setHostLabel] = useState("Local");

  useEffect(() => {
    let alive = true;
    void getBridge()
      ?.hostInfo?.()
      .then((info) => {
        if (alive && info) setHostLabel(info.username || info.hostname || "Local");
      })
      .catch(() => undefined);
    // Prefer the active OpenCode account (e.g. tdckombangaming@gmail.com)
    // over the OS username — that's the account the agent runs as.
    void fetchStatus()
      .then((s) => {
        if (alive && s.account) setHostLabel(s.account);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  const active = threads.find((t) => t.id === activeThreadId) ?? threads[0] ?? null;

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

  const matches = (t: Thread) =>
    !query.trim() || t.title.toLowerCase().includes(query.trim().toLowerCase());
  // Orphans (parent deleted) surface as roots instead of vanishing.
  const isRoot = (t: Thread) =>
    !t.parentThreadId || !threads.some((p) => p.id === t.parentThreadId);
  const running = useMemo(
    () =>
      threads.filter(
        (t) => isRoot(t) && t.source !== "nerve" && t.status === "running" && matches(t),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [threads, query],
  );
  const previous = useMemo(
    () =>
      threads.filter(
        (t) => isRoot(t) && t.source !== "nerve" && t.status !== "running" && matches(t),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [threads, query],
  );

  function newThread() {
    const id = createThread();
    onSelectThread(id);
    toast.success("New OpenCode thread");
  }

  const threadRow = (t: Thread) => {
    const selected = active?.id === t.id;
    return (
      <div key={t.id} className="group relative">
        <SidebarThreadRow
          thread={threadToSidebarShell(t, { isActive: selected, rootThreadId: rootIdOf(t) })}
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

  return (
    <AppAtomRegistryProvider>
      <I18nProvider>
        <aside aria-label="Conversations" className="hidden w-72 shrink-0 flex-col border-r bg-sidebar lg:flex">
          <div className="flex h-14 shrink-0 items-center justify-between border-b px-4">
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <Bot className="size-4 text-primary" /> Conversations
            </h2>
            <button
              type="button"
              onClick={newThread}
              aria-label="New thread"
              title="New thread"
              className="flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
            >
              <Plus className="size-4" />
            </button>
          </div>

          <div className="shrink-0 px-3 py-3">
            <label className="flex h-9 items-center gap-2 rounded-md border bg-background px-2.5 text-muted-foreground focus-within:ring-2 focus-within:ring-ring">
              <Search className="size-4 shrink-0" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label="Search conversations"
                placeholder="Search conversations"
                className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-hidden placeholder:text-muted-foreground"
              />
            </label>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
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
            {running.length === 0 && previous.length === 0 && (
              <p className="px-2 py-3 text-xs text-muted-foreground">
                {query.trim()
                  ? "No conversations match your search."
                  : "No conversations yet. Start one below — several can run in parallel."}
              </p>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2 border-t px-4 py-3 text-xs text-muted-foreground">
            <span className="size-2 rounded-full bg-success" />
            <span className="truncate">
              {hostLabel} · OpenCode {isElectron() ? "live" : "demo"}
            </span>
          </div>
        </aside>
      </I18nProvider>
    </AppAtomRegistryProvider>
  );
}
