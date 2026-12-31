import { Component, lazy, Suspense, useEffect, useRef, useState, type ComponentType, type KeyboardEvent, type ReactNode } from "react";
import {
  Activity,
  AtSign,
  Bell,
  BellOff,
  Bot,
  Check,
  CheckCheck,
  CheckCircle2,
  ChevronDown,
  CircleHelp,
  Copy,
  FileText,
  Globe,
  Hash,
  Home,
  Inbox,
  Link2,
  Lock,
  MessageSquare,
  MessageSquareReply,
  Moon,
  MoreHorizontal,
  Palette,
  PanelRight,
  Paperclip,
  Pause,
  Play,
  Plus,
  Search,
  Send,
  Settings,
  Settings2,
  Smile,
  Sparkles,
  Star,
  Sun,
  UserCheck,
  UserPlus,
  Users,
  Workflow,
  X,
} from "lucide-react";
import { toast } from "sonner";

import {
  directMessages,
  initialAgents,
  initialChannels,
  initialMessages,
  type Agent,
  type AvatarTone,
  type Channel,
  type Message,
} from "@/lib/dashboard-data";
import { cn } from "@/lib/utils";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";

import { T3ThreadPane } from "@/features/chat/t3-thread-pane";
// Heavy vendor views load on demand only: statically importing them made
// every cold reload transform ~2000 extra modules (multi-second loads).
import { T3Sidebar } from "@/features/chat/t3-sidebar";

// Lazy views with timeout+retry: under concurrent editing, HMR can
// invalidate an in-flight dynamic import and orphan React.lazy's promise
// forever (blank tab, no error). Race each attempt against a timeout and
// retry. IMPORTANT: imports must stay STATIC string literals — Vite only
// rewrites/resolves literal dynamic-import specifiers; a variable or
// template specifier (e.g. `@/x?retry=2`) reaches the browser unresolved
// and fails every attempt, erroring the whole shell.
function lazyWithRetry<T extends ComponentType<any>>(
  factory: () => Promise<{ default: T }>,
) {
  return lazy(async () => {
    let lastError: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await Promise.race([
          factory(),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error("lazy chunk timeout")), 25000),
          ),
        ]);
      } catch (e) {
        lastError = e;
        await new Promise((r) => setTimeout(r, 700));
      }
    }
    throw lastError;
  });
}
const CorbelLanding = lazyWithRetry(() => import("@/features/landing/corbel-landing"));
const T3ChatView = lazyWithRetry(() =>
  import("@/features/chat/t3-chat").then((m) => ({ default: m.T3ChatView })),
);
const NerveFullApp = lazyWithRetry(() =>
  import("@/features/automations/nerve-app").then((m) => ({ default: m.NerveFullApp })),
);
const ODFullApp = lazyWithRetry(() =>
  import("@/features/design/od-app").then((m) => ({ default: m.ODFullApp })),
);
const ElectronBrowser = lazyWithRetry(() =>
  import("@/features/browser/electron-browser").then((m) => ({
    default: m.ElectronBrowser,
  })),
);
// Per-view boundary: a lazy chunk that still fails after retries must
// degrade THIS tab (with a reload affordance), not blow away the whole
// shell/nav via the router's root error boundary.
class ViewErrorBoundary extends Component<
  { children: ReactNode; resetKey?: string },
  { failed: boolean }
> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override componentDidUpdate(prevProps: { resetKey?: string }) {
    // Retry a failed mount when the view is re-entered (resetKey changes).
    if (this.state.failed && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ failed: false });
    }
  }
  override componentDidCatch(error: unknown) {
    console.error("[hivedeck] view failed to load", error);
  }
  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
        <p className="text-sm text-muted-foreground">This view failed to load.</p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="h-9 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
        >
          Reload app
        </button>
      </div>
    );
  }
}

function ViewLoadingFallback() {
  return (
    <div className="flex flex-1 items-center justify-center p-8" role="status" aria-label="Loading view">
      <span className="size-6 animate-spin rounded-full border-2 border-muted-foreground/30 border-t-primary" />
    </div>
  );
}

import { getBridge } from "@/lib/opencode";
import { useThreads } from "@/lib/threads";
import type { HiveView } from "@/features/views";

const avatarToneClasses: Record<AvatarTone, string> = {
  violet: "bg-avatar-violet",
  blue: "bg-avatar-blue",
  pink: "bg-avatar-pink",
  amber: "bg-avatar-amber",
  green: "bg-avatar-green",
  slate: "bg-avatar-slate",
};

const assignees = ["You", "Maya Chen", "Alex Rivera", "Design Critic"];

type IconButtonProps = {
  label: string;
  children: ReactNode;
  onClick?: () => void;
  active?: boolean;
  className?: string;
  type?: "button" | "submit";
  disabled?: boolean;
};

function IconButton({
  label,
  children,
  onClick,
  active = false,
  className,
  type = "button",
  disabled = false,
}: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
        active && "bg-primary/10 text-primary",
        className,
      )}
    >
      {children}
    </button>
  );
}

function Avatar({
  initials,
  tone,
  isAgent = false,
  size = "md",
  className,
}: {
  initials: string;
  tone: AvatarTone;
  isAgent?: boolean;
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  return (
    <span
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full font-semibold",
        isAgent ? "bg-primary/10 text-primary" : cn(avatarToneClasses[tone], "text-primary-foreground"),
        size === "sm" && "size-7 text-[10px]",
        size === "md" && "size-9 text-xs",
        size === "lg" && "size-11 text-sm",
        className,
      )}
    >
      {isAgent ? <Bot className="size-4" /> : initials}
    </span>
  );
}

