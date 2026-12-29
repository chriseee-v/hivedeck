import { createFileRoute } from "@tanstack/react-router";

import { Index } from "./index";

// Vendored sub-apps (Open Design) own their path routing via pushState
// (e.g. /design-systems, /projects/:id). This catch-all renders the same
// dashboard component so those paths stay inside the host app instead of
// hitting the 404 page; same component type preserves dashboard state.
export const Route = createFileRoute("/$")({
  component: Index,
});
