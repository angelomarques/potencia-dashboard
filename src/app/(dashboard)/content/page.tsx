import React from "react";
import {
  contentStorageConfigured,
  listAvailableContentProjects,
  listContentItems,
  listInsights,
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
  const projects = await listAvailableContentProjects();

  const [items, insights] = storageConfigured
    ? await Promise.all([listContentItems(), listInsights()])
    : [[], []];

  const initialProjectFilter =
    project && projects.some((p) => p.slug === project) ? project : "all";
  const initialTab =
    tab === "calendar" ||
    tab === "insights" ||
    tab === "board" ||
    tab === "feed"
      ? tab
      : "board";

  return (
    <ContentStudioDashboard
      initialStorageConfigured={storageConfigured}
      initialR2Configured={uploadConfigured}
      initialProjects={projects}
      initialItems={items}
      initialInsights={insights}
      initialProjectFilter={initialProjectFilter}
      initialTab={initialTab}
    />
  );
}
