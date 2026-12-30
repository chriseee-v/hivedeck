import { useCallback, useRef, useState } from "react";
import {
  Bot,
  ChevronDown,
  Clapperboard,
  ExternalLink,
  Loader2,
  MessageSquarePlus,
  Play,
  ScanSearch,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { getBridge } from "@/lib/opencode";
import {
  buildChatSummary,
  buildPrimeSearchUrl,
  toPrimeMovies,
  type PrimeMovie,
} from "./prime-video-agent";

// Prime Movie Agent: opens Prime Video in the embedded browser, searches
// for an actor (Mohanlal by default), scrapes the rendered result cards,
// and lists them here. In web mode there is no bridge to scrape with, so
// it opens the search in a new tab and says so plainly.

type Step = "idle" | "navigating" | "waiting" | "done" | "empty" | "web" | "error";

const STEP_LABEL: Record<Step, string> = {
  idle: "Ready — runs Prime Video search for the actor in the browser pane below.",
  navigating: "Opening Prime Video search…",
  waiting: "Waiting for results to render, then reading the movie cards…",
  done: "Done — results below. Click a title to open it in the browser pane.",
  empty:
    "No movie cards found on the page. Prime may need sign-in — sign in in the pane below, then click “Extract again”.",
  web: "Web mode: opened Prime Video in a new tab. In-app extraction needs the Electron app (npm run electron:dev).",
  error: "Something went wrong — see the message below.",
};

export function PrimeMovieAgent({
  onSendToChat,
  onOpenUrl,
}: {
  onSendToChat?: ((text: string) => void) | undefined;
  onOpenUrl: (url: string) => void;
}) {
  const bridge = getBridge();
  const [actor, setActor] = useState("Mohanlal");
  const [step, setStep] = useState<Step>("idle");
  const [message, setMessage] = useState("");
  const [movies, setMovies] = useState<PrimeMovie[]>([]);
  const [pageUrl, setPageUrl] = useState("");
  const [open, setOpen] = useState(true);
  const runRef = useRef(0);

  const extract = useCallback(
    async (runId: number): Promise<PrimeMovie[]> => {
      if (!bridge?.browserExtractPrime) return [];
      // Prime is a SPA: poll briefly until cards render (or give up).
      for (let attempt = 0; attempt < 12; attempt++) {
        if (runRef.current !== runId) return [];
        const result = await bridge.browserExtractPrime().catch(() => null);
        if (!result) {
          await new Promise((r) => setTimeout(r, 800));
          continue;
        }
        setPageUrl(result.url);
        const found = toPrimeMovies(result.items ?? [], result.url);
        if (found.length) return found;
        if (
          attempt === 11 &&
          /sign[ -]?in|log ?in/i.test(result.title + result.text.slice(0, 400))
        ) {
          setMessage(
            "Prime is showing a sign-in page. Sign in in the browser pane, then click “Extract again”.",
          );
        }
        await new Promise((r) => setTimeout(r, 900));
      }
      return [];
    },
    [bridge],
  );

  async function runAgent(renavigate: boolean) {
    const runId = ++runRef.current;
    setMovies([]);
    setMessage("");
    const searchUrl = buildPrimeSearchUrl(actor);

    if (!bridge) {
      window.open(searchUrl, "_blank", "noopener,noreferrer");
      setStep("web");
      setPageUrl(searchUrl);
      return;
    }

    try {
      if (renavigate) {
        setStep("navigating");
        await bridge.browserNavigate(searchUrl);
      }
      setStep("waiting");
      const found = await extract(runId);
      if (runRef.current !== runId) return;
      setMovies(found);
      if (found.length) {
        setStep("done");
        toast.success(
          `Found ${found.length} Prime Video title(s) for ${actor.trim() || "Mohanlal"}`,
        );
      } else {
        setStep("empty");
        if (!message) {
          setMessage(
            "No movie cards were readable on this page — results may still be loading, region-locked, or behind sign-in. Try scrolling the pane, then “Extract again”.",
          );
        }
      }
    } catch (e) {
      if (runRef.current !== runId) return;
      setStep("error");
      setMessage(e instanceof Error ? e.message : String(e));
    }
  }

  const busy = step === "navigating" || step === "waiting";
  const searchUrl = buildPrimeSearchUrl(actor);

  return (
    <section aria-label="Prime Movie Agent" className="shrink-0 border-b bg-secondary/30">
      <div className="flex flex-wrap items-center gap-2 px-4 py-2.5 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
          <Clapperboard className="size-4 text-primary" /> Prime Movie Agent
        </span>
        <form
          className="flex items-center gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            void runAgent(true);
          }}
        >
          <input
            value={actor}
            onChange={(e) => setActor(e.target.value)}
            aria-label="Actor name"
            placeholder="Mohanlal"
            className="h-8 w-36 rounded-md border bg-background px-2 text-[13px] text-foreground outline-none focus:ring-2 focus:ring-ring"
          />
          <button
            type="submit"
            disabled={busy}
            className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
          >
            {busy ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <ScanSearch className="size-3.5" />
            )}
            {busy ? "Searching…" : "Search Prime Video"}
          </button>
        </form>
        {bridge && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void runAgent(false)}
            className="h-8 rounded-md border bg-background px-2.5 font-medium hover:text-foreground disabled:opacity-50"
          >
            Extract again
          </button>
        )}
        <a
          href={searchUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-flex h-8 items-center gap-1 rounded-md border bg-background px-2.5 font-medium hover:text-foreground"
        >
          Open search <ExternalLink className="size-3" />
        </a>
        <button
          type="button"
          disabled={!movies.length || !onSendToChat}
          onClick={() => onSendToChat?.(buildChatSummary(actor, movies, pageUrl || searchUrl))}
          className="inline-flex h-8 items-center gap-1 rounded-md border bg-background px-2.5 font-medium hover:text-foreground disabled:opacity-40"
          title={
            onSendToChat ? "Send the movie list to the Chat agent" : "Chat handoff unavailable"
          }
        >
          <MessageSquarePlus className="size-3.5" /> Send to chat
        </button>
        <button
          type="button"
          aria-expanded={open}
          aria-label={open ? "Collapse Prime Movie Agent" : "Expand Prime Movie Agent"}
          onClick={() => setOpen((v) => !v)}
          className="ml-auto grid size-8 place-items-center rounded-md hover:bg-secondary hover:text-foreground"
        >
          <ChevronDown className={cn("size-4 transition-transform", !open && "-rotate-90")} />
        </button>
      </div>

      {open && (
        <div className="px-4 pb-3">
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground" role="status">
            <Bot className="size-3.5 shrink-0" />
            <span>
              {STEP_LABEL[step]}
              {message ? <span className="text-foreground"> {message}</span> : null}
            </span>
          </p>

          {movies.length > 0 && (
            <div className="mt-2 max-h-56 overflow-y-auto pr-1">
              <p className="mb-1.5 text-xs font-medium text-foreground">
                {movies.length} movie{movies.length === 1 ? "" : "s"} with{" "}
                {actor.trim() || "Mohanlal"} on Prime Video
              </p>
              <ul className="grid gap-1.5 sm:grid-cols-2">
                {movies.map((movie) => (
                  <li key={`${movie.url}|${movie.title}`}>
                    <button
                      type="button"
                      onClick={() => onOpenUrl(movie.url)}
                      className="flex w-full items-center gap-2.5 rounded-lg border bg-background px-2.5 py-2 text-left hover:border-primary/50"
                    >
                      {movie.image ? (
                        <img
                          src={movie.image}
                          alt=""
                          loading="lazy"
                          className="h-12 w-9 shrink-0 rounded object-cover"
                          onError={(e) => {
                            e.currentTarget.style.display = "none";
                          }}
                        />
                      ) : (
                        <span className="grid h-12 w-9 shrink-0 place-items-center rounded bg-secondary">
                          <Play className="size-4 text-muted-foreground" />
                        </span>
                      )}
                      <span className="min-w-0">
                        <span className="block truncate text-[13px] font-medium text-foreground">
                          {movie.title}
                          {movie.year ? (
                            <span className="text-muted-foreground"> ({movie.year})</span>
                          ) : null}
                        </span>
                        {movie.snippet && (
                          <span className="block truncate text-[11px] text-muted-foreground">
                            {movie.snippet}
                          </span>
                        )}
                        <span className="block truncate font-mono text-[10px] text-muted-foreground">
                          {movie.url}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
