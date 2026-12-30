import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Crosshair,
  Globe,
  MessageSquarePlus,
  RotateCw,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { getBridge, type BrowserState, type PickedElement } from "@/lib/opencode";
import { PrimeMovieAgent } from "./prime-movie-agent";

// Embedded browser, Electron-first (WebContentsView from hive.ai desktop):
// native Chromium pane positioned over the placeholder bounds, with the
// ported element inspector. In a plain browser it falls back to an iframe.

export function ElectronBrowser({
  onSendToChat,
}: {
  onSendToChat?: (text: string) => void;
}) {
  const bridge = getBridge();
  const slotRef = useRef<HTMLDivElement>(null);
  const [url, setUrl] = useState("https://example.com");
  const [input, setInput] = useState("https://example.com");
  const [title, setTitle] = useState("");
  const [canBack, setCanBack] = useState(false);
  const [canFwd, setCanFwd] = useState(false);
  const [inspecting, setInspecting] = useState(false);
  const [picked, setPicked] = useState<PickedElement | null>(null);

  const syncBounds = useCallback(() => {
    if (!bridge || !slotRef.current) return;
    const r = slotRef.current.getBoundingClientRect();
    void bridge
      .browserShow({ x: r.x, y: r.y, width: r.width, height: r.height })
      .catch(() => undefined);
  }, [bridge]);

  useEffect(() => {
    if (!bridge) return;
    const off = bridge.onBrowserState((s: BrowserState) => {
      setUrl(s.url);
      setInput(s.url);
      setTitle(s.title);
      setCanBack(s.canGoBack);
      setCanFwd(s.canGoForward);
      setInspecting(s.inspectEnabled);
    });
    const ro = new ResizeObserver(syncBounds);
    if (slotRef.current) ro.observe(slotRef.current);
    window.addEventListener("resize", syncBounds);
    const t = setTimeout(syncBounds, 120);
    return () => {
      off();
      ro.disconnect();
      window.removeEventListener("resize", syncBounds);
      clearTimeout(t);
      void bridge.browserHide().catch(() => undefined);
    };
  }, [bridge, syncBounds]);

  async function navigate(target: string) {
    const t = target.trim();
    if (!t) return;
    if (bridge) {
      await bridge.browserNavigate(t).catch(() => undefined);
      syncBounds();
    } else {
      setUrl(/^https?:\/\//i.test(t) ? t : `https://${t}`);
    }
  }

  async function toggleInspect() {
    if (!bridge) {
      toast.info("Element inspector needs the Electron app");
      return;
    }
    const state = await bridge.browserToggleInspect().catch(() => null);
    if (state) setInspecting(state.inspectEnabled);
    if (state?.inspectEnabled) {
      toast.info("Inspector on — click any element on the page to pick it");
    }
  }

  async function refreshPicked() {
    if (!bridge) return;
    const p = await bridge.browserGetPicked().catch(() => null);
    setPicked(p);
    if (!p) toast.info("Nothing picked yet — enable the inspector and click an element");
  }

  const iconBtn =
    "grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:opacity-40";

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex h-16 shrink-0 items-center gap-2 border-b px-4">
        <button
          type="button"
          aria-label="Back"
          disabled={!bridge && !canBack}
          onClick={() =>
            bridge ? void bridge.browserBack() : toast.info("Back is available in Electron")
          }
          className={iconBtn}
        >
          <ArrowLeft className="size-4" />
        </button>
        <button
          type="button"
          aria-label="Forward"
          disabled={!bridge && !canFwd}
          onClick={() =>
            bridge ? void bridge.browserForward() : toast.info("Forward is available in Electron")
          }
          className={iconBtn}
        >
          <ArrowRight className="size-4" />
        </button>
        <button
          type="button"
          aria-label="Reload"
          onClick={() => (bridge ? void bridge.browserReload() : setUrl(url))}
          className={iconBtn}
        >
          <RotateCw className="size-4" />
        </button>
        <form
          className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-lg border bg-background px-3 focus-within:ring-2 focus-within:ring-ring"
          onSubmit={(e) => {
            e.preventDefault();
            void navigate(input);
          }}
        >
          <Globe className="size-4 shrink-0 text-muted-foreground" />
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            aria-label="Browser address"
            placeholder="https://example.com"
            className="min-w-0 flex-1 bg-transparent font-mono text-[13px] outline-none placeholder:text-muted-foreground"
          />
          <button
            type="submit"
            className="shrink-0 rounded-md bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground hover:bg-primary/90"
          >
            Go
          </button>
        </form>
        <button
          type="button"
          onClick={() => void toggleInspect()}
          aria-pressed={inspecting}
          title="Element inspector (from hive desktop)"
          className={cn(iconBtn, inspecting && "bg-primary/10 text-primary")}
        >
          <Crosshair className="size-4" />
        </button>
      </header>

      <div className="flex h-10 shrink-0 items-center gap-3 border-b bg-secondary/50 px-4 text-xs text-muted-foreground">
        <span className="min-w-0 truncate">
          {title || url} ·{" "}
          {bridge
            ? "Electron WebContentsView"
            : "web iframe fallback (some sites block embedding)"}
        </span>
        <span className="ml-auto flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => void refreshPicked()}
            className="rounded-md border bg-background px-2 py-1 font-medium hover:text-foreground"
          >
            Get picked element
          </button>
          <button
            type="button"
            disabled={!picked}
            onClick={() =>
              picked &&
              onSendToChat?.(
                `Inspect this element on ${url}:\nselector: ${picked.selector}\ntext: ${picked.text}\nhtml: ${picked.outerHTML.slice(0, 400)}`,
              )
            }
            className="inline-flex items-center gap-1 rounded-md bg-primary px-2 py-1 font-medium text-primary-foreground disabled:opacity-40"
          >
            <MessageSquarePlus className="size-3.5" /> Send to chat
          </button>
        </span>
      </div>

      {picked && (
        <div className="shrink-0 border-b px-4 py-2 font-mono text-[11px] text-muted-foreground">
          <span className="text-foreground">{picked.selector}</span> · {picked.tag} · “
          {picked.text.slice(0, 80)}”
        </div>
      )}

      <PrimeMovieAgent onSendToChat={onSendToChat} onOpenUrl={(u) => void navigate(u)} />

      <div ref={slotRef} className="relative min-h-0 flex-1 bg-background">
        {!bridge && (
          <iframe
            key={url}
            title={title || "Embedded browser"}
            src={url}
            sandbox="allow-scripts allow-same-origin allow-popups allow-forms"
            className="absolute inset-0 h-full w-full border-0"
          />
        )}
        {bridge && (
          <p className="pointer-events-none absolute inset-0 grid place-items-center text-center text-sm text-muted-foreground">
            <span>
              Electron browser pane —<br />
              <span className="font-mono text-xs">WebContentsView is positioned over this area</span>
            </span>
          </p>
        )}
      </div>
    </div>
  );
}
