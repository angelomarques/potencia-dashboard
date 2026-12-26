"use client";

import React, { useCallback, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  Clapperboard,
  Clock,
  FileText,
  FolderGit2,
  Globe,
  Layers,
  Link2,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Send,
  Shirt,
  Sparkles,
  Star,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  CMS_ARTICLE_STATUSES,
  CMS_STATUS_META,
  type CmsArticle,
  type CmsArticleStatus,
  type CmsArticleSummary,
  type CmsLook,
  type CmsProjectOption,
  type CreateCmsArticleInput,
  type CreateCmsLookInput,
  type UpdateCmsArticleInput,
  type UpdateCmsLookInput,
} from "@/lib/cms/types";
import type { ContentItem, ContentItemWithStats } from "@/lib/content/types";
import { CmsArticleSheet } from "./cms-article-sheet";
import { CmsLookSheet } from "./cms-look-sheet";
import { CmsMcpDialog } from "./cms-mcp-dialog";

type CmsWorkbench = "articles" | "looks";

function toArticleSummary(
  article: CmsArticle,
  linkedContentCount = 0,
): CmsArticleSummary {
  const { bodyMarkdown: _ignored, ...rest } = article;
  void _ignored;
  return {
    ...rest,
    linkedContentCount,
  };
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

interface CmsDashboardProps {
  project: CmsProjectOption;
  initialStorageConfigured: boolean;
  initialProjects: CmsProjectOption[];
  initialArticles: CmsArticleSummary[];
  initialLooks: CmsLook[];
  initialContentItems: ContentItemWithStats[];
  initialStatusFilter?: CmsArticleStatus | "all";
  initialArticleId?: string | null;
  initialWorkbench?: CmsWorkbench;
}

export function CmsDashboard({
  project,
  initialStorageConfigured,
  initialProjects,
  initialArticles,
  initialLooks,
  initialContentItems,
  initialStatusFilter = "all",
  initialArticleId = null,
  initialWorkbench = "articles",
}: CmsDashboardProps) {
  const router = useRouter();
  const showLooksTab =
    project.slug === "fashion-kingdom" || initialLooks.length > 0;
  const [workbench, setWorkbench] = useState<CmsWorkbench>(
    initialWorkbench === "looks" && showLooksTab ? "looks" : "articles",
  );
  const [articles, setArticles] =
    useState<CmsArticleSummary[]>(initialArticles);
  const [looks, setLooks] = useState<CmsLook[]>(initialLooks);
  const [projects, setProjects] = useState<CmsProjectOption[]>(initialProjects);
  const [contentItems, setContentItems] =
    useState<ContentItemWithStats[]>(initialContentItems);

  const [statusFilter, setStatusFilter] = useState<CmsArticleStatus | "all">(
    initialStatusFilter || "all",
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [refreshing, setRefreshing] = useState(false);

  const [sheetOpen, setSheetOpen] = useState(Boolean(initialArticleId));
  const [editingArticleId, setEditingArticleId] = useState<string | null>(
    initialArticleId,
  );
  const [togglingPublishId, setTogglingPublishId] = useState<string | null>(
    null,
  );
  const [promotingId, setPromotingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [lookSheetOpen, setLookSheetOpen] = useState(false);
  const [editingLookId, setEditingLookId] = useState<string | null>(null);
  const [togglingLookPublishId, setTogglingLookPublishId] = useState<
    string | null
  >(null);
  const [confirmDeleteLookId, setConfirmDeleteLookId] = useState<string | null>(
    null,
  );
  const [deletingLookId, setDeletingLookId] = useState<string | null>(null);

  const projectScopedArticles = useMemo(
    () => articles.filter((a) => a.projectSlug === project.slug),
    [articles, project.slug],
  );

  const filteredArticles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return projectScopedArticles.filter((article) => {
      if (statusFilter !== "all" && article.status !== statusFilter) {
        return false;
      }
      if (q) {
        const haystack = [
          article.title,
          article.subtitle,
          article.excerpt,
          article.slug,
          article.category,
          article.authorName,
          article.projectSlug,
          article.locale,
          ...article.tags,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [projectScopedArticles, statusFilter, searchQuery]);

  const projectScopedLooks = useMemo(
    () => looks.filter((look) => look.projectSlug === project.slug),
    [looks, project.slug],
  );

  const filteredLooks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return projectScopedLooks.filter((look) => {
      if (statusFilter !== "all" && look.status !== statusFilter) {
        return false;
      }
      if (q) {
        const haystack = [
          look.title,
          look.character,
          look.slug,
          look.projectSlug,
          String(look.lookNumber),
          ...look.pieces.map((piece) => piece.name),
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [projectScopedLooks, statusFilter, searchQuery]);

  const kpis = useMemo(() => {
    let publishedCount = 0;
    let scheduledCount = 0;
    let draftOrReviewCount = 0;
    let linkedStudioItems = 0;

    for (const article of projectScopedArticles) {
      if (article.status === "published") publishedCount++;
      if (article.status === "scheduled") scheduledCount++;
      if (article.status === "draft" || article.status === "in_review") {
        draftOrReviewCount++;
      }
      linkedStudioItems += article.linkedContentCount;
    }

    return {
      totalArticles: projectScopedArticles.length,
      publishedCount,
      scheduledCount,
      draftOrReviewCount,
      linkedStudioItems,
    };
  }, [projectScopedArticles]);

  const editingArticle = useMemo(
    () =>
      editingArticleId
        ? (articles.find((a) => a.id === editingArticleId) ?? null)
        : null,
    [articles, editingArticleId],
  );

  const editingLook = useMemo(
    () =>
      editingLookId
        ? (looks.find((look) => look.id === editingLookId) ?? null)
        : null,
    [looks, editingLookId],
  );

  const lookKpis = useMemo(() => {
    let publishedCount = 0;
    let pieceCount = 0;
    for (const look of projectScopedLooks) {
      if (look.status === "published") publishedCount += 1;
      pieceCount += look.pieces.length;
    }
    return {
      totalLooks: projectScopedLooks.length,
      publishedCount,
      pieceCount,
    };
  }, [projectScopedLooks]);

  const handleRefresh = async () => {
    if (!initialStorageConfigured) return;
    setRefreshing(true);
    try {
      const qs = `projectSlug=${encodeURIComponent(project.slug)}`;
      const [cmsRes, looksRes, contentRes] = await Promise.all([
        fetch(`/api/cms/articles?${qs}`, { cache: "no-store" }),
        fetch(`/api/cms/looks?${qs}`, { cache: "no-store" }),
        fetch(`/api/content?${qs}`, { cache: "no-store" }),
      ]);
      const cmsData = await cmsRes.json().catch(() => ({}));
      if (!cmsRes.ok) {
        throw new Error(cmsData?.error || "Failed to refresh articles");
      }
      if (Array.isArray(cmsData.articles)) setArticles(cmsData.articles);
      if (Array.isArray(cmsData.projects)) setProjects(cmsData.projects);

      const looksData = await looksRes.json().catch(() => ({}));
      if (!looksRes.ok) {
        throw new Error(looksData?.error || "Failed to refresh looks");
      }
      if (Array.isArray(looksData.looks)) setLooks(looksData.looks);
      if (Array.isArray(looksData.projects)) setProjects(looksData.projects);

      const contentData = await contentRes.json().catch(() => ({}));
      if (contentRes.ok && Array.isArray(contentData.items)) {
        setContentItems(contentData.items);
      }
      toast.success("Website CMS synced");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to refresh");
    } finally {
      setRefreshing(false);
    }
  };

  const handleCreateArticle = async (
    input: CreateCmsArticleInput,
  ): Promise<CmsArticle> => {
    const res = await fetch("/api/cms/articles", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = data?.error || "Failed to create article";
      toast.error(msg);
      throw new Error(msg);
    }
    const created = data.article as CmsArticle;
    setArticles((prev) => [toArticleSummary(created, 0), ...prev]);
    toast.success(`Created "${created.title}"`);
    return created;
  };

  const handleUpdateArticle = async (
    id: string,
    input: UpdateCmsArticleInput,
  ): Promise<CmsArticle> => {
    const res = await fetch(`/api/cms/articles/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = data?.error || "Failed to update article";
      toast.error(msg);
      throw new Error(msg);
    }
    const updated = data.article as CmsArticle;
    setArticles((prev) =>
      prev.map((a) =>
        a.id === id ? toArticleSummary(updated, a.linkedContentCount) : a,
      ),
    );
    toast.success("Article saved");
    return updated;
  };

  const handleDeleteArticle = async (id: string) => {
    setDeletingId(id);
    try {
      const res = await fetch(`/api/cms/articles/${id}`, {
        method: "DELETE",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = data?.error || "Failed to delete article";
        toast.error(msg);
        throw new Error(msg);
      }
      setArticles((prev) => prev.filter((a) => a.id !== id));
      if (editingArticleId === id) {
        setEditingArticleId(null);
        setSheetOpen(false);
      }
      setConfirmDeleteId(null);
      toast.success("Article deleted");
    } finally {
      setDeletingId(null);
    }
  };

  const handleTogglePublish = async (article: CmsArticleSummary) => {
    setTogglingPublishId(article.id);
    const nextStatus: CmsArticleStatus =
      article.status === "published" ? "draft" : "published";
    try {
      const payload: UpdateCmsArticleInput =
        nextStatus === "published"
          ? {
              status: "published",
              ...(article.publishedAt == null ? { publishedAt: Date.now() } : {}),
            }
          : { status: "draft", publishedAt: null };

      const res = await fetch(`/api/cms/articles/${article.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || "Failed to update publish status");
      }
      const updated = data.article as CmsArticle;
      setArticles((prev) =>
        prev.map((a) =>
          a.id === article.id
            ? toArticleSummary(updated, a.linkedContentCount)
            : a,
        ),
      );
      toast.success(
        nextStatus === "published"
          ? `Published "${updated.title}"`
          : `Moved "${updated.title}" back to Draft`,
      );
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to change status",
      );
    } finally {
      setTogglingPublishId(null);
    }
  };

  const handleLinksChanged = useCallback(
    (articleId: string, linkedCount: number) => {
      setArticles((prev) =>
        prev.map((a) =>
          a.id === articleId ? { ...a, linkedContentCount: linkedCount } : a,
        ),
      );
    },
    [],
  );

  const handleStudioItemCreated = useCallback((item: ContentItem) => {
    const withStats: ContentItemWithStats = {
      ...item,
      openFixCount: 0,
      messageCount: 0,
      attachmentCount: 0,
      latestViews: 0,
      latestLikes: 0,
      latestEngagementRate: 0,
    };
    setContentItems((prev) => [withStats, ...prev]);
  }, []);

  const handleQuickPromoteToStudio = async (article: CmsArticleSummary) => {
    setPromotingId(article.id);
    try {
      const res = await fetch(`/api/cms/articles/${article.id}/links`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          createStudioItem: true,
          mediaType: "video",
          generatorTool: "hyperframes",
          relationType: "promotion",
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || "Failed to promote to Content Studio");
      }
      const createdItem = data.item as ContentItem;
      handleStudioItemCreated(createdItem);
      setArticles((prev) =>
        prev.map((a) =>
          a.id === article.id
            ? { ...a, linkedContentCount: a.linkedContentCount + 1 }
            : a,
        ),
      );
      toast.success(`Created "${createdItem.title}" in Content Studio`);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to promote article",
      );
    } finally {
      setPromotingId(null);
    }
  };

  const openNewArticleSheet = () => {
    setEditingArticleId(null);
    setSheetOpen(true);
  };

  const handleCreateLook = async (
    input: CreateCmsLookInput,
  ): Promise<CmsLook> => {
    const res = await fetch("/api/cms/looks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = data?.error || "Failed to create look";
      toast.error(msg);
      throw new Error(msg);
    }
    const created = data.look as CmsLook;
    setLooks((prev) =>
      [...prev, created].sort((a, b) => a.lookNumber - b.lookNumber),
    );
    toast.success(`Created "${created.title}"`);
    return created;
  };

  const handleUpdateLook = async (
    id: string,
    input: UpdateCmsLookInput,
  ): Promise<CmsLook> => {
    const res = await fetch(`/api/cms/looks/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = data?.error || "Failed to update look";
      toast.error(msg);
      throw new Error(msg);
    }
    const updated = data.look as CmsLook;
    setLooks((prev) =>
      prev
        .map((look) => (look.id === id ? updated : look))
        .sort((a, b) => a.lookNumber - b.lookNumber),
    );
    toast.success("Look saved");
    return updated;
  };

  const handleDeleteLook = async (id: string) => {
    setDeletingLookId(id);
    try {
      const res = await fetch(`/api/cms/looks/${id}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = data?.error || "Failed to delete look";
        toast.error(msg);
        throw new Error(msg);
      }
      setLooks((prev) => prev.filter((look) => look.id !== id));
      if (editingLookId === id) {
        setEditingLookId(null);
        setLookSheetOpen(false);
      }
      setConfirmDeleteLookId(null);
      toast.success("Look deleted");
    } finally {
      setDeletingLookId(null);
    }
  };

  const handleToggleLookPublish = async (look: CmsLook) => {
    setTogglingLookPublishId(look.id);
    const nextStatus: CmsArticleStatus =
      look.status === "published" ? "draft" : "published";
    try {
      const payload: UpdateCmsLookInput =
        nextStatus === "published"
          ? {
              status: "published",
              ...(look.publishedAt == null ? { publishedAt: Date.now() } : {}),
            }
          : { status: "draft", publishedAt: null };
      const res = await fetch(`/api/cms/looks/${look.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || "Failed to update publish status");
      }
      const updated = data.look as CmsLook;
      setLooks((prev) =>
        prev.map((item) => (item.id === look.id ? updated : item)),
      );
      toast.success(
        nextStatus === "published"
          ? `Published "${updated.title}"`
          : `Moved "${updated.title}" back to Draft`,
      );
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to change status",
      );
    } finally {
      setTogglingLookPublishId(null);
    }
  };

  const openNewLookSheet = () => {
    setEditingLookId(null);
    setLookSheetOpen(true);
  };

  const openEditLookSheet = (lookId: string) => {
    setEditingLookId(lookId);
    setLookSheetOpen(true);
  };

  const openEditArticleSheet = (articleId: string) => {
    setEditingArticleId(articleId);
    setSheetOpen(true);
  };

  const contentStudioHref = `/content?project=${encodeURIComponent(project.slug)}`;
  const hasLooksSection = showLooksTab || looks.length > 0;

  return (
    <div
      className="flex-1 overflow-y-auto"
      data-testid="cms-dashboard"
      data-project-slug={project.slug}
    >
      <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-5 p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link
            href="/cms"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
            data-testid="cms-back-to-projects"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            All CMS Projects
          </Link>

          <div className="flex items-center gap-1.5">
            <FolderGit2 className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            <Select
              value={project.slug}
              onValueChange={(nextSlug) => {
                if (nextSlug && nextSlug !== project.slug) {
                  router.push(`/cms/${encodeURIComponent(nextSlug)}`);
                }
              }}
            >
              <SelectTrigger
                className="h-8 w-[190px] text-xs"
                data-testid="cms-project-switcher"
              >
                <SelectValue placeholder="Switch project" />
              </SelectTrigger>
              <SelectContent>
                {projects.map((p) => (
                  <SelectItem key={p.slug} value={p.slug}>
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="flex items-center gap-2.5 text-2xl font-bold tracking-tight">
                <FileText className="h-6 w-6 text-sky-500" />
                {project.name}
              </h1>
              <Badge variant="secondary" className="font-mono text-[11px]">
                {project.slug}
              </Badge>
            </div>
            <p className="mt-1 text-sm text-muted-foreground">
              {project.tagline
                ? project.tagline
                : `Manage website articles and public CMS feeds for ${project.name}.`}
            </p>
            {hasLooksSection && (
              <div
                className="mt-3 inline-flex rounded-lg border border-border/70 bg-card p-0.5"
                role="tablist"
                aria-label="CMS workbench"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={workbench === "articles"}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium ${
                    workbench === "articles"
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                  onClick={() => setWorkbench("articles")}
                  data-testid="cms-workbench-articles"
                >
                  Articles ({projectScopedArticles.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={workbench === "looks"}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium ${
                    workbench === "looks"
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                  onClick={() => setWorkbench("looks")}
                  data-testid="cms-workbench-looks"
                >
                  Looks ({projectScopedLooks.length})
                </button>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 gap-1.5 text-xs"
              disabled={!initialStorageConfigured || refreshing}
              onClick={handleRefresh}
              data-testid="cms-refresh-button"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
              />
              Refresh
            </Button>

            <Button
              variant="outline"
              size="sm"
              className="h-9 gap-1.5 text-xs"
              asChild
            >
              <Link href={contentStudioHref}>
                <Clapperboard className="h-3.5 w-3.5 text-violet-500" />
                Content Studio
              </Link>
            </Button>

            <CmsMcpDialog projectSlug={project.slug} />

            {workbench === "articles" ? (
              <Button
                type="button"
                size="sm"
                className="h-9 gap-1.5 text-xs"
                disabled={!initialStorageConfigured}
                onClick={openNewArticleSheet}
                data-testid="new-article-button"
              >
                <Plus className="h-4 w-4" />
                New Article
              </Button>
            ) : (
              <Button
                type="button"
                size="sm"
                className="h-9 gap-1.5 text-xs"
                disabled={!initialStorageConfigured}
                onClick={openNewLookSheet}
                data-testid="new-look-button"
              >
                <Plus className="h-4 w-4" />
                New Look
              </Button>
            )}
          </div>
        </div>

        {!initialStorageConfigured && (
          <div
            className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-4 text-amber-900 dark:text-amber-200"
            data-testid="cms-storage-warning"
          >
            <div className="flex items-start gap-3">
              <AlertTriangle className="h-5 w-5 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
              <div className="space-y-1">
                <h2 className="text-sm font-semibold">
                  Cloudflare D1 Storage Not Configured
                </h2>
                <p className="text-xs text-muted-foreground leading-relaxed">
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
                  to store CMS articles and Content Studio links.
                </p>
              </div>
            </div>
          </div>
        )}

        {workbench === "looks" ? (
        <div
          className="grid gap-3 grid-cols-2 sm:grid-cols-3"
          data-testid="cms-looks-kpi-strip"
        >
          <Card className="border-border/70">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-muted-foreground">
                  Total Looks
                </span>
                <Shirt className="h-4 w-4 text-primary" />
              </div>
              <p className="mt-2 text-2xl font-bold tracking-tight tabular-nums">
                {lookKpis.totalLooks}
              </p>
            </CardContent>
          </Card>
          <Card className="border-border/70">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-muted-foreground">
                  Published
                </span>
                <CheckCircle2 className="h-4 w-4 text-emerald-500" />
              </div>
              <p className="mt-2 text-2xl font-bold tracking-tight tabular-nums">
                {lookKpis.publishedCount}
              </p>
            </CardContent>
          </Card>
          <Card className="border-border/70">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-muted-foreground">
                  Pieces
                </span>
                <Layers className="h-4 w-4 text-sky-500" />
              </div>
              <p className="mt-2 text-2xl font-bold tracking-tight tabular-nums">
                {lookKpis.pieceCount}
              </p>
            </CardContent>
          </Card>
        </div>
        ) : (
        <div
          className="grid gap-3 grid-cols-2 sm:grid-cols-3 lg:grid-cols-5"
          data-testid="cms-kpi-strip"
        >
          <Card className="border-border/70">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-muted-foreground">
                  Total Articles
                </span>
                <Layers className="h-4 w-4 text-primary" />
              </div>
              <p
                className="mt-2 text-2xl font-bold tracking-tight tabular-nums"
                data-testid="kpi-total-articles"
              >
                {kpis.totalArticles}
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                In {project.name}
              </p>
            </CardContent>
          </Card>

          <Card className="border-border/70">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-muted-foreground">
                  Published
                </span>
                <CheckCircle2 className="h-4 w-4 text-emerald-500" />
              </div>
              <p
                className="mt-2 text-2xl font-bold tracking-tight tabular-nums"
                data-testid="kpi-published-articles"
              >
                {kpis.publishedCount}
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                Live in public website feed
              </p>
            </CardContent>
          </Card>

          <Card className="border-border/70">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-muted-foreground">
                  Scheduled
                </span>
                <CalendarClock className="h-4 w-4 text-violet-500" />
              </div>
              <p
                className="mt-2 text-2xl font-bold tracking-tight tabular-nums"
                data-testid="kpi-scheduled-articles"
              >
                {kpis.scheduledCount}
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                Queued for future release
              </p>
            </CardContent>
          </Card>

          <Card className="border-border/70">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-muted-foreground">
                  Drafts &amp; In Review
                </span>
                <Pencil className="h-4 w-4 text-amber-500" />
              </div>
              <p
                className="mt-2 text-2xl font-bold tracking-tight tabular-nums"
                data-testid="kpi-draft-review-articles"
              >
                {kpis.draftOrReviewCount}
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                Editorial pipeline in progress
              </p>
            </CardContent>
          </Card>

          <Card className="border-border/70">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-muted-foreground">
                  Linked Studio Items
                </span>
                <Link2 className="h-4 w-4 text-sky-500" />
              </div>
              <p
                className="mt-2 text-2xl font-bold tracking-tight tabular-nums"
                data-testid="kpi-linked-studio-items"
              >
                {kpis.linkedStudioItems}
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                Promos &amp; companion media
              </p>
            </CardContent>
          </Card>
        </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/70 bg-card p-3">
          <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[260px]">
            <div className="relative flex-1 min-w-[200px] max-w-sm">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                placeholder="Search title, slug, tag, category..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="h-8 pl-8 text-xs"
                data-testid="cms-search-input"
              />
            </div>

            <Select
              value={statusFilter}
              onValueChange={(v) =>
                setStatusFilter(v as CmsArticleStatus | "all")
              }
            >
              <SelectTrigger
                className="h-8 w-[150px] text-xs"
                data-testid="cms-status-filter"
              >
                <SelectValue placeholder="All statuses" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All statuses</SelectItem>
                {CMS_ARTICLE_STATUSES.map((st) => (
                  <SelectItem key={st} value={st}>
                    {CMS_STATUS_META[st].label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <span className="text-xs text-muted-foreground">
            {workbench === "looks"
              ? `Showing ${filteredLooks.length} of ${projectScopedLooks.length} ${
                  projectScopedLooks.length === 1 ? "look" : "looks"
                }`
              : `Showing ${filteredArticles.length} of ${projectScopedArticles.length} ${
                  projectScopedArticles.length === 1 ? "article" : "articles"
                }`}
          </span>
        </div>

        {workbench === "looks" ? (
          filteredLooks.length === 0 ? (
          <Card className="border-dashed border-border/80">
            <CardContent className="flex flex-col items-center justify-center py-12 text-center">
              <Shirt className="h-8 w-8 text-muted-foreground/60 mb-3" />
              <p className="text-sm font-medium text-foreground">
                No CMS looks found
              </p>
              <p className="mt-1 max-w-md text-xs text-muted-foreground">
                Create a look here or call{" "}
                <code className="rounded bg-muted px-1 py-0.5 font-mono">
                  upsert_look
                </code>{" "}
                on the CMS MCP server.
              </p>
              {initialStorageConfigured && (
                <Button
                  type="button"
                  size="sm"
                  className="mt-4 h-8 gap-1.5 text-xs"
                  onClick={openNewLookSheet}
                >
                  <Plus className="h-3.5 w-3.5" />
                  New Look
                </Button>
              )}
            </CardContent>
          </Card>
          ) : (
          <div className="space-y-3" data-testid="cms-looks-list">
            {filteredLooks.map((look) => {
              const statusMeta = CMS_STATUS_META[look.status];
              const isPublished = look.status === "published";
              return (
                <Card
                  key={look.id}
                  className="border-border/70 transition-colors hover:border-border"
                  data-testid={`cms-look-card-${look.id}`}
                >
                  <CardContent className="p-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge
                          variant="outline"
                          className={`text-[11px] ${statusMeta.badgeClass}`}
                        >
                          {statusMeta.label}
                        </Badge>
                        <code className="rounded bg-muted px-1.5 py-0.5 text-[11px] font-mono text-muted-foreground">
                          #{look.lookNumber} /{look.slug}
                        </code>
                      </div>
                      <button
                        type="button"
                        onClick={() => openEditLookSheet(look.id)}
                        className="text-left text-base font-semibold tracking-tight text-foreground hover:text-primary hover:underline"
                      >
                        {look.character}
                      </button>
                      <p className="text-[11px] text-muted-foreground">
                        {look.pieces.length}{" "}
                        {look.pieces.length === 1 ? "piece" : "pieces"}
                        {look.publishedAt
                          ? ` · Published ${formatShortDate(look.publishedAt)}`
                          : ` · Updated ${formatShortDate(look.updatedAt)}`}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 gap-1 text-xs"
                        onClick={() => openEditLookSheet(look.id)}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Edit
                      </Button>
                      <Button
                        type="button"
                        variant={isPublished ? "outline" : "default"}
                        size="sm"
                        className="h-8 gap-1 text-xs"
                        disabled={togglingLookPublishId === look.id}
                        onClick={() => handleToggleLookPublish(look)}
                      >
                        {togglingLookPublishId === look.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Send className="h-3.5 w-3.5" />
                        )}
                        {isPublished ? "Unpublish" : "Publish"}
                      </Button>
                      {confirmDeleteLookId === look.id ? (
                        <div className="flex items-center gap-1">
                          <Button
                            type="button"
                            variant="destructive"
                            size="sm"
                            className="h-8 px-2.5 text-xs"
                            disabled={deletingLookId === look.id}
                            onClick={() => handleDeleteLook(look.id)}
                          >
                            Confirm
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-8 px-2 text-xs"
                            onClick={() => setConfirmDeleteLookId(null)}
                          >
                            Cancel
                          </Button>
                        </div>
                      ) : (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-8 px-2 text-xs text-destructive hover:text-destructive"
                          onClick={() => setConfirmDeleteLookId(look.id)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span className="sr-only">Delete</span>
                        </Button>
                      )}
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
          )
        ) : filteredArticles.length === 0 ? (
          <Card className="border-dashed border-border/80">
            <CardContent className="flex flex-col items-center justify-center py-12 text-center">
              <FileText className="h-8 w-8 text-muted-foreground/60 mb-3" />
              <p className="text-sm font-medium text-foreground">
                No CMS articles found
              </p>
              <p className="mt-1 max-w-md text-xs text-muted-foreground">
                Create your first website article here or connect an AI agent to{" "}
                <code className="rounded bg-muted px-1 py-0.5 font-mono">
                  /api/cms/mcp
                </code>{" "}
                to draft and publish articles automatically.
              </p>
              {initialStorageConfigured && (
                <Button
                  type="button"
                  size="sm"
                  className="mt-4 h-8 gap-1.5 text-xs"
                  onClick={openNewArticleSheet}
                >
                  <Plus className="h-3.5 w-3.5" />
                  New Article
                </Button>
              )}
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-3" data-testid="cms-articles-list">
            {filteredArticles.map((article) => {
              const statusMeta = CMS_STATUS_META[article.status];
              const isPublished = article.status === "published";

              return (
                <Card
                  key={article.id}
                  className="border-border/70 transition-colors hover:border-border"
                  data-testid={`cms-article-card-${article.id}`}
                >
                  <CardContent className="p-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge
                          variant="outline"
                          className={`text-[11px] ${statusMeta.badgeClass}`}
                        >
                          {statusMeta.label}
                        </Badge>
                        <code className="rounded bg-muted px-1.5 py-0.5 text-[11px] font-mono text-muted-foreground">
                          /{article.slug}
                        </code>
                        <Badge variant="outline" className="text-[10px] h-5">
                          {article.locale}
                        </Badge>
                        {article.category && (
                          <Badge variant="outline" className="text-[10px] h-5">
                            {article.category}
                          </Badge>
                        )}
                        {article.featured && (
                          <Badge
                            variant="outline"
                            className="text-[10px] h-5 border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 gap-1"
                          >
                            <Star className="h-2.5 w-2.5 fill-current" />
                            Featured
                          </Badge>
                        )}
                      </div>

                      <div>
                        <button
                          type="button"
                          onClick={() => openEditArticleSheet(article.id)}
                          className="text-left text-base font-semibold tracking-tight text-foreground hover:text-primary hover:underline"
                        >
                          {article.title}
                        </button>
                        {(article.excerpt || article.subtitle) && (
                          <p className="mt-0.5 text-xs text-muted-foreground line-clamp-2">
                            {article.excerpt || article.subtitle}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3 w-3" />
                          {article.readingTimeMinutes} min read
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Link2 className="h-3 w-3 text-violet-500" />
                          {article.linkedContentCount} studio{" "}
                          {article.linkedContentCount === 1 ? "item" : "items"}
                        </span>
                        {article.publishedAt ? (
                          <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                            <Globe className="h-3 w-3" />
                            Published {formatShortDate(article.publishedAt)}
                          </span>
                        ) : article.scheduledFor ? (
                          <span className="inline-flex items-center gap-1 text-violet-600 dark:text-violet-400">
                            <CalendarClock className="h-3 w-3" />
                            Scheduled {formatShortDate(article.scheduledFor)}
                          </span>
                        ) : (
                          <span>
                            Updated {formatShortDate(article.updatedAt)}
                          </span>
                        )}
                        {article.tags.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1">
                            {article.tags.slice(0, 4).map((tag) => (
                              <span
                                key={tag}
                                className="rounded bg-muted/80 px-1.5 py-0.5 text-[10px]"
                              >
                                #{tag}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 gap-1 text-xs"
                        onClick={() => openEditArticleSheet(article.id)}
                        data-testid={`cms-edit-${article.id}`}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Edit
                      </Button>

                      <Button
                        type="button"
                        variant={isPublished ? "outline" : "default"}
                        size="sm"
                        className="h-8 gap-1 text-xs"
                        disabled={togglingPublishId === article.id}
                        onClick={() => handleTogglePublish(article)}
                        data-testid={`cms-publish-${article.id}`}
                      >
                        {togglingPublishId === article.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Send className="h-3.5 w-3.5" />
                        )}
                        {isPublished ? "Unpublish" : "Publish"}
                      </Button>

                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 gap-1 text-xs"
                        disabled={promotingId === article.id}
                        onClick={() => handleQuickPromoteToStudio(article)}
                        data-testid={`cms-promote-${article.id}`}
                      >
                        {promotingId === article.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="h-3.5 w-3.5 text-violet-500" />
                        )}
                        Promote to Studio
                      </Button>

                      {confirmDeleteId === article.id ? (
                        <div className="flex items-center gap-1">
                          <Button
                            type="button"
                            variant="destructive"
                            size="sm"
                            className="h-8 px-2.5 text-xs"
                            disabled={deletingId === article.id}
                            onClick={() => handleDeleteArticle(article.id)}
                          >
                            {deletingId === article.id && (
                              <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                            )}
                            Confirm
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-8 px-2 text-xs"
                            onClick={() => setConfirmDeleteId(null)}
                          >
                            Cancel
                          </Button>
                        </div>
                      ) : (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-8 px-2 text-xs text-destructive hover:text-destructive"
                          onClick={() => setConfirmDeleteId(article.id)}
                          data-testid={`cms-delete-${article.id}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span className="sr-only">Delete</span>
                        </Button>
                      )}
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </div>

      <CmsArticleSheet
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        article={editingArticle}
        projects={projects}
        defaultProjectSlug={project.slug}
        contentItems={contentItems}
        onCreate={handleCreateArticle}
        onUpdate={handleUpdateArticle}
        onDelete={handleDeleteArticle}
        onLinksChanged={handleLinksChanged}
        onStudioItemCreated={handleStudioItemCreated}
      />
      <CmsLookSheet
        open={lookSheetOpen}
        onOpenChange={setLookSheetOpen}
        look={editingLook}
        projects={projects}
        defaultProjectSlug={project.slug}
        onCreate={handleCreateLook}
        onUpdate={handleUpdateLook}
        onDelete={handleDeleteLook}
      />
    </div>
  );
}