function GlobalNav({
  view,
  onView,
  runningCount,
}: {
  view: HiveView;
  onView: (view: HiveView) => void;
  runningCount: number;
}) {
  // Supabase palette themes: dark by default (:root/.dark), light via .light.
  const [isLight, setIsLight] = useState(
    () =>
      typeof document !== "undefined" &&
      document.documentElement.classList.contains("light"),
  );
  useEffect(() => {
    try {
      if (localStorage.getItem("hd.theme") === "light") {
        document.documentElement.classList.add("light");
        document.documentElement.classList.remove("dark");
        setIsLight(true);
      }
    } catch {}
  }, []);
  const toggleTheme = () => {
    const next = !isLight;
    setIsLight(next);
    const root = document.documentElement;
    root.classList.toggle("light", next);
    root.classList.toggle("dark", !next);
    // Nerve's applyTheme may have set an inline color-scheme; host wins.
    root.style.colorScheme = next ? "light" : "dark";
    try {
      localStorage.setItem("hd.theme", next ? "light" : "dark");
    } catch {}
  };

  const items: { view: HiveView; label: string; icon: typeof Home }[] = [
    { view: "today", label: "Today", icon: Home },
    { view: "chat", label: "Chat", icon: MessageSquare },
    { view: "automations", label: "Agents", icon: Workflow },
    { view: "design", label: "Design", icon: Palette },
    { view: "browser", label: "Browser", icon: Globe },
    { view: "activity", label: "Activity", icon: Activity },
  ];

  return (
    <nav aria-label="Primary navigation" className="flex w-16 shrink-0 flex-col items-center border-r bg-global-nav py-3">
      <div className="mb-5 flex size-10 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-xs">
        <Sparkles className="size-5" />
      </div>
      <div className="flex w-full flex-col items-center gap-1.5 px-2">
        {items.map((item) => {
          const Icon = item.icon;
          const active = view === item.view;
          return (
            <button
              key={item.view}
              type="button"
              aria-label={item.label}
              aria-current={active ? "page" : undefined}
              onClick={() => onView(item.view)}
              className={cn(
                "relative flex h-12 w-12 flex-col items-center justify-center gap-1 rounded-lg text-[10px] font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground",
                active && "bg-primary/10 text-primary",
              )}
            >
              <Icon className="size-5" />
              <span className="max-w-full truncate px-0.5">{item.label}</span>
              {item.view === "chat" && runningCount > 0 && (
                <span className="absolute right-1 top-1 flex min-w-4 items-center justify-center rounded-full bg-success px-1 text-[9px] font-bold leading-4 text-white">
                  {runningCount}
                </span>
              )}
            </button>
          );
        })}
      </div>
      <div className="mt-auto flex flex-col items-center gap-1">
        <IconButton
          label={isLight ? "Switch to dark theme" : "Switch to light theme"}
          onClick={toggleTheme}
        >
          {isLight ? <Moon className="size-5" /> : <Sun className="size-5" />}
        </IconButton>
        <IconButton label="Help" onClick={() => toast.info("Help center is coming soon.")}>
          <CircleHelp className="size-5" />
        </IconButton>
        <IconButton label="Settings" onClick={() => toast.info("Workspace settings are coming soon.")}>
          <Settings className="size-5" />
        </IconButton>
        <Avatar initials="YO" tone="slate" size="sm" className="mt-2 ring-2 ring-background" />
      </div>
    </nav>
  );
}

type ChannelSidebarProps = {
  channels: Channel[];
  activeChannelId: string;
  agents: Agent[];
  channelQuery: string;
  onChannelQueryChange: (value: string) => void;
  onSelectChannel: (id: string) => void;
  onNewChannel: () => void;
  onOpenAgents: () => void;
};

