export type AvatarTone = "violet" | "blue" | "pink" | "amber" | "green" | "slate";

export type Channel = {
  id: string;
  name: string;
  description: string;
  members: number;
  unread?: number;
  isPrivate?: boolean;
};

export type MessageTask = {
  title: string;
  status: string;
  tag: string;
};

export type Message = {
  id: string;
  author: string;
  avatar: string;
  avatarTone: AvatarTone;
  time: string;
  body: string;
  kind?: "agent";
  assignedTo?: string;
  resolved?: boolean;
  task?: MessageTask;
};

export type Agent = {
  id: string;
  name: string;
  description: string;
  runs: number;
  active: boolean;
  avatarTone: AvatarTone;
};

export const initialChannels: Channel[] = [
  {
    id: "general",
    name: "general",
    description: "Company-wide updates and conversations",
    members: 24,
  },
  {
    id: "design-crit",
    name: "design-crit",
    description: "Design feedback, reviews, and creative direction",
    members: 8,
  },
  {
    id: "agent-ops",
    name: "agent-ops",
    description: "Automation runs, agent health, and handoffs",
    members: 6,
    unread: 4,
  },
  {
    id: "product-launch",
    name: "product-launch",
    description: "Launch planning and cross-functional updates",
    members: 12,
    unread: 2,
  },
  {
    id: "leadership",
    name: "leadership",
    description: "Private leadership coordination",
    members: 4,
    isPrivate: true,
  },
];

export const initialAgents: Agent[] = [
  {
    id: "design-critic",
    name: "Design Critic",
    description: "Reviews UI concepts and turns feedback into action items.",
    runs: 12,
    active: true,
    avatarTone: "violet",
  },
  {
    id: "workflow-scout",
    name: "Workflow Scout",
    description: "Monitors automations and flags runs that need attention.",
    runs: 8,
    active: true,
    avatarTone: "blue",
  },
  {
    id: "research-agent",
    name: "Research Agent",
    description: "Collects references and summarizes competitive findings.",
    runs: 5,
    active: false,
    avatarTone: "pink",
  },
  {
    id: "carousel-research",
    name: "Carousel Research",
    description: "Collects Instagram carousel references and summarizes which formats, hooks, and layouts perform well.",
    runs: 0,
    active: true,
    avatarTone: "amber",
  },
];

export const directMessages = [
  { id: "maya", name: "Maya Chen", avatar: "MC", tone: "pink" as const, online: true },
  { id: "alex", name: "Alex Rivera", avatar: "AR", tone: "blue" as const, online: true },
  { id: "jordan", name: "Jordan Lee", avatar: "JL", tone: "amber" as const, online: false },
];

export const initialMessages: Record<string, Message[]> = {
  general: [
    {
      id: "general-1",
      author: "Maya Chen",
      avatar: "MC",
      avatarTone: "pink",
      time: "9:05 AM",
      body: "Morning, team. The automation workspace is ready for this week’s planning. Drop any blockers here.",
    },
    {
      id: "general-2",
      author: "Workflow Scout",
      avatar: "WS",
      avatarTone: "blue",
      time: "9:10 AM",
      body: "All scheduled workflows completed overnight. 42 runs finished successfully and none need attention.",
      kind: "agent",
    },
  ],
  "design-crit": [
    {
      id: "design-1",
      author: "Maya Chen",
      avatar: "MC",
      avatarTone: "pink",
      time: "9:32 AM",
      body: "I’ve pulled the latest homepage concepts into the task. Could you review the visual hierarchy before our 2pm sync?",
      task: {
        title: "Homepage redesign — V3",
        status: "In review",
        tag: "Design",
      },
    },
    {
      id: "design-2",
      author: "Design Critic",
      avatar: "DC",
      avatarTone: "violet",
      time: "9:34 AM",
      body: "I reviewed the latest concepts. The hero is strong, but the primary CTA competes with the secondary navigation. I’d simplify the top bar and give the main action more breathing room.",
      kind: "agent",
    },
    {
      id: "design-3",
      author: "Alex Rivera",
      avatar: "AR",
      avatarTone: "blue",
      time: "9:48 AM",
      body: "Agreed. The new illustration style also feels much closer to the product. I’ll bring the mobile variations into the next pass.",
    },
    {
      id: "design-4",
      author: "Maya Chen",
      avatar: "MC",
      avatarTone: "pink",
      time: "10:12 AM",
      body: "Can you tighten the spacing between the feature cards and update the mobile layout? The rest looks ready to ship.",
      assignedTo: "You",
      resolved: false,
    },
    {
      id: "design-5",
      author: "Design Critic",
      avatar: "DC",
      avatarTone: "violet",
      time: "10:14 AM",
      body: "I created three follow-up tasks from that feedback and linked them to the review. I’ll keep monitoring this channel for the updated mockups.",
      kind: "agent",
      task: {
        title: "3 follow-up tasks created",
        status: "Automation complete",
        tag: "Agent run",
      },
    },
  ],
  "agent-ops": [
    {
      id: "ops-1",
      author: "Workflow Scout",
      avatar: "WS",
      avatarTone: "blue",
      time: "8:45 AM",
      body: "The customer intake automation finished 18 runs with no failures. Average completion time was 1m 24s.",
      kind: "agent",
    },
    {
      id: "ops-2",
      author: "Jordan Lee",
      avatar: "JL",
      avatarTone: "amber",
      time: "9:02 AM",
      body: "Great. Keep an eye on the research queue today; we’re expecting a larger batch after lunch.",
    },
    {
      id: "ops-3",
      author: "Research Agent",
      avatar: "RA",
      avatarTone: "pink",
      time: "9:20 AM",
      body: "Queue monitoring is ready. I’m paused until the next batch is approved.",
      kind: "agent",
    },
  ],
  "product-launch": [
    {
      id: "launch-1",
      author: "Alex Rivera",
      avatar: "AR",
      avatarTone: "blue",
      time: "Yesterday",
      body: "Launch checklist is down to the final design review and two copy approvals. We’re still on track for Thursday.",
    },
  ],
  leadership: [
    {
      id: "leadership-1",
      author: "Maya Chen",
      avatar: "MC",
      avatarTone: "pink",
      time: "Yesterday",
      body: "This week’s automation summary is ready for review.",
    },
  ],
};
