import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import { getBridge, runPrompt, type OpenCodeEvent } from "@/lib/opencode";
import { uid } from "@/lib/store";
import { startDesignDelegation } from "@/features/chat/design-delegate";

export type ThreadMessage = {
  id: string;
  role: "user" | "assistant" | "thinking" | "tool" | "system";
  text: string;
  time: string;
  ts?: number;
  output?: string;
  endedAt?: number;
  toolCallId?: string;
};

export type QuestionFieldOption = { label: string; description?: string; value: string };
export type QuestionField = {
  key: string;
  header: string;
  question: string;
  type?: string;
  options?: QuestionFieldOption[];
  custom?: boolean;
  required?: boolean;
};
export type PendingQuestion = {
  id: string;
  sessionId?: string | undefined;
  title?: string | undefined;
  fields: QuestionField[];
};

export type Thread = {
  id: string;
  title: string;
  sessionId?: string;
  model?: string;
  cwd?: string;
  /** Set when this thread was spawned as a subagent of another thread. */
  parentThreadId?: string;
  /** Namespace tag (e.g. "nerve") isolating host-app threads from main chat. */
  source?: string;
  tokensIn?: number;
  tokensOut?: number;
  status: "running" | "idle" | "error";
  /** Interactive agent question awaiting the user's answer (serve form). */
  pendingQuestion?: PendingQuestion | undefined;
  thinkingLevel?: string | undefined;
  createdAt: number;
  updatedAt: number;
  unread: boolean;
  messages: ThreadMessage[];
};

const timeOf = (ts: number) =>
  new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" }).format(new Date(ts));

/**
 * T3-style parallel OpenCode threads.
 * Each thread owns one OpenCode session (`--session`), can run while others
 * run, and streams text / tool events into its own transcript.
 */
// Shared singleton store: every useThreads() call site (host shell, main
// chat, Nerve shims) must read/write the SAME thread list. Per-instance
// localStorage state diverged — e.g. Nerve's seeded thread was overwritten
// by the host instance's stale snapshot, leaving Nerve with no open chat.
let sharedThreads: Thread[] = [];
let sharedHydrated = false;
const sharedListeners = new Set<() => void>();

let persistTimer: ReturnType<typeof setTimeout> | null = null;
let lastPersistAt = 0;
function persistSharedThreads() {
  lastPersistAt = Date.now();
  persistTimer = null;
  try {
    window.localStorage.setItem("hd.t3threads", JSON.stringify(sharedThreads));
  } catch {
    /* storage unavailable */
  }
}

function setSharedThreads(updater: Thread[] | ((prev: Thread[]) => Thread[])) {
  const next =
    typeof updater === "function"
      ? (updater as (prev: Thread[]) => Thread[])(sharedThreads)
      : updater;
  if (next === sharedThreads) return;
  sharedThreads = next;
  // Streamed tokens patch the store many times per second; stringifying the
  // whole thread list to localStorage on every patch saturates the UI
  // thread. Coalesce writes (leading + trailing throttle).
  const since = Date.now() - lastPersistAt;
  if (since > 400) {
    persistSharedThreads();
  } else if (!persistTimer) {
    persistTimer = setTimeout(persistSharedThreads, 400 - since);
  }
  for (const listener of [...sharedListeners]) listener();
}

function subscribeSharedThreads(onStoreChange: () => void) {
  if (!sharedHydrated) {
    sharedHydrated = true;
    try {
      const raw = window.localStorage.getItem("hd.t3threads");
      if (raw != null) {
        const parsed = JSON.parse(raw) as Thread[];
        if (Array.isArray(parsed) && parsed.length) sharedThreads = parsed;
      }
    } catch {
      /* storage unavailable */
    }
  }
  sharedListeners.add(onStoreChange);
  if (sharedThreads.length) onStoreChange();
  return () => {
    sharedListeners.delete(onStoreChange);
  };
}

function useSharedThreads() {
  const threads = useSyncExternalStore(
    subscribeSharedThreads,
    () => sharedThreads,
    () => sharedThreads,
  );
  const setThreads = useCallback(
    (updater: Thread[] | ((prev: Thread[]) => Thread[])) =>
      setSharedThreads(updater),
    [],
  );
  return [threads, setThreads] as const;
}

