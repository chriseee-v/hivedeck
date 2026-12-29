import { useEffect, useMemo, useState } from "react";
import {
  Bot,
  Check,
  ChevronRight,
  Clock3,
  Inbox,
  KanbanSquare,
  Play,
  Plus,
  Trash2,
  Workflow,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { uid, useStored } from "@/lib/store";
import { runPrompt } from "@/lib/opencode";

// Nerve (openclaw-nerve) operating layer, adapted to OpenCode-only:
// Desk (approvals/questions waiting on you) · Crons table · Kanban board.
// Cron/approval actions run real OpenCode prompts via the bridge.

export type CronJob = {
  id: string;
  name: string;
  prompt: string;
  preset: "hourly" | "daily9" | "weekday9" | "weeklyMon9";
  enabled: boolean;
  lastRun?: number;
  nextRun?: number;
};

export type KanbanCard = {
  id: string;
  title: string;
  detail?: string;
  lane: "backlog" | "doing" | "review" | "done";
  source: string;
};

export type Approval = {
  id: string;
  kind: "approval" | "question" | "failure";
  title: string;
  detail: string;
  prompt: string;
};

const PRESET_LABEL: Record<CronJob["preset"], string> = {
  hourly: "Every hour",
  daily9: "Daily 09:00",
  weekday9: "Weekdays 09:00",
  weeklyMon9: "Mondays 09:00",
};

function nextRunFor(preset: CronJob["preset"], from = Date.now()): number {
  const d = new Date(from);
  d.setSeconds(0, 0);
  if (preset === "hourly") {
    d.setMinutes(0);
    d.setTime(d.getTime() + 3600_000);
    return d.getTime();
  }
  d.setHours(9, 0, 0, 0);
  if (d.getTime() <= from) d.setDate(d.getDate() + 1);
  if (preset === "weekday9") {
    while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1);
  }
  if (preset === "weeklyMon9") {
    while (d.getDay() !== 1 || d.getTime() <= from) d.setDate(d.getDate() + 1);
  }
  return d.getTime();
}

const fmt = (ts?: number) =>
  ts
    ? new Intl.DateTimeFormat("en-US", {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      }).format(new Date(ts))
    : "—";

const SEED_CRONS: CronJob[] = [
  {
    id: "cron-digest",
    name: "Morning digest",
    prompt:
      "Summarize overnight agent runs, failures and anything waiting on me. Keep it to a short briefing.",
    preset: "daily9",
    enabled: true,
  },
  {
    id: "cron-inbox",
    name: "Inbox sweep",
    prompt: "Review my open tasks and channel mentions. List what needs a reply today.",
    preset: "hourly",
    enabled: false,
  },
];

const SEED_APPROVALS: Approval[] = [
  {
    id: "ap-1",
    kind: "approval",
    title: "Approve PR #42 deploy",
    detail: "Design Critic finished the homepage V3 pass; deploy is staged.",
    prompt:
      "Review PR #42 (homepage V3) and tell me if it is safe to deploy. List risks first.",
  },
  {
    id: "ap-2",
    kind: "question",
    title: "Which model for nightly runs?",
    detail: "Workflow Scout asks: flash for speed or pro for quality?",
    prompt:
      "Decide the nightly automation model: compare deepseek-v4.1-flash vs glm-5.3-flash for routine sweeps and recommend one.",
  },
];

const LANES: { id: KanbanCard["lane"]; label: string }[] = [
  { id: "backlog", label: "Backlog" },
  { id: "doing", label: "Doing" },
  { id: "review", label: "Review" },
  { id: "done", label: "Done" },
];

