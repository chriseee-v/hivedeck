import { getBridge } from "@/lib/opencode";

export type Attachment = { name: string; path?: string; text?: string };

/** Collect composer attachments: real paths in Electron (sent via CLI
 * `--file`), embedded text content in the browser/demo fallback. */
export async function collectAttachments(files: FileList | File[]): Promise<Attachment[]> {
  const bridge = getBridge();
  const out: Attachment[] = [];
  for (const file of Array.from(files)) {
    const path = bridge?.getPathForFile?.(file) || undefined;
    let text: string | undefined;
    if (!path && (file.type.startsWith("text/") || file.size <= 65536)) {
      try {
        text = (await file.text()).slice(0, 8000);
      } catch {}
    }
    out.push({
      name: file.name,
      ...(path ? { path } : {}),
      ...(text ? { text } : {}),
    });
  }
  return out;
}

export function withAttachments(
  text: string,
  atts: Attachment[],
): { prompt: string; files: string[] } {
  const files = atts.map((a) => a.path).filter((p): p is string => Boolean(p));
  const embedded = atts.filter((a) => !a.path);
  if (embedded.length === 0) return { prompt: text, files };
  const blocks = embedded
    .map((a) => (a.text ? `<file name="${a.name}">\n${a.text}\n</file>` : `<file name="${a.name}" />`))
    .join("\n\n");
  return { prompt: `${text}\n\n<attachments>\n${blocks}\n</attachments>`, files };
}
