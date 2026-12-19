import "server-only";
import {
  createContentItem,
  ensureContentSchema,
  getContentItemById,
  listAvailableContentProjects,
} from "@/lib/content/repo";
import {
  isValidContentStatus,
  isValidGeneratorTool,
  isValidMediaType,
  isValidSocialPlatform,
  type ContentItem,
  type ContentStatus,
  type GeneratorTool,
  type MediaType,
  type SocialPlatform,
} from "@/lib/content/types";
import { d1Batch, d1Query } from "@/lib/db/d1-http";
import {
  estimateReadingTimeMinutes,
  isValidCmsArticleStatus,
  isValidCmsLinkRelation,
  type CmsArticle,
  type CmsArticleStatus,
  type CmsArticleSummary,
  type CmsArticleWithLinks,
  type CmsLinkedContentItem,
  type CmsLinkRelation,
  type CmsProjectOption,
  type CreateCmsArticleInput,
  type PublicCmsArticle,
  type UpdateCmsArticleInput,
} from "./types";
import { seedFashionKingdomLooks } from "./fashion-kingdom-seed";
import {
  CmsValidationError,
  normalizeCmsSlug,
  parseCmsLocale,
  parseCmsReadingTime,
  parseCmsTags,
  resolveArticleSlug,
} from "./validation";

type CmsArticleDbRow = {
  id: string;
  project_slug: string;
  slug: string;
  title: string;
  subtitle: string | null;
  excerpt: string | null;
  body_markdown: string;
  status: string;
  locale: string;
  category: string | null;
  tags_json: string;
  cover_image_url: string | null;
  cover_image_alt: string | null;
  author_name: string | null;
  seo_title: string | null;
  seo_description: string | null;
  canonical_url: string | null;
  reading_time_minutes: number;
  featured: number;
  scheduled_for: number | null;
  published_at: number | null;
  created_by: string | null;
  created_at: number;
  updated_at: number;
  linked_content_count?: number;
};

type CmsLinkedContentDbRow = {
  article_id: string;
  content_item_id: string;
  relation_type: string;
  linked_at: number;
  title: string;
  project_slug: string;
  status: string;
  media_type: string;
  generator_tool: string;
  media_url: string | null;
  thumbnail_url: string | null;
  target_platforms_json: string;
  scheduled_for: number | null;
  published_at: number | null;
  published_url: string | null;
};

export function cmsStorageConfigured(): boolean {
  return Boolean(
    process.env.CLOUDFLARE_ACCOUNT_ID?.trim() &&
      process.env.D1_DATABASE_ID?.trim() &&
      process.env.CLOUDFLARE_API_TOKEN?.trim(),
  );
}

let schemaBootstrapped = false;

