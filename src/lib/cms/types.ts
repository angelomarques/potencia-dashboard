import type {
  ContentStatus,
  GeneratorTool,
  MediaType,
  SocialPlatform,
} from "@/lib/content/types";

export const CMS_ARTICLE_STATUSES = [
  "draft",
  "in_review",
  "scheduled",
  "published",
  "archived",
] as const;

export type CmsArticleStatus = (typeof CMS_ARTICLE_STATUSES)[number];

export type CmsBadgeTone =
  | "neutral"
  | "warning"
  | "accent"
  | "success"
  | "muted";

export const CMS_STATUS_META: Record<
  CmsArticleStatus,
  {
    label: string;
    description: string;
    order: number;
    badgeTone: CmsBadgeTone;
    badgeClass: string;
    dotColor: string;
  }
> = {
  draft: {
    label: "Draft",
    description: "Work in progress not yet ready for review or publishing",
    order: 0,
    badgeTone: "neutral",
    badgeClass:
      "border-slate-500/30 bg-slate-500/10 text-slate-700 dark:text-slate-300",
    dotColor: "#94a3b8",
  },
  in_review: {
    label: "In Review",
    description: "Ready for editorial, SEO, and link checks",
    order: 1,
    badgeTone: "warning",
    badgeClass:
      "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
    dotColor: "#f59e0b",
  },
  scheduled: {
    label: "Scheduled",
    description: "Queued for a target publication timestamp",
    order: 2,
    badgeTone: "accent",
    badgeClass:
      "border-violet-500/30 bg-violet-500/10 text-violet-700 dark:text-violet-300",
    dotColor: "#8b5cf6",
  },
  published: {
    label: "Published",
    description: "Live in the public website articles feed",
    order: 3,
    badgeTone: "success",
    badgeClass:
      "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
    dotColor: "#10b981",
  },
  archived: {
    label: "Archived",
    description: "Retired from active public website feeds",
    order: 4,
    badgeTone: "muted",
    badgeClass:
      "border-zinc-500/30 bg-zinc-500/10 text-zinc-700 dark:text-zinc-300",
    dotColor: "#71717a",
  },
};

export const CMS_LINK_RELATIONS = [
  "promotion",
  "companion",
  "source",
  "embed",
] as const;

export type CmsLinkRelation = (typeof CMS_LINK_RELATIONS)[number];

export const CMS_LINK_RELATION_META: Record<
  CmsLinkRelation,
  {
    label: string;
    description: string;
    badgeClass: string;
  }
