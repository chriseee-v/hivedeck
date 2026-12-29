// @ts-nocheck
import { useMemo } from 'react';
import { useSessionContext } from '@/vendor/nerve/src/contexts/SessionContext';
import { isSessionLive } from '@/vendor/nerve/src/lib/paneState';
import { getSessionKey } from '@/vendor/nerve/src/types';
import { getRootAgentId } from './sessionKeys';

/** Whether any chat of this agent, or one of its subagents, works right now. */
export function useAgentAtWork(agentId: string): boolean {
  const { sessions, busyState, agentStatus } = useSessionContext();
  return useMemo(
    () => sessions.some((session) => getRootAgentId(getSessionKey(session)) === agentId && isSessionLive(session, busyState, agentStatus)),
    [sessions, busyState, agentStatus, agentId],
  );
}
