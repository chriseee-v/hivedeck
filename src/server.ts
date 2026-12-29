import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntry: ServerEntry | undefined;

// Cache the loaded module, not the pending import: on Workers a promise shared across
// requests never settles if the request that created it is cancelled.
async function getServerEntry(): Promise<ServerEntry> {
  if (serverEntry) return serverEntry;
  const m = await import("@tanstack/react-start/server-entry");
  serverEntry = (m.default ?? m) as ServerEntry;
  return serverEntry;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

// OD artifact previews: OD's FileViewer loads /api/projects/:id/raw/<file>
// (and /api/live-artifacts/:id/preview) in an iframe — a real navigation the
// renderer's fetch shim cannot intercept. Generated HTML lives in renderer
// localStorage; the renderer beacons each artifact to POST /__hd/artifacts/:id
// and we serve it back here. In-memory only (dev-server session); the
// renderer re-beacons everything on each OD mount.
// globalThis-backed so the store survives SSR module reloads in dev.
const artifactStore: Map<string, string> = ((globalThis as { __hdArtifacts?: Map<string, string> }).__hdArtifacts ??=
  new Map<string, string>());
const ARTIFACT_PLACEHOLDER =
  '<!doctype html><html><head><meta charset="utf-8"><style>body{font-family:system-ui;margin:0;background:#0d212c;color:#fff;display:grid;place-items:center;min-height:100vh}main{text-align:center;padding:24px}h1{font-size:20px}p{opacity:.75}</style></head><body><main><h1>No preview yet</h1><p>Generate a design from the chat to see it here.</p></main></body></html>';

async function artifactPreviewResponse(request: Request): Promise<Response | null> {
  const url = new URL(request.url);
  const path = url.pathname;
  if (path.startsWith("/__hd/artifacts/") && request.method === "POST") {
    try {
      const id = decodeURIComponent(path.slice("/__hd/artifacts/".length));
      const text = await request.text();
      if (id && text) artifactStore.set(id, text.slice(0, 8_000_000));
    } catch {
      /* ignore malformed beacons */
    }
    return new Response(null, { status: 204 });
  }
  if (request.method !== "GET") return null;
  const rawMatch = path.match(/^\/api\/projects\/([^/]+)\/(?:raw|preview)\//);
  const liveMatch = path.match(/^\/api\/live-artifacts\/[^/]+\/preview$/);
  let projectId: string | null = null;
  if (rawMatch) projectId = decodeURIComponent(rawMatch[1] ?? "");
  else if (liveMatch) projectId = url.searchParams.get("projectId");
  if (!projectId) return null;
  return new Response(artifactStore.get(projectId) ?? ARTIFACT_PLACEHOLDER, {
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
  });
}

// Hosting compresses every response at the edge. Never compress a body (gzip, brotli,
// CompressionStream) or set content-encoding here or in a server route: the body gets encoded
// twice and renders garbled.
export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    try {
      const artifactResponse = await artifactPreviewResponse(request);
      if (artifactResponse) return artifactResponse;
      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      return await normalizeCatastrophicSsrResponse(response);
    } catch (error) {
      console.error(error);
      return new Response(renderErrorPage(), {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
  },
};
