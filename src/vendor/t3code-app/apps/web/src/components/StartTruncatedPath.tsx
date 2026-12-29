// @ts-nocheck
import { cn } from "@/vendor/t3code-app/apps/web/src/lib/utils";
import { SharedTooltipTrigger } from "@/vendor/t3code-app/apps/web/src/components/ui/shared-tooltip";

export function StartTruncatedPath({ path, className }: { path: string; className?: string }) {
  return (
    <SharedTooltipTrigger
      render={
        <span
          className={cn(
            "min-w-0 overflow-hidden text-ellipsis whitespace-nowrap text-left",
            className,
          )}
          dir="rtl"
        />
      }
      label={path}
      variant="path"
    >
      <bdi>{path}</bdi>
    </SharedTooltipTrigger>
  );
}
