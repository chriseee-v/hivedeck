import { useEffect, useMemo, useState } from "react";
import {
  ArrowUpRight,
  Check,
  Clock3,
  Globe,
  MessageSquare,
  Palette,
  Plus,
  Trash2,
  Workflow,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useStored } from "@/lib/store";
import { fetchStatus } from "@/lib/opencode";
import type { HiveView } from "@/features/views";

// Ported from hive.ai-prev frontend/src/routes/today.tsx ("Today" launch
// screen): dot-matrix board, section cards, day/month/year bars, note,
// todos and quick links — all persisted on this device (hd.* keys kept).

const G: Record<string, string[]> = {
  H: ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
  I: ["11111", "00100", "00100", "00100", "00100", "00100", "11111"],
  V: ["10001", "10001", "10001", "10001", "10001", "01010", "00100"],
  E: ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
  D: ["11110", "10001", "10001", "10001", "10001", "10001", "01110"],
  C: ["01111", "10000", "10000", "10000", "10000", "10000", "01111"],
  K: ["10001", "10010", "10100", "11000", "10100", "10010", "10001"],
  L: ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
  G: ["01111", "10000", "10000", "10011", "10001", "10001", "01111"],
  P: ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
  U: ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
  "0": ["01110", "10011", "10101", "10101", "10101", "11001", "01110"],
  "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
  "2": ["01110", "10001", "00001", "00010", "00100", "01000", "11111"],
  "3": ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
  "4": ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
  "5": ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
  "6": ["00110", "01000", "10000", "11110", "10001", "10001", "01110"],
  "7": ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
  "8": ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
  "9": ["01110", "10001", "10001", "01111", "00001", "00010", "01100"],
  ":": ["00000", "00100", "00100", "00000", "00100", "00100", "00000"],
  " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
};
const COLS = 8;

/** Dot-matrix board that keeps cycling: HIVEDECK → clock → agents live → status. */
function DotBoard({ live, running }: { live: number; running: number }) {
  const [i, setI] = useState(0);
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const t = setInterval(() => {
      setI((x) => x + 1);
      setNow(new Date());
    }, 3500);
    return () => clearInterval(t);
  }, []);
  const hm = now
    ? `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`
    : "--:--";
  const words = ["HIVEDECK", ` ${hm} `, `${live} THREADS`, `${running} RUNNING`];
  const word = (words[i % words.length] ?? "HIVEDECK")
    .slice(0, COLS)
    .padEnd(COLS, " ")
    .replace(/[^A-Z0-9: ]/g, " ");
  const label = (words[i % words.length] ?? "HIVEDECK").trim();
  return (
    <div className="flex w-full justify-between gap-2" aria-label={label} role="img">
      {word.split("").map((ch, k) => (
        <div key={k} className="grid w-full grid-cols-5 gap-1">
          {(G[ch] ?? G[" "] ?? [])
            .join("")
            .split("")
            .map((b, j) => (
              <span
                key={j}
                style={{
                  transitionDelay: `${k * 35 + (j % 5) * 25 + Math.floor(j / 5) * 15}ms`,
                }}
                className={cn(
                  "aspect-square w-full rounded-[2px] transition-colors duration-300",
                  b === "1"
                    ? i % words.length === 0
                      ? "bg-foreground"
                      : "bg-primary"
                    : "bg-card",
                )}
              />
            ))}
        </div>
      ))}
    </div>
  );
}

type Todo = { id: number; text: string; done: boolean };
type QL = { label: string; href: string };
const DEFAULT_TODOS: Todo[] = [
  { id: 1, text: "Review Ledger migration", done: false },
  { id: 2, text: "Check GPU temps after training run", done: false },
];
const DEFAULT_LINKS: QL[] = [
  { label: "GitHub", href: "https://github.com" },
  { label: "Docker Hub", href: "https://hub.docker.com" },
  { label: "Grafana", href: "http://localhost:3000" },
  { label: "Ollama", href: "http://localhost:11434" },
  { label: "Hugging Face", href: "https://huggingface.co" },
  { label: "Portainer", href: "http://localhost:9000" },
];

