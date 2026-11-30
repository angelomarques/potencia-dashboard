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
];