function ChannelSidebar({
  channels,
  activeChannelId,
  agents,
  channelQuery,
  onChannelQueryChange,
  onSelectChannel,
  onNewChannel,
  onOpenAgents,
}: ChannelSidebarProps) {
  const filteredChannels = channels.filter((channel) =>
    channel.name.toLowerCase().includes(channelQuery.toLowerCase()),
  );

  return (
    <aside className="hidden w-64 shrink-0 flex-col border-r bg-sidebar md:flex">
      <div className="flex h-16 items-center justify-between border-b px-4">
        <button
          type="button"
          onClick={() => toast.info("You’re in the Agentic sample workspace.")}
          className="flex min-w-0 items-center gap-2 rounded-md text-left hover:opacity-80"
        >
          <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-primary text-xs font-bold text-primary-foreground">
            A
          </span>
          <span className="min-w-0">
            <span className="block truncate text-sm font-semibold">Agentic</span>
            <span className="block truncate text-[11px] text-muted-foreground">AI automation workspace</span>
          </span>
        </button>
        <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
      </div>

      <div className="px-3 py-3">
        <label className="flex h-9 items-center gap-2 rounded-md border bg-background px-2.5 text-muted-foreground focus-within:ring-2 focus-within:ring-ring">
          <Search className="size-4 shrink-0" />
          <input
            value={channelQuery}
            onChange={(event) => onChannelQueryChange(event.target.value)}
            aria-label="Search channels"
            placeholder="Search"
            className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-hidden placeholder:text-muted-foreground"
          />
          <kbd className="rounded border bg-secondary px-1.5 py-0.5 text-[10px] text-muted-foreground">⌘ K</kbd>
        </label>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        <div className="mb-1 flex items-center justify-between px-2 py-1">
          <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Channels</span>
          <IconButton label="Create channel" onClick={onNewChannel} className="size-6">
            <Plus className="size-4" />
          </IconButton>
        </div>
        <div className="space-y-0.5">
          {filteredChannels.map((channel) => {
            const active = channel.id === activeChannelId;
            return (
              <button
                key={channel.id}
                type="button"
                onClick={() => onSelectChannel(channel.id)}
                className={cn(
                  "flex h-9 w-full items-center gap-2 rounded-md px-2.5 text-left text-[13px] text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground",
                  active && "bg-channel-active font-medium text-sidebar-accent-foreground",
                )}
              >
                {channel.isPrivate ? <Lock className="size-4 shrink-0" /> : <Hash className="size-4 shrink-0" />}
                <span className="min-w-0 flex-1 truncate">{channel.name}</span>
                {channel.unread ? (
                  <span className="rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-semibold leading-none text-primary-foreground">
                    {channel.unread}
                  </span>
                ) : null}
              </button>
            );
          })}
          {filteredChannels.length === 0 ? (
            <p className="px-2.5 py-3 text-xs text-muted-foreground">No channels match your search.</p>
          ) : null}
        </div>

        <div className="mb-1 mt-5 flex items-center justify-between px-2 py-1">
          <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">AI agents</span>
          <button type="button" onClick={onOpenAgents} className="text-[11px] font-medium text-primary hover:underline">
            View all
          </button>
        </div>
        <div className="space-y-0.5">
          {agents.map((agent) => (
            <button
              key={agent.id}
              type="button"
              onClick={onOpenAgents}
              className="flex h-9 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-[13px] text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
            >
              <span className="relative flex size-5 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
                <Bot className="size-3.5" />
                <span
                  className={cn(
                    "absolute -bottom-0.5 -right-0.5 size-2 rounded-full border-2 border-sidebar",
                    agent.active ? "bg-success" : "bg-muted-foreground",
                  )}
                />
              </span>
              <span className="min-w-0 flex-1 truncate">{agent.name}</span>
            </button>
          ))}
        </div>

        <div className="mb-1 mt-5 px-2 py-1">
          <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Direct messages</span>
        </div>
        <div className="space-y-0.5">
          {directMessages.map((person) => (
            <button
              key={person.id}
              type="button"
              onClick={() => toast.info(`Direct message with ${person.name} is ready for your next view.`)}
              className="flex h-9 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-[13px] text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
            >
              <span className="relative">
                <Avatar initials={person.avatar} tone={person.tone} size="sm" />
                <span
                  className={cn(
                    "absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full border-2 border-sidebar",
                    person.online ? "bg-success" : "bg-muted-foreground",
                  )}
                />
              </span>
              <span className="min-w-0 flex-1 truncate">{person.name}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="border-t p-3">
        <button
          type="button"
          onClick={() => toast.info("Invite links will be available when your workspace is connected.")}
          className="flex h-9 w-full items-center justify-center gap-2 rounded-md border bg-background text-xs font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
        >
          <UserPlus className="size-4" />
          Invite people
        </button>
      </div>
    </aside>
  );
}

type ChannelMenuProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  starred: boolean;
  muted: boolean;
  onViewDetails: () => void;
  onCopyLink: () => void;
  onMarkRead: () => void;
  onToggleStar: () => void;
  onToggleMute: () => void;
  onManageAgents: () => void;
  onSettings: () => void;
};

function ChannelMenu({
  open,
  onOpenChange,
  starred,
  muted,
  onViewDetails,
  onCopyLink,
  onMarkRead,
  onToggleStar,
  onToggleMute,
  onManageAgents,
  onSettings,
}: ChannelMenuProps) {
  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label="Channel options"
          className="flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground data-[state=open]:bg-secondary data-[state=open]:text-foreground"
        >
          <MoreHorizontal className="size-5" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={8} className="w-64 rounded-xl p-1.5 shadow-channel-menu">
        <DropdownMenuLabel className="px-2.5 py-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
          Channel options
        </DropdownMenuLabel>
        <DropdownMenuItem onSelect={onViewDetails} className="h-9 rounded-md px-2.5 text-[13px]">
          <PanelRight className="size-4" />
          View channel details
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onCopyLink} className="h-9 rounded-md px-2.5 text-[13px]">
          <Link2 className="size-4" />
          Copy channel link
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onMarkRead} className="h-9 rounded-md px-2.5 text-[13px]">
          <CheckCheck className="size-4" />
          Mark as read
        </DropdownMenuItem>
        <DropdownMenuSeparator className="mx-1 my-1.5 bg-border" />
        <DropdownMenuItem onSelect={onToggleStar} className="h-9 rounded-md px-2.5 text-[13px]">
          <Star className={cn("size-4", starred && "fill-current text-warning")} />
          {starred ? "Remove from favorites" : "Star channel"}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onToggleMute} className="h-9 rounded-md px-2.5 text-[13px]">
          {muted ? <Bell className="size-4" /> : <BellOff className="size-4" />}
          {muted ? "Unmute channel" : "Mute channel"}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onManageAgents} className="h-9 rounded-md px-2.5 text-[13px]">
          <Bot className="size-4" />
          Manage channel agents
        </DropdownMenuItem>
        <DropdownMenuSeparator className="mx-1 my-1.5 bg-border" />
        <DropdownMenuItem onSelect={onSettings} className="h-9 rounded-md px-2.5 text-[13px]">
          <Settings2 className="size-4" />
          Channel settings
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