export async function ensureCmsSchema(): Promise<void> {
  if (schemaBootstrapped || !cmsStorageConfigured()) return;

  await ensureContentSchema();

  await d1Batch([
    {
      sql: `CREATE TABLE IF NOT EXISTS cms_articles (
        id TEXT PRIMARY KEY NOT NULL,
        project_slug TEXT NOT NULL,
        slug TEXT NOT NULL,
        title TEXT NOT NULL,
        subtitle TEXT,
        excerpt TEXT,
        body_markdown TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'draft',
        locale TEXT NOT NULL DEFAULT 'pt-BR',
        category TEXT,
        tags_json TEXT NOT NULL DEFAULT '[]',
        cover_image_url TEXT,
        cover_image_alt TEXT,
        author_name TEXT,
        seo_title TEXT,
        seo_description TEXT,
        canonical_url TEXT,
        reading_time_minutes INTEGER NOT NULL DEFAULT 1,
        featured INTEGER NOT NULL DEFAULT 0,
        scheduled_for INTEGER,
        published_at INTEGER,
        created_by TEXT REFERENCES user(id) ON DELETE SET NULL,
        created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
        updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
        UNIQUE(project_slug, slug)
      )`,
    },
    {
      sql: `CREATE TABLE IF NOT EXISTS cms_article_content_links (
        article_id TEXT NOT NULL REFERENCES cms_articles(id) ON DELETE CASCADE,
        content_item_id TEXT NOT NULL REFERENCES content_items(id) ON DELETE CASCADE,
        relation_type TEXT NOT NULL DEFAULT 'promotion',
        created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
        PRIMARY KEY (article_id, content_item_id)
      )`,
    },
    {
      sql: `CREATE INDEX IF NOT EXISTS idx_cms_articles_project_status ON cms_articles(project_slug, status)`,
    },
    {
      sql: `CREATE INDEX IF NOT EXISTS idx_cms_articles_published_at ON cms_articles(published_at DESC)`,
    },
    {
      sql: `CREATE INDEX IF NOT EXISTS idx_cms_articles_updated_at ON cms_articles(updated_at DESC)`,
    },
    {
      sql: `CREATE INDEX IF NOT EXISTS idx_cms_article_content_links_content ON cms_article_content_links(content_item_id)`,
    },
    {
      sql: `CREATE TABLE IF NOT EXISTS cms_looks (
        id TEXT PRIMARY KEY NOT NULL,
        project_slug TEXT NOT NULL,
        slug TEXT NOT NULL,
        look_number INTEGER NOT NULL,
        character TEXT NOT NULL,
        title TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'draft',
        locale TEXT NOT NULL DEFAULT 'en-US',
        cover_image_url TEXT,
        scheduled_for INTEGER,
        published_at INTEGER,
        created_by TEXT REFERENCES user(id) ON DELETE SET NULL,
        created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
        updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
        UNIQUE(project_slug, slug),
        UNIQUE(project_slug, look_number)
      )`,
    },
    {
      sql: `CREATE TABLE IF NOT EXISTS cms_look_pieces (
        id TEXT PRIMARY KEY NOT NULL,
        look_id TEXT NOT NULL REFERENCES cms_looks(id) ON DELETE CASCADE,
        slug TEXT NOT NULL,
        name TEXT NOT NULL,
        photo_url TEXT NOT NULL,
        affiliate_url TEXT NOT NULL,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
        updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
        UNIQUE(look_id, slug)
      )`,
    },
    {
      sql: `CREATE INDEX IF NOT EXISTS idx_cms_looks_project_status ON cms_looks(project_slug, status)`,
    },
    {
      sql: `CREATE INDEX IF NOT EXISTS idx_cms_look_pieces_look ON cms_look_pieces(look_id, sort_order)`,
    },
  ]);

  await seedFashionKingdomLooks();
  schemaBootstrapped = true;
}

export async function listAvailableCmsProjects(): Promise<CmsProjectOption[]> {
  return listAvailableContentProjects();
}

function cleanOptionalText(val: unknown): string | null {
  if (typeof val !== "string") return null;
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function toNullableNumber(val: unknown): number | null {
  if (val == null) return null;
  const num = Number(val);
  return Number.isFinite(num) ? num : null;
}

function normalizeNullableEpochMs(
  val: unknown,
  fieldName: string,
): number | null {
  if (val == null) return null;
  if (typeof val !== "number" || !Number.isFinite(val)) {
    throw new CmsValidationError(
      `${fieldName} must be a finite epoch timestamp in ms`,
    );
  }
  return Math.trunc(val);
}

function parseTagsJson(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    for (const entry of parsed) {
      if (typeof entry === "string") {
        const trimmed = entry.trim();
        if (trimmed) seen.add(trimmed);
      }
    }
    return Array.from(seen);
  } catch {
    return [];
  }
}

function parseTargetPlatformsJson(
  raw: string | null | undefined,
): SocialPlatform[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<SocialPlatform>();
    for (const entry of parsed) {
      if (isValidSocialPlatform(entry)) seen.add(entry);
    }
    return Array.from(seen);
  } catch {
    return [];
  }
}

