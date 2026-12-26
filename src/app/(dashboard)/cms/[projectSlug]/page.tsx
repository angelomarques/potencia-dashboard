import React from "react";
import { notFound } from "next/navigation";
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

interface ProjectCmsPageProps {
  params: Promise<{ projectSlug: string }>;
  searchParams: Promise<{
    status?: string;
    article?: string;
    tab?: string;
  }>;
}

export default async function ProjectCmsPage({
  params,
  searchParams,
}: ProjectCmsPageProps) {
  const { projectSlug } = await params;
  const projects = await listAvailableCmsProjects();
  const project = projects.find((p) => p.slug === projectSlug);
  if (!project) {
    notFound();
  }

  const storageConfigured = cmsStorageConfigured();
  const [{ status, article, tab }, articles, looks, contentItems] =
    await Promise.all([
      searchParams,
      storageConfigured
        ? listArticles({ projectSlug: project.slug })
        : Promise.resolve([]),
      storageConfigured
        ? listLooks({ projectSlug: project.slug })
        : Promise.resolve([]),
      storageConfigured
        ? listContentItems({ projectSlug: project.slug })
        : Promise.resolve([]),
    ]);

  const initialStatusFilter =
    status && isValidCmsArticleStatus(status) ? status : "all";
  const initialArticleId =
    article && articles.some((a) => a.id === article) ? article : null;
  const initialWorkbench = tab === "looks" ? "looks" : "articles";

  return (
    <CmsDashboard
      project={project}
      initialStorageConfigured={storageConfigured}
      initialProjects={projects}
      initialArticles={articles}
      initialLooks={looks}
      initialContentItems={contentItems}
      initialStatusFilter={initialStatusFilter}
      initialArticleId={initialArticleId}
      initialWorkbench={initialWorkbench}
    />
  );
}