const pct = (a: number, b: number) => Math.round((a / b) * 100);
function Bar({ label, value }: { label: string; value: number }) {
  const clamped = Math.min(100, Math.max(0, Math.round(value)));
  return (
    <div className="flex items-center gap-3 font-mono text-[11px]">
      <div className="h-2.5 w-40 overflow-hidden bg-card">
        <div className="h-full bg-foreground" style={{ width: `${clamped}%` }} />
      </div>
      <span className="text-muted-foreground">
        {label} {clamped}%
      </span>
    </div>
  );
}
const btn =
  "inline-flex h-11 min-w-11 items-center justify-center border border-border px-4 font-mono text-[11px] uppercase tracking-wider text-foreground active:bg-foreground active:text-background";

const CARDS: {
  view: HiveView;
  title: string;
  hint: string;
  Icon: typeof MessageSquare;
}[] = [
  { view: "chat", title: "Chat", hint: "parallel OpenCode threads", Icon: MessageSquare },
  {
    view: "automations",
    title: "Automations",
    hint: "Nerve desk, crons, kanban",
    Icon: Workflow,
  },
  { view: "design", title: "Design", hint: "Open Design artifacts", Icon: Palette },
  { view: "browser", title: "Browser", hint: "Electron Chromium pane", Icon: Globe },
];