type MessageItemProps = {
  message: Message;
  onAssign: (messageId: string, assignee: string) => void;
  onResolve: (messageId: string) => void;
  onReply: (author: string) => void;
};

function MessageItem({ message, onAssign, onResolve, onReply }: MessageItemProps) {
  const isAgent = message.kind === "agent";

  return (
    <article
      data-testid={`message-${message.id}`}
      className={cn(
        "group relative px-5 py-3 transition-colors hover:bg-chat-hover sm:px-6",
        message.assignedTo && !message.resolved && "bg-assigned",
      )}
    >
      {message.assignedTo ? (
        <div className="mb-2 ml-12 flex flex-wrap items-center gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label={`Change assignee for message from ${message.author}`}
                className="flex items-center gap-1.5 rounded-md px-1.5 py-1 text-[11px] font-medium text-primary transition-colors hover:bg-primary/10"
              >
                <UserCheck className="size-3.5" />
                Assigned to {message.assignedTo}
                <ChevronDown className="size-3" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-52 rounded-lg">
              <DropdownMenuLabel className="text-xs">Assign message</DropdownMenuLabel>
              {assignees.map((assignee) => (
                <DropdownMenuItem key={assignee} onSelect={() => onAssign(message.id, assignee)} className="text-[13px]">
                  <span className="flex size-5 items-center justify-center rounded-full bg-primary/10 text-primary">
                    {assignee === "Design Critic" ? <Bot className="size-3" /> : <UserCheck className="size-3" />}
                  </span>
                  <span className="flex-1">{assignee}</span>
                  {message.assignedTo === assignee ? <Check className="size-4 text-primary" /> : null}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          {message.resolved ? (
            <span className="flex items-center gap-1 text-[11px] font-medium text-success">
              <CheckCircle2 className="size-3.5" /> Resolved
            </span>
          ) : (
            <button
              type="button"
              onClick={() => onResolve(message.id)}
              className="rounded-md border bg-background px-2 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
            >
              Resolve
            </button>
          )}
        </div>
      ) : null}

      <div className="flex gap-3">
        <Avatar initials={message.avatar} tone={message.avatarTone} isAgent={isAgent} />
        <div className="min-w-0 flex-1 pt-0.5">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-[13px] font-semibold text-foreground">{message.author}</span>
            {isAgent ? (
              <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-[0.08em] text-primary">
                AI agent
              </span>
            ) : null}
            <time className="text-[11px] text-muted-foreground">{message.time}</time>
          </div>
          <p className="mt-1 whitespace-pre-wrap text-[14px] leading-6 text-foreground/90">{message.body}</p>
          {message.task ? (
            <div className="mt-2.5 flex max-w-md items-center gap-3 rounded-lg border bg-background p-3 shadow-xs">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
                {message.kind === "agent" ? <CheckCircle2 className="size-5" /> : <FileText className="size-5" />}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-medium">{message.task.title}</p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">{message.task.status}</p>
              </div>
              <span className="shrink-0 rounded-full bg-secondary px-2 py-1 text-[10px] font-medium text-secondary-foreground">
                {message.task.tag}
              </span>
            </div>
          ) : null}
        </div>
      </div>

      <div className="absolute right-4 top-2 flex items-center gap-0.5 rounded-md border bg-background p-0.5 opacity-0 shadow-xs transition-opacity focus-within:opacity-100 group-hover:opacity-100">
        <IconButton label={`Reply to ${message.author}`} onClick={() => onReply(message.author)} className="size-7">
          <MessageSquareReply className="size-4" />
        </IconButton>
        <IconButton label={`Assign message from ${message.author}`} onClick={() => onAssign(message.id, "You")} className="size-7">
          <UserPlus className="size-4" />
        </IconButton>
        <IconButton label={`React to ${message.author}`} onClick={() => toast.success("✨ Reaction added")} className="size-7">
          <Smile className="size-4" />
        </IconButton>
      </div>
    </article>
  );
}

type ComposerProps = {
  channelName: string;
  draft: string;
  attachment: string;
  onDraftChange: (value: string) => void;
  onAttachmentChange: (value: string) => void;
  onSend: () => void;
  onAskAI: () => void;
};

function Composer({
  channelName,
  draft,
  attachment,
  onDraftChange,
  onAttachmentChange,
  onSend,
  onAskAI,
}: ComposerProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const canSend = Boolean(draft.trim() || attachment);

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      if (canSend) onSend();
    }
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (canSend) onSend();
      }}
      className="shrink-0 px-4 pb-4 pt-2 sm:px-6"
    >
      <div className="rounded-xl border bg-background shadow-xs focus-within:border-primary/50 focus-within:ring-2 focus-within:ring-primary/10">
        {attachment ? (
          <div className="flex items-center gap-2 px-3 pt-3">
            <span className="flex max-w-full items-center gap-2 rounded-md bg-secondary px-2.5 py-1.5 text-xs text-secondary-foreground">
              <Paperclip className="size-3.5 shrink-0" />
              <span className="truncate">{attachment}</span>
              <button type="button" aria-label="Remove attachment" onClick={() => onAttachmentChange("")} className="hover:text-foreground">
                <X className="size-3.5" />
              </button>
            </span>
          </div>
        ) : null}
        <textarea
          value={draft}
          onChange={(event) => onDraftChange(event.target.value)}
          onKeyDown={handleKeyDown}
          aria-label={`Message #${channelName}`}
          placeholder={`Message #${channelName}`}
          rows={2}
          className="max-h-36 min-h-16 w-full resize-none bg-transparent px-3.5 py-3 text-sm leading-5 text-foreground outline-hidden placeholder:text-muted-foreground"
        />
        <div className="flex items-center justify-between border-t px-2 py-1.5">
          <div className="flex items-center gap-0.5">
            <input
              ref={fileInputRef}
              type="file"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) onAttachmentChange(file.name);
              }}
            />
            <IconButton label="Add attachment" onClick={() => fileInputRef.current?.click()} className="size-7">
              <Plus className="size-4" />
            </IconButton>
            <IconButton label="Attach a file" onClick={() => fileInputRef.current?.click()} className="size-7">
              <Paperclip className="size-4" />
            </IconButton>
            <IconButton label="Add emoji" onClick={() => onDraftChange(`${draft} ✨`)} className="size-7">
              <Smile className="size-4" />
            </IconButton>
            <IconButton label="Mention Design Critic" onClick={() => onDraftChange(`${draft}@Design Critic `)} className="size-7">
              <AtSign className="size-4" />
            </IconButton>
            <button
              type="button"
              onClick={onAskAI}
              className="ml-1 hidden h-7 items-center gap-1.5 rounded-md px-2 text-[11px] font-medium text-primary transition-colors hover:bg-primary/10 sm:flex"
            >
              <Sparkles className="size-3.5" />
              Ask AI
            </button>
          </div>
          <div className="flex items-center gap-2">
            <span className="hidden text-[10px] text-muted-foreground lg:inline">Enter to send</span>
            <button
              type="submit"
              aria-label="Send message"
              disabled={!canSend}
              className="flex size-8 items-center justify-center rounded-md bg-primary text-primary-foreground transition-colors hover:bg-primary/90 disabled:bg-muted disabled:text-muted-foreground"
            >
              <Send className="size-4" />
            </button>
          </div>
        </div>
      </div>
    </form>
  );
}

