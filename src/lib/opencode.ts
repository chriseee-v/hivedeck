/**
 * OpenCode bridge.
 *
 * The only model provider for this app is the local OpenCode CLI
 * (`opencode run`, `opencode models`, `opencode session list`).
 * In Electron the main process spawns the CLI and streams its
 * `--format json` events through the preload bridge (`window.hiveDeck`).
 * In a plain browser there is no bridge, so a clearly-labelled demo
 * stream is used instead — no fake "live" claims.
 */
export type QuestionField = {
  key: string;
  header: string;
  question: string;
  type?: string;
  options?: { label: string; description?: string; value: string }[];
  custom?: boolean;
  required?: boolean;
};

export type OpenCodeEvent = {
  runId: string;
  type: "text" | "thinking" | "tool" | "step" | "done" | "error" | "question" | "questionDone";
  tokens?: { input?: number; output?: number; reasoning?: number };
  output?: string;
  text?: string;
  tool?: string;
  toolCallId?: string;
  sessionId?: string;
  error?: string;
  question?: { id: string; sessionId?: string; title?: string; fields: QuestionField[] };
  questionId?: string;
};

/** Rich catalog row (Nerve gateway models shape), enriched in Electron main. */
export type ModelCatalogEntry = {
  id: string;
  label: string;
  name?: string;
  provider: string;
  providerName?: string;
  runtime?: { id: string; label: string };
  thinkingLevels?: { id: string; label: string }[];
  thinkingOptions?: string[];
  thinkingDefault?: string;
  reasoning?: boolean;
};

export type BrowserBounds = { x: number; y: number; width: number; height: number };
export type BrowserState = {
  url: string;
  title: string;
  canGoBack: boolean;
  canGoForward: boolean;
  inspectEnabled: boolean;
};
export type PickedElement = {
  selector: string;
  tag: string;
  text: string;
  outerHTML: string;
  box: { x: number; y: number; width: number; height: number };
};
/** One title card scraped from a Prime Video search-results page. */
export type PrimeExtractItem = {
  title: string;
  url: string;
  image: string;
  snippet: string;
};
export type PrimeExtractResult = {
  url: string;
  title: string;
  items: PrimeExtractItem[];
  /** Visible page text (trimmed), for sign-in / no-results diagnosis. */
  text: string;
};

export type HiveDeckBridge = {
  isElectron: true;
  platform: string;
  opencodeStatus: () => Promise<{ ok: boolean; version?: string; error?: string; account?: string }>;
  opencodeModels: () => Promise<string[]>;
  opencodeModelCatalog?: () => Promise<ModelCatalogEntry[]>;
  opencodeSessions: () => Promise<string[]>;
  runOpencode: (req: {
    runId?: string;
    prompt: string;
    sessionId?: string;
    model?: string;
    cwd?: string;
    title?: string;
    files?: string[];
  }) => Promise<{ runId: string }>;
  getPathForFile?: (file: File) => string;
  abortOpencode: (runId: string) => Promise<boolean>;
  questionReply?: (req: {
    sessionId: string;
    formId: string;
    answer: Record<string, string | string[]>;
  }) => Promise<{ ok: boolean }>;
  questionReject?: (req: { sessionId: string; formId: string }) => Promise<{ ok: boolean }>;
  hostInfo?: () => Promise<{ hostname: string; username: string }>;
  hostOpenPath?: (p: string) => Promise<boolean>;
  gitDiffstat?: (
    cwd?: string,
  ) => Promise<{ available: boolean; insertions: number; deletions: number }>;
  onOpencodeEvent: (cb: (e: OpenCodeEvent) => void) => () => void;
  browserShow: (bounds: BrowserBounds) => Promise<boolean>;
  browserHide: () => Promise<boolean>;
  browserNavigate: (url: string) => Promise<BrowserState | null>;
  browserBack: () => Promise<BrowserState | null>;
  browserForward: () => Promise<BrowserState | null>;
  browserReload: () => Promise<BrowserState | null>;
  browserToggleInspect: () => Promise<BrowserState | null>;
  browserGetPicked: () => Promise<PickedElement | null>;
  browserExtractPrime?: () => Promise<PrimeExtractResult | null>;
  onBrowserState: (cb: (s: BrowserState) => void) => () => void;
};

