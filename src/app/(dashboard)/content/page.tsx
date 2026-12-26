import React from "react";
import {
  contentStorageConfigured,
  listAvailableContentProjects,
  listContentItems,
  listInsights,
  listProjectPostingFrequencies,
} from "@/lib/content/repo";
import { r2Configured } from "@/lib/r2/config";
import { ContentStudioDashboard } from "@/components/content/content-studio-dashboard";

export const dynamic = "force-dynamic";

interface ContentPageProps {
  searchParams: Promise<{ project?: string; tab?: string }>;
}

export default async function ContentPage({ searchParams }: ContentPageProps) {
  const { project, tab } = await searchParams;
  const storageConfigured = contentStorageConfigured();
  const uploadConfigured = r2Configured();
  const [projects, items, insights, initialProjectFrequencies] =
    await Promise.all([
      listAvailableContentProjects(),
      storageConfigured ? listContentItems() : Promise.resolve([]),
      storageConfigured ? listInsights() : Promise.resolve([]),
      listProjectPostingFrequencies(),
    ]);

  const initialProjectFilter =
    project && projects.some((p) => p.slug === project) ? project : "all";
  const initialTab =
    tab === "calendar" ||
    tab === "insights" ||
    tab === "board" ||
    tab === "feed"
      ? tab
      : "calendar";

  return (
    <ContentStudioDashboard
      initialStorageConfigured={storageConfigured}
      initialR2Configured={uploadConfigured}
      initialProjects={projects}
      initialItems={items}
      initialInsights={insights}
      initialProjectFrequencies={initialProjectFrequencies}
      initialProjectFilter={initialProjectFilter}
      initialTab={initialTab}
    />
  );
}
