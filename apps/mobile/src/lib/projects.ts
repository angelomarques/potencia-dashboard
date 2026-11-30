import type { DashboardProject } from "./types";

/** Fallback when GET /api/projects is unreachable. */
export const DASHBOARD_PROJECTS: readonly DashboardProject[] = [
  {
    slug: "lawa",
    name: "Lawa",
    tagline: "Lawyer's platform",
    kind: "kanban",
    youtubeChannelId: null,
  },
  {
    slug: "youtube",
    name: "YouTube",
    tagline: "Video production",
    kind: "video_creation",
    youtubeChannelId: "ytch_empire_oddities",
  },
];

export function workspaceHref(project: DashboardProject): string {
  switch (project.kind) {
    case "video_creation":
      return `/flow/${project.slug}`;
    case "kanban":
      return `/board/${project.slug}`;
    default: {
      const exhaustive: never = project.kind;
      return exhaustive;
    }
  }
}

export function workspaceCta(project: DashboardProject): string {
  switch (project.kind) {
    case "video_creation":
      return "Open production flow";
    case "kanban":
      return "Open board";
    default: {
      const exhaustive: never = project.kind;
      return exhaustive;
    }
  }
}