> = {
  promotion: {
    label: "Promotion",
    description: "Social video, reel, or image promoting this article",
    badgeClass:
      "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300",
  },
  companion: {
    label: "Companion",
    description: "Companion asset shipped alongside this article",
    badgeClass:
      "border-violet-500/30 bg-violet-500/10 text-violet-700 dark:text-violet-300",
  },
  source: {
    label: "Source",
    description: "Original media item or script that inspired the article",
    badgeClass:
      "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  },
  embed: {
    label: "Embed",
    description: "Media asset embedded directly inside the article body",
    badgeClass:
      "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  },
};

function isOneOf<const T extends readonly string[]>(
  allowed: T,
  val: unknown,
): val is T[number] {
  return typeof val === "string" && allowed.includes(val);
}

export function isValidCmsArticleStatus(val: unknown): val is CmsArticleStatus {
  return isOneOf(CMS_ARTICLE_STATUSES, val);
}

export function isValidCmsLinkRelation(val: unknown): val is CmsLinkRelation {
  return isOneOf(CMS_LINK_RELATIONS, val);
}

export const CMS_SLUG_MAX_LENGTH = 120;
export const CMS_WORDS_PER_MINUTE = 200;

export function slugifyCmsTitle(raw: string): string {
  return raw
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, CMS_SLUG_MAX_LENGTH)
    .replace(/-+$/g, "");
}

export function estimateReadingTimeMinutes(markdown: string): number {
  if (!markdown || !markdown.trim()) return 1;
  const plain = markdown
    .replace(/```[\s\S]*?```/g, (block) =>
      block.replace(/^```[^\n]*\n?|\n?```$/g, " "),
    )
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[`*_>#~-]+/g, " ")
    .trim();
  if (!plain) return 1;
  const words = plain.split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.ceil(words / CMS_WORDS_PER_MINUTE));
}

export interface CmsProjectOption {
  slug: string;
  name: string;
  tagline?: string;
}

export interface CmsArticle {
  id: string;
  projectSlug: string;
  slug: string;
  title: string;
  subtitle: string | null;
  excerpt: string | null;
  bodyMarkdown: string;
  status: CmsArticleStatus;
  locale: string;
  category: string | null;
  tags: string[];
  coverImageUrl: string | null;
  coverImageAlt: string | null;
  authorName: string | null;
  seoTitle: string | null;
  seoDescription: string | null;
  canonicalUrl: string | null;
  readingTimeMinutes: number;
  featured: boolean;
  scheduledFor: number | null;
  publishedAt: number | null;
  createdBy: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface CmsArticleSummary extends Omit<CmsArticle, "bodyMarkdown"> {
  linkedContentCount: number;
}

export interface CmsLinkedContentItem {
  articleId: string;
  contentItemId: string;
  relationType: CmsLinkRelation;
  linkedAt: number;
  title: string;
  projectSlug: string;
  status: ContentStatus;
  mediaType: MediaType;
  generatorTool: GeneratorTool;
  mediaUrl: string | null;
  thumbnailUrl: string | null;
  targetPlatforms: SocialPlatform[];
  scheduledFor: number | null;
  publishedAt: number | null;
  publishedUrl: string | null;
}

export interface CmsArticleWithLinks extends CmsArticle {
  links: CmsLinkedContentItem[];
}

export interface PublicCmsArticle {
  id: string;
  projectSlug: string;
  slug: string;
  title: string;
  subtitle: string | null;
  excerpt: string | null;
  bodyMarkdown: string;
  locale: string;
  category: string | null;
  tags: string[];
  coverImageUrl: string | null;
  coverImageAlt: string | null;
  authorName: string | null;
  seoTitle: string | null;
  seoDescription: string | null;
  canonicalUrl: string | null;
  readingTimeMinutes: number;
  featured: boolean;
  publishedAt: string;
  updatedAt: string;
}

export interface CreateCmsArticleInput {
  projectSlug: string;
  slug?: string;
  title: string;
  subtitle?: string | null;
  excerpt?: string | null;
  bodyMarkdown?: string;
  status?: CmsArticleStatus;
  locale?: string;
  category?: string | null;
  tags?: string[];
  coverImageUrl?: string | null;
  coverImageAlt?: string | null;
  authorName?: string | null;
  seoTitle?: string | null;
  seoDescription?: string | null;
  canonicalUrl?: string | null;
  readingTimeMinutes?: number;
  featured?: boolean;
  scheduledFor?: number | null;
  publishedAt?: number | null;
}

export interface UpdateCmsArticleInput {
  projectSlug?: string;
  slug?: string;
  title?: string;
  subtitle?: string | null;
  excerpt?: string | null;
  bodyMarkdown?: string;
  status?: CmsArticleStatus;
  locale?: string;
  category?: string | null;
  tags?: string[];
  coverImageUrl?: string | null;
  coverImageAlt?: string | null;
  authorName?: string | null;
  seoTitle?: string | null;
  seoDescription?: string | null;
  canonicalUrl?: string | null;
  readingTimeMinutes?: number;
  featured?: boolean;
  scheduledFor?: number | null;
  publishedAt?: number | null;
}

export type CmsLookStatus = CmsArticleStatus;

export interface CmsLookPiece {
  id: string;
  lookId: string;
  slug: string;
  name: string;
  photoUrl: string;
  affiliateUrl: string;
  sortOrder: number;
}

export interface CmsLook {
  id: string;
  projectSlug: string;
  slug: string;
  lookNumber: number;
  character: string;
  title: string;
  status: CmsLookStatus;
  locale: string;
  coverImageUrl: string | null;
  scheduledFor: number | null;
  publishedAt: number | null;
  createdBy: string | null;
  createdAt: number;
  updatedAt: number;
  pieces: CmsLookPiece[];
}

export type PublicCmsLookPiece = Pick<
  CmsLookPiece,
  "slug" | "name" | "photoUrl" | "affiliateUrl" | "sortOrder"
>;

export interface PublicCmsLook {
  projectSlug: string;
  slug: string;
  lookNumber: number;
  character: string;
  title: string;
  coverImageUrl: string | null;
  publishedAt: string;
  updatedAt: string;
  pieces: PublicCmsLookPiece[];
}

export interface CreateCmsLookPieceInput {
  slug?: string;
  name: string;
  photoUrl: string;
  affiliateUrl: string;
  sortOrder?: number;
}

export interface CreateCmsLookInput {
  projectSlug: string;
  slug?: string;
  lookNumber: number;
  character: string;
  title?: string;
  status?: CmsLookStatus;
  locale?: string;
  coverImageUrl?: string | null;
  scheduledFor?: number | null;
  publishedAt?: number | null;
  pieces?: CreateCmsLookPieceInput[];
}

export interface UpdateCmsLookInput {
  projectSlug?: string;
  slug?: string;
  lookNumber?: number;
  character?: string;
  title?: string;
  status?: CmsLookStatus;
  locale?: string;
  coverImageUrl?: string | null;
  scheduledFor?: number | null;
  publishedAt?: number | null;
  pieces?: CreateCmsLookPieceInput[];
}