export function mapArticleRow(row: CmsArticleDbRow): CmsArticle {
  const status: CmsArticleStatus = isValidCmsArticleStatus(row.status)
    ? row.status
    : "draft";

  return {
    id: row.id,
    projectSlug: row.project_slug,
    slug: row.slug,
    title: row.title,
    subtitle: row.subtitle ?? null,
    excerpt: row.excerpt ?? null,
    bodyMarkdown: row.body_markdown ?? "",
    status,
    locale: row.locale || "pt-BR",
    category: row.category ?? null,
    tags: parseTagsJson(row.tags_json),
    coverImageUrl: row.cover_image_url ?? null,
    coverImageAlt: row.cover_image_alt ?? null,
    authorName: row.author_name ?? null,
    seoTitle: row.seo_title ?? null,
    seoDescription: row.seo_description ?? null,
    canonicalUrl: row.canonical_url ?? null,
    readingTimeMinutes: Math.max(1, Number(row.reading_time_minutes || 1)),
    featured: Boolean(row.featured),
    scheduledFor: toNullableNumber(row.scheduled_for),
    publishedAt: toNullableNumber(row.published_at),
    createdBy: row.created_by ?? null,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
}

function mapArticleSummaryRow(row: CmsArticleDbRow): CmsArticleSummary {
  const full = mapArticleRow(row);
  const { bodyMarkdown: _ignored, ...rest } = full;
  void _ignored;
  return {
    ...rest,
    linkedContentCount: Number(row.linked_content_count ?? 0),
  };
}

function mapLinkedContentRow(row: CmsLinkedContentDbRow): CmsLinkedContentItem {
  const relationType: CmsLinkRelation = isValidCmsLinkRelation(
    row.relation_type,
  )
    ? row.relation_type
    : "promotion";
  const status: ContentStatus = isValidContentStatus(row.status)
    ? row.status
    : "in_review";
  const mediaType: MediaType = isValidMediaType(row.media_type)
    ? row.media_type
    : "video";
  const generatorTool: GeneratorTool = isValidGeneratorTool(row.generator_tool)
    ? row.generator_tool
    : "other";

  return {
    articleId: row.article_id,
    contentItemId: row.content_item_id,
    relationType,
    linkedAt: Number(row.linked_at),
    title: row.title,
    projectSlug: row.project_slug,
    status,
    mediaType,
    generatorTool,
    mediaUrl: row.media_url ?? null,
    thumbnailUrl: row.thumbnail_url ?? null,
    targetPlatforms: parseTargetPlatformsJson(row.target_platforms_json),
    scheduledFor: toNullableNumber(row.scheduled_for),
    publishedAt: toNullableNumber(row.published_at),
    publishedUrl: row.published_url ?? null,
  };
}

export function toPublicCmsArticle(article: CmsArticle): PublicCmsArticle {
  const publishedMs =
    article.publishedAt ?? article.updatedAt ?? article.createdAt;
  return {
    id: article.id,
    projectSlug: article.projectSlug,
    slug: article.slug,
    title: article.title,
    subtitle: article.subtitle,
    excerpt: article.excerpt,
    bodyMarkdown: article.bodyMarkdown,
    locale: article.locale,
    category: article.category,
    tags: article.tags,
    coverImageUrl: article.coverImageUrl,
    coverImageAlt: article.coverImageAlt,
    authorName: article.authorName,
    seoTitle: article.seoTitle,
    seoDescription: article.seoDescription,
    canonicalUrl: article.canonicalUrl,
    readingTimeMinutes: article.readingTimeMinutes,
    featured: article.featured,
    publishedAt: new Date(publishedMs).toISOString(),
    updatedAt: new Date(article.updatedAt).toISOString(),
  };
}

export interface ListCmsArticlesFilters {
  projectSlug?: string;
  status?: CmsArticleStatus;
  locale?: string;
  category?: string;
  tag?: string;
  featured?: boolean;
  search?: string;
  limit?: number;
  offset?: number;
}

function buildArticleWhereClause(filters?: ListCmsArticlesFilters): {
  whereSql: string;
  params: unknown[];
} {
  const whereClauses: string[] = [];
  const params: unknown[] = [];

  if (filters?.projectSlug && filters.projectSlug !== "all") {
    whereClauses.push("ca.project_slug = ?");
    params.push(filters.projectSlug.trim());
  }

  if (filters?.status && isValidCmsArticleStatus(filters.status)) {
    whereClauses.push("ca.status = ?");
    params.push(filters.status);
  }

  if (filters?.locale && filters.locale.trim()) {
    whereClauses.push("LOWER(ca.locale) = LOWER(?)");
    params.push(filters.locale.trim());
  }

  if (filters?.category && filters.category.trim()) {
    whereClauses.push("LOWER(COALESCE(ca.category, '')) = LOWER(?)");
    params.push(filters.category.trim());
  }

  if (filters?.tag && filters.tag.trim()) {
    whereClauses.push(
      `json_valid(ca.tags_json) AND EXISTS (SELECT 1 FROM json_each(ca.tags_json) je WHERE LOWER(je.value) = LOWER(?))`,
    );
    params.push(filters.tag.trim());
  }

  if (filters?.featured === true) {
    whereClauses.push("ca.featured = 1");
  } else if (filters?.featured === false) {
    whereClauses.push("ca.featured = 0");
  }

  if (filters?.search && filters.search.trim()) {
    const q = `%${filters.search.trim().toLowerCase()}%`;
    whereClauses.push(
      `(LOWER(ca.title) LIKE ? OR LOWER(COALESCE(ca.subtitle, '')) LIKE ? OR LOWER(COALESCE(ca.excerpt, '')) LIKE ? OR LOWER(ca.slug) LIKE ? OR LOWER(COALESCE(ca.category, '')) LIKE ? OR LOWER(ca.tags_json) LIKE ? OR LOWER(COALESCE(ca.author_name, '')) LIKE ? OR LOWER(ca.project_slug) LIKE ?)`,
    );
    params.push(q, q, q, q, q, q, q, q);
  }

  return {
    whereSql:
      whereClauses.length > 0 ? `WHERE ${whereClauses.join(" AND ")}` : "",
    params,
  };
}

export async function listArticles(
  filters?: ListCmsArticlesFilters,
): Promise<CmsArticleSummary[]> {
  await ensureCmsSchema();

  const { whereSql, params } = buildArticleWhereClause(filters);
  const limit =
    typeof filters?.limit === "number" && Number.isFinite(filters.limit)
      ? Math.max(1, Math.min(200, Math.trunc(filters.limit)))
      : 100;
  const offset =
    typeof filters?.offset === "number" && Number.isFinite(filters.offset)
      ? Math.max(0, Math.trunc(filters.offset))
      : 0;

  const { results } = await d1Query<CmsArticleDbRow>(
    `SELECT
       ca.id, ca.project_slug, ca.slug, ca.title, ca.subtitle, ca.excerpt,
       ca.status, ca.locale, ca.category, ca.tags_json,
       ca.cover_image_url, ca.cover_image_alt, ca.author_name,
       ca.seo_title, ca.seo_description, ca.canonical_url,
       ca.reading_time_minutes, ca.featured, ca.scheduled_for, ca.published_at,
       ca.created_by, ca.created_at, ca.updated_at,
       '' AS body_markdown,
       (SELECT COUNT(*) FROM cms_article_content_links l WHERE l.article_id = ca.id) AS linked_content_count
     FROM cms_articles ca
     ${whereSql}
     ORDER BY ca.updated_at DESC, ca.created_at DESC
     LIMIT ? OFFSET ?`,
    [...params, limit, offset],
  );

  return results.map(mapArticleSummaryRow);
}

export async function listPublicArticles(
  filters?: Omit<ListCmsArticlesFilters, "status">,
): Promise<PublicCmsArticle[]> {
  await ensureCmsSchema();

  const { whereSql, params } = buildArticleWhereClause({
    ...filters,
    status: "published",
  });
  const limit =
    typeof filters?.limit === "number" && Number.isFinite(filters.limit)
      ? Math.max(1, Math.min(100, Math.trunc(filters.limit)))
      : 50;
  const offset =
    typeof filters?.offset === "number" && Number.isFinite(filters.offset)
      ? Math.max(0, Math.trunc(filters.offset))
      : 0;

  const { results } = await d1Query<CmsArticleDbRow>(
    `SELECT ca.*
     FROM cms_articles ca
     ${whereSql}
     ORDER BY ca.featured DESC, COALESCE(ca.published_at, ca.updated_at, ca.created_at) DESC, ca.created_at DESC
     LIMIT ? OFFSET ?`,
    [...params, limit, offset],
  );

  return results.map((row) => toPublicCmsArticle(mapArticleRow(row)));
}

export async function getArticleById(id: string): Promise<CmsArticle | null> {
  await ensureCmsSchema();

  const { results } = await d1Query<CmsArticleDbRow>(
    `SELECT * FROM cms_articles WHERE id = ? LIMIT 1`,
    [id],
  );
  return results[0] ? mapArticleRow(results[0]) : null;
}

export async function getArticleBySlug(
  projectSlug: string,
  slug: string,
): Promise<CmsArticle | null> {
  await ensureCmsSchema();

  const normalizedSlug = normalizeCmsSlug(slug, "slug");
  const cleanProject = projectSlug.trim();
  if (!cleanProject) {
    throw new CmsValidationError("projectSlug is required");
  }

  const { results } = await d1Query<CmsArticleDbRow>(
    `SELECT * FROM cms_articles WHERE project_slug = ? AND slug = ? LIMIT 1`,
    [cleanProject, normalizedSlug],
  );
  return results[0] ? mapArticleRow(results[0]) : null;
}

export async function getArticleWithLinks(
  id: string,
): Promise<CmsArticleWithLinks | null> {
  await ensureCmsSchema();

  const [article, links] = await Promise.all([
    getArticleById(id),
    listArticleLinks(id),
  ]);
  if (!article) return null;
  return { ...article, links };
}

export async function getPublicArticleBySlug(
  slug: string,
  projectSlug?: string,
): Promise<PublicCmsArticle | null> {
  await ensureCmsSchema();

  const normalizedSlug = normalizeCmsSlug(slug, "slug");
  const cleanProject = projectSlug?.trim();

  if (cleanProject) {
    const { results } = await d1Query<CmsArticleDbRow>(
      `SELECT * FROM cms_articles
       WHERE project_slug = ? AND slug = ? AND status = 'published'
       LIMIT 1`,
      [cleanProject, normalizedSlug],
    );
    return results[0] ? toPublicCmsArticle(mapArticleRow(results[0])) : null;
  }

  const { results } = await d1Query<CmsArticleDbRow>(
    `SELECT * FROM cms_articles
     WHERE slug = ? AND status = 'published'
     LIMIT 2`,
    [normalizedSlug],
  );
  if (results.length === 0) return null;
  if (results.length > 1) {
    throw new CmsValidationError(
      `Multiple published articles match slug '${normalizedSlug}'; specify projectSlug`,
      409,
    );
  }
  return toPublicCmsArticle(mapArticleRow(results[0]));
}

function isUniqueConstraintError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /unique|constraint/i.test(msg);
}

