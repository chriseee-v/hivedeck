// @ts-nocheck
// @ts-nocheck
// Boundary shim for the vendored Nerve tree.
// Upstream useTaskMoves drives server-backed moves over the OpenClaw gateway.
// The host app implements this exact interface over local state + OpenCode
// threads, so the exact Kanban components render unchanged.

import type { KanbanTask, TaskStatus } from '../types';
import type { PendingMove } from '../lib/boardRows';
import type { ShownTask } from '../lib/taskState';

export interface MoveEffect {
  effect: 'starts' | 'stops' | null;
  words: string | null;
}

export interface TaskMoves {
  rows: ShownTask[];
  returned: ReadonlyMap<string, KanbanTask>;
  canStart: boolean;
  underWay: (id: string) => PendingMove | undefined;
  effectOf: (task: ShownTask, status: TaskStatus) => MoveEffect | null;
  dropWords: (task: ShownTask, status: TaskStatus) => string | null;
  move: (task: ShownTask, status: TaskStatus, index: number) => void;
  start: (task: ShownTask) => void;
  stop: (task: ShownTask) => void;
  approve: (task: ShownTask) => void;
  sendBack: (task: ShownTask, note: string) => Promise<boolean>;
  readAgain: (task: ShownTask) => Promise<void>;
  remove: (task: ShownTask) => void;
}

export function useTaskMoves(): TaskMoves {
  throw new Error('useTaskMoves is provided by the host adapter in this app');
}