export function useThreads() {
  const [threads, setThreads] = useSharedThreads();
  const cancels = useRef(new Map<string, () => void>());
  const delegatedDesignTasks = useRef(new Set<string>());
  // Synchronous mirror of streamed assistant text per thread: the done
  // handler runs in the same tick as the final text event, before React
  // state (and threadsRef) has committed it.
  const streamedTextByThread = useRef(new Map<string, string>());

  // Any thread left "running" by a previous app session is idle now.
  useEffect(() => {
    setThreads((prev) =>
      prev.some((t) => t.status === "running")
        ? prev.map((t) => (t.status === "running" ? { ...t, status: "idle" as const } : t))
        : prev,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const patch = useCallback((id: string, fn: (t: Thread) => Thread) => {
    setThreads((prev) => prev.map((t) => (t.id === id ? fn(t) : t)));
  }, [setThreads]);

  const threadsRef = useRef<Thread[]>(threads);
  useEffect(() => {
    threadsRef.current = threads;
  }, [threads]);

  const closeThinking = (messages: ThreadMessage[]): ThreadMessage[] => {
    const last = messages[messages.length - 1];
    if (last?.role === "thinking" && !last.endedAt) {
      return [...messages.slice(0, -1), { ...last, endedAt: Date.now() }];
    }
    return messages;
  };

  const appendMessage = useCallback(
    (
      threadId: string,
      role: ThreadMessage["role"],
      text: string,
      output?: string,
      toolCallId?: string,
    ) => {
      patch(threadId, (t) => ({
        ...t,
        updatedAt: Date.now(),
        messages: [
          ...(role === "thinking" ? t.messages : closeThinking(t.messages)),
          {
            id: uid("m"),
            role,
            text,
            time: timeOf(Date.now()),
            ts: Date.now(),
            ...(output ? { output } : {}),
            ...(toolCallId ? { toolCallId } : {}),
          },
        ],
      }));
    },
    [patch],
  );

  const streamText = useCallback(
    (threadId: string, text: string, role: "assistant" | "thinking" = "assistant") => {
      patch(threadId, (t) => {
        const messages = role === "thinking" ? [...t.messages] : closeThinking([...t.messages]);
        const last = messages[messages.length - 1];
        if (last?.role === role) {
          messages[messages.length - 1] = { ...last, text: last.text + text };
        } else {
          messages.push({ id: uid("m"), role, text, time: timeOf(Date.now()), ts: Date.now() });
        }
        return { ...t, updatedAt: Date.now(), messages };
      });
    },
    [patch],
  );

  // Subagents are spawned by the main agent (its task/subagent tool calls and
  // child OpenCode sessions), never by the user directly: child sessions
  // routed by sessionID become child threads under their parent.
  const findOrCreateChildThread = useCallback(
    (parentId: string, sessionId?: string, title?: string): string => {
      const all = threadsRef.current;
      const parent = all.find((t) => t.id === parentId);
      const existing =
        all.find((t) => t.parentThreadId === parentId && sessionId && t.sessionId === sessionId) ??
        (!sessionId
          ? all.find((t) => t.parentThreadId === parentId && t.status === "running" && !t.sessionId)
          : undefined);
      if (existing) return existing.id;
      const child: Thread = {
        id: uid("thread"),
        title: title?.trim() ? title.trim().slice(0, 64) : "Subagent",
        parentThreadId: parentId,
        ...(sessionId ? { sessionId } : {}),
        ...(parent?.cwd ? { cwd: parent.cwd } : {}),
        ...(parent?.model ? { model: parent.model } : {}),
        status: "running",
        createdAt: Date.now(),
        updatedAt: Date.now(),
        unread: false,
        tokensIn: 0,
        tokensOut: 0,
        messages: [],
      };
      threadsRef.current = [child, ...all];
      setThreads((prev) => (prev.some((t) => t.id === child.id) ? prev : [child, ...prev]));
      return child.id;
    },
    [setThreads],
  );

  const resolveEventThread = useCallback(
    (parentId: string, eventSessionId?: string): string => {
      if (!eventSessionId) return parentId;
      const parent = threadsRef.current.find((t) => t.id === parentId);
      if (!parent) return parentId;
      if (!parent.sessionId) {
        patch(parentId, (t) => ({ ...t, sessionId: eventSessionId }));
        threadsRef.current = threadsRef.current.map((t) =>
          t.id === parentId ? { ...t, sessionId: eventSessionId } : t,
        );
        return parentId;
      }
      if (eventSessionId === parent.sessionId) return parentId;
      return findOrCreateChildThread(parentId, eventSessionId);
    },
    [findOrCreateChildThread, patch],
  );

  const sendToThread = useCallback(
    (threadId: string, prompt: string, model?: string, files?: string[]) => {
      const trimmed = prompt.trim();
      if (!trimmed) return;
      const wasEmpty = (threads.find((t) => t.id === threadId)?.messages.length ?? 0) === 0;
      appendMessage(threadId, "user", trimmed);
      patch(threadId, (t) => ({
        ...t,
        status: "running",
        unread: false,
        ...(model ? { model } : {}),
        title: wasEmpty && t.title === "New thread" ? trimmed.slice(0, 64) : t.title,
      }));

      const thread = threads.find((t) => t.id === threadId);
      const runModel = model ?? thread?.model;
      const designIntent =
        /\b(poster|flyer|banner|logo|landing page|mockup|thumbnail|invitation|pitch deck|slide deck|cover art)\b/i.test(
          trimmed,
        );
      // Tell the main agent about design delegation (it has no other way to
      // know the DESIGN_TASK: marker exists): design deliverables are routed
      // to the Open Design service instead of being improvised here. For a
      // detected design request the instruction leads the prompt (agents
      // skimp on trailing notes) and generation tools are hard-blocked
      // host-side below — the agent cannot drift into image/SVG work.
      const routingNote =
        "[Routing note: if this request is for a design deliverable (poster, logo, landing page, deck, banner, flyer, mockup, illustration), do not generate it yourself (no image tools) and do not just forward the user's sentence. There IS a Design tab in this app, and the one-line marker below is exactly how you send work there: the host routes it to the Open Design service automatically. Never tell the user to paste a prompt into the Design tab themselves, and never claim you cannot reach it. First use your question tool to ask about any missing details that matter (subject/business name, exact text or headline to show, style/tone, colors, audience, size/aspect ratio, must-include elements). Then reply with exactly one line `DESIGN_TASK: <detailed brief>` and nothing else, where the brief spells out everything Open Design needs: subject, exact on-design text (quoted verbatim), style and palette, layout/format, and constraints, incorporating the user's answers and this conversation's context.]";
      const modelPrompt = designIntent
        ? "[Design task — mandatory routing] This is a design deliverable: delegate it to the Open Design service (Design tab) via the DESIGN_TASK: marker described below. Do NOT use image generation, execute, bash, shell, write, or edit tools for this request, and do not build an SVG substitute yourself. Ask via your question tool first if details are missing.\n\n" +
          trimmed +
          "\n\n" +
          routingNote
        : trimmed + "\n\n" + routingNote;
      const handleRef: { current: { cancel: () => void } | null } = { current: null };
      const delegateDesignFallback = () => {
        const key = `${threadId}:fallback:${trimmed}`;
        if (delegatedDesignTasks.current.has(key)) return;
        delegatedDesignTasks.current.add(key);
        const threadNow = threadsRef.current.find((t) => t.id === threadId);
        const contextLines = (threadNow?.messages ?? [])
          .filter((m) => m.role === "user" || m.role === "assistant")
          .filter(
            (m) =>
              !m.text.includes("[Routing note:") &&
              !m.text.includes("DESIGN_TASK:") &&
              !/don't have a design tab|do not have a design tab|ready-to-paste|paste.*prompt.*design tab/i.test(
                m.text,
              ),
          )
          .slice(-6)
          .map((m) => `${m.role === "user" ? "User" : "Assistant"}: ${m.text}`)
          .join("\n");
        const fallbackBrief = `Design request: ${trimmed}\n\nConversation context (honor every detail and answer given):\n${contextLines}`;
        appendMessage(threadId, "tool", "Open Design");
        startDesignDelegation(fallbackBrief, ({ projectName, html }) => {
          appendMessage(
            threadId,
            "system",
            html
              ? `Open Design created "${projectName}" - open the Design tab to view it.`
              : `Open Design failed for "${projectName}".`,
          );
        });
      };
      const handle = runPrompt(
        modelPrompt,
        {
          ...(thread?.sessionId ? { sessionId: thread.sessionId } : {}),
          ...(runModel ? { model: runModel } : {}),
          ...(thread?.cwd ? { cwd: thread.cwd } : {}),
          ...(thread?.title ? { title: thread.title } : {}),
          ...(files && files.length > 0 ? { files } : {}),
        },
        (event: OpenCodeEvent) => {
          const targetId = resolveEventThread(threadId, event.sessionId);
          if (event.type === "text" && event.text) {
            streamedTextByThread.current.set(
              targetId,
              (streamedTextByThread.current.get(targetId) ?? "") + event.text,
            );
            streamText(targetId, event.text);
          } else if (event.type === "thinking" && event.text) {
            streamText(targetId, event.text, "thinking");
          } else if (event.type === "tool") {
            const toolName = event.tool ?? "tool call";
            // Hard routing for design requests: if the agent reaches for
            // generation/execution tools instead of delegating, cancel the
            // run and delegate host-side with conversation context.
            if (
              designIntent &&
              targetId === threadId &&
              (/image|execute|bash|shell|generate|draw|render/i.test(toolName) ||
                toolName === "write" ||
                toolName === "edit")
            ) {
              handleRef.current?.cancel();
              delegateDesignFallback();
              patch(threadId, (t) => ({ ...t, status: "idle", pendingQuestion: undefined }));
              return;
            }
            const isSubagentTool =
              /subagent|task/i.test(toolName) || /subagent/i.test(event.text ?? "");
            if (isSubagentTool && targetId === threadId) {
              findOrCreateChildThread(threadId, undefined, event.text || "Subagent");
            }
            // Serve streams one tool call as started→called→success events;
            // update the existing row (by call id) instead of duplicating it.
            const existingTool = event.toolCallId
              ? threadsRef.current
                  .find((t) => t.id === targetId)
                  ?.messages.find((m) => m.toolCallId === event.toolCallId)
              : undefined;
            if (existingTool) {
              patch(targetId, (t) => ({
                ...t,
                messages: t.messages.map((m) =>
                  m.id === existingTool.id
                    ? { ...m, text: toolName || m.text, ...(event.output ? { output: event.output } : {}) }
                    : m,
                ),
              }));
            } else {
              appendMessage(targetId, "tool", toolName, event.output, event.toolCallId);
            }
          } else if (event.type === "question" && event.question) {
            const q = event.question;
            patch(targetId, (t) => ({
              ...t,
              pendingQuestion: {
                id: q.id,
                sessionId: q.sessionId || event.sessionId || t.sessionId,
                title: q.title,
                fields: q.fields,
              },
            }));
            appendMessage(targetId, "tool", "question");
          } else if (event.type === "questionDone") {
            patch(targetId, (t) =>
              t.pendingQuestion?.id === event.questionId
                ? { ...t, pendingQuestion: undefined }
                : t,
            );
          } else if (event.type === "step") {
            // Step markers are not conversation content; only accumulate usage.
            if (event.tokens) {
              patch(targetId, (t) => ({
                ...t,
                tokensIn: (t.tokensIn ?? 0) + (event.tokens?.input ?? 0),
                tokensOut: (t.tokensOut ?? 0) + (event.tokens?.output ?? 0),
              }));
            }
            if (event.text === "step_finish" && targetId !== threadId) {
              patch(targetId, (t) => ({ ...t, status: "idle", updatedAt: Date.now() }));
            }
          } else if (event.type === "done") {
            cancels.current.delete(threadId);
            patch(threadId, (t) => ({
              ...t,
              status: "idle",
              updatedAt: Date.now(),
              pendingQuestion: undefined,
              messages: closeThinking(t.messages),
              ...(event.sessionId ? { sessionId: event.sessionId } : {}),
            }));
            // Any still-running children of this run settle with it.
            for (const child of threadsRef.current) {
              if (child.parentThreadId === threadId && child.status === "running") {
                patch(child.id, (t) => ({ ...t, status: "idle", messages: closeThinking(t.messages) }));
              }
            }
            // Agent-initiated delegation: if the main agent asks for a design
            // (DESIGN_TASK: <brief>), hand it to the Open Design agent.
            const threadNow = threadsRef.current.find((t) => t.id === threadId);
            const lastAssistant = [...(threadNow?.messages ?? [])]
              .reverse()
              .find((m) => m.role === "assistant");
            const streamed = streamedTextByThread.current.get(threadId);
            streamedTextByThread.current.delete(threadId);
            const candidateText =
              streamed && streamed.trim() ? streamed : lastAssistant?.text;
            // Line-anchored: the routing note itself mentions the marker
            // mid-sentence; only a reply line dedicated to it delegates.
            const marker = candidateText?.match(/^\s*DESIGN_TASK:\s*(.+)$/m);
            const rawBrief = marker?.[1]?.trim();
            const brief =
              rawBrief && !rawBrief.startsWith("<") && !/exactly one line/i.test(rawBrief)
                ? rawBrief
                : undefined;
            if (brief) {
              const key = `${threadId}:${brief}`;
              if (!delegatedDesignTasks.current.has(key)) {
                delegatedDesignTasks.current.add(key);
                appendMessage(threadId, "tool", "Open Design");
                startDesignDelegation(brief, ({ projectName, html }) => {
                  appendMessage(
                    threadId,
                    "system",
                    html
                      ? `Open Design created "${projectName}" - open the Design tab to view it.`
                      : `Open Design failed for "${projectName}".`,
                  );
                });
              }
            } else if (designIntent) {
              // Fallback: the agent improvised/refused instead of emitting
              // DESIGN_TASK:. Delegate anyway with conversation context.
              delegateDesignFallback();
            }
          } else if (event.type === "error") {
            streamedTextByThread.current.delete(threadId);
            cancels.current.delete(threadId);
            patch(targetId, (t) => ({ ...t, status: "error", pendingQuestion: undefined }));
            // A run we cancelled to delegate to Open Design is not a failure.
            if (
              !(
                designIntent &&
                delegatedDesignTasks.current.has(`${threadId}:fallback:${trimmed}`)
              )
            ) {
              appendMessage(targetId, "system", `Run failed: ${event.error ?? "unknown error"}`);
            }
          }
        },
      );
      handleRef.current = handle;
      cancels.current.set(threadId, handle.cancel);
    },
    [appendMessage, patch, streamText, threads, resolveEventThread, findOrCreateChildThread],
  );

  const createThread = useCallback(
    (opts?: {
      title?: string;
      model?: string;
      cwd?: string;
      prompt?: string;
      parentThreadId?: string;
      source?: string;
    }) => {
      const thread: Thread = {
        id: uid("thread"),
        title: opts?.title ?? "New thread",
        ...(opts?.model ? { model: opts.model } : {}),
        ...(opts?.cwd ? { cwd: opts.cwd } : {}),
        ...(opts?.parentThreadId ? { parentThreadId: opts.parentThreadId } : {}),
        ...(opts?.source ? { source: opts.source } : {}),
        status: "idle",
        createdAt: Date.now(),
        updatedAt: Date.now(),
        unread: false,
        tokensIn: 0,
        tokensOut: 0,
        messages: [],
      };
      setThreads((prev) => [thread, ...prev]);
      if (opts?.prompt) {
        // send after insert so the transcript includes the user message
        setTimeout(() => sendToThread(thread.id, opts.prompt as string, opts.model), 0);
      }
      return thread.id;
    },
    [sendToThread, setThreads],
  );

  const abortThread = useCallback(
    (threadId: string) => {
      cancels.current.get(threadId)?.();
      cancels.current.delete(threadId);
      patch(threadId, (t) => ({ ...t, status: "idle" }));
      appendMessage(threadId, "system", "Run stopped by you.");
    },
    [appendMessage, patch],
  );

  const removeThread = useCallback(
    (threadId: string) => {
      cancels.current.get(threadId)?.();
      cancels.current.delete(threadId);
      // Cascade to descendants: deleting a parent must not strand its
      // subagent threads in the store (invisible in the sidebar, still
      // shown in the chat pane via fallback selection).
      setThreads((prev) => {
        const kill = new Set([threadId]);
        let grew = true;
        while (grew) {
          grew = false;
          for (const t of prev) {
            if (t.parentThreadId && kill.has(t.parentThreadId) && !kill.has(t.id)) {
              kill.add(t.id);
              grew = true;
              cancels.current.get(t.id)?.();
              cancels.current.delete(t.id);
            }
          }
        }
        return prev.filter((t) => !kill.has(t.id));
      });
    },
    [setThreads],
  );

  const markRead = useCallback(
    (threadId: string) => patch(threadId, (t) => ({ ...t, unread: false })),
    [patch],
  );

  const markUnread = useCallback(
    (threadId: string) => patch(threadId, (t) => ({ ...t, unread: true })),
    [patch],
  );

  const renameThread = useCallback(
    (threadId: string, title: string) => {
      if (!title.trim()) return;
      patch(threadId, (t) => ({ ...t, title: title.trim() }));
    },
    [patch],
  );

  const resetThreadMessages = useCallback(
    (threadId: string) => {
      patch(threadId, (t) => {
        const { sessionId: _sessionId, ...rest } = t;
        return { ...rest, messages: [], status: "idle" as const };
      });
    },
    [patch],
  );

  const spawnSubagent = useCallback(
    (parentThreadId: string, prompt: string, model?: string) => {
      const parent = threads.find((t) => t.id === parentThreadId);
      const resolvedModel = model ?? parent?.model;
      return createThread({
        parentThreadId,
        title: `Subagent · ${prompt.trim().slice(0, 44)}`,
        ...(parent?.cwd ? { cwd: parent.cwd } : {}),
        ...(resolvedModel ? { model: resolvedModel } : {}),
        prompt,
      });
    },
    [createThread, threads],
  );

  const replyToQuestion = useCallback(
    (threadId: string, answer: Record<string, string | string[]>) => {
      try {
        (window as unknown as { __demoQuestionAnswered?: boolean }).__demoQuestionAnswered = true;
      } catch {}
      const thread = threadsRef.current.find((t) => t.id === threadId);
      const pending = thread?.pendingQuestion;
      if (!pending) return;
      const bridge = getBridge();
      const sessionId = pending.sessionId || thread?.sessionId || "";
      if (bridge?.questionReply) {
        void bridge
          .questionReply({ sessionId, formId: pending.id, answer })
          .catch(() => undefined);
      }
      patch(threadId, (t) => ({ ...t, pendingQuestion: undefined }));
      const summary = pending.fields
        .map((f) => {
          const v = answer[f.key];
          const val = Array.isArray(v) ? v.join(", ") : v;
          return val ? `${f.question} -> ${val}` : null;
        })
        .filter(Boolean)
        .join("\n");
      appendMessage(
        threadId,
        "system",
        summary ? `You answered the agent's question:\n${summary}` : "Question dismissed.",
      );
    },
    [appendMessage, patch],
  );

  const rejectQuestion = useCallback(
    (threadId: string) => {
      try {
        (window as unknown as { __demoQuestionAnswered?: boolean }).__demoQuestionAnswered = true;
      } catch {}
      const thread = threadsRef.current.find((t) => t.id === threadId);
      const pending = thread?.pendingQuestion;
      if (!pending) return;
      const bridge = getBridge();
      const sessionId = pending.sessionId || thread?.sessionId || "";
      if (bridge?.questionReject) {
        void bridge.questionReject({ sessionId, formId: pending.id }).catch(() => undefined);
      }
      patch(threadId, (t) => ({ ...t, pendingQuestion: undefined }));
      appendMessage(threadId, "system", "Question dismissed.");
    },
    [appendMessage, patch],
  );

  return {
    threads,
    createThread,
    spawnSubagent,
    sendToThread,
    abortThread,
    removeThread,
    markRead,
    markUnread,
    appendThreadMessage: appendMessage,
    renameThread,
    resetThreadMessages,
    replyToQuestion,
    rejectQuestion,
    setThreadModel: (threadId: string, model: string) =>
      patch(threadId, (t) => ({ ...t, model })),
    setThreadThinking: (threadId: string, thinkingLevel: string) =>
      patch(threadId, (t) => ({ ...t, thinkingLevel })),
  };
}

export type ThreadsApi = ReturnType<typeof useThreads>;