type AgentPanelProps = {
  agents: Agent[];
  onToggle: (id: string, active: boolean) => void;
  onToggleAll: () => void;
  onConnect: () => void;
  onClose: () => void;
};

function AgentPanel({ agents, onToggle, onToggleAll, onConnect, onClose }: AgentPanelProps) {
  const allActive = agents.every((agent) => agent.active);

  return (
    <aside className="hidden w-80 shrink-0 flex-col border-l bg-background lg:flex" aria-label="AI agents panel">
      <div className="flex h-14 items-center justify-between border-b px-4">
        <div>
          <h2 className="text-sm font-semibold">AI agents</h2>
          <p className="text-[11px] text-muted-foreground">Sample workspace · ready to connect</p>
        </div>
        <IconButton label="Close agents panel" onClick={onClose}>
          <X className="size-4" />
        </IconButton>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        <div className="mb-4 rounded-lg bg-primary/5 p-3">
          <div className="flex items-center gap-2 text-sm font-medium text-primary">
            <Sparkles className="size-4" />
            Your automation team
          </div>
          <p className="mt-1.5 text-xs leading-5 text-muted-foreground">
            Agents can review conversations, create follow-ups, and keep work moving while your team focuses on decisions.
          </p>
        </div>
        <div className="space-y-3">
          {agents.map((agent) => (
            <div key={agent.id} className="rounded-lg border bg-card p-3">
              <div className="flex items-start gap-3">
                <Avatar initials={agent.name.slice(0, 2).toUpperCase()} tone={agent.avatarTone} isAgent />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="truncate text-[13px] font-semibold">{agent.name}</h3>
                    <Switch
                      checked={agent.active}
                      onCheckedChange={(checked) => onToggle(agent.id, checked)}
                      aria-label={`${agent.name} active`}
                    />
                  </div>
                  <p className="mt-1 text-xs leading-5 text-muted-foreground">{agent.description}</p>
                  <div className="mt-2 flex items-center gap-2 text-[11px]">
                    <span className={cn("flex items-center gap-1.5", agent.active ? "text-success" : "text-muted-foreground")}>
                      <span className={cn("size-1.5 rounded-full", agent.active ? "bg-success" : "bg-muted-foreground")} />
                      {agent.active ? "Active" : "Paused"}
                    </span>
                    <span className="text-border">·</span>
                    <span className="text-muted-foreground">{agent.runs} runs today</span>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
        <button
          type="button"
          onClick={onToggleAll}
          className="mt-4 flex h-9 w-full items-center justify-center gap-2 rounded-md border text-xs font-medium transition-colors hover:bg-secondary"
        >
          {allActive ? <Pause className="size-4" /> : <Play className="size-4" />}
          {allActive ? "Pause all agents" : "Resume all agents"}
        </button>
      </div>
      <div className="border-t p-4">
        <button
          type="button"
          onClick={onConnect}
          className="flex h-10 w-full items-center justify-center gap-2 rounded-md bg-primary text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
        >
          <Link2 className="size-4" />
          Connect agent service
        </button>
      </div>
    </aside>
  );
}

function DetailsPanel({
  channel,
  agents,
  muted,
  onToggleMute,
  onClose,
}: {
  channel: Channel;
  agents: Agent[];
  muted: boolean;
  onToggleMute: () => void;
  onClose: () => void;
}) {
  return (
    <aside className="hidden w-80 shrink-0 flex-col border-l bg-background lg:flex" aria-label="Channel details panel">
      <div className="flex h-14 items-center justify-between border-b px-4">
        <h2 className="text-sm font-semibold">Channel details</h2>
        <IconButton label="Close channel details" onClick={onClose}>
          <X className="size-4" />
        </IconButton>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-5">
        <div className="flex items-center gap-3">
          <span className="flex size-11 items-center justify-center rounded-xl bg-channel-active text-primary">
            {channel.isPrivate ? <Lock className="size-5" /> : <Hash className="size-5" />}
          </span>
          <div>
            <h3 className="text-base font-semibold">#{channel.name}</h3>
            <p className="text-xs text-muted-foreground">{channel.members} members</p>
          </div>
        </div>
        <p className="mt-4 text-sm leading-6 text-muted-foreground">{channel.description}</p>
        <div className="mt-6 space-y-1">
          <button
            type="button"
            onClick={onToggleMute}
            className="flex h-10 w-full items-center gap-3 rounded-md px-2 text-sm transition-colors hover:bg-secondary"
          >
            {muted ? <BellOff className="size-4 text-muted-foreground" /> : <Bell className="size-4 text-muted-foreground" />}
            <span className="flex-1 text-left">Notifications</span>
            <span className="text-xs text-muted-foreground">{muted ? "Muted" : "All messages"}</span>
          </button>
          <div className="flex h-10 items-center gap-3 rounded-md px-2 text-sm">
            <UserCheck className="size-4 text-muted-foreground" />
            <span className="flex-1">Assigned messages</span>
            <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">1 open</span>
          </div>
        </div>
        <div className="mt-6 border-t pt-5">
          <h4 className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">Agents in this channel</h4>
          <div className="mt-3 space-y-3">
            {agents.slice(0, 2).map((agent) => (
              <div key={agent.id} className="flex items-center gap-2.5">
                <Avatar initials={agent.name.slice(0, 2).toUpperCase()} tone={agent.avatarTone} isAgent size="sm" />
                <span className="min-w-0 flex-1 truncate text-sm">{agent.name}</span>
                <span className={cn("size-2 rounded-full", agent.active ? "bg-success" : "bg-muted-foreground")} />
              </div>
            ))}
          </div>
        </div>
        <div className="mt-6 rounded-lg bg-secondary p-3 text-xs leading-5 text-muted-foreground">
          Live agent connections can be added when your agent service is ready. This workspace currently uses sample activity.
        </div>
      </div>
    </aside>
  );
}

function NewChannelDialog({
  open,
  onOpenChange,
  onCreate,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreate: (name: string) => void;
}) {
  const [name, setName] = useState("");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Create a channel</DialogTitle>
          <DialogDescription>Bring a conversation and its AI agents into one focused place.</DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (!name.trim()) return;
            onCreate(name);
            setName("");
          }}
        >
          <label className="block text-sm font-medium" htmlFor="channel-name">
            Channel name
          </label>
          <div className="mt-2 flex h-10 items-center gap-2 rounded-md border bg-background px-3 focus-within:ring-2 focus-within:ring-ring">
            <Hash className="size-4 text-muted-foreground" />
            <input
              id="channel-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="e.g. research-review"
              className="min-w-0 flex-1 bg-transparent text-sm outline-hidden placeholder:text-muted-foreground"
            />
          </div>
          <DialogFooter className="mt-5">
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="h-9 rounded-md border px-4 text-sm font-medium transition-colors hover:bg-secondary"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!name.trim()}
              className="h-9 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-50"
            >
              Create channel
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ConnectAgentDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Connect your agent service</DialogTitle>
          <DialogDescription>
            No agent service is configured yet. This dashboard is ready to connect once your agents expose an API.
          </DialogDescription>
        </DialogHeader>
        <div className="rounded-lg bg-secondary p-4">
          <p className="text-sm font-medium">Your live connection will enable:</p>
          <ul className="mt-3 space-y-2 text-sm text-muted-foreground">
            <li className="flex items-center gap-2"><CheckCircle2 className="size-4 text-success" />Live agent status and run history</li>
            <li className="flex items-center gap-2"><CheckCircle2 className="size-4 text-success" />Real assignments and follow-up tasks</li>
            <li className="flex items-center gap-2"><CheckCircle2 className="size-4 text-success" />Pause, resume, and handoff controls</li>
          </ul>
        </div>
        <DialogFooter>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="h-9 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Got it
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function AgentDashboard() {
  const [channels, setChannels] = useState<Channel[]>(initialChannels);
  const [messagesByChannel, setMessagesByChannel] = useState<Record<string, Message[]>>(initialMessages);
  const [agents, setAgents] = useState<Agent[]>(initialAgents);
  const [activeChannelId, setActiveChannelId] = useState("design-crit");
  const [channelQuery, setChannelQuery] = useState("");
  const [messageQuery, setMessageQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [channelMenuOpen, setChannelMenuOpen] = useState(true);
  const [starredChannels, setStarredChannels] = useState<string[]>(["design-crit"]);
  const [mutedChannels, setMutedChannels] = useState<string[]>([]);
  const [sidePanel, setSidePanel] = useState<"agents" | "details" | null>(null);
  const [newChannelOpen, setNewChannelOpen] = useState(false);
  const [connectDialogOpen, setConnectDialogOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [attachment, setAttachment] = useState("");
  const [view, setView] = useState<HiveView>("today");
  // Keep heavy views (Design, Nerve, Chat) mounted once visited and hide
  // them instead of unmounting: remounting re-ran their whole boot pass
  // (OD's "Loading workspace…" gate, Nerve session seeding) on every tab
  // switch. Hidden views cost nothing but memory.
  const [visitedViews, setVisitedViews] = useState<ReadonlySet<HiveView>>(
    () => new Set<HiveView>(),
  );
  useEffect(() => {
    setVisitedViews((prev) => {
      if (prev.has(view)) return prev;
      const next = new Set(prev);
      next.add(view);
      return next;
    });
  }, [view]);
  // Warm the Nerve/Chat lazy chunks after first paint so first clicks are
  // instant too. Sequential (not parallel): firing all graphs at Vite at
  // once thrashes transform/CPU. Design is deliberately NOT warmed: its
  // chunk is a ~14 MB monolith that would be parsed into the renderer heap
  // on every cold load even if never opened (first click is ~0.5 s in prod).
  useEffect(() => {
    let cancelled = false;
    const loaders = [
      () => import("@/features/automations/nerve-app"),
      () => import("@/features/chat/t3-chat"),
    ];
    const runNext = (i: number) => {
      if (cancelled || i >= loaders.length) return;
      const ric = window.requestIdleCallback ?? ((cb: () => void) => window.setTimeout(cb, 3000) as unknown as number);
      ric(async () => {
        if (cancelled) return;
        const load = loaders[i];
        if (load) await load().catch(() => undefined);
        runNext(i + 1);
      });
    };
    const t = setTimeout(() => runNext(0), 2500);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, []);
  const threadsApi = useThreads();
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [threadsOpen, setThreadsOpen] = useState(true);
  const runningNow = threadsApi.threads.filter((t) => t.status === "running").length;

  // The embedded browser is a native Electron view that paints above the
  // DOM: explicitly hide it whenever its tab is not active (unmount
  // cleanup alone has raced stale bounds syncs and left it covering tabs).
  useEffect(() => {
    // Nerve's fetch patch proxies /api only while Agents is active (OD
    // owns /api via the Vite proxy the rest of the time).
    (window as unknown as { __hdActiveView?: string }).__hdActiveView = view;
    if (view === "design") {
      // Open Design forces data-theme="light" on <html> (its only theme).
      // Nerve's applyTheme overwrites it with its own scheme, which
      // activates OD's partial dark token block and splits its theme
      // (dark cards on a light page). Re-assert OD's forced theme.
      document.documentElement.setAttribute("data-theme", "light");
    }
    if (view !== "browser") {
      void getBridge()
        ?.browserHide?.()
        .catch(() => undefined);
    }
  }, [view]);

  // If the active thread was deleted, clear the selection instead of
  // leaving the chat pane showing a stale conversation.
  useEffect(() => {
    if (
      activeThreadId &&
      threadsApi.threads.length > 0 &&
      !threadsApi.threads.some((t) => t.id === activeThreadId)
    ) {
      setActiveThreadId(null);
    }
  }, [threadsApi.threads, activeThreadId]);

  // Set the active-view flag synchronously, BEFORE React commits the new
  // view: child effects (e.g. OD's first /api fetches on mount) run before
  // this component's effects, so an effect-set flag routed Design's first
  // fetches to Nerve's server while "Agents" was still the stale value.
  function handleViewChange(next: HiveView) {
    (window as unknown as { __hdActiveView?: string }).__hdActiveView = next;
    setView(next);
  }

  function openThread(id: string) {
    setActiveThreadId(id);
    setThreadsOpen(true);
    setSidePanel(null);
    handleViewChange("chat");
  }

  function askAIInThread(text: string) {
    const id = threadsApi.createThread({ prompt: text });
    openThread(id);
  }

  const activeChannel = channels.find((channel) => channel.id === activeChannelId) ?? channels[0];
  const activeId = activeChannel?.id ?? "";
  const currentMessages = messagesByChannel[activeId] ?? [];
  const visibleMessages = currentMessages.filter((message) => {
    const query = messageQuery.trim().toLowerCase();
    return !query || message.body.toLowerCase().includes(query) || message.author.toLowerCase().includes(query);
  });
  const starred = starredChannels.includes(activeId);
  const muted = mutedChannels.includes(activeId);

  function selectChannel(id: string) {
    setActiveChannelId(id);
    setChannelMenuOpen(false);
    setSearchOpen(false);
    setMessageQuery("");
  }

  function toggleStar() {
    setStarredChannels((current) =>
      current.includes(activeId) ? current.filter((id) => id !== activeId) : [...current, activeId],
    );
  }

  function toggleMute() {
    setMutedChannels((current) =>
      current.includes(activeId) ? current.filter((id) => id !== activeId) : [...current, activeId],
    );
    toast.success(muted ? "Channel unmuted" : "Channel muted");
  }

  function markAsRead() {
    setChannels((current) =>
      current.map((channel) => {
        if (channel.id !== activeId) return channel;
        const { unread: _unread, ...rest } = channel;
        return rest;
      }),
    );
    toast.success("Channel marked as read");
  }

  async function copyChannelLink() {
    const url = `${window.location.origin}/?channel=${activeId}`;
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Channel link copied");
    } catch {
      toast.info("Channel link ready", { description: url });
    }
  }

  function assignMessage(messageId: string, assignee: string) {
    setMessagesByChannel((current) => ({
      ...current,
      [activeId]: (current[activeId] ?? []).map((message) =>
        message.id === messageId ? { ...message, assignedTo: assignee, resolved: false } : message,
      ),
    }));
    toast.success(`Message assigned to ${assignee}`);
  }

  function resolveMessage(messageId: string) {
    setMessagesByChannel((current) => ({
      ...current,
      [activeId]: (current[activeId] ?? []).map((message) =>
        message.id === messageId ? { ...message, resolved: !message.resolved } : message,
      ),
    }));
  }

  function sendMessage() {
    const trimmedDraft = draft.trim();
    if (!trimmedDraft && !attachment) return;
    const body = attachment
      ? `${trimmedDraft || "Shared an attachment"}\n📎 ${attachment}`
      : trimmedDraft;
    const newMessage: Message = {
      id: `message-${Date.now()}`,
      author: "You",
      avatar: "YO",
      avatarTone: "slate",
      time: new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" }).format(new Date()),
      body,
    };
    setMessagesByChannel((current) => ({
      ...current,
      [activeId]: [...(current[activeId] ?? []), newMessage],
    }));
    setDraft("");
    setAttachment("");
  }

  function createChannel(name: string) {
    const cleanName = name.trim().replace(/^#/, "").replace(/\s+/g, "-");
    const id = `${cleanName.toLowerCase().replace(/[^a-z0-9-]/g, "")}-${Date.now()}`;
    const channel: Channel = {
      id,
      name: cleanName,
      description: "A new channel for your team and AI agents.",
      members: 1,
    };
    setChannels((current) => [...current, channel]);
    setActiveChannelId(id);
    setNewChannelOpen(false);
    setChannelMenuOpen(false);
    toast.success(`#${cleanName} created`);
  }

  function toggleAgent(id: string, active: boolean) {
    setAgents((current) => current.map((agent) => (agent.id === id ? { ...agent, active } : agent)));
  }

  function toggleAllAgents() {
    const shouldActivate = !agents.every((agent) => agent.active);
    setAgents((current) => current.map((agent) => ({ ...agent, active: shouldActivate })));
  }

  if (!activeChannel) return null;

  return (
    <div className="flex h-screen overflow-hidden bg-background text-foreground">
      <GlobalNav view={view} onView={handleViewChange} runningCount={runningNow} />

      {view === "today" && (
        <main className="flex min-w-0 flex-1 flex-col overflow-y-auto">
          <ViewErrorBoundary>
            <Suspense fallback={<ViewLoadingFallback />}>
              <CorbelLanding
              onNavigate={(v: string) =>
                handleViewChange(
                  v === "orders" || v === "email"
                    ? "chat"
                    : v === "messages" || v === "analytics"
                      ? "activity"
                      : v === "integrations"
                        ? "browser"
                        : v === "dashboard" || v === "help"
                          ? "today"
                          : "automations",
                )
              }
              />
            </Suspense>
          </ViewErrorBoundary>
        </main>
      )}

      {/* Design/Nerve unmount when hidden: their background polling/SSE on
          the single UI thread made tab switches feel stuck. Remount is fast
          now that chunks are cached and backends are real processes. */}
      {(view === "automations" || view === "activity") && (
        <main className="flex min-w-0 flex-1 flex-col">
          <ViewErrorBoundary resetKey={view}>
            <Suspense fallback={<ViewLoadingFallback />}>
              <NerveFullApp threadsApi={threadsApi} />
            </Suspense>
          </ViewErrorBoundary>
        </main>
      )}

      {view === "design" && (
        <main className="flex min-w-0 flex-1 flex-col">
          {/* resetKey=view: leaving and re-entering Design retries a failed
              mount fresh instead of staying stuck on the fallback. */}
          <ViewErrorBoundary resetKey={view}>
            <Suspense fallback={<ViewLoadingFallback />}>
              <ODFullApp />
            </Suspense>
          </ViewErrorBoundary>
        </main>
      )}

      {view === "browser" && (
        <main className="flex min-w-0 flex-1 flex-col">
          <ViewErrorBoundary>
            <Suspense fallback={<ViewLoadingFallback />}>
              <ElectronBrowser onSendToChat={askAIInThread} />
            </Suspense>
          </ViewErrorBoundary>
        </main>
      )}

      {visitedViews.has("chat") && (
        <div className={view === "chat" ? "contents" : "hidden"}>
          <T3Sidebar
            threadsApi={threadsApi}
            activeThreadId={activeThreadId}
            onSelectThread={setActiveThreadId}
          />
          <main className="flex min-w-0 flex-1 flex-col">
            <ViewErrorBoundary>
              <Suspense fallback={<ViewLoadingFallback />}>
                <T3ChatView
                  threadsApi={threadsApi}
                  activeThreadId={activeThreadId}
                  onSelectThread={setActiveThreadId}
                  threadsOpen={threadsOpen}
                  onToggleThreads={() => setThreadsOpen((v) => !v)}
                  runningNow={runningNow}
                />
              </Suspense>
            </ViewErrorBoundary>
          </main>
          {threadsOpen && (
            <T3ThreadPane
              api={threadsApi}
              open={threadsOpen}
              onClose={() => setThreadsOpen(false)}
              activeThreadId={activeThreadId}
              onSelectThread={setActiveThreadId}
            />
          )}
        </div>
      )}
      <NewChannelDialog open={newChannelOpen} onOpenChange={setNewChannelOpen} onCreate={createChannel} />
      <ConnectAgentDialog open={connectDialogOpen} onOpenChange={setConnectDialogOpen} />
    </div>
  );
}
