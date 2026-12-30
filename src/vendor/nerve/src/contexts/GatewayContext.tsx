// @ts-nocheck
// Boundary shim for the vendored Nerve tree.
//
// Upstream GatewayProvider opens a WebSocket to an OpenClaw gateway and
// speaks its RPC/event protocol. This host has no OpenClaw gateway: the
// same context value and RPC surface are implemented over the local
// OpenCode CLI threads instead. Every component that reads this context
// (ChatContext, SessionContext, panels) is byte-identical upstream code.
// Event frame shapes follow upstream test/sim/gatewaySim.ts exactly.

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  type ReactNode,
} from 'react';
import { runPrompt, type ModelCatalogEntry } from '@/lib/opencode';
import type { Thread, ThreadsApi } from '@/lib/threads';

export interface GatewayHostApi {
  threadsApi: ThreadsApi;
  model?: string;
  models?: string[];
  modelCatalog?: ModelCatalogEntry[];
}

/** Methods this shim actually implements; the UI gates features on this set. */
export const SHIM_METHODS: ReadonlySet<string> = new Set([
  'sessions.list', 'sessions.subscribe', 'sessions.create', 'sessions.delete',
  'sessions.patch', 'sessions.reset', 'sessions.get', 'sessions.describe',
  'sessions.usage', 'sessions.usage.logs', 'sessions.processes.list',
  'sessions.processes.stop', 'sessions.messages.subscribe',
  'sessions.messages.unsubscribe', 'agents.list', 'agents.create',
  'agents.delete', 'agents.files.list', 'agents.files.get', 'agents.files.set',
  'chat.history', 'chat.send', 'chat.abort', 'chat.message.get',
  'chat.pendingInputs.own', 'chat.pendingInputs.dismiss', 'chat.steerNow',
  'models.list', 'config.get', 'config.patch', 'cron.list', 'cron.add',
  'cron.runs', 'exec.approval.list', 'exec.approval.resolve',
]);

type CustomAgent = { id: string; name: string };

