"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clapperboard,
  FileText,
  FolderGit2,
  Layers,
  Search,
  Shirt,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { CmsProjectOption } from "@/lib/cms/types";
import { CmsMcpDialog } from "./cms-mcp-dialog";

export interface CmsProjectSummary extends CmsProjectOption {
  totalArticles: number;
  publishedArticles: number;
  draftOrReviewArticles: number;
  scheduledArticles: number;
  totalLooks: number;
  publishedLooks: number;
  lastUpdatedAt: number | null;
}

function formatShortDate(ms: number | null | undefined): string {
  if (!ms) return "—";
  try {
    return new Date(ms).toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  } catch {
    return "—";
  }
}

interface CmsProjectsHomeProps {
  initialStorageConfigured: boolean;
  projects: CmsProjectSummary[];
}

export function CmsProjectsHome({
  initialStorageConfigured,
  projects,
}: CmsProjectsHomeProps) {
  const [searchQuery, setSearchQuery] = useState("");

  const totals = useMemo(() => {
    let activeProjects = 0;
    let totalArticles = 0;
    let publishedArticles = 0;
    let totalLooks = 0;
    let publishedLooks = 0;

    for (const p of projects) {
      if (p.totalArticles > 0 || p.totalLooks > 0) activeProjects += 1;
      totalArticles += p.totalArticles;
      publishedArticles += p.publishedArticles;
      totalLooks += p.totalLooks;
      publishedLooks += p.publishedLooks;
    }

    return {
      totalProjects: projects.length,
      activeProjects,
      totalArticles,
      publishedArticles,
      totalLooks,
      publishedLooks,
    };
  }, [projects]);

  const filteredProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = q
      ? projects.filter((p) =>
          [p.name, p.slug, p.tagline]
            .filter(Boolean)
            .join(" ")
            .toLowerCase()
            .includes(q),
        )
      : projects;

    return [...list].sort((a, b) => {
      const aTotal = a.totalArticles + a.totalLooks;
      const bTotal = b.totalArticles + b.totalLooks;
      if (aTotal > 0 !== bTotal > 0) return bTotal - aTotal;
      if (a.lastUpdatedAt !== b.lastUpdatedAt) {
        return (b.lastUpdatedAt ?? 0) - (a.lastUpdatedAt ?? 0);
      }
      return a.name.localeCompare(b.name);
    });
  }, [projects, searchQuery]);

  return (
    <div className="flex-1 overflow-y-auto" data-testid="cms-projects-home">
      <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-5 p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="flex items-center gap-2.5 text-2xl font-bold tracking-tight">
              <FileText className="h-6 w-6 text-sky-500" />
              Website CMS
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Select a project to manage its website articles, looks, and public
              CMS feeds.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              className="h-9 gap-1.5 text-xs"
              asChild
            >
              <Link href="/content">
                <Clapperboard className="h-3.5 w-3.5 text-violet-500" />
                Content Studio
              </Link>
            </Button>
            <CmsMcpDialog />
          </div>
        </div>

        {!initialStorageConfigured && (
          <div
            className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-4 text-amber-900 dark:text-amber-200"
            data-testid="cms-storage-warning"
          >
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
              <div className="space-y-1">
                <h2 className="text-sm font-semibold">
                  Cloudflare D1 Storage Not Configured
                </h2>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Configure{" "}
                  <code className="rounded bg-background/80 px-1.5 py-0.5 font-mono">
                    CLOUDFLARE_ACCOUNT_ID
                  </code>
                  ,{" "}
                  <code className="rounded bg-background/80 px-1.5 py-0.5 font-mono">
                    D1_DATABASE_ID
                  </code>
                  , and{" "}
                  <code className="rounded bg-background/80 px-1.5 py-0.5 font-mono">
                    CLOUDFLARE_API_TOKEN
                  </code>{" "}
                  to store CMS articles and looks.
                </p>
              </div>
            </div>
          </div>
        )}

        <div
          className="grid grid-cols-2 gap-3 sm:grid-cols-4"
          data-testid="cms-projects-kpi-strip"
        >
          <Card className="border-border/70">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-muted-foreground">
                  Projects
                </span>
                <FolderGit2 className="h-4 w-4 text-primary" />
              </div>
              <p className="mt-2 text-2xl font-bold tracking-tight tabular-nums">
                {totals.totalProjects}
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                {totals.activeProjects} with CMS content
              </p>
            </CardContent>
          </Card>

          <Card className="border-border/70">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-muted-foreground">
                  Total Articles
                </span>
                <Layers className="h-4 w-4 text-sky-500" />
              </div>
              <p className="mt-2 text-2xl font-bold tracking-tight tabular-nums">
                {totals.totalArticles}
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                Across all projects
              </p>
            </CardContent>
          </Card>

          <Card className="border-border/70">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-muted-foreground">
                  Published Articles
                </span>
                <CheckCircle2 className="h-4 w-4 text-emerald-500" />
              </div>
              <p className="mt-2 text-2xl font-bold tracking-tight tabular-nums">
                {totals.publishedArticles}
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                Live in public feeds
              </p>
            </CardContent>
          </Card>

          <Card className="border-border/70">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-muted-foreground">
                  Published Looks
                </span>
                <Shirt className="h-4 w-4 text-violet-500" />
              </div>
              <p className="mt-2 text-2xl font-bold tracking-tight tabular-nums">
                {totals.publishedLooks}
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                {totals.totalLooks} total catalog looks
              </p>
            </CardContent>
          </Card>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/70 bg-card p-3">
          <div className="relative min-w-[220px] max-w-sm flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              placeholder="Filter projects by name or slug..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="h-8 pl-8 text-xs"
              data-testid="cms-project-search-input"
            />
          </div>
          <span className="text-xs text-muted-foreground">
            Showing {filteredProjects.length} of {projects.length}{" "}
            {projects.length === 1 ? "project" : "projects"}
          </span>
        </div>

        {filteredProjects.length === 0 ? (
          <Card className="border-dashed border-border/80">
            <CardContent className="flex flex-col items-center justify-center py-12 text-center">
              <FolderGit2 className="mb-3 h-8 w-8 text-muted-foreground/60" />
              <p className="text-sm font-medium text-foreground">
                No matching CMS projects
              </p>
              <p className="mt-1 max-w-md text-xs text-muted-foreground">
                Try a different search query or create a new project in{" "}
                <Link href="/projects" className="underline hover:text-foreground">
                  Projects
                </Link>
                .
              </p>
            </CardContent>
          </Card>
        ) : (
          <ul
            className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2 lg:grid-cols-3"
            data-testid="cms-projects-grid"
          >
            {filteredProjects.map((project) => {
              const hasContent =
                project.totalArticles > 0 || project.totalLooks > 0;
              const showLooks =
                project.totalLooks > 0 || project.slug === "fashion-kingdom";

              return (
                <li key={project.slug}>
                  <Card
                    data-testid="cms-project-card"
                    data-project-slug={project.slug}
                    className="flex h-full flex-col justify-between border-border/70 transition-colors hover:border-primary/35"
                  >
                    <CardHeader className="pb-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 items-start gap-3">
                          <div
                            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-md ${
                              hasContent
                                ? "bg-sky-500/15 text-sky-600 dark:text-sky-400"
                                : "bg-muted text-muted-foreground"
                            }`}
                            aria-hidden
                          >
                            <FileText className="h-4 w-4" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <CardTitle className="truncate text-base font-semibold leading-tight">
                              {project.name}
                            </CardTitle>
                            <code className="mt-1 inline-block rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                              {project.slug}
                            </code>
                          </div>
                        </div>
                        {hasContent && (
                          <Badge
                            variant="outline"
                            className="shrink-0 border-emerald-500/30 bg-emerald-500/10 text-[10px] text-emerald-700 dark:text-emerald-300"
                          >
                            Active
                          </Badge>
                        )}
                      </div>
                      {project.tagline ? (
                        <CardDescription className="mt-2 line-clamp-2 text-xs">
                          {project.tagline}
                        </CardDescription>
                      ) : null}
                    </CardHeader>

                    <CardContent className="space-y-3 pt-0">
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <Badge variant="secondary" className="gap-1 font-normal">
                          <FileText className="h-3 w-3 text-sky-500" />
                          {project.totalArticles}{" "}
                          {project.totalArticles === 1 ? "article" : "articles"}
                          {project.publishedArticles > 0
                            ? ` · ${project.publishedArticles} live`
                            : ""}
                        </Badge>
                        {showLooks && (
                          <Badge variant="secondary" className="gap-1 font-normal">
                            <Shirt className="h-3 w-3 text-violet-500" />
                            {project.totalLooks}{" "}
                            {project.totalLooks === 1 ? "look" : "looks"}
                            {project.publishedLooks > 0
                              ? ` · ${project.publishedLooks} live`
                              : ""}
                          </Badge>
                        )}
                        {project.draftOrReviewArticles > 0 && (
                          <Badge
                            variant="outline"
                            className="font-normal text-amber-700 dark:text-amber-300"
                          >
                            {project.draftOrReviewArticles} draft
                          </Badge>
                        )}
                      </div>

                      <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                        <span>
                          {project.lastUpdatedAt
                            ? `Updated ${formatShortDate(project.lastUpdatedAt)}`
                            : "No CMS entries yet"}
                        </span>
                      </div>

                      <Button
                        variant={hasContent ? "default" : "outline"}
                        size="sm"
                        asChild
                        className="h-8 w-full justify-between text-xs font-medium"
                        data-testid={`cms-open-project-${project.slug}`}
                      >
                        <Link href={`/cms/${project.slug}`}>
                          <span>Open CMS</span>
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Link>
                      </Button>
                    </CardContent>
                  </Card>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
