import React from "react";
import { redirect } from "next/navigation";
import { listLooks } from "@/lib/cms/looks-repo";
import {
  cmsStorageConfigured,
  listArticles,
  listAvailableCmsProjects,
} from "@/lib/cms/repo";
import {
  CmsProjectsHome,
  type CmsProjectSummary,
} from "@/components/cms/cms-projects-home";

export const dynamic = "force-dynamic";

interface CmsPageProps {
  searchParams: Promise<{
    project?: string;
    status?: string;
    article?: string;
    tab?: string;
  }>;
}

export default async function CmsPage({ searchParams }: CmsPageProps) {
  const storageConfigured = cmsStorageConfigured();
  const [{ project, status, article, tab }, projects, articles, looks] =
    await Promise.all([
      searchParams,
      listAvailableCmsProjects(),
      storageConfigured ? listArticles() : Promise.resolve([]),
      storageConfigured ? listLooks() : Promise.resolve([]),
    ]);

  if (project && projects.some((p) => p.slug === project)) {
    const qs = new URLSearchParams();
    if (status) qs.set("status", status);
    if (article) qs.set("article", article);
    if (tab) qs.set("tab", tab);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    redirect(`/cms/${encodeURIComponent(project)}${suffix}`);
  }

  const summariesBySlug = new Map<string, CmsProjectSummary>();
  for (const p of projects) {
    summariesBySlug.set(p.slug, {
      ...p,
      totalArticles: 0,
      publishedArticles: 0,
      draftOrReviewArticles: 0,
      scheduledArticles: 0,
      totalLooks: 0,
      publishedLooks: 0,
      lastUpdatedAt: null,
    });
  }

  for (const item of articles) {
    const entry = summariesBySlug.get(item.projectSlug);
    if (!entry) continue;
    entry.totalArticles += 1;
    if (item.status === "published") entry.publishedArticles += 1;
    if (item.status === "scheduled") entry.scheduledArticles += 1;
    if (item.status === "draft" || item.status === "in_review") {
      entry.draftOrReviewArticles += 1;
    }
    if (entry.lastUpdatedAt === null || item.updatedAt > entry.lastUpdatedAt) {
      entry.lastUpdatedAt = item.updatedAt;
    }
  }

  for (const look of looks) {
    const entry = summariesBySlug.get(look.projectSlug);
    if (!entry) continue;
    entry.totalLooks += 1;
    if (look.status === "published") entry.publishedLooks += 1;
    if (entry.lastUpdatedAt === null || look.updatedAt > entry.lastUpdatedAt) {
      entry.lastUpdatedAt = look.updatedAt;
    }
  }

  return (
    <CmsProjectsHome
      initialStorageConfigured={storageConfigured}
      projects={Array.from(summariesBySlug.values())}
    />
  );
}
