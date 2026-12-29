import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory, createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";

export const getRouter = () => {
  // One client per request: a module-level QueryClient leaks cached data between SSR requests.
  const queryClient = new QueryClient();

  const router = createRouter({
    routeTree,
    // The host shell is a single-page view switcher (no real routes), while
    // vendored Open Design owns the browser URL/history for its own pages
    // (/design-systems, /projects/:id) via pushState + synthetic popstate.
    // A browser history here made the host router remount the shell on every
    // OD navigation; memory history keeps the two completely decoupled.
    ...(typeof window === "undefined"
      ? {}
      : { history: createMemoryHistory({ initialEntries: ["/"] }) }),
    context: { queryClient },
    scrollRestoration: true,
    // Lets Query own freshness; set caching defaults on the QueryClient, not the router.
    defaultPreloadStaleTime: 0,
  });

  return router;
};
