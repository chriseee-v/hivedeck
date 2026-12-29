// @ts-nocheck
import { lazy, Suspense } from 'react';
import { cn } from '@/vendor/nerve/src/lib/utils';

const MarkdownRenderer = lazy(() => import('@/vendor/nerve/src/features/markdown/MarkdownRenderer').then((m) => ({ default: m.MarkdownRenderer })));

/** Markdown somebody wrote into a task. Pictures from elsewhere are left out. */
export function TaskText({ text, className }: { text: string; className?: string }) {
  return (
    <div className={cn('task-text', className)}>
      <Suspense fallback={<div className="whitespace-pre-wrap">{text}</div>}>
        <MarkdownRenderer content={text} suppressImages />
      </Suspense>
    </div>
  );
}
