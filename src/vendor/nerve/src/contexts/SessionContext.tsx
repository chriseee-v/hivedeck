// @ts-nocheck
// Boundary shim for the vendored Nerve tree.
//
// Upstream SessionProvider maintains the gateway session roster from
// sessions.list polls and subscription events. This host derives the same
// SessionContextValue shape from its OpenCode threads: one session per
// thread under the single `opencode` agent. Every component that reads
// this context is byte-identical upstream code.
import { useEffect, useMemo, useState } from 'react';
import { fetchModelCatalog, type ModelCatalogEntry } from '@/lib/opencode';
import { useThreads } from '@/lib/threads';

function threadIdForKey(key: string): string {
  const parts = key.split(':');
  return parts[parts.length - 1] ?? key;
}

export function useSessionContext() {
  const { threads, createThread, removeThread, renameThread, markRead, markUnread, setThreadModel, setThreadThinking } =
    useThreads();
  const [catalog, setCatalog] = useState<ModelCatalogEntry[]>([]);
  useEffect(() => {
    let alive = true;
    void fetchModelCatalog()
      .then((c) => {
        if (alive) setCatalog(c);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  return useMemo(() => {
    // Namespace isolation: Nerve shows only threads created through its own
    // gateway (source === "nerve"), never main-chat conversations.
    const nerveThreads = threads.filter((t) => t.source === "nerve");
    const sessions = nerveThreads.map((t) => {
      const key = `agent:opencode:chat:${t.id}`;
      const running = t.status === 'running';
      return {
        sessionKey: key,
        key,
        id: t.sessionId ?? t.id,
        sessionId: t.sessionId ?? t.id,
        identityName: t.title,
        label: t.title,
        displayName: t.title,
        agentId: 'opencode',
        updatedAt: t.updatedAt,
        lastActivityAt: t.updatedAt,
        createdAt: t.createdAt,
        model: t.model,
        thinkingLevel: t.thinkingLevel,
        ...(() => {
          const cat = t.model
            ? catalog.find((m) => m.id === t.model) ??
              catalog.find((m) => m.id.endsWith('/' + t.model))
            : undefined;
          return cat?.thinkingLevels
            ? {
                thinkingLevels: cat.thinkingLevels,
                thinkingOptions: cat.thinkingLevels.map((l) => l.id),
                ...(cat.thinkingDefault ? { thinkingDefault: cat.thinkingDefault } : {}),
              }
            : {};
        })(),
        state: running ? 'running' : 'idle',
        status: running ? 'running' : 'done',
        hasActiveRun: running,
        activeRunIds: running ? [`${t.id}-run`] : [],
      };
    });
    const anyRunning = nerveThreads.some((t) => t.status === 'running');
    const latest = nerveThreads[0];
    const unreadSessions: Record<string, boolean> = {};
    for (const t of nerveThreads) {
      if (t.unread) unreadSessions[`agent:opencode:chat:${t.id}`] = true;
    }
    return {
      sessions,
      sessionsStale: false,
      roster: {
        started: () => 1,
        readAt: () => 1,
        subscribe: () => () => {},
      },
      sessionsLoading: false,
      sessionsReady: true,
      sessionsError: undefined,
      sessionsErrorReason: null,
      sessionsUpdatedAt: latest?.updatedAt,
      currentSession: sessions[0]?.sessionKey ?? '',
      finishOpeningHistory: () => {},
      busyState: { opencode: anyRunning },
      agentStatus: {
        opencode: {
          status: anyRunning ? 'STREAMING' : 'IDLE',
          since: latest?.updatedAt ?? Date.now(),
        },
      },
      streamedTokens: {},
      unreadSessions,
      replyMarkers: undefined,
      refreshSessions: async () => {},
      markSessionRead: (key: string) => markRead(threadIdForKey(key)),
      markSessionUnread: (key: string) => markUnread(threadIdForKey(key)),
      deleteSession: async (sessionKey: string) => {
        removeThread(threadIdForKey(sessionKey));
      },
      deleteSessions: async (
        sessionKeys: readonly string[],
        opts?: { onProgress?: (done: number) => void; signal?: AbortSignal },
      ) => {
        let done = 0;
        for (const key of sessionKeys) {
          if (opts?.signal?.aborted) break;
          removeThread(threadIdForKey(key));
          done += 1;
          opts?.onProgress?.(done);
        }
        return { deleted: done, failed: [], isCut: false };
      },
      removeAgent: async (agentId: string) => {
        try {
          const raw = JSON.parse(localStorage.getItem('hd.nerve.agents.v1') || '[]');
          const list = (Array.isArray(raw) ? raw : []).filter((a) => a.id !== agentId);
          localStorage.setItem('hd.nerve.agents.v1', JSON.stringify(list));
        } catch {}
      },
      getAgentRemovalInfo: async () => null,
      spawnSession: async (opts: {
        kind: 'root' | 'subagent';
        task: string;
        model?: string;
        thinking?: string;
        label?: string;
        parentSessionKey?: string;
      }) => {
        const id = createThread({
          title: opts.label || opts.task.slice(0, 48) || 'New agent',
          prompt: opts.task,
          source: 'nerve',
          ...(opts.model ? { model: opts.model } : {}),
          ...(opts.kind === 'subagent' && opts.parentSessionKey
            ? { parentThreadId: threadIdForKey(opts.parentSessionKey) }
            : {}),
        });
        if (opts.thinking) setThreadThinking(id, opts.thinking);
      },
      renameSession: async (sessionKey: string, label: string) => {
        renameThread(threadIdForKey(sessionKey), label);
      },
      updateSession: (sessionKey: string, updates: Record<string, unknown>) => {
        const tid = threadIdForKey(sessionKey);
        if (typeof updates.label === 'string') renameThread(tid, updates.label);
        if (typeof updates.model === 'string' && updates.model) setThreadModel(tid, updates.model);
        if (typeof updates.thinkingLevel === 'string' && updates.thinkingLevel) {
          setThreadThinking(tid, updates.thinkingLevel);
        }
      },
      agentName: 'OpenCode',
      identityNames: {},
      defaultSessionKey: sessions[0]?.sessionKey ?? '',
      setCurrentSession: () => {},
    };
  }, [threads, catalog, createThread, removeThread, renameThread, markRead, markUnread, setThreadModel, setThreadThinking]);
}

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const { threads, createThread } = useThreads();
  // Chat history only loads for a current session; seed Nerve's own main
  // session (namespace-tagged, invisible to the main chat) whenever none
  // exists. No one-shot guard: re-seed if it ever disappears, so a send
  // can never hit "No chat is open yet" for lack of a session.
  useEffect(() => {
    if (!threads.some((t) => t.source === 'nerve')) {
      createThread({ title: 'Main chat', source: 'nerve' });
    }
  }, [threads, createThread]);
  return <>{children}</>;
}
