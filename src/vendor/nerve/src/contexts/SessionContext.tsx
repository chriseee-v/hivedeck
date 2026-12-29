// @ts-nocheck
// Boundary shim for the vendored Nerve tree.
//
// Upstream SessionProvider maintains the gateway session roster from
// sessions.list polls and subscription events. This host derives the same
// SessionContextValue shape from its OpenCode threads: one session per
// thread under the single `opencode` agent. Every component that reads
// this context is byte-identical upstream code.
import { useEffect, useMemo } from 'react';
import { useThreads } from '@/lib/threads';

export function useSessionContext() {
  const { threads } = useThreads();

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
        state: running ? 'running' : 'idle',
        status: running ? 'running' : 'done',
        hasActiveRun: running,
        activeRunIds: running ? [`${t.id}-run`] : [],
      };
    });
    const anyRunning = nerveThreads.some((t) => t.status === 'running');
    const latest = nerveThreads[0];
    return {
      sessions,
      sessionsStale: false,
      sessionsLoading: false,
      sessionsReady: true,
      sessionsError: undefined,
      sessionsUpdatedAt: latest?.updatedAt,
      currentSession: sessions[0]?.sessionKey ?? '',
      busyState: { opencode: anyRunning },
      agentStatus: {
        opencode: {
          status: anyRunning ? 'STREAMING' : 'IDLE',
          since: latest?.updatedAt ?? Date.now(),
        },
      },
      streamedTokens: {},
      replyMarkers: undefined,
      refreshSessions: async () => {},
      markSessionRead: () => {},
      agentName: 'OpenCode',
      identityNames: {},
      defaultSessionKey: sessions[0]?.sessionKey ?? '',
      setCurrentSession: () => {},
    };
  }, [threads]);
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
