// @ts-nocheck
import { fetchAhead } from '@/vendor/nerve/src/pwa/quietImport';

/** The app's Markdown renderer comes in a file of its own. A page that opens should find it there. */
export const loadMarkdown = () => import('@/vendor/nerve/src/features/markdown/MarkdownRenderer').then((module) => ({ default: module.MarkdownRenderer }));

/** Fetches it ahead of the first page. A failure is met again, and shown, when a page opens. */
export function preloadMarkdown(): void {
  void fetchAhead([loadMarkdown]);
}
