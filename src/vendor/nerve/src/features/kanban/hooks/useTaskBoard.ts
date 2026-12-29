// @ts-nocheck
// @ts-nocheck
// Boundary shim for the vendored Nerve tree.
// Upstream useTaskBoard reads lanes/people/moves from the OpenClaw gateway
// and the Nerve server. The host app builds this exact TaskBoard shape from
// local state, so the exact KanbanBoard renders unchanged.

import type { TaskStatus } from '../types';
import type { ShownTask } from '../lib/taskState';
import type { People } from '../lib/people';
import type { TaskMoves } from './useTaskMoves';
import type { KnownAgent } from '@/vendor/nerve/src/features/sessions/useAgents';

export interface TaskBoard {
  loading: boolean;
  error: unknown;
  filters: Record<string, string>;
  filtered: boolean;
  setFilters: (filters: Record<string, string>) => void;
  fetchTasks: (options?: { silent?: boolean }) => Promise<unknown>;
  updateTask: (...args: never[]) => Promise<unknown>;
  boardColumns: TaskStatus[];
  boardConfig: unknown;
  ready: boolean;
  known: boolean;
  rows: ShownTask[];
  cardsIn: (status: TaskStatus) => ShownTask[];
  laneTitle: (status: TaskStatus) => string;
  agents: readonly KnownAgent[];
  people: People;
  moves: TaskMoves;
  newIn: TaskStatus;
  addTask: (task: { title: string; description?: string }) => Promise<void>;
}

export function useTaskBoard(): TaskBoard {
  throw new Error('useTaskBoard is provided by the host adapter in this app');
}
