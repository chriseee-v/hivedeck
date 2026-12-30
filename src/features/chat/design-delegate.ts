import { runPrompt } from "@/lib/opencode";
import { uid } from "@/lib/store";

export interface DesignDelegation {
  projectId: string;
  projectName: string;
  html: string;
}

export function extractHtmlArtifact(text: string): string {
  const fence = text.match(/```html\s*([\s\S]*?)```/i);
  if (fence?.[1]?.trim()) return fence[1].trim();
  const idx = text.search(/<!doctype html|<html[\s>]/i);
  if (idx >= 0) return text.slice(idx).trim();
  const escaped = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return `<!doctype html><html><head><meta charset="utf-8"><style>body{font-family:system-ui;margin:0;background:#0d212c;color:#fff}main{max-width:880px;margin:0 auto;padding:64px 24px}pre{white-space:pre-wrap}</style></head><body><main><pre>${escaped}</pre></main></body></html>`;
}

/**
 * Delegates a design brief to the Open Design agent (its generation runs
 * through the same OpenCode backend), storing the artifact as an Open
 * Design project the Design tab renders. Returns immediately; the
 * callback fires when generation finishes (html is "" on failure).
 */
function toBase64Utf8(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

/**
 * Delegates a design brief to the Open Design service: creates a real
 * project in the OD daemon, generates the HTML through the OpenCode
 * backend, and uploads it as the project's index.html. Falls back to
 * legacy localStorage storage when the daemon is unreachable. Returns
 * immediately; onDone fires when generation finishes (html "" on failure).
 */
export function startDesignDelegation(
  brief: string,
  onDone: (d: DesignDelegation) => void,
): { projectId: string; projectName: string } {
  const localId = uid("project");
  const projectName = brief.trim().slice(0, 60) || "Design task";
  let settled = false;
  const finish = (projectId: string, html: string) => {
    if (settled) return;
    settled = true;
    onDone({ projectId, projectName, html });
  };
  void (async () => {
    let daemonId: string | undefined;
    try {
      const resp = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: localId, name: projectName, metadata: { via: "chat" } }),
      });
      if (resp.ok) {
        const j = (await resp.json().catch(() => null)) as Record<string, unknown> | null;
        const proj = (j?.["project"] ?? j?.["data"] ?? j) as Record<string, unknown> | undefined;
        if (typeof proj?.["id"] === "string") daemonId = proj["id"];
      }
    } catch {}
    let out = "";
    runPrompt(
      [
        "You are the Open Design service's generator. Create ONE complete self-contained HTML file for this brief and reply with ONLY a ```html code block:",
        "Honor every detail in the brief: use any quoted text verbatim on the design, follow the stated style, palette, layout and format/aspect ratio, and include the listed elements. No lorem ipsum, no placeholder copy.",
        "Build ONLY the artifact described: do not use any tools, do not explore the repository or read project files, and do not build dashboards, apps, channel UIs, or product screens unless the brief explicitly asks for one. The entire output is the design itself (e.g. the poster), not an app around it.",
        "",
        "Brief:",
        brief,
      ].join("\n"),
      { title: "Open Design" },
      (e) => {
        if (e.type === "text" && e.text) out += e.text;
        if (e.type === "done") {
          void (async () => {
            const html = extractHtmlArtifact(out);
            if (daemonId) {
              try {
                const up = await fetch(`/api/projects/${daemonId}/files`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    name: "index.html",
                    content: toBase64Utf8(html),
                    encoding: "base64",
                  }),
                });
                if (up.ok) {
                  finish(daemonId, html);
                  return;
                }
              } catch {}
            }
            try {
              const raw = localStorage.getItem("hd.od.projects");
              const existing = raw ? (JSON.parse(raw) as unknown[]) : [];
              localStorage.setItem(
                "hd.od.projects",
                JSON.stringify([
                  {
                    id: localId,
                    name: projectName,
                    kind: "web",
                    createdAt: new Date().toISOString(),
                    updatedAt: new Date().toISOString(),
                    metadata: { via: "chat" },
                  },
                  ...existing,
                ]),
              );
              localStorage.setItem(`hd.od.files.${localId}`, html);
            } catch {}
            finish(daemonId ?? localId, html);
          })();
        }
        if (e.type === "error") {
          finish(daemonId ?? localId, "");
        }
      },
    );
  })();
  return { projectId: localId, projectName };
}