declare global {
  interface Window {
    hiveDeck?: HiveDeckBridge;
  }
}

export function getBridge(): HiveDeckBridge | undefined {
  if (typeof window === "undefined") return undefined;
  return window.hiveDeck;
}

export const isElectron = () => Boolean(getBridge());

/**
 * Default selection only (the full list stays available in pickers):
 * contributor models require a paid-endpoint opt-in on the OpenCode org
 * and fail immediately, so they must never be the first-run default.
 */
export const pickDefaultModel = (models: string[]): string =>
  models.find((m) => !m.toLowerCase().includes("contributor")) ?? models[0] ?? "";

export const FALLBACK_MODELS = [
  "opencode-go/deepseek-v4.1-flash",
  "opencode-go/claude-haiku-5-5",
  "opencode-go/gemini-4-argon",
  "opencode-go/glm-5.3-flash",
  "opencode-go/kimi-k3.1-pro-fast",
];

export async function fetchModels(): Promise<{ models: string[]; live: boolean }> {
  const bridge = getBridge();
  if (bridge) {
    try {
      const models = await bridge.opencodeModels();
      if (models.length) return { models, live: true };
    } catch {
      /* fall through to demo list */
    }
  }
  return { models: FALLBACK_MODELS, live: false };
}

export async function fetchModelCatalog(): Promise<ModelCatalogEntry[]> {
  const bridge = getBridge();
  if (bridge?.opencodeModelCatalog) {
    try {
      const catalog = await bridge.opencodeModelCatalog();
      if (Array.isArray(catalog) && catalog.length) return catalog;
    } catch {
      /* fall through to derived catalog */
    }
  }
  const { models } = await fetchModels();
  return models.map((id) => {
    const slash = id.indexOf("/");
    return {
      id,
      label: (slash > 0 ? id.slice(slash + 1) : id).replace(/[-_]+/g, " "),
      provider: slash > 0 ? id.slice(0, slash) : "",
      runtime: { id: "opencode", label: "OpenCode" },
    };
  });
}