function loadCustomAgents(): CustomAgent[] {
  try {
    const raw = JSON.parse(localStorage.getItem('hd.nerve.agents.v1') || '[]');
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}
function saveCustomAgents(list: CustomAgent[]): void {
  try {
    localStorage.setItem('hd.nerve.agents.v1', JSON.stringify(list));
  } catch {}
}
function loadAgentFiles(agentId: string): Record<string, string> {
  try {
    const raw = JSON.parse(localStorage.getItem(`hd.nerve.agentfiles.${agentId}`) || '{}');
    return raw && typeof raw === 'object' ? raw : {};
  } catch {
    return {};
  }
}
function saveAgentFiles(agentId: string, files: Record<string, string>): void {
  try {
    localStorage.setItem(`hd.nerve.agentfiles.${agentId}`, JSON.stringify(files));
  } catch {}
}
function catalogFor(catalog: ModelCatalogEntry[] | undefined, ref: string | undefined) {
  if (!catalog || !ref) return undefined;
  return catalog.find((m) => m.id === ref) ?? catalog.find((m) => m.id.endsWith('/' + ref));
}

let host: GatewayHostApi | null = null;

export function setGatewayHost(next: GatewayHostApi | null): void {
  host = next;
}

export function getGatewayHost(): GatewayHostApi | null {
  return host;
}

type EventHandler = (msg: never) => void;

interface GatewayContextValue {
  connectionState: 'disconnected' | 'connecting' | 'connected' | 'reconnecting';
  connectionEpoch: number;
  viewerEpoch?: number;
  lostAt?: number | null;
  heardAt?: () => number | null;
  interventionAccess?: unknown;
  nativeAttention?: unknown;
  connect: (url: string, token: string) => Promise<void>;
  disconnect: () => void;
  retryNow: () => void;
  rpc: (method: string, params?: Record<string, unknown>, options?: unknown) => Promise<unknown>;
  connectError: string;
  reconnectAttempt: number;
  attachmentPolicy: unknown;
  methods: ReadonlySet<string> | null;
  model: string;
  thinking: string;
  reportSessions: (sessions: unknown[]) => void;
  isPollDeferred: () => boolean;
  isVisibleRef: { current: boolean };
  subscribe: (handler: EventHandler) => () => void;
}

const GatewayContext = createContext<GatewayContextValue | null>(null);

export function loadConfig(): { url?: string; token?: string } {
  try {
    return JSON.parse(localStorage.getItem('oc-config') || '{}');
  } catch {
    return {};
  }
}

export function saveConfig(url: string, token: string): void {
  try {
    localStorage.setItem('oc-config', JSON.stringify({ url, token }));
  } catch {
    // Storage can be full or blocked (e.g. Safari private browsing).
  }
}

const keyForThread = (threadId: string) => `agent:opencode:chat:${threadId}`;

function threadIdForKey(key: string): string {
  const parts = key.split(':');
  return parts[parts.length - 1] ?? key;
}

function toSession(thread: Thread, catalog?: ModelCatalogEntry[]) {
  const key = keyForThread(thread.id);
  const running = thread.status === 'running';
  const cat = catalogFor(catalog, thread.model);
  return {
    sessionKey: key,
    key,
    id: thread.sessionId ?? thread.id,
    sessionId: thread.sessionId ?? thread.id,
    identityName: thread.title,
    label: thread.title,
    displayName: thread.title,
    agentId: 'opencode',
    agentState: running ? 'running' : 'idle',
    state: running ? 'running' : 'idle',
    status: running ? 'running' : 'done',
    busy: running,
    processing: running,
    hasActiveRun: running,
    activeRunIds: running ? [`${thread.id}-run`] : [],
    model: thread.model,
    thinkingLevel: thread.thinkingLevel,
    ...(cat?.thinkingLevels
      ? { thinkingLevels: cat.thinkingLevels, thinkingOptions: cat.thinkingLevels.map((l) => l.id) }
      : {}),
    ...(cat?.thinkingDefault ? { thinkingDefault: cat.thinkingDefault } : {}),
    createdAt: thread.createdAt,
    updatedAt: thread.updatedAt,
    lastActivityAt: thread.updatedAt,
    startedAt: thread.createdAt,
  };
}

function historyRows(thread: Thread) {
  let seq = 0;
  const lastAssistantId = [...thread.messages].reverse().find((m) => m.role === 'assistant')?.id;
  return thread.messages.map((m) => {
    seq += 1;
    const base = { id: m.id, timestamp: thread.updatedAt, __openclaw: { id: m.id, seq } };
    if (m.role === 'user') {
      return { ...base, role: 'user', content: m.text };
    }
    if (m.role === 'tool') {
      return {
        ...base,
        role: 'toolResult',
        toolCallId: m.id,
        toolName: m.text.replace(/^tool:\s*/, '') || 'tool',
        content: [{ type: 'text', text: m.text }],
      };
    }
    if (m.role === 'system') {
      return { ...base, role: 'system', content: m.text };
    }
    return {
      ...base,
      role: 'assistant',
      content: [{ type: 'text', text: m.text }],
      model: thread.model,
      __openclaw: {
        id: m.id,
        seq,
        ...(m.id === lastAssistantId ? { runTerminal: true } : {}),
      },
    };
  });
}

export function GatewayProvider({ children }: { children: ReactNode }) {
  const handlersRef = useRef(new Set<EventHandler>());
  const seqRef = useRef(0);
  const runsRef = useRef(new Map<string, { cancel: () => void }>());

  const emit = useCallback((event: string, payload: Record<string, unknown>) => {
    const frame = { type: 'event', event, payload, seq: ++seqRef.current };
    for (const handler of [...handlersRef.current]) {
      try {
        handler(frame as never);
      } catch {
        // One bad consumer must not break the gateway fan-out.
      }
    }
  }, []);

  const subscribe = useCallback((handler: EventHandler) => {
    handlersRef.current.add(handler);
    return () => {
      handlersRef.current.delete(handler);
    };
  }, []);

  const sendChat = useCallback(
    (params: Record<string, unknown>) => {
      const api = host?.threadsApi;
      const sessionKey = String(params.sessionKey ?? '');
      const text = String(params.message ?? '');
      let threadId = threadIdForKey(sessionKey);
      const runId = `run-${Date.now()}`;
      if (!api) return { runId, status: 'started' };
      let thread = api.threads.find((t) => t.id === threadId);
      if (!thread) {
        // New conversation from an empty/stale session key: create the
        // Nerve-namespaced thread and run against it under the same key.
        threadId = api.createThread({ title: text.slice(0, 48) || 'New chat', source: 'nerve' });
        thread = api.threads.find((t) => t.id === threadId);
      }
      api.appendThreadMessage(threadId, 'user', text);
      const userRow = {
        role: 'user',
        content: text,
        timestamp: Date.now(),
        __openclaw: { id: `${threadId}-user-${Date.now()}`, seq: 0 },
      };
      emit('session.message', {
        sessionKey,
        agentId: 'opencode',
        message: userRow,
        messageId: userRow.__openclaw.id,
        messageSeq: 0,
      });
      let runSeq = 0;
      const agentFrame = (stream: string, data: Record<string, unknown>) => ({
        runId,
        sessionKey,
        agentId: 'opencode',
        seq: ++runSeq,
        stream,
        data,
      });
      const chatFrame = (payload: Record<string, unknown>) => ({
        runId,
        sessionKey,
        agentId: 'opencode',
        seq: ++runSeq,
        ...payload,
      });
      emit('agent', agentFrame('lifecycle', { phase: 'start', startedAt: Date.now() }));
      emit('chat', chatFrame({ state: 'status', phase: 'preparing_workspace' }));
      let accumulated = '';
      let toolCount = 0;
      const handle = runPrompt(
        text,
        {
          sessionId: thread?.sessionId,
          model: thread?.model ?? host?.model,
          cwd: thread?.cwd,
          title: thread?.title,
        },
        (event) => {
          if (event.type === 'thinking' && event.text) {
            emit('agent', agentFrame('thinking', { text: event.text }));
          } else if (event.type === 'text' && event.text) {
            const first = accumulated.length === 0;
            accumulated += event.text;
            emit(
              'chat',
              chatFrame({
                state: 'delta',
                deltaText: event.text,
                ...(first
                  ? {
                      message: {
                        role: 'assistant',
                        content: [{ type: 'text', text: accumulated }],
                        timestamp: Date.now(),
                      },
                    }
                  : {}),
              }),
            );
          } else if (event.type === 'tool' && event.tool) {
            toolCount += 1;
            const toolCallId = `${runId}-tc${toolCount}`;
            emit(
              'agent',
              agentFrame('tool', { phase: 'start', name: event.tool, toolCallId, args: {} }),
            );
            api.appendThreadMessage(threadId, 'tool', event.tool);
            emit('agent', agentFrame('tool', { phase: 'result', name: event.tool, toolCallId }));
            emit('agent', agentFrame('item', { kind: 'tool', phase: 'end', toolCallId }));
          } else if (event.type === 'done') {
            runsRef.current.delete(runId);
            if (accumulated) {
              api.appendThreadMessage(threadId, 'assistant', accumulated);
            }
            emit('agent', agentFrame('lifecycle', { phase: 'end', endedAt: Date.now() }));
            emit(
              'chat',
              chatFrame({
                state: 'final',
                stopReason: 'stop',
                message: {
                  role: 'assistant',
                  content: [{ type: 'text', text: accumulated }],
                  timestamp: Date.now(),
                },
              }),
            );
          } else if (event.type === 'error') {
            runsRef.current.delete(runId);
            emit('agent', agentFrame('lifecycle', { phase: 'end', endedAt: Date.now() }));
            emit('chat', chatFrame({ state: 'error', errorMessage: event.error ?? 'run failed' }));
          }
        },
      );
      runsRef.current.set(runId, handle);
      return { runId, status: 'started' };
    },
    [emit],
  );

  const rpc = useCallback(
    async (method: string, params: Record<string, unknown> = {}) => {
      const api = host?.threadsApi;
      switch (method) {
        case 'sessions.list': {
          if (!api) return { sessions: [], count: 0, totalCount: 0, hasMore: false, nextOffset: null };
          const spawnedBy = params.spawnedBy as string | undefined;
          const all = api.threads.filter((t) => t.source === 'nerve').map((t) => toSession(t, host?.modelCatalog));
          const sessions = spawnedBy ? all.filter((s) => s.sessionKey === spawnedBy) : all;
          return { sessions, count: sessions.length, totalCount: sessions.length, hasMore: false, nextOffset: null };
        }
        case 'sessions.subscribe':
          return { subscribed: false };
        case 'agents.list': {
          const base = [
            { id: 'opencode', identity: { name: 'OpenCode' }, workspace: '' },
            { id: 'design-critic', identity: { name: 'Design Critic' }, workspace: '' },
            { id: 'workflow-scout', identity: { name: 'Workflow Scout' }, workspace: '' },
          ];
          const custom = loadCustomAgents().map((a) => ({
            id: a.id,
            identity: { name: a.name },
            workspace: '',
          }));
          return { agents: [...base, ...custom], defaultId: 'opencode' };
        }
        case 'agents.create': {
          const rawName = String(params.name ?? params.label ?? params.agentId ?? params.id ?? 'Agent');
          const id =
            String(params.agentId ?? params.id ?? '') ||
            rawName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') ||
            `agent-${Date.now()}`;
          const list = loadCustomAgents();
          if (!list.some((a) => a.id === id)) {
            list.push({ id, name: rawName });
            saveCustomAgents(list);
          }
          return { ok: true, id, agentId: id, agent: { id, name: rawName } };
        }
        case 'agents.delete': {
          const id = String(params.agentId ?? params.id ?? '');
          saveCustomAgents(loadCustomAgents().filter((a) => a.id !== id));
          return { ok: true };
        }
        case 'agents.files.list': {
          const agentId = String(params.agentId ?? params.id ?? 'opencode');
          return { files: Object.keys(loadAgentFiles(agentId)).map((p) => ({ path: p })) };
        }
        case 'agents.files.get': {
          const agentId = String(params.agentId ?? params.id ?? 'opencode');
          const p = String(params.path ?? '');
          return { path: p, content: loadAgentFiles(agentId)[p] ?? null };
        }
        case 'agents.files.set': {
          const agentId = String(params.agentId ?? params.id ?? 'opencode');
          const p = String(params.path ?? '');
          const files = loadAgentFiles(agentId);
          if (p) files[p] = String(params.content ?? '');
          saveAgentFiles(agentId, files);
          return { ok: true };
        }
        case 'sessions.create': {
          if (!api) return {};
          const label = typeof params.label === 'string' ? params.label : undefined;
          const id = api.createThread({ ...(label ? { title: label } : {}), source: "nerve" });
          const key = keyForThread(id);
          return { sessionKey: key, key, sessionId: id, id, ok: true };
        }
        case 'sessions.delete': {
          if (api) api.removeThread(threadIdForKey(String(params.key ?? '')));
          return { deleted: true };
        }
        case 'sessions.patch': {
          if (api) {
            const tid = threadIdForKey(String(params.key ?? ''));
            if (typeof params.label === 'string') api.renameThread(tid, params.label);
            if (typeof params.model === 'string' && params.model) api.setThreadModel(tid, params.model);
            if (typeof params.thinkingLevel === 'string' && params.thinkingLevel) {
              api.setThreadThinking(tid, params.thinkingLevel);
            }
          }
          return {};
        }
        case 'sessions.describe': {
          const thread = api?.threads.find((t) => t.id === threadIdForKey(String(params.key ?? '')));
          return thread ? { ...toSession(thread, host?.modelCatalog), key: keyForThread(thread.id) } : {};
        }
        case 'sessions.get': {
          const thread = api?.threads.find((t) => t.id === threadIdForKey(String(params.key ?? '')));
          return thread ? toSession(thread, host?.modelCatalog) : {};
        }
        case 'sessions.usage': {
          const thread = api?.threads.find((t) => t.id === threadIdForKey(String(params.key ?? '')));
          return {
            key: String(params.key ?? ''),
            tokens: { input: thread?.tokensIn ?? 0, output: thread?.tokensOut ?? 0 },
            cost: 0,
            messages: thread?.messages.length ?? 0,
          };
        }
        case 'sessions.usage.logs':
          return { logs: [] };
        case 'sessions.processes.list':
          return { processes: [] };
        case 'sessions.processes.stop': {
          if (api) api.abortThread(threadIdForKey(String(params.key ?? params.sessionKey ?? '')));
          return { ok: true };
        }
        case 'chat.message.get': {
          const thread = api?.threads.find((t) => t.id === threadIdForKey(String(params.sessionKey ?? '')));
          const row = thread
            ? historyRows(thread).find((r) => r.__openclaw?.id === String(params.messageId ?? ''))
            : undefined;
          return row ?? {};
        }
        case 'chat.pendingInputs.own':
          return { inputs: [] };
        case 'chat.pendingInputs.dismiss':
          return { ok: true };
        case 'chat.steerNow': {
          const text = String(params.text ?? params.message ?? '');
          if (text) {
            return sendChat({ sessionKey: String(params.sessionKey ?? ''), message: text });
          }
          return { ok: true };
        }
        case 'exec.approval.list':
          return [];
        case 'exec.approval.resolve':
          return { ok: true };
        case 'cron.list': {
          try {
            const r = await fetch('/api/crons');
            const j = (await r.json().catch(() => null)) as Record<string, unknown> | null;
            const arr = (j?.['result'] ?? j?.['crons'] ?? []) as unknown[];
            return { jobs: arr, crons: arr };
          } catch {
            return { jobs: [], crons: [] };
          }
        }
        case 'cron.add': {
          try {
            const r = await fetch('/api/crons', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(params),
            });
            const j = (await r.json().catch(() => null)) as Record<string, unknown> | null;
            return j ?? { ok: r.ok };
          } catch {
            return { ok: false };
          }
        }
        case 'cron.runs':
          return { runs: [] };
        case 'sessions.reset': {
          if (api) api.resetThreadMessages(threadIdForKey(String(params.key ?? '')));
          return {};
        }
        case 'sessions.messages.subscribe':
          return { subscribed: true, key: params.key, agentId: 'opencode' };
        case 'sessions.messages.unsubscribe':
          return {};
        case 'chat.history': {
          const sessionKey = String(params.sessionKey ?? '');
          const thread = api?.threads.find((t) => t.id === threadIdForKey(sessionKey));
          const rows = thread ? historyRows(thread) : [];
          const limit = typeof params.limit === 'number' ? params.limit : 200;
          const running = thread?.status === 'running';
          return {
            sessionKey,
            sessionId: thread?.sessionId ?? thread?.id,
            messages: rows.slice(-limit),
            sessionInfo: {
              key: sessionKey,
              hasActiveRun: running,
              ...(running ? { status: 'running' } : {}),
            },
            hasMore: false,
            totalMessages: rows.length,
            nextOffset: Math.min(limit, rows.length),
          };
        }
        case 'chat.send':
          return sendChat(params);
        case 'chat.abort': {
          if (api) api.abortThread(threadIdForKey(String(params.sessionKey ?? '')));
          runsRef.current.get(String(params.runId ?? ''))?.cancel();
          return { ok: true };
        }
        case 'models.list': {
          if (host?.modelCatalog?.length) {
            return {
              models: host.modelCatalog.map((m) => ({
                id: m.id,
                label: m.label,
                ...(m.name ? { name: m.name } : {}),
                provider: m.provider,
                ...(m.providerName ? { providerName: m.providerName } : {}),
                ...(m.runtime ? { runtime: m.runtime } : {}),
                ...(m.thinkingLevels?.length ? { thinkingLevels: m.thinkingLevels } : {}),
                ...(m.thinkingDefault ? { thinkingDefault: m.thinkingDefault } : {}),
                reasoning: m.reasoning ?? false,
              })),
            };
          }
          return {
            models: (host?.models ?? []).map((id) => ({
              id,
              label: id.split('/').pop() ?? id,
              provider: id.split('/')[0] ?? '',
              runtime: { id: 'opencode', label: 'OpenCode' },
            })),
          };
        }
        case 'config.get':
          return {};
        case 'config.patch': {
          try {
            const cur = JSON.parse(localStorage.getItem('hd.nerve.config.v1') || '{}');
            const patch = (params.patch ?? params) as Record<string, unknown>;
            localStorage.setItem('hd.nerve.config.v1', JSON.stringify({ ...cur, ...patch }));
          } catch {}
          return { ok: true };
        }
        default:
          return {};
      }
    },
    [sendChat],
  );

  const value = useMemo<GatewayContextValue>(
    () => ({
      connectionState: 'connected',
      connectionEpoch: 1,
      viewerEpoch: 0,
      lostAt: null,
      heardAt: () => Date.now(),
      interventionAccess: undefined,
      nativeAttention: undefined,
      connect: async () => {},
      disconnect: () => {},
      retryNow: () => {},
      rpc,
      connectError: '',
      reconnectAttempt: 0,
      attachmentPolicy: null,
      methods: SHIM_METHODS,
      model: host?.model ?? '',
      thinking: '',
      reportSessions: () => {},
      isPollDeferred: () => false,
      isVisibleRef: { current: true },
      subscribe,
    }),
    [rpc, subscribe],
  );

  return <GatewayContext.Provider value={value}>{children}</GatewayContext.Provider>;
}

export function useGateway(): GatewayContextValue {
  const ctx = useContext(GatewayContext);
  if (!ctx) throw new Error('useGateway must be used within GatewayProvider');
  return ctx;
}

export function useGatewayOptional(): GatewayContextValue | null {
  return useContext(GatewayContext);
}

export function useGatewayMethod(name: string): boolean {
  const ctx = useContext(GatewayContext);
  return ctx ? ctx.methods === null || ctx.methods.has(name) : false;
}

export function useGatewayAttachmentPolicy(): unknown {
  return null;
}

export { GatewayContext };
export type { GatewayContextValue };
