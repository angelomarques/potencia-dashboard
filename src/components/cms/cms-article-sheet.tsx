"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  CalendarClock,
  Check,
  ExternalLink,
  Eye,
  FileText,
  Globe,
  Link2,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Sparkles,
  Star,
  Trash2,
  Unlink,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import {
  CMS_ARTICLE_STATUSES,
  CMS_LINK_RELATIONS,
  CMS_LINK_RELATION_META,
  CMS_STATUS_META,
  estimateReadingTimeMinutes,
  slugifyCmsTitle,
  type CmsArticle,
  type CmsArticleStatus,
  type CmsArticleSummary,
  type CmsLinkedContentItem,
  type CmsLinkRelation,
  type CmsProjectOption,
  type CreateCmsArticleInput,
  type UpdateCmsArticleInput,
} from "@/lib/cms/types";
import {
  CONTENT_STATUS_META,
  GENERATOR_TOOLS,
  GENERATOR_TOOL_META,
  MEDIA_TYPES,
  MEDIA_TYPE_META,
  type ContentItem,
  type ContentItemWithStats,
  type GeneratorTool,
  type MediaType,
} from "@/lib/content/types";
import { MarkdownPreview } from "./markdown-preview";

function toLocalDateTimeInputValue(ms: number | null | undefined): string {
  if (!ms || Number.isNaN(ms)) return "";
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fromLocalDateTimeInputValue(val: string): number | null {
  if (!val.trim()) return null;
  const parsed = new Date(val).getTime();
  return Number.isNaN(parsed) ? null : parsed;
}

interface CmsArticleSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  article: CmsArticleSummary | null;
  projects: CmsProjectOption[];
  defaultProjectSlug?: string;
  contentItems: ContentItemWithStats[];
  onCreate: (input: CreateCmsArticleInput) => Promise<CmsArticle>;
  onUpdate: (id: string, input: UpdateCmsArticleInput) => Promise<CmsArticle>;
  onDelete: (id: string) => Promise<void>;
  onLinksChanged: (articleId: string, linkedCount: number) => void;
  onStudioItemCreated: (item: ContentItem) => void;
}

interface CmsArticleFormProps {
  article: CmsArticleSummary | null;
  projects: CmsProjectOption[];
  defaultProjectSlug?: string;
  contentItems: ContentItemWithStats[];
  onCreate: (input: CreateCmsArticleInput) => Promise<CmsArticle>;
  onUpdate: (id: string, input: UpdateCmsArticleInput) => Promise<CmsArticle>;
  onDelete: (id: string) => Promise<void>;
  onLinksChanged: (articleId: string, linkedCount: number) => void;
  onStudioItemCreated: (item: ContentItem) => void;
  onClose: () => void;
}

