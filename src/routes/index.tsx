import { createFileRoute } from "@tanstack/react-router";
import { AgentDashboard } from "@/components/agent-dashboard";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Agentic — #design-crit" },
      {
        name: "description",
        content: "A channel-based command center for AI agent conversations, assignments, and automation.",
      },
      { property: "og:title", content: "Agentic — #design-crit" },
      {
        property: "og:description",
        content: "Review design feedback, coordinate AI agents, and turn messages into action.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

export function Index() {
  return <AgentDashboard />;
}
