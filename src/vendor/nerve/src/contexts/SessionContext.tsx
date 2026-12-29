// @ts-nocheck
// @ts-nocheck
// Boundary shim for the vendored Nerve tree.
// Upstream SessionProvider subscribes to the OpenClaw gateway session list.
// The host app has no gateway sessions, so this supplies the same context
// shape with empty live state. Every component that reads it is upstream code.
import { createContext } from 'react';

export const SessionContext = createContext(null);

export function useSessionContext() {
  return {
    sessions: [],
    sessionsStale: false,
    sessionsLoading: false,
    sessionsReady: true,
    sessionsError: undefined,
    sessionsUpdatedAt: undefined,
    currentSession: '',
    busyState: {},
    agentStatus: {},
    streamedTokens: {},
    replyMarkers: undefined,
    refreshSessions: async () => {},
    markSessionRead: () => {},
    agentName: 'OpenCode',
    identityNames: {},
    defaultSessionKey: '',
    setCurrentSession: () => {},
  };
}

export function SessionProvider({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
