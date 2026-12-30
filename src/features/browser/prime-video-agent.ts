import type { PrimeExtractItem } from "@/lib/opencode";

/**
 * Prime Video movie-search agent (pure helpers).
 *
 * The agent opens Prime Video's own search page for an actor in the
 * embedded browser (`https://www.primevideo.com/search?query=<actor>`),
 * then the Electron main process scrapes the rendered title cards.
 * This module turns those raw cards into a clean, de-duplicated list.
 * Prime renders client-side and may show a sign-in wall, so extraction
 * always runs against the live DOM the user can see and interact with.
 */

export type PrimeMovie = {
  title: string;
  url: string;
  image: string;
  snippet: string;
  year: string;
};

export function buildPrimeSearchUrl(actor: string): string {
  const query = actor.trim() || "Mohanlal";
  return `https://www.primevideo.com/search?query=${encodeURIComponent(query)}`;
}

const clean = (value: string): string => value.replace(/\s+/g, " ").trim();

function parseYear(snippet: string, title: string): string {
  const match = snippet.match(/\b(19\d{2}|20\d{2})\b/) ?? title.match(/\b(19\d{2}|20\d{2})\b/);
  return match?.[1] ?? "";
}

/** Normalize raw scraped cards: drop junk, de-dupe by canonical URL + title. */
export function toPrimeMovies(items: PrimeExtractItem[], pageUrl: string): PrimeMovie[] {
  const seen = new Set<string>();
  const movies: PrimeMovie[] = [];

  for (const item of items) {
    const title = clean(item.title ?? "");
    if (!title || title.length < 2) continue;
    // Strip a trailing year / quality badges Prime appends to alt text.
    const cleanTitle = clean(title.replace(/\s*\(\d{4}\)\s*$/, ""));

    let url = clean(item.url ?? "");
    try {
      const resolved = new URL(url, pageUrl);
      url = resolved.href;
    } catch {
      continue;
    }
    if (!/^https?:\/\/(www\.)?(primevideo|amazon)\.[^/]+\//i.test(url)) continue;
    if (/\/(search|store|browse|club|signin|register|help)\b/i.test(url)) continue;

    const snippet = clean(item.snippet ?? "");
    const key = `${url.split("?")[0]}|${cleanTitle.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);

    movies.push({
      title: cleanTitle,
      url,
      image: clean(item.image ?? ""),
      snippet,
      year: parseYear(snippet, cleanTitle),
    });
  }

  return movies.sort((a, b) => a.title.localeCompare(b.title));
}

/** Prompt handed to the Chat agent (OpenCode) once movies are found. */
export function buildChatSummary(actor: string, movies: PrimeMovie[], pageUrl: string): string {
  const lines = movies.map(
    (m, i) =>
      `${i + 1}. ${m.title}${m.year ? ` (${m.year})` : ""} — ${m.url}${m.snippet ? `\n   ${m.snippet.slice(0, 180)}` : ""}`,
  );
  return [
    `I searched Prime Video for movies featuring ${actor.trim() || "Mohanlal"} using the Prime Movie Agent.`,
    `Search page: ${pageUrl}`,
    "",
    `Found ${movies.length} title(s):`,
    ...lines,
    "",
    "Summarize this list for me: group the most notable films first, note years/genres where shown, and tell me which ones to watch first.",
  ].join("\n");
}
