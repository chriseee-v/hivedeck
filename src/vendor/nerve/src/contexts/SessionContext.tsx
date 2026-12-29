// @ts-nocheck
// Boundary shim for the vendored Nerve tree.
//
// Upstream SessionProvider maintains the gateway session roster from
// sessions.list polls and subscription events. This host derives the same
// SessionContextValue shape from its OpenCode threads: one session per
// thread under the single `opencode` agent. Every component that reads
// this context is byte-identical upstream code.
import { useMemo } from 'react';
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
  return <>{children}</>;
}