export async function fetchStatus(): Promise<{ ok: boolean; version?: string; error?: string; account?: string; live: boolean }> {
  const bridge = getBridge();
  if (!bridge) return { ok: false, live: false, error: "Demo mode — open in Electron for live OpenCode" };
  try {
    const s = await bridge.opencodeStatus();
    return { ...s, live: true };
  } catch (e) {
    return { ok: false, live: true, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function fetchSessions(): Promise<string[]> {
  const bridge = getBridge();
  if (!bridge) return [];
  try {
    return await bridge.opencodeSessions();
  } catch {
    return [];
  }
}

/**
 * Run one OpenCode prompt. Returns a runId. Events arrive via callback.
 * In demo mode a simulated stream is emitted (text + a tool row + done).
 */
export function runPrompt(
  prompt: string,
  opts: { sessionId?: string; model?: string; cwd?: string; title?: string; files?: string[] },
  onEvent: (e: OpenCodeEvent) => void,
): { runId: string; cancel: () => void } {
  const bridge = getBridge();
  if (bridge) {
    let runId = `run-${Date.now()}`;
    // Unsubscribe on terminal events, not only on cancel: previously every
    // completed run leaked its bridge listener (and closure) for the life
    // of the window. Covers host chat and Nerve-embedded runs alike.
    let off: () => void = () => undefined;
    let offCalled = false;
    const offOnce = () => {
      if (!offCalled) {
        offCalled = true;
        off();
      }
    };
    off = bridge.onOpencodeEvent((e) => {
      if (e.runId !== runId) return;
      onEvent(e);
      if (e.type === "done" || e.type === "error") offOnce();
    });
    bridge
      .runOpencode({ runId, prompt, ...opts })
      .then((r) => {
        if (r.runId && r.runId !== runId) {
          // Main process assigns the id only when none was requested; we
          // always request ours so events can never be filtered out.
          runId = r.runId;
        }
      })
      .catch((err) => {
        onEvent({
          runId,
          type: "error",
          error: err instanceof Error ? err.message : String(err),
        });
        offOnce();
      });
    return {
      runId,
      cancel: () => {
        void bridge.abortOpencode(runId).catch(() => undefined);
        offOnce();
      },
    };
  }

  // Demo stream (web only).
  const runId = `demo-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
  const text = `Demo agent response (no Electron bridge detected).\n\nYou asked: ${prompt.slice(0, 280)}${prompt.length > 280 ? "…" : ""}\n\nRun the Electron app (\`npm run electron:dev\`) to execute this prompt for real with the local OpenCode CLI.`;
  let i = 0;
  let cancelled = false;
  let askedDemoQuestion = false;
  const words = text.split(/(?<=\s)/);
  onEvent({ runId, type: "tool", tool: "demo:echo" });
  onEvent({ runId, type: "thinking", text: "Demo thinking: reading the request before answering. " });
  // Demo-only: simulate the main agent composing a context-rich DESIGN_TASK
  // brief for design requests (in Electron the real agent does this,
  // asking clarifying questions first when details are missing).
  const userPortion = prompt.split("\n\n[Routing note:")[0] ?? prompt;
  if (/\bposter\b/i.test(userPortion)) {
    onEvent({
      runId,
      type: "text",
      text: "DESIGN_TASK: Poster for a coffee shop: cozy rustic style, cream and espresso-brown palette, kraft-paper texture, a latte with heart art; headline text \"Slow mornings. Strong coffee.\" and subtext \"Fresh roasted daily\"; portrait 2:3 format.",
    });
    onEvent({
      runId,
      type: "done",
      ...(opts.sessionId ? { sessionId: opts.sessionId } : {}),
    });
    return {
      runId,
      cancel: () => {
        cancelled = true;
      },
    };
  }
  let awaitingDemoAnswer = false;
  const timer = window.setInterval(() => {
    if (cancelled) return;
    // Demo questions pause the stream until the user answers the card
    // (replyToQuestion sets window.__demoQuestionAnswered).
    if (awaitingDemoAnswer) {
      if (!(window as unknown as { __demoQuestionAnswered?: boolean }).__demoQuestionAnswered) {
        return;
      }
      awaitingDemoAnswer = false;
      onEvent({ runId, type: "text", text: "Thanks — noted (demo). " });
    }
    // Demo-only: exercise the interactive question card without Electron.
    if (
      !askedDemoQuestion &&
      i >= Math.floor(words.length / 2) &&
      /\b(color|colour|choose|preference)\b/i.test(prompt)
    ) {
      askedDemoQuestion = true;
      awaitingDemoAnswer = true;
      (window as unknown as { __demoQuestionAnswered?: boolean }).__demoQuestionAnswered = false;
      onEvent({
        runId,
        type: "question",
        sessionId: opts.sessionId ?? "demo-session",
        question: {
          id: "demo-question-1",
          sessionId: opts.sessionId ?? "demo-session",
          title: "Questions",
          fields: [
            {
              key: "q0",
              header: "Color scheme",
              question: "Which color scheme should I use?",
              type: "string",
              custom: true,
              options: [
                { label: "Sunset orange", description: "Warm orange tones", value: "Sunset orange" },
                { label: "Ocean blue", description: "Cool blue tones", value: "Ocean blue" },
              ],
            },
          ],
        },
      });
    }
    if (i >= words.length) {
      window.clearInterval(timer);
      onEvent({
        runId,
        type: "done",
        ...(opts.sessionId ? { sessionId: opts.sessionId } : {}),
      });
      return;
    }
    onEvent({ runId, type: "text", text: words.slice(i, i + 3).join("") });
    i += 3;
  }, 60);
  return {
    runId,
    cancel: () => {
      cancelled = true;
      window.clearInterval(timer);
    },
  };
}
