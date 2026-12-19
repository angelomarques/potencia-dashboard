import React from "react";
import { listLooks } from "@/lib/cms/looks-repo";
import {
  cmsStorageConfigured,
  listArticles,
  listAvailableCmsProjects,
} from "@/lib/cms/repo";
import { isValidCmsArticleStatus } from "@/lib/cms/types";
import { listContentItems } from "@/lib/content/repo";
import { CmsDashboard } from "@/components/cms/cms-dashboard";

export const dynamic = "force-dynamic";

interface CmsPageProps {
  searchParams: Promise<{
    project?: string;
    status?: string;
    article?: string;
  }>;
}

export default async function CmsPage({ searchParams }: CmsPageProps) {
  const storageConfigured = cmsStorageConfigured();
  const [{ project, status, article }, projects, articles, looks, contentItems] =
    await Promise.all([
      searchParams,
      listAvailableCmsProjects(),
      storageConfigured ? listArticles() : Promise.resolve([]),
      storageConfigured ? listLooks() : Promise.resolve([]),
      storageConfigured ? listContentItems() : Promise.resolve([]),
    ]);

  const initialProjectFilter =
    project && projects.some((p) => p.slug === project) ? project : "all";
  const initialStatusFilter =
    status && isValidCmsArticleStatus(status) ? status : "all";
  const initialArticleId =
    article && articles.some((a) => a.id === article) ? article : null;

  return (
    <CmsDashboard
      initialStorageConfigured={storageConfigured}
      initialProjects={projects}
      initialArticles={articles}
      initialLooks={looks}
      initialContentItems={contentItems}
      initialProjectFilter={initialProjectFilter}
      initialStatusFilter={initialStatusFilter}
      initialArticleId={initialArticleId}
    />
  );
}
