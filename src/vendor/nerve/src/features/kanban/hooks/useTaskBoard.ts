// @ts-nocheck
// Boundary shim for the vendored Nerve tree.
// Upstream useTaskBoard reads lanes/people/moves from the OpenClaw gateway
// and the Nerve server. This implements the same TaskBoard contract over
// the host's local kanban state (hd.kanban.v1) and OpenCode threads, so the
// exact KanbanBoard, task pages and chat review box render unchanged.

import { useCallback, useEffect, useMemo, useState } from 'react';
import { COLUMNS, type KanbanTask, type TaskStatus } from '../types';
import type { ShownTask } from '../lib/taskState';
import { People } from '../lib/people';
import { columnTitle } from '../tone';
import type { TaskMoves } from './useTaskMoves';
import type { KnownAgent } from '@/vendor/nerve/src/features/sessions/useAgents';
import { getGatewayHost } from '@/vendor/nerve/src/contexts/GatewayContext';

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

interface LocalCard {
  id: string;
  title: string;
  detail?: string;
  lane: 'backlog' | 'doing' | 'review' | 'done';
  source: string;
}

const AGENTS: KnownAgent[] = [
  { id: 'opencode', name: 'OpenCode', letters: 'OC' },
  { id: 'design-critic', name: 'Design Critic', letters: 'DC' },
  { id: 'workflow-scout', name: 'Workflow Scout', letters: 'WS' },
];

const LANE_TO_STATUS: Record<LocalCard['lane'], TaskStatus> = {
  backlog: 'backlog',
  doing: 'in-progress',
  review: 'review',
  done: 'done',
};
const STATUS_TO_LANE: Record<string, LocalCard['lane']> = {
  backlog: 'backlog',
  todo: 'backlog',
  'in-progress': 'doing',
  review: 'review',
  done: 'done',
  cancelled: 'backlog',
};

function loadCards(): LocalCard[] {
  try {
    const raw = localStorage.getItem('hd.kanban.v1');
    return raw ? (JSON.parse(raw) as LocalCard[]) : [];
  } catch {
    return [];
  }
}

function saveCards(cards: LocalCard[]): void {
  try {
    localStorage.setItem('hd.kanban.v1', JSON.stringify(cards));
  } catch {
    // Storage full/blocked: board state stays in memory for this mount.
  }
  window.dispatchEvent(new CustomEvent('hd-kanban-changed'));
}

function toShown(card: LocalCard, index: number): ShownTask {
  return {
    id: card.id,
    title: card.title,
    ...(card.detail ? { description: card.detail } : {}),
    status: LANE_TO_STATUS[card.lane],
    priority: 'normal',
    createdBy: 'operator',
    createdAt: 0,
    updatedAt: 0,
    version: 1,
    assignee:
      card.source === 'You'
        ? 'operator'
        : card.source === 'Design Critic'
          ? 'agent:design-critic'
          : card.source === 'Workflow Scout'
            ? 'agent:workflow-scout'
            : 'agent:opencode',
    labels: [],
    columnOrder: index,
    feedback: [],
  };
}

export function useTaskBoard(opts?: {
  active?: boolean;
  initialFilters?: Record<string, string>;
  tell?: (toast: { text: string }) => void;
}): TaskBoard {
  const active = opts?.active ?? true;
  const [cards, setCards] = useState<LocalCard[]>(() => loadCards());
  // New KanbanHeader expects KanbanFilters shape ({q, priority[], assignee, labels[]}).
  const [filters, setFilters] = useState<Record<string, string>>(
    opts?.initialFilters ?? ({ q: "", priority: [], assignee: "", labels: [] } as unknown as Record<string, string>),
  );

  const reload = useCallback(() => {
    setCards(loadCards());
  }, []);

  useEffect(() => {
    if (!active) return;
    reload();
    const onChange = () => reload();
    window.addEventListener('hd-kanban-changed', onChange);
    window.addEventListener('storage', onChange);
    return () => {
      window.removeEventListener('hd-kanban-changed', onChange);
      window.removeEventListener('storage', onChange);
    };
  }, [active, reload]);

  const people = useMemo(() => new People(AGENTS), []);
  const rows = useMemo(() => cards.map(toShown), [cards]);
  const laneTitle = useCallback((status: TaskStatus) => columnTitle(status), []);
  const cardsIn = useCallback(
    (status: TaskStatus) => rows.filter((t) => t.status === status),
    [rows],
  );

  const patchCard = useCallback((id: string, patch: Partial<LocalCard>) => {
    setCards((prev) => {
      const next = prev.map((c) => (c.id === id ? { ...c, ...patch } : c));
      saveCards(next);
      return next;
    });
  }, []);

  const moves = useMemo<TaskMoves>(
    () => ({
      rows,
      returned: new Map<string, KanbanTask>(),
      canStart: true,
      underWay: () => undefined,
      effectOf: (task, status) => {
        if (status === 'in-progress' && (task.status === 'backlog' || task.status === 'todo')) {
          return { effect: 'starts', words: 'Start agent' };
        }
        if (task.status === 'in-progress' && status !== 'in-progress') {
          return { effect: 'stops', words: 'Stop agent' };
        }
        return null;
      },
      dropWords: (_task, status) => `Move to ${columnTitle(status)}`,
      move: (task, status) => patchCard(task.id, { lane: STATUS_TO_LANE[status] ?? 'backlog' }),
      start: (task) => {
        const api = getGatewayHost()?.threadsApi;
        if (api) {
          api.createThread({ title: task.title, prompt: task.description ?? task.title });
        }
        patchCard(task.id, { lane: 'doing' });
      },
      stop: (task) => patchCard(task.id, { lane: 'backlog' }),
      approve: (task) => patchCard(task.id, { lane: 'done' }),
      sendBack: async () => true,
      readAgain: async () => {},
      remove: (task) => {
        setCards((prev) => {
          const next = prev.filter((c) => c.id !== task.id);
          saveCards(next);
          return next;
        });
      },
    }),
    [patchCard, rows],
  );

  const addTask = useCallback(async (task: { title: string; description?: string }) => {
    const card: LocalCard = {
      id: `card-${Date.now()}`,
      title: task.title,
      ...(task.description ? { detail: task.description } : {}),
      lane: 'backlog',
      source: 'You',
    };
    setCards((prev) => {
      const next = [card, ...prev];
      saveCards(next);
      return next;
    });
  }, []);

  return {
    loading: false,
    error: null,
    filters,
    filtered: false,
    setFilters,
    fetchTasks: async () => {
      reload();
      return null;
    },
    updateTask: async () => null,
    boardColumns: [...COLUMNS],
    boardConfig: null,
    ready: true,
    known: true,
    rows,
    cardsIn,
    laneTitle,
    agents: AGENTS,
    people,
    moves,
    newIn: 'todo',
    addTask,
  };
}
