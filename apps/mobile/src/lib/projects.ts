import type { DashboardProject } from "./types";

/** Mirrors the web registry in src/lib/projects/registry.ts (read-only copy). */
export const DASHBOARD_PROJECTS: readonly DashboardProject[] = [
  {
    slug: "lawa",
    name: "Lawa",
    tagline: "Lawyer's platform",
  },
];