export function HiveLanding({
  onOpen,
  liveThreads,
  runningNow,
}: {
  onOpen: (view: HiveView) => void;
  liveThreads: number;
  runningNow: number;
}) {
  const [now, setNow] = useState<Date | null>(null);
  const [oc, setOc] = useState<{
    ok: boolean;
    version?: string;
    error?: string;
    live: boolean;
  } | null>(null);
  useEffect(() => {
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    let alive = true;
    void fetchStatus().then((s) => {
      if (alive) setOc(s);
    });
    return () => {
      alive = false;
    };
  }, []);

  const [note, setNote] = useStored(
    "hd.note",
    "Hivedeck is the command center for my agent swarm.",
  );
  const [todos, setTodos] = useStored<Todo[]>("hd.todos", DEFAULT_TODOS);
  const [links, setLinks] = useStored<QL[]>("hd.links", DEFAULT_LINKS);
  const [todo, setTodo] = useState("");
  const [editing, setEditing] = useState(false);
  const [nl, setNl] = useState({ label: "", href: "" });

  const d = now;
  const dayPct = d ? pct(d.getHours() * 60 + d.getMinutes(), 1440) : 0;
  const monthPct = d
    ? pct(d.getDate(), new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())
    : 0;
  const yearPct = d
    ? pct(d.getTime() - new Date(d.getFullYear(), 0, 1).getTime(), 365 * 864e5)
    : 0;
  const linkHits = links;

  const subFor = (view: HiveView) =>
    view === "chat"
      ? `${runningNow} running now`
      : view === "automations"
        ? "Nerve desk + crons · kanban"
        : view === "design"
          ? "systems · templates · artifacts"
          : view === "browser"
            ? oc?.live
              ? "Electron WebContentsView"
              : "web fallback preview"
            : "live deck";

  const cards = useMemoTab(CARDS, subFor);

  return (
    <div className="min-h-full overflow-y-auto">
      <div className="mx-auto max-w-[1440px] px-4 py-7 lg:px-7">
        <div className="mb-7 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-mono text-[10px] uppercase text-muted-foreground">
              YOUR COMMAND SYSTEM
            </p>
            <h1 className="mt-1 text-2xl font-semibold">Today</h1>
          </div>
          <span className="font-mono text-[10px] text-muted-foreground">
            {liveThreads} threads · {runningNow} running ·{" "}
            {oc
              ? oc.ok
                ? `OpenCode ${oc.version ?? "ready"}`
                : (oc.error ?? "OpenCode unavailable")
              : "checking OpenCode…"}
            {oc?.live ? " · Electron" : " · web demo"}
          </span>
        </div>
        <div className="mx-auto max-w-5xl border-y border-border py-7">
          <DotBoard live={liveThreads} running={runningNow} />
        </div>
        <section aria-label="Open a section" className="mx-auto mt-8 max-w-6xl">
          <div className="mb-3 flex items-center font-mono text-[11px] text-muted-foreground">
            SECTIONS<span className="ml-auto">HIVEDECK / 01</span>
          </div>
          <div className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:mx-0 sm:px-0">
            {cards.map((c) => {
              const Icon = c.Icon;
              return (
                <button
                  key={c.view}
                  type="button"
                  onClick={() => onOpen(c.view)}
                  className="group flex h-40 w-44 shrink-0 snap-start flex-col justify-between rounded-md border border-border bg-card/30 p-4 text-left transition-colors hover:border-foreground/50 active:border-primary sm:w-48"
                >
                  <span className="flex items-center justify-between">
                    <Icon className="h-6 w-6 text-foreground" strokeWidth={1.5} />
                    <ArrowUpRight className="h-4 w-4 text-muted-foreground" />
                  </span>
                  <span>
                    <span className="block font-mono text-sm uppercase tracking-wider">
                      {c.title}
                    </span>
                    <span className="mt-1 block font-mono text-[11px] text-primary">{c.sub}</span>
                    <span className="mt-1 block font-mono text-[10px] text-muted-foreground">
                      {c.hint}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </section>
        <main className="mx-auto mt-8 grid max-w-6xl gap-x-10 gap-y-8 border-t border-border bg-background pt-8 lg:grid-cols-2">
          <section>
            <div className="font-mono text-4xl">
              {d
                ? `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}.${String(d.getFullYear()).slice(2)}`
                : "--.--.--"}
            </div>
            <div className="mt-4 space-y-1.5">
              <Bar label="DAY" value={dayPct} />
              <Bar label="MONTH" value={monthPct} />
              <Bar label="YEAR" value={yearPct} />
            </div>
          </section>
          <section>
            <div className="font-mono text-3xl uppercase">
              {d ? d.toLocaleDateString("en", { weekday: "long" }) : "—"}
            </div>
            <div className="mt-4 flex items-center gap-3 font-mono text-[11px] uppercase text-muted-foreground">
              <span className="grid h-11 w-11 place-items-center border border-border text-primary">
                <Clock3 className="h-5 w-5" />
              </span>
              <div>
                Local time: {d ? d.toLocaleTimeString() : "--:--:--"}
                <br />
                Timezone: {d ? Intl.DateTimeFormat().resolvedOptions().timeZone : "—"}
                <br />
                Deck:{" "}
                <button
                  type="button"
                  className="text-primary underline"
                  onClick={() => onOpen("chat")}
                >
                  open chat
                </button>
              </div>
            </div>
          </section>

          <section className="grid gap-8 border-t border-border pt-6 sm:grid-cols-2">
            <div>
              <div className="mb-3 font-mono text-[11px] text-muted-foreground">NOTE</div>
              <textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                aria-label="Today note"
                className="min-h-40 w-full resize-none bg-transparent font-mono text-xs leading-relaxed outline-none"
              />
            </div>
            <div>
              <div className="mb-3 font-mono text-[11px] text-muted-foreground">TODO</div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (todo.trim()) {
                    setTodos([...todos, { id: Date.now(), text: todo.trim(), done: false }]);
                    setTodo("");
                  }
                }}
                className="flex gap-2"
              >
                <input
                  value={todo}
                  onChange={(e) => setTodo(e.target.value)}
                  placeholder="Enter a new todo"
                  aria-label="New todo"
                  className="h-11 min-w-0 flex-1 border-b border-border bg-transparent font-mono text-xs outline-none focus:border-primary"
                />
                <button type="submit" className={btn} aria-label="Add todo">
                  <Plus className="h-4 w-4" />
                </button>
              </form>
              <ul className="mt-3 space-y-1">
                {todos.map((t) => (
                  <li key={t.id} className="flex items-center gap-2 font-mono text-xs">
                    <button
                      type="button"
                      onClick={() =>
                        setTodos(todos.map((x) => (x.id === t.id ? { ...x, done: !x.done } : x)))
                      }
                      className={cn(
                        "flex min-h-11 min-w-0 flex-1 items-center justify-start gap-1 whitespace-normal text-left",
                        t.done && "text-muted-foreground line-through",
                      )}
                    >
                      {t.done && <Check className="h-3.5 w-3.5" />}
                      <span>{t.text}</span>
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete ${t.text}`}
                      onClick={() => setTodos(todos.filter((x) => x.id !== t.id))}
                      className="grid h-11 w-11 shrink-0 place-items-center"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </li>
                ))}
                {!todos.length && (
                  <li className="font-mono text-xs text-muted-foreground">
                    Nothing to do. Nice.
                  </li>
                )}
              </ul>
            </div>
          </section>

          <section className="border-t border-border pt-6">
            <div className="mb-3 flex items-center font-mono text-[11px] text-muted-foreground">
              LINKS
              <button
                type="button"
                onClick={() => setEditing(!editing)}
                className={cn(btn, "ml-auto")}
              >
                {editing ? "Done" : "Edit links"}
              </button>
            </div>
            <div className="grid grid-cols-2 gap-x-6 font-mono text-xs sm:grid-cols-3">
              {linkHits.map((l) => (
                <div key={l.label + l.href} className="flex items-center">
                  <a
                    href={l.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex min-h-11 flex-1 items-center hover:text-primary"
                  >
                    {l.label}
                  </a>
                  {editing && (
                    <button
                      type="button"
                      aria-label={`Remove ${l.label}`}
                      onClick={() => setLinks(links.filter((x) => x !== l))}
                      className="grid h-11 w-11 place-items-center"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
            {editing && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (nl.label.trim() && /^https?:\/\//.test(nl.href)) {
                    setLinks([...links, { label: nl.label.trim(), href: nl.href.trim() }]);
                    setNl({ label: "", href: "" });
                  } else if (nl.label.trim() || nl.href.trim()) {
                    toast.error("Link needs a label and an https:// URL");
                  }
                }}
                className="mt-3 flex flex-wrap gap-2"
              >
                <input
                  value={nl.label}
                  onChange={(e) => setNl({ ...nl, label: e.target.value })}
                  placeholder="Name"
                  aria-label="Link name"
                  className="h-11 w-28 border border-border bg-transparent px-3 font-mono text-xs outline-none"
                />
                <input
                  value={nl.href}
                  onChange={(e) => setNl({ ...nl, href: e.target.value })}
                  placeholder="https://…"
                  aria-label="Link URL"
                  className="h-11 min-w-0 flex-1 border border-border bg-transparent px-3 font-mono text-xs outline-none"
                />
                <button type="submit" className={btn}>
                  <Plus className="h-4 w-4" /> Add link
                </button>
              </form>
            )}
          </section>
          <footer className="flex items-center gap-3 font-mono text-[10px] text-muted-foreground lg:col-span-2">
            <button
              type="button"
              onClick={() => onOpen("chat")}
              className={cn(btn, "grid place-items-center")}
            >
              Open chat
            </button>{" "}
            Hivedeck // Today · saved on this device
          </footer>
        </main>
      </div>
    </div>
  );
}

type Card = (typeof CARDS)[number] & { sub: string };
function useMemoTab(
  cards: typeof CARDS,
  subFor: (view: HiveView) => string,
): Card[] {
  return useMemo(() => cards.map((c) => ({ ...c, sub: subFor(c.view) })), [cards, subFor]);
}
