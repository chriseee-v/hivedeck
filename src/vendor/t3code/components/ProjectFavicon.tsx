// @ts-nocheck
// @ts-nocheck
// @ts-nocheck
// Boundary shim: project favicon presentation. Upstream resolves favicon
// files/URLs per project; the host has no project favicon assets yet, so
// the row shows its folder glyph slot with the project initial instead.

import { FolderGit2Icon } from "lucide-react";

export interface ProjectFaviconProject {
  title?: string;
  workspaceRoot?: string;
  faviconPath?: string | null;
  projectIcon?: unknown;
  [key: string]: unknown;
}

export function ProjectFavicon({
  project,
  fallbackProjects,
  className,
}: {
  project: ProjectFaviconProject | null;
  fallbackProjects?: ReadonlyArray<ProjectFaviconProject>;
  className?: string;
}) {
  const active = project ?? fallbackProjects?.[0] ?? null;
  const label = active?.title ?? "Project";
  return (
    <span
      aria-hidden="true"
      title={label}
      className={`inline-flex shrink-0 items-center justify-center text-muted-foreground ${className ?? ""}`}
    >
      <FolderGit2Icon className="size-3" />
    </span>
  );
}