function CmsArticleSheetForm({
  article,
  projects,
  defaultProjectSlug,
  contentItems,
  onCreate,
  onUpdate,
  onDelete,
  onLinksChanged,
  onStudioItemCreated,
  onClose,
}: CmsArticleFormProps) {
  const isEditing = Boolean(article);
  const initialProject =
    article?.projectSlug ||
    (defaultProjectSlug && defaultProjectSlug !== "all"
      ? defaultProjectSlug
      : projects[0]?.slug || "lawa");

  const [projectSlug, setProjectSlug] = useState(initialProject);
  const [title, setTitle] = useState(article?.title ?? "");
  const [slug, setSlug] = useState(article?.slug ?? "");
  const [slugTouched, setSlugTouched] = useState(Boolean(article));
  const [status, setStatus] = useState<CmsArticleStatus>(
    article?.status ?? "draft",
  );
  const [locale, setLocale] = useState(article?.locale ?? "pt-BR");
  const [category, setCategory] = useState(article?.category ?? "");
  const [tagsStr, setTagsStr] = useState(
    article?.tags.length ? article.tags.join(", ") : "",
  );
  const [featured, setFeatured] = useState(article?.featured ?? false);
  const [subtitle, setSubtitle] = useState(article?.subtitle ?? "");
  const [excerpt, setExcerpt] = useState(article?.excerpt ?? "");
  const [bodyMarkdown, setBodyMarkdown] = useState("");
  const [editorTab, setEditorTab] = useState<"write" | "preview">("write");
  const [coverImageUrl, setCoverImageUrl] = useState(
    article?.coverImageUrl ?? "",
  );
  const [coverImageAlt, setCoverImageAlt] = useState(
    article?.coverImageAlt ?? "",
  );
  const [authorName, setAuthorName] = useState(article?.authorName ?? "");
  const [seoTitle, setSeoTitle] = useState(article?.seoTitle ?? "");
  const [seoDescription, setSeoDescription] = useState(
    article?.seoDescription ?? "",
  );
  const [canonicalUrl, setCanonicalUrl] = useState(
    article?.canonicalUrl ?? "",
  );
  const [scheduledStr, setScheduledStr] = useState(() =>
    toLocalDateTimeInputValue(article?.scheduledFor),
  );
  const [publishedStr, setPublishedStr] = useState(() =>
    toLocalDateTimeInputValue(article?.publishedAt),
  );

  const [loadingDetail, setLoadingDetail] = useState(Boolean(article));
  const [links, setLinks] = useState<CmsLinkedContentItem[]>([]);
  const [saving, setSaving] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const [selectedStudioId, setSelectedStudioId] = useState<string>("");
  const [linkRelationType, setLinkRelationType] =
    useState<CmsLinkRelation>("promotion");
  const [linkingExisting, setLinkingExisting] = useState(false);
  const [unlinkingId, setUnlinkingId] = useState<string | null>(null);
  const [spawnMediaType, setSpawnMediaType] = useState<MediaType>("video");
  const [spawnGeneratorTool, setSpawnGeneratorTool] =
    useState<GeneratorTool>("hyperframes");
  const [spawningStudio, setSpawningStudio] = useState(false);

  useEffect(() => {
    if (!article?.id) return;
    let cancelled = false;
    const articleId = article.id;

    async function loadArticleDetail() {
      try {
        const res = await fetch(`/api/cms/articles/${articleId}`, {
          cache: "no-store",
        });
        if (!res.ok) return;
        const data = await res.json();
        if (cancelled) return;
        if (data.article && typeof data.article.bodyMarkdown === "string") {
          setBodyMarkdown(data.article.bodyMarkdown);
        }
        if (Array.isArray(data.links)) {
          setLinks(data.links as CmsLinkedContentItem[]);
          onLinksChanged(articleId, data.links.length);
        }
      } catch {
      } finally {
        if (!cancelled) {
          setLoadingDetail(false);
        }
      }
    }

    void loadArticleDetail();
    return () => {
      cancelled = true;
    };
  }, [article?.id, onLinksChanged]);

  const readingTimeMinutes = useMemo(
    () => estimateReadingTimeMinutes(bodyMarkdown),
    [bodyMarkdown],
  );

  const linkableStudioItems = useMemo(() => {
    const linkedSet = new Set(links.map((l) => l.contentItemId));
    return contentItems.filter((item) => !linkedSet.has(item.id));
  }, [contentItems, links]);

  const handleTitleChange = (nextTitle: string) => {
    setTitle(nextTitle);
    if (!slugTouched) {
      setSlug(slugifyCmsTitle(nextTitle));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      toast.error("Article title is required.");
      return;
    }

    const tags = tagsStr
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);
    const scheduledFor = fromLocalDateTimeInputValue(scheduledStr);
    const publishedAt = fromLocalDateTimeInputValue(publishedStr);

    if (status === "scheduled" && scheduledFor == null) {
      toast.error("Set a Scheduled For date/time when status is Scheduled.");
      return;
    }

    setSaving(true);
    try {
      const payload = {
        projectSlug,
        slug: slug.trim() || undefined,
        title: cleanTitle,
        subtitle: subtitle.trim() || null,
        excerpt: excerpt.trim() || null,
        bodyMarkdown,
        status,
        locale: locale.trim() || "pt-BR",
        category: category.trim() || null,
        tags,
        coverImageUrl: coverImageUrl.trim() || null,
        coverImageAlt: coverImageAlt.trim() || null,
        authorName: authorName.trim() || null,
        seoTitle: seoTitle.trim() || null,
        seoDescription: seoDescription.trim() || null,
        canonicalUrl: canonicalUrl.trim() || null,
        featured,
        scheduledFor,
        publishedAt,
      };

      if (article) {
        await onUpdate(article.id, payload);
      } else {
        await onCreate(payload);
      }
      onClose();
    } catch {
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!article) return;
    setDeleting(true);
    try {
      await onDelete(article.id);
      onClose();
    } finally {
      setDeleting(false);
    }
  };

  const handleLinkExisting = async () => {
    if (!article || !selectedStudioId) return;
    setLinkingExisting(true);
    try {
      const res = await fetch(`/api/cms/articles/${article.id}/links`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contentItemId: selectedStudioId,
          relationType: linkRelationType,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || "Failed to link Content Studio item");
      }
      const nextLink = data.link as CmsLinkedContentItem;
      const nextLinks = [
        ...links.filter((l) => l.contentItemId !== nextLink.contentItemId),
        nextLink,
      ];
      setLinks(nextLinks);
      setSelectedStudioId("");
      onLinksChanged(article.id, nextLinks.length);
      toast.success(`Linked "${nextLink.title}"`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Link failed");
    } finally {
      setLinkingExisting(false);
    }
  };

  const handleUnlink = async (contentItemId: string) => {
    if (!article) return;
    setUnlinkingId(contentItemId);
    try {
      const res = await fetch(
        `/api/cms/articles/${article.id}/links/${contentItemId}`,
        { method: "DELETE" },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || "Failed to unlink item");
      }
      const nextLinks = links.filter((l) => l.contentItemId !== contentItemId);
      setLinks(nextLinks);
      onLinksChanged(article.id, nextLinks.length);
      toast.success("Content Studio link removed");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Unlink failed");
    } finally {
      setUnlinkingId(null);
    }
  };

  const handleSpawnStudioItem = async () => {
    if (!article) return;
    setSpawningStudio(true);
    try {
      const res = await fetch(`/api/cms/articles/${article.id}/links`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          createStudioItem: true,
          mediaType: spawnMediaType,
          generatorTool: spawnGeneratorTool,
          relationType: linkRelationType,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || "Failed to create in Content Studio");
      }
      const createdItem = data.item as ContentItem;
      const createdLink = data.link as CmsLinkedContentItem;
      const nextLinks = [...links, createdLink];
      setLinks(nextLinks);
      onLinksChanged(article.id, nextLinks.length);
      onStudioItemCreated(createdItem);
      toast.success(`Created "${createdItem.title}" in Content Studio`);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to spawn studio item",
      );
    } finally {
      setSpawningStudio(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-5">
      <SheetHeader className="space-y-2 border-b border-border/70 pb-4 text-left">
        <div className="flex flex-wrap items-center justify-between gap-2 pr-8">
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              variant="outline"
              className={`text-[11px] ${CMS_STATUS_META[status].badgeClass}`}
            >
              {CMS_STATUS_META[status].label}
            </Badge>
            <Badge variant="secondary" className="text-[11px] font-mono">
              {readingTimeMinutes} min read
            </Badge>
            {featured && (
              <Badge
                variant="outline"
                className="text-[11px] border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 gap-1"
              >
                <Star className="h-3 w-3 fill-current" />
                Featured
              </Badge>
            )}
          </div>

          {article && (
            <div className="flex items-center gap-1.5">
              {confirmingDelete ? (
                <>
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    className="h-7 px-2.5 text-xs"
                    disabled={deleting}
                    onClick={handleDelete}
                    data-testid="cms-confirm-delete-button"
                  >
                    {deleting && (
                      <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                    )}
                    Confirm Delete
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2 text-xs"
                    onClick={() => setConfirmingDelete(false)}
                  >
                    Cancel
                  </Button>
                </>
              ) : (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2 text-xs text-destructive hover:text-destructive gap-1"
                  onClick={() => setConfirmingDelete(true)}
                  data-testid="cms-sheet-delete-button"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete
                </Button>
              )}
            </div>
          )}
        </div>

        <SheetTitle className="text-xl font-bold tracking-tight flex items-center gap-2">
          <FileText className="h-5 w-5 text-sky-500 shrink-0" />
          {isEditing ? article?.title : "New Website Article"}
        </SheetTitle>
        <SheetDescription className="text-xs">
          Compose Markdown content, configure SEO metadata, and link or spawn
          promotional deliverables in Content Studio.
        </SheetDescription>
      </SheetHeader>

      {/* Core Metadata */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <div className="space-y-1.5">
          <Label htmlFor="cms-article-title" className="text-xs">
            Title *
          </Label>
          <Input
            id="cms-article-title"
            placeholder="e.g. Automação Jurídica com IA"
            value={title}
            onChange={(e) => handleTitleChange(e.target.value)}
            required
            disabled={saving}
            data-testid="cms-title-input"
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label htmlFor="cms-article-slug" className="text-xs">
              Slug
            </Label>
            <button
              type="button"
              onClick={() => {
                setSlug(slugifyCmsTitle(title));
                setSlugTouched(false);
              }}
              className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"
            >
              <RefreshCw className="h-2.5 w-2.5" />
              Sync from title
            </button>
          </div>
          <Input
            id="cms-article-slug"
            placeholder="automacao-juridica-com-ia"
            value={slug}
            onChange={(e) => {
              setSlug(e.target.value);
              setSlugTouched(true);
            }}
            disabled={saving}
            className="font-mono text-xs"
            data-testid="cms-slug-input"
          />
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="space-y-1.5">
          <Label className="text-xs">Project *</Label>
          <Select
            value={projectSlug}
            onValueChange={setProjectSlug}
            disabled={saving}
          >
            <SelectTrigger
              className="h-9 text-xs"
              data-testid="cms-project-select"
            >
              <SelectValue placeholder="Project" />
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

        <div className="space-y-1.5">
          <Label className="text-xs">Status</Label>
          <Select
            value={status}
            onValueChange={(v) => setStatus(v as CmsArticleStatus)}
            disabled={saving}
          >
            <SelectTrigger
              className="h-9 text-xs"
              data-testid="cms-status-select"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CMS_ARTICLE_STATUSES.map((st) => (
                <SelectItem key={st} value={st}>
                  {CMS_STATUS_META[st].label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="cms-article-locale" className="text-xs">
            Locale
          </Label>
          <Input
            id="cms-article-locale"
            placeholder="pt-BR"
            value={locale}
            onChange={(e) => setLocale(e.target.value)}
            disabled={saving}
            className="h-9 text-xs"
            data-testid="cms-locale-input"
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="cms-article-category" className="text-xs">
            Category
          </Label>
          <Input
            id="cms-article-category"
            placeholder="Engineering"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            disabled={saving}
            className="h-9 text-xs"
            data-testid="cms-category-input"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
        <div className="sm:col-span-2 space-y-1.5">
          <Label htmlFor="cms-article-tags" className="text-xs">
            Tags (comma-separated)
          </Label>
          <Input
            id="cms-article-tags"
            placeholder="ai, product, launch"
            value={tagsStr}
            onChange={(e) => setTagsStr(e.target.value)}
            disabled={saving}
            className="h-9 text-xs"
            data-testid="cms-tags-input"
          />
        </div>

        <Button
          type="button"
          variant={featured ? "default" : "outline"}
          size="sm"
          onClick={() => setFeatured((prev) => !prev)}
          disabled={saving}
          className="h-9 gap-1.5 text-xs"
          data-testid="cms-featured-toggle"
        >
          <Star className={`h-3.5 w-3.5 ${featured ? "fill-current" : ""}`} />
          {featured ? "Featured Article" : "Mark as Featured"}
        </Button>
      </div>

      {/* Markdown Body with Write / Preview Tabs */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor="cms-article-body" className="text-xs font-semibold">
            Article Body (Markdown)
          </Label>
          <div className="flex items-center gap-1 rounded-md border border-border/70 bg-muted/40 p-0.5">
            <Button
              type="button"
              size="sm"
              variant={editorTab === "write" ? "default" : "ghost"}
              className="h-6 px-2.5 text-[11px] gap-1"
              onClick={() => setEditorTab("write")}
              data-testid="cms-tab-write"
            >
              <Pencil className="h-3 w-3" />
              Write
            </Button>
            <Button
              type="button"
              size="sm"
              variant={editorTab === "preview" ? "default" : "ghost"}
              className="h-6 px-2.5 text-[11px] gap-1"
              onClick={() => setEditorTab("preview")}
              data-testid="cms-tab-preview"
            >
              <Eye className="h-3 w-3" />
              Preview
            </Button>
          </div>
        </div>

        {loadingDetail ? (
          <div className="flex h-48 items-center justify-center rounded-lg border border-border/70 bg-muted/20 text-xs text-muted-foreground">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            Loading article Markdown...
          </div>
        ) : editorTab === "write" ? (
          <Textarea
            id="cms-article-body"
            rows={12}
            placeholder={"# Article Heading\n\nWrite your website article in Markdown..."}
            value={bodyMarkdown}
            onChange={(e) => setBodyMarkdown(e.target.value)}
            disabled={saving}
            className="font-mono text-xs leading-relaxed min-h-[240px]"
            data-testid="cms-body-textarea"
          />
        ) : (
          <div
            className="min-h-[240px] max-h-[380px] overflow-y-auto rounded-lg border border-border/70 bg-card p-4"
            data-testid="cms-markdown-preview"
          >
            <MarkdownPreview markdown={bodyMarkdown} />
          </div>
        )}
      </div>

      {/* SEO & Publishing Metadata */}
      <div className="rounded-lg border border-border/70 bg-muted/20 p-4 space-y-3.5">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
          <Globe className="h-3.5 w-3.5 text-sky-500" />
          Summary, Media &amp; SEO Metadata
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="cms-article-subtitle" className="text-xs">
              Subtitle
            </Label>
            <Input
              id="cms-article-subtitle"
              placeholder="Supporting headline"
              value={subtitle}
              onChange={(e) => setSubtitle(e.target.value)}
              disabled={saving}
              className="h-8 text-xs"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="cms-article-author" className="text-xs">
              Author Name
            </Label>
            <Input
              id="cms-article-author"
              placeholder="e.g. Angelo Marques"
              value={authorName}
              onChange={(e) => setAuthorName(e.target.value)}
              disabled={saving}
              className="h-8 text-xs"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="cms-article-excerpt" className="text-xs">
            Excerpt
          </Label>
          <Textarea
            id="cms-article-excerpt"
            rows={2}
            placeholder="Short summary for article cards and RSS/social previews..."
            value={excerpt}
            onChange={(e) => setExcerpt(e.target.value)}
            disabled={saving}
            className="text-xs"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="cms-cover-url" className="text-xs">
              Cover Image URL
            </Label>
            <Input
              id="cms-cover-url"
              placeholder="https://... or /images/cover.png"
              value={coverImageUrl}
              onChange={(e) => setCoverImageUrl(e.target.value)}
              disabled={saving}
              className="h-8 text-xs"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="cms-cover-alt" className="text-xs">
              Cover Image Alt
            </Label>
            <Input
              id="cms-cover-alt"
              placeholder="Describe the cover image for accessibility"
              value={coverImageAlt}
              onChange={(e) => setCoverImageAlt(e.target.value)}
              disabled={saving}
              className="h-8 text-xs"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="cms-seo-title" className="text-xs">
              SEO Title
            </Label>
            <Input
              id="cms-seo-title"
              placeholder="Custom <title> tag"
              value={seoTitle}
              onChange={(e) => setSeoTitle(e.target.value)}
              disabled={saving}
              className="h-8 text-xs"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="cms-canonical-url" className="text-xs">
              Canonical URL
            </Label>
            <Input
              id="cms-canonical-url"
              placeholder="https://potenciaapps.com.br/blog/..."
              value={canonicalUrl}
              onChange={(e) => setCanonicalUrl(e.target.value)}
              disabled={saving}
              className="h-8 text-xs"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="cms-seo-desc" className="text-xs">
            SEO Description
          </Label>
          <Textarea
            id="cms-seo-desc"
            rows={2}
            placeholder="Meta description for search engines (up to 160 chars recommended)"
            value={seoDescription}
            onChange={(e) => setSeoDescription(e.target.value)}
            disabled={saving}
            className="text-xs"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label
              htmlFor="cms-scheduled-for"
              className="text-xs flex items-center gap-1"
            >
              <CalendarClock className="h-3.5 w-3.5 text-violet-500" />
              Scheduled For
            </Label>
            <Input
              id="cms-scheduled-for"
              type="datetime-local"
              value={scheduledStr}
              onChange={(e) => setScheduledStr(e.target.value)}
              disabled={saving}
              className="h-8 text-xs"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="cms-published-at" className="text-xs">
              Published At
            </Label>
            <Input
              id="cms-published-at"
              type="datetime-local"
              value={publishedStr}
              onChange={(e) => setPublishedStr(e.target.value)}
              disabled={saving}
              className="h-8 text-xs"
            />
          </div>
        </div>
      </div>

      {/* Save Row */}
      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border/70 pt-3">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onClose}
          disabled={saving}
          className="h-9 text-xs"
        >
          Cancel
        </Button>
        <Button
          type="submit"
          size="sm"
          disabled={saving}
          className="h-9 gap-1.5 text-xs"
          data-testid="cms-save-button"
        >
          {saving ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Check className="h-3.5 w-3.5" />
          )}
          {isEditing ? "Save Changes" : "Create Article"}
        </Button>
      </div>

      {/* Content Studio Links Section */}
      <div
        className="rounded-lg border border-border/70 bg-card p-4 space-y-3.5"
        data-testid="cms-content-links-section"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-semibold flex items-center gap-1.5">
              <Link2 className="h-3.5 w-3.5 text-violet-500" />
              Content Studio Links ({links.length})
            </h3>
            <p className="text-[11px] text-muted-foreground">
              Connect promotional reels, 3D renders, or companion media from Content Studio.
            </p>
          </div>
          <Button variant="ghost" size="sm" className="h-7 gap-1 text-xs" asChild>
            <Link href={`/content?project=${encodeURIComponent(projectSlug)}`}>
              Open Content Studio
              <ExternalLink className="h-3 w-3" />
            </Link>
          </Button>
        </div>

        {!article ? (
          <div className="rounded-md border border-dashed border-border/80 px-3 py-4 text-center text-xs text-muted-foreground">
            Save this article first to link existing Content Studio items or spawn new ones.
          </div>
        ) : (
          <>
            {links.length === 0 ? (
              <div className="rounded-md border border-dashed border-border/80 px-3 py-3 text-center text-xs text-muted-foreground">
                No Content Studio deliverables linked yet.
              </div>
            ) : (
              <ul className="space-y-2 list-none p-0 m-0">
                {links.map((link) => (
                  <li
                    key={link.contentItemId}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border/70 bg-muted/20 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Link
                          href={`/content?project=${encodeURIComponent(link.projectSlug)}`}
                          className="font-medium text-foreground hover:text-primary hover:underline truncate"
                        >
                          {link.title}
                        </Link>
                        <Badge
                          variant="outline"
                          className={`text-[10px] h-4 px-1.5 ${CMS_LINK_RELATION_META[link.relationType].badgeClass}`}
                        >
                          {CMS_LINK_RELATION_META[link.relationType].label}
                        </Badge>
                        <Badge
                          variant="outline"
                          className={`text-[10px] h-4 px-1.5 ${CONTENT_STATUS_META[link.status].badgeClass}`}
                        >
                          {CONTENT_STATUS_META[link.status].label}
                        </Badge>
                      </div>
                      <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                        <span>{MEDIA_TYPE_META[link.mediaType].label}</span>
                        <span>&middot;</span>
                        <span>
                          {GENERATOR_TOOL_META[link.generatorTool].label}
                        </span>
                      </div>
                    </div>

                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-7 px-2 text-xs text-muted-foreground hover:text-destructive gap-1"
                      disabled={unlinkingId === link.contentItemId}
                      onClick={() => handleUnlink(link.contentItemId)}
                    >
                      {unlinkingId === link.contentItemId ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Unlink className="h-3.5 w-3.5" />
                      )}
                      Unlink
                    </Button>
                  </li>
                ))}
              </ul>
            )}

            {/* Link existing or Create in Content Studio */}
            <div className="grid grid-cols-1 gap-3 pt-2 border-t border-border/60">
              <div className="flex flex-wrap items-end gap-2">
                <div className="flex-1 min-w-[180px] space-y-1">
                  <Label className="text-[11px]">
                    Link existing Content Studio item
                  </Label>
                  <Select
                    value={selectedStudioId}
                    onValueChange={setSelectedStudioId}
                    disabled={linkingExisting || linkableStudioItems.length === 0}
                  >
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue
                        placeholder={
                          linkableStudioItems.length === 0
                            ? "No unlinked Content Studio items"
                            : "Select a Content Studio item..."
                        }
                      />
                    </SelectTrigger>
                    <SelectContent>
                      {linkableStudioItems.map((ci) => (
                        <SelectItem key={ci.id} value={ci.id}>
                          {ci.title} ({ci.projectSlug})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="w-[130px] space-y-1">
                  <Label className="text-[11px]">Relation</Label>
                  <Select
                    value={linkRelationType}
                    onValueChange={(v) =>
                      setLinkRelationType(v as CmsLinkRelation)
                    }
                  >
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {CMS_LINK_RELATIONS.map((rel) => (
                        <SelectItem key={rel} value={rel}>
                          {CMS_LINK_RELATION_META[rel].label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 gap-1 text-xs"
                  disabled={!selectedStudioId || linkingExisting}
                  onClick={handleLinkExisting}
                >
                  {linkingExisting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Plus className="h-3.5 w-3.5" />
                  )}
                  Link Item
                </Button>
              </div>

              <div className="flex flex-wrap items-end gap-2 rounded-md bg-muted/30 p-2.5 border border-border/60">
                <div className="w-[115px] space-y-1">
                  <Label className="text-[11px]">Media Type</Label>
                  <Select
                    value={spawnMediaType}
                    onValueChange={(v) => setSpawnMediaType(v as MediaType)}
                  >
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {MEDIA_TYPES.map((mt) => (
                        <SelectItem key={mt} value={mt}>
                          {MEDIA_TYPE_META[mt].label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="w-[130px] space-y-1">
                  <Label className="text-[11px]">Generator</Label>
                  <Select
                    value={spawnGeneratorTool}
                    onValueChange={(v) =>
                      setSpawnGeneratorTool(v as GeneratorTool)
                    }
                  >
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {GENERATOR_TOOLS.map((gt) => (
                        <SelectItem key={gt} value={gt}>
                          {GENERATOR_TOOL_META[gt].label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <Button
                  type="button"
                  size="sm"
                  className="h-8 gap-1.5 text-xs ml-auto"
                  disabled={spawningStudio}
                  onClick={handleSpawnStudioItem}
                  data-testid="cms-create-studio-item-button"
                >
                  {spawningStudio ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  Create in Content Studio
                </Button>
              </div>
            </div>
          </>
        )}
      </div>
    </form>
  );
}

export function CmsArticleSheet({
  open,
  onOpenChange,
  article,
  projects,
  defaultProjectSlug,
  contentItems,
  onCreate,
  onUpdate,
  onDelete,
  onLinksChanged,
  onStudioItemCreated,
}: CmsArticleSheetProps) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-full sm:max-w-4xl overflow-y-auto flex flex-col gap-5 p-6"
        data-testid="cms-article-sheet"
      >
        {open && (
          <CmsArticleSheetForm
            key={article?.id ?? "new"}
            article={article}
            projects={projects}
            defaultProjectSlug={defaultProjectSlug}
            contentItems={contentItems}
            onCreate={onCreate}
            onUpdate={onUpdate}
            onDelete={onDelete}
            onLinksChanged={onLinksChanged}
            onStudioItemCreated={onStudioItemCreated}
            onClose={() => onOpenChange(false)}
          />
        )}
      </SheetContent>
    </Sheet>
  );
}