export function NerveAutomations({
  onRunPrompt,
  fleetThreads,
}: {
  onRunPrompt?: (prompt: string, title: string) => void;
  fleetThreads?: { id: string; title: string; status: string }[];
}) {
  const [section, setSection] = useState<"desk" | "crons" | "board">("desk");
  const [crons, setCrons] = useStored<CronJob[]>("hd.crons.v1", SEED_CRONS);
  const [cards, setCards] = useStored<KanbanCard[]>("hd.kanban.v1", [
    {
      id: "card-1",
      title: "Homepage redesign — V3",
      detail: "from #design-crit",
      lane: "review",
      source: "Design Critic",
    },
    {
      id: "card-2",
      title: "Customer intake automation check",
      detail: "18 runs, no failures",
      lane: "done",
      source: "Workflow Scout",
    },
  ]);
  const [approvals, setApprovals] = useStored<Approval[]>("hd.approvals.v1", SEED_APPROVALS);
  const [newCard, setNewCard] = useState("");
  const [cronForm, setCronForm] = useState({
    name: "",
    prompt: "",
    preset: "daily9" as CronJob["preset"],
  });
  const [runLog, setRunLog] = useState<string>("");

  function firePrompt(prompt: string, title: string) {
    if (onRunPrompt) {
      onRunPrompt(prompt, title);
      return undefined;
    }
    let out = "";
    const handle = runPrompt(prompt, { title }, (e) => {
      if (e.type === "text" && e.text) {
        out += e.text;
        setRunLog(out.slice(-1200));
      }
      if (e.type === "error") setRunLog(`Run failed: ${e.error ?? "unknown error"}`);
      if (e.type === "done") toast.success(`"${title}" finished`);
    });
    return handle;
  }

  function runCron(cron: CronJob) {
    setCrons((prev) =>
      prev.map((c) =>
        c.id === cron.id ? { ...c, lastRun: Date.now(), nextRun: nextRunFor(c.preset) } : c,
      ),
    );
    toast.success(`"${cron.name}" started via OpenCode`);
    firePrompt(cron.prompt, cron.name);
  }

  // Cron ticker: fire due enabled jobs while the app is open.
  useEffect(() => {
    const tick = () => {
      const now = Date.now();
      crons.forEach((c) => {
        if (c.enabled && c.nextRun && c.nextRun <= now) runCron(c);
      });
    };
    const t = setInterval(tick, 30000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [crons]);

  function addCron() {
    if (!cronForm.name.trim() || !cronForm.prompt.trim()) {
      toast.error("Cron needs a name and a prompt");
      return;
    }
    setCrons((prev) => [
      ...prev,
      {
        id: uid("cron"),
        name: cronForm.name.trim(),
        prompt: cronForm.prompt.trim(),
        preset: cronForm.preset,
        enabled: true,
        nextRun: nextRunFor(cronForm.preset),
      },
    ]);
    setCronForm({ name: "", prompt: "", preset: "daily9" });
    toast.success("Cron created");
  }

  function decide(ap: Approval, ok: boolean) {
    setApprovals((prev) => prev.filter((a) => a.id !== ap.id));
    if (ok) {
      setCards((prev) => [
        {
          id: uid("card"),
          title: ap.title,
          detail: "approved from Desk",
          lane: "doing",
          source: "Desk",
        },
        ...prev,
      ]);
      toast.success("Approved — running via OpenCode");
      firePrompt(ap.prompt, ap.title);
    } else {
      setCards((prev) => [
        {
          id: uid("card"),
          title: ap.title,
          detail: "rejected at Desk",
          lane: "backlog",
          source: "Desk",
        },
        ...prev,
      ]);
      toast.info("Rejected — sent back to backlog");
    }
  }

  const laneCards = useMemo(
    () => LANES.map((l) => ({ ...l, cards: cards.filter((c) => c.lane === l.id) })),
    [cards],
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex h-16 shrink-0 flex-wrap items-center justify-between gap-3 border-b px-4 sm:px-5">
        <div>
          <h1 className="flex items-center gap-2 text-[15px] font-semibold">
            <Workflow className="size-4 text-primary" /> Automations
          </h1>
          <p className="text-[11px] text-muted-foreground">
            Nerve desk · crons fire OpenCode runs · board
          </p>
        </div>
        <div
          className="flex items-center gap-1 rounded-lg border bg-background p-1"
          role="tablist"
          aria-label="Automation sections"
        >
          {(
            [
              { id: "desk", label: "Desk", Icon: Inbox },
              { id: "crons", label: "Crons", Icon: Clock3 },
              { id: "board", label: "Board", Icon: KanbanSquare },
            ] as const
          ).map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={section === id}
              onClick={() => setSection(id)}
              className={cn(
                "flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground",
                section === id && "bg-primary/10 text-primary",
              )}
            >
              <Icon className="size-3.5" /> {label}
              {id === "desk" && approvals.length > 0 && (
                <span className="rounded-full bg-primary px-1.5 py-0.5 text-[9px] font-semibold text-primary-foreground">
                  {approvals.length}
                </span>
              )}
            </button>
          ))}
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
        {section === "desk" && (
          <section aria-label="Desk — waiting on you" className="mx-auto max-w-3xl space-y-3">
            <h2 className="text-sm font-semibold">Waiting on you ({approvals.length})</h2>
            {approvals.length === 0 && (
              <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
                Desk is clear. Approvals, questions and failures from your agents will land here.
              </p>
            )}
            {approvals.map((ap) => (
              <article key={ap.id} className="rounded-xl border bg-card p-4">
                <div className="flex items-center gap-2">
                  <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-[0.08em] text-primary">
                    {ap.kind}
                  </span>
                  <h3 className="text-sm font-semibold">{ap.title}</h3>
                </div>
                <p className="mt-1.5 text-sm text-muted-foreground">{ap.detail}</p>
                <p className="mt-2 rounded-md bg-secondary px-2.5 py-1.5 font-mono text-[11px] text-muted-foreground">
                  OpenCode prompt: {ap.prompt}
                </p>
                <div className="mt-3 flex gap-2">
                  <button
                    type="button"
                    onClick={() => decide(ap, true)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-md bg-primary px-3 text-xs font-semibold text-primary-foreground hover:bg-primary/90"
                  >
                    <Check className="size-3.5" /> Approve & run
                  </button>
                  <button
                    type="button"
                    onClick={() => decide(ap, false)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-md border px-3 text-xs font-medium hover:bg-secondary"
                  >
                    <X className="size-3.5" /> Reject
                  </button>
                </div>
              </article>
            ))}

            {fleetThreads && fleetThreads.length > 0 && (
              <>
                <h2 className="pt-4 text-sm font-semibold">Fleet — live threads</h2>
                <ul className="space-y-2">
                  {fleetThreads.slice(0, 8).map((t) => (
                    <li
                      key={t.id}
                      className="flex items-center gap-2 rounded-lg border bg-card px-3 py-2 text-sm"
                    >
                      <span
                        className={cn(
                          "size-2 rounded-full",
                          t.status === "running"
                            ? "bg-success"
                            : t.status === "error"
                              ? "bg-destructive"
                              : "bg-muted-foreground",
                        )}
                      />
                      <span className="min-w-0 flex-1 truncate font-medium">{t.title}</span>
                      <span className="font-mono text-[11px] uppercase text-muted-foreground">
                        {t.status}
                      </span>
                      <ChevronRight className="size-4 text-muted-foreground" />
                    </li>
                  ))}
                </ul>
              </>
            )}
            {runLog && (
              <pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded-xl border bg-secondary/50 p-3 font-mono text-[11px]">
                {runLog}
              </pre>
            )}
          </section>
        )}

        {section === "crons" && (
          <section aria-label="Cron jobs" className="mx-auto max-w-4xl">
            <h2 className="text-sm font-semibold">Scheduled OpenCode runs</h2>
            <div className="mt-3 overflow-hidden rounded-xl border">
              <table className="w-full text-left text-[13px]">
                <thead className="bg-secondary/60 text-[11px] uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 font-medium">Job</th>
                    <th className="px-3 py-2 font-medium">Schedule</th>
                    <th className="px-3 py-2 font-medium">Next / last</th>
                    <th className="px-3 py-2 font-medium">On</th>
                    <th className="px-3 py-2" />
                  </tr>
                </thead>
                <tbody>
                  {crons.map((c) => (
                    <tr key={c.id} className="border-t">
                      <td className="px-3 py-2.5">
                        <span className="font-medium">{c.name}</span>
                        <span className="block max-w-[320px] truncate text-xs text-muted-foreground">
                          {c.prompt}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-muted-foreground">{PRESET_LABEL[c.preset]}</td>
                      <td className="px-3 py-2.5 font-mono text-[11px] text-muted-foreground">
                        next {c.enabled ? fmt(c.nextRun ?? nextRunFor(c.preset)) : "paused"}
                        <br />
                        last {fmt(c.lastRun)}
                      </td>
                      <td className="px-3 py-2.5">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={c.enabled}
                          aria-label={`${c.name} enabled`}
                          onClick={() =>
                            setCrons((prev) =>
                              prev.map((x) =>
                                x.id === c.id
                                  ? {
                                      ...x,
                                      enabled: !x.enabled,
                                      nextRun: x.enabled
                                        ? (x.nextRun ?? nextRunFor(x.preset))
                                        : nextRunFor(x.preset),
                                    }
                                  : x,
                              ),
                            )
                          }
                          className={cn(
                            "h-5 w-9 rounded-full p-0.5 transition-colors",
                            c.enabled ? "bg-primary" : "bg-muted",
                          )}
                        >
                          <span
                            className={cn(
                              "block size-4 rounded-full bg-background transition-transform",
                              c.enabled && "translate-x-4",
                            )}
                          />
                        </button>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => runCron(c)}
                            className="inline-flex h-8 items-center gap-1 rounded-md bg-primary px-2.5 text-xs font-medium text-primary-foreground hover:bg-primary/90"
                          >
                            <Play className="size-3.5" /> Run now
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete ${c.name}`}
                            onClick={() => setCrons((prev) => prev.filter((x) => x.id !== c.id))}
                            className="grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                          >
                            <Trash2 className="size-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {crons.length === 0 && (
                    <tr className="border-t">
                      <td colSpan={5} className="px-3 py-6 text-center text-sm text-muted-foreground">
                        No crons yet — create one below.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <form
              className="mt-4 grid gap-2 rounded-xl border bg-card p-4 sm:grid-cols-[1fr_180px_auto]"
              onSubmit={(e) => {
                e.preventDefault();
                addCron();
              }}
            >
              <input
                value={cronForm.name}
                onChange={(e) => setCronForm({ ...cronForm, name: e.target.value })}
                placeholder="Job name, e.g. Nightly tests"
                aria-label="Cron name"
                className="h-10 rounded-md border bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-ring"
              />
              <select
                value={cronForm.preset}
                onChange={(e) =>
                  setCronForm({ ...cronForm, preset: e.target.value as CronJob["preset"] })
                }
                aria-label="Schedule"
                className="h-10 rounded-md border bg-background px-2 text-sm outline-none focus:ring-2 focus:ring-ring"
              >
                {(Object.keys(PRESET_LABEL) as CronJob["preset"][]).map((p) => (
                  <option key={p} value={p}>
                    {PRESET_LABEL[p]}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                className="inline-flex h-10 items-center gap-1.5 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90"
              >
                <Plus className="size-4" /> Add cron
              </button>
              <textarea
                value={cronForm.prompt}
                onChange={(e) => setCronForm({ ...cronForm, prompt: e.target.value })}
                placeholder="Prompt OpenCode runs on schedule…"
                aria-label="Cron prompt"
                rows={2}
                className="resize-none rounded-md border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring sm:col-span-3"
              />
            </form>
          </section>
        )}

        {section === "board" && (
          <section aria-label="Task board" className="mx-auto max-w-6xl">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="flex items-center gap-2 text-sm font-semibold">
                <Bot className="size-4 text-primary" /> Board
              </h2>
              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!newCard.trim()) return;
                  setCards((prev) => [
                    { id: uid("card"), title: newCard.trim(), lane: "backlog", source: "You" },
                    ...prev,
                  ]);
                  setNewCard("");
                }}
              >
                <input
                  value={newCard}
                  onChange={(e) => setNewCard(e.target.value)}
                  placeholder="New card title…"
                  aria-label="New card title"
                  className="h-9 w-56 rounded-md border bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-ring"
                />
                <button
                  type="submit"
                  className="inline-flex h-9 items-center gap-1 rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground hover:bg-primary/90"
                >
                  <Plus className="size-3.5" /> Add
                </button>
              </form>
            </div>
            <div className="mt-4 grid gap-3 md:grid-cols-4">
              {laneCards.map((lane) => (
                <div key={lane.id} className="rounded-xl border bg-secondary/40 p-2.5">
                  <h3 className="px-1 pb-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                    {lane.label} ({lane.cards.length})
                  </h3>
                  <div className="space-y-2">
                    {lane.cards.map((card) => (
                      <article key={card.id} className="rounded-lg border bg-card p-3">
                        <p className="text-[13px] font-medium leading-5">{card.title}</p>
                        {card.detail && (
                          <p className="mt-0.5 text-xs text-muted-foreground">{card.detail}</p>
                        )}
                        <p className="mt-1 font-mono text-[10px] text-muted-foreground">{card.source}</p>
                        <div className="mt-2 flex flex-wrap gap-1">
                          {LANES.filter((l) => l.id !== card.lane).map((l) => (
                            <button
                              key={l.id}
                              type="button"
                              onClick={() =>
                                setCards((prev) =>
                                  prev.map((c) => (c.id === card.id ? { ...c, lane: l.id } : c)),
                                )
                              }
                              className="rounded border px-1.5 py-0.5 text-[10px] text-muted-foreground hover:bg-secondary hover:text-foreground"
                            >
                              → {l.label}
                            </button>
                          ))}
                          <button
                            type="button"
                            aria-label={`Delete ${card.title}`}
                            onClick={() => setCards((prev) => prev.filter((c) => c.id !== card.id))}
                            className="ml-auto grid size-6 place-items-center rounded text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        </div>
                      </article>
                    ))}
                    {lane.cards.length === 0 && (
                      <p className="px-1 py-3 text-center text-xs text-muted-foreground">Empty</p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