export async function createArticle(
  input: CreateCmsArticleInput,
  createdBy?: string | null,
): Promise<CmsArticle> {
  await ensureCmsSchema();

  const projectSlug = input.projectSlug?.trim();
  if (!projectSlug) {
    throw new CmsValidationError("projectSlug is required");
  }
  const title = input.title?.trim();
  if (!title) {
    throw new CmsValidationError("title is required");
  }

  const slug = resolveArticleSlug(title, input.slug);
  const status: CmsArticleStatus =
    input.status !== undefined ? input.status : "draft";
  if (!isValidCmsArticleStatus(status)) {
    throw new CmsValidationError(`Invalid status '${String(input.status)}'`);
  }

  const locale =
    input.locale !== undefined
      ? (parseCmsLocale(input.locale, "locale") ?? "pt-BR")
      : "pt-BR";
  const bodyMarkdown = input.bodyMarkdown ?? "";
  const tags = input.tags !== undefined ? (parseCmsTags(input.tags) ?? []) : [];
  const readingTimeMinutes =
    input.readingTimeMinutes !== undefined
      ? parseCmsReadingTime(input.readingTimeMinutes)!
      : estimateReadingTimeMinutes(bodyMarkdown);
  const featured = input.featured === true ? 1 : 0;
  const scheduledFor = normalizeNullableEpochMs(
    input.scheduledFor,
    "scheduledFor",
  );
  const now = Date.now();
  const explicitPublishedAt = normalizeNullableEpochMs(
    input.publishedAt,
    "publishedAt",
  );
  const publishedAt =
    status === "published" && explicitPublishedAt == null
      ? now
      : explicitPublishedAt;

  const existing = await getArticleBySlug(projectSlug, slug);
  if (existing) {
    throw new CmsValidationError(
      `An article with slug '${slug}' already exists in project '${projectSlug}'`,
      409,
    );
  }

  const id = `cms_${crypto.randomUUID()}`;

  try {
    await d1Query(
      `INSERT INTO cms_articles (
        id, project_slug, slug, title, subtitle, excerpt, body_markdown,
        status, locale, category, tags_json, cover_image_url, cover_image_alt,
        author_name, seo_title, seo_description, canonical_url,
        reading_time_minutes, featured, scheduled_for, published_at,
        created_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        projectSlug,
        slug,
        title,
        cleanOptionalText(input.subtitle),
        cleanOptionalText(input.excerpt),
        bodyMarkdown,
        status,
        locale,
        cleanOptionalText(input.category),
        JSON.stringify(tags),
        cleanOptionalText(input.coverImageUrl),
        cleanOptionalText(input.coverImageAlt),
        cleanOptionalText(input.authorName),
        cleanOptionalText(input.seoTitle),
        cleanOptionalText(input.seoDescription),
        cleanOptionalText(input.canonicalUrl),
        readingTimeMinutes,
        featured,
        scheduledFor,
        publishedAt,
        createdBy ?? null,
        now,
        now,
      ],
    );
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      throw new CmsValidationError(
        `An article with slug '${slug}' already exists in project '${projectSlug}'`,
        409,
      );
    }
    throw err;
  }

  const created = await getArticleById(id);
  if (!created) {
    throw new Error("Failed to load newly created article");
  }
  return created;
}

export async function updateArticle(
  id: string,
  input: UpdateCmsArticleInput,
): Promise<CmsArticle> {
  await ensureCmsSchema();

  const existing = await getArticleById(id);
  if (!existing) {
    throw new CmsValidationError("Article not found", 404);
  }

  const nextProjectSlug =
    input.projectSlug !== undefined
      ? input.projectSlug.trim()
      : existing.projectSlug;
  if (!nextProjectSlug) {
    throw new CmsValidationError("projectSlug cannot be empty");
  }

  const nextTitle =
    input.title !== undefined ? input.title.trim() : existing.title;
  if (!nextTitle) {
    throw new CmsValidationError("title cannot be empty");
  }

  const nextSlug =
    input.slug !== undefined
      ? normalizeCmsSlug(input.slug, "slug")
      : existing.slug;

  if (nextProjectSlug !== existing.projectSlug || nextSlug !== existing.slug) {
    const conflict = await getArticleBySlug(nextProjectSlug, nextSlug);
    if (conflict && conflict.id !== id) {
      throw new CmsValidationError(
        `An article with slug '${nextSlug}' already exists in project '${nextProjectSlug}'`,
        409,
      );
    }
  }

  let nextStatus = existing.status;
  if (input.status !== undefined) {
    if (!isValidCmsArticleStatus(input.status)) {
      throw new CmsValidationError(`Invalid status '${String(input.status)}'`);
    }
    nextStatus = input.status;
  }

  const nextLocale =
    input.locale !== undefined
      ? (parseCmsLocale(input.locale, "locale") ?? existing.locale)
      : existing.locale;

  const nextBodyMarkdown =
    input.bodyMarkdown !== undefined
      ? input.bodyMarkdown
      : existing.bodyMarkdown;

  const nextReadingTimeMinutes =
    input.readingTimeMinutes !== undefined
      ? parseCmsReadingTime(input.readingTimeMinutes)!
      : input.bodyMarkdown !== undefined
        ? estimateReadingTimeMinutes(nextBodyMarkdown)
        : existing.readingTimeMinutes;

  const nextTags =
    input.tags !== undefined
      ? (parseCmsTags(input.tags) ?? [])
      : existing.tags;

  const nextFeatured =
    input.featured !== undefined ? input.featured : existing.featured;

  const nextScheduledFor =
    input.scheduledFor !== undefined
      ? normalizeNullableEpochMs(input.scheduledFor, "scheduledFor")
      : existing.scheduledFor;

  const now = Date.now();
  let nextPublishedAt = existing.publishedAt;
  if (input.publishedAt !== undefined) {
    nextPublishedAt = normalizeNullableEpochMs(
      input.publishedAt,
      "publishedAt",
    );
  } else if (nextStatus === "published" && existing.publishedAt == null) {
    nextPublishedAt = now;
  }

  try {
    await d1Query(
      `UPDATE cms_articles
       SET project_slug = ?,
           slug = ?,
           title = ?,
           subtitle = ?,
           excerpt = ?,
           body_markdown = ?,
           status = ?,
           locale = ?,
           category = ?,
           tags_json = ?,
           cover_image_url = ?,
           cover_image_alt = ?,
           author_name = ?,
           seo_title = ?,
           seo_description = ?,
           canonical_url = ?,
           reading_time_minutes = ?,
           featured = ?,
           scheduled_for = ?,
           published_at = ?,
           updated_at = ?
       WHERE id = ?`,
      [
        nextProjectSlug,
        nextSlug,
        nextTitle,
        input.subtitle !== undefined
          ? cleanOptionalText(input.subtitle)
          : existing.subtitle,
        input.excerpt !== undefined
          ? cleanOptionalText(input.excerpt)
          : existing.excerpt,
        nextBodyMarkdown,
        nextStatus,
        nextLocale,
        input.category !== undefined
          ? cleanOptionalText(input.category)
          : existing.category,
        JSON.stringify(nextTags),
        input.coverImageUrl !== undefined
          ? cleanOptionalText(input.coverImageUrl)
          : existing.coverImageUrl,
        input.coverImageAlt !== undefined
          ? cleanOptionalText(input.coverImageAlt)
          : existing.coverImageAlt,
        input.authorName !== undefined
          ? cleanOptionalText(input.authorName)
          : existing.authorName,
        input.seoTitle !== undefined
          ? cleanOptionalText(input.seoTitle)
          : existing.seoTitle,
        input.seoDescription !== undefined
          ? cleanOptionalText(input.seoDescription)
          : existing.seoDescription,
        input.canonicalUrl !== undefined
          ? cleanOptionalText(input.canonicalUrl)
          : existing.canonicalUrl,
        nextReadingTimeMinutes,
        nextFeatured ? 1 : 0,
        nextScheduledFor,
        nextPublishedAt,
        now,
        id,
      ],
    );
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      throw new CmsValidationError(
        `An article with slug '${nextSlug}' already exists in project '${nextProjectSlug}'`,
        409,
      );
    }
    throw err;
  }

  const updated = await getArticleById(id);
  if (!updated) {
    throw new Error("Failed to load updated article");
  }
  return updated;
}

export async function deleteArticle(id: string): Promise<boolean> {
  await ensureCmsSchema();

  const existing = await getArticleById(id);
  if (!existing) return false;

  await d1Batch([
    {
      sql: `DELETE FROM cms_article_content_links WHERE article_id = ?`,
      params: [id],
    },
    {
      sql: `DELETE FROM cms_articles WHERE id = ?`,
      params: [id],
    },
  ]);

  return true;
}

export async function listArticleLinks(
  articleId: string,
): Promise<CmsLinkedContentItem[]> {
  await ensureCmsSchema();

  const { results } = await d1Query<CmsLinkedContentDbRow>(
    `SELECT
       l.article_id,
       l.content_item_id,
       l.relation_type,
       l.created_at AS linked_at,
       ci.title,
       ci.project_slug,
       ci.status,
       ci.media_type,
       ci.generator_tool,
       ci.media_url,
       ci.thumbnail_url,
       ci.target_platforms_json,
       ci.scheduled_for,
       ci.published_at,
       ci.published_url
     FROM cms_article_content_links l
     INNER JOIN content_items ci ON ci.id = l.content_item_id
     WHERE l.article_id = ?
     ORDER BY l.created_at ASC, l.content_item_id ASC`,
    [articleId],
  );

  return results.map(mapLinkedContentRow);
}

export async function linkContentItemToArticle(input: {
  articleId: string;
  contentItemId: string;
  relationType?: CmsLinkRelation;
}): Promise<CmsLinkedContentItem> {
  await ensureCmsSchema();

  const relationType: CmsLinkRelation =
    input.relationType !== undefined ? input.relationType : "promotion";
  if (!isValidCmsLinkRelation(relationType)) {
    throw new CmsValidationError(
      `Invalid relationType '${String(input.relationType)}'`,
    );
  }

  const [article, contentItem] = await Promise.all([
    getArticleById(input.articleId),
    getContentItemById(input.contentItemId),
  ]);
  if (!article) {
    throw new CmsValidationError("Article not found", 404);
  }
  if (!contentItem) {
    throw new CmsValidationError("Content item not found", 404);
  }

  const now = Date.now();
  await d1Query(
    `INSERT INTO cms_article_content_links (
       article_id, content_item_id, relation_type, created_at
     ) VALUES (?, ?, ?, ?)
     ON CONFLICT(article_id, content_item_id) DO UPDATE SET relation_type = excluded.relation_type`,
    [input.articleId, input.contentItemId, relationType, now],
  );

  const { results } = await d1Query<CmsLinkedContentDbRow>(
    `SELECT
       l.article_id,
       l.content_item_id,
       l.relation_type,
       l.created_at AS linked_at,
       ci.title,
       ci.project_slug,
       ci.status,
       ci.media_type,
       ci.generator_tool,
       ci.media_url,
       ci.thumbnail_url,
       ci.target_platforms_json,
       ci.scheduled_for,
       ci.published_at,
       ci.published_url
     FROM cms_article_content_links l
     INNER JOIN content_items ci ON ci.id = l.content_item_id
     WHERE l.article_id = ? AND l.content_item_id = ?
     LIMIT 1`,
    [input.articleId, input.contentItemId],
  );

  if (!results[0]) {
    throw new Error("Failed to load linked content item");
  }
  return mapLinkedContentRow(results[0]);
}

export async function unlinkContentItemFromArticle(
  articleId: string,
  contentItemId: string,
): Promise<boolean> {
  await ensureCmsSchema();

  const { results } = await d1Query<{ article_id: string }>(
    `SELECT article_id FROM cms_article_content_links
     WHERE article_id = ? AND content_item_id = ?
     LIMIT 1`,
    [articleId, contentItemId],
  );
  if (!results[0]) return false;

  await d1Query(
    `DELETE FROM cms_article_content_links
     WHERE article_id = ? AND content_item_id = ?`,
    [articleId, contentItemId],
  );
  return true;
}

export async function createStudioItemFromArticle(
  articleId: string,
  opts?: {
    title?: string;
    mediaType?: MediaType;
    generatorTool?: GeneratorTool;
    targetPlatforms?: SocialPlatform[];
    relationType?: CmsLinkRelation;
    caption?: string | null;
    sourcePrompt?: string | null;
  },
  createdBy?: string | null,
): Promise<{ item: ContentItem; link: CmsLinkedContentItem }> {
  await ensureCmsSchema();

  const article = await getArticleById(articleId);
  if (!article) {
    throw new CmsValidationError("Article not found", 404);
  }

  const relationType: CmsLinkRelation = opts?.relationType ?? "promotion";
  if (!isValidCmsLinkRelation(relationType)) {
    throw new CmsValidationError(
      `Invalid relationType '${String(opts?.relationType)}'`,
    );
  }

  const defaultPromptParts = [
    `Create a ${opts?.mediaType ?? "video"} (${relationType}) for article "${article.title}" (project: ${article.projectSlug}, slug: ${article.slug}, locale: ${article.locale}).`,
  ];
  if (article.excerpt) {
    defaultPromptParts.push(`Summary: ${article.excerpt}`);
  }
  if (article.canonicalUrl) {
    defaultPromptParts.push(`Article URL: ${article.canonicalUrl}`);
  }

  const item = await createContentItem(
    {
      projectSlug: article.projectSlug,
      title: opts?.title?.trim() || article.title,
      description: article.excerpt || article.subtitle,
      mediaType: opts?.mediaType ?? "video",
      status: "idea",
      generatorTool: opts?.generatorTool ?? "other",
      thumbnailUrl: article.coverImageUrl,
      targetPlatforms: opts?.targetPlatforms ?? [],
      caption:
        opts?.caption !== undefined
          ? opts.caption
          : (article.excerpt ?? article.subtitle ?? article.title),
      tags: article.tags,
      sourcePrompt:
        opts?.sourcePrompt !== undefined
          ? opts.sourcePrompt
          : defaultPromptParts.join("\n"),
    },
    createdBy,
  );

  const link = await linkContentItemToArticle({
    articleId: article.id,
    contentItemId: item.id,
    relationType,
  });

  return { item, link };
}
