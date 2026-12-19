import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  GENERATOR_TOOLS,
  MEDIA_TYPES,
  SOCIAL_PLATFORMS,
  type ContentItem,
} from "@/lib/content/types";
import type { KanbanMcpActor } from "@/lib/kanban/mcp/tokens";
import {
  createLook,
  deleteLook,
  getLookById,
  getLookBySlug,
  listLooks,
  updateLook,
} from "@/lib/cms/looks-repo";
import {
  cmsStorageConfigured,
  createArticle,
  createStudioItemFromArticle,
  deleteArticle,
  getArticleById,
  getArticleBySlug,
  linkContentItemToArticle,
  listArticleLinks,
  listArticles,
  listAvailableCmsProjects,
  unlinkContentItemFromArticle,
  updateArticle,
} from "@/lib/cms/repo";
import {
  CMS_ARTICLE_STATUSES,
  CMS_LINK_RELATIONS,
  type CmsArticle,
  type CmsArticleSummary,
  type CmsLinkedContentItem,
  slugifyCmsTitle,
  type CmsLook,
} from "@/lib/cms/types";
import {
  CmsValidationError,
  normalizeCmsSlug,
  parseCmsBodyMarkdown,
  parseCmsBoundedInt,
  parseCmsLocale,
  parseCmsLookPieces,
  parseCmsOptionalString,
  parseCmsReadingTime,
  parseCmsTags,
  parseCmsTimestampMs,
  parseRequiredHttpsUrl,
  resolveArticleSlug,
  validateCmsUrl,
} from "@/lib/cms/validation";

type ToolResult = {
  content: { type: "text"; text: string }[];
  isError?: boolean;
  structuredContent?: Record<string, unknown>;
};

const ok = (data: Record<string, unknown>): ToolResult => ({
  content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
  structuredContent: data,
});

const fail = (message: string): ToolResult => ({
  content: [{ type: "text", text: message }],
  isError: true,
});

function formatError(err: unknown): ToolResult {
  if (err instanceof CmsValidationError) {
    return fail(err.message);
  }
  return fail(err instanceof Error ? err.message : String(err));
}

function formatArticle(article: CmsArticle | CmsArticleSummary) {
  return {
    id: article.id,
    projectSlug: article.projectSlug,
    slug: article.slug,
    title: article.title,
    subtitle: article.subtitle,
    excerpt: article.excerpt,
    ...("bodyMarkdown" in article
      ? { bodyMarkdown: article.bodyMarkdown }
      : {}),
    status: article.status,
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
    scheduledFor:
      article.scheduledFor != null
        ? new Date(article.scheduledFor).toISOString()
        : null,
    scheduledForMs: article.scheduledFor,
    publishedAt:
      article.publishedAt != null
        ? new Date(article.publishedAt).toISOString()
        : null,
    publishedAtMs: article.publishedAt,
    createdBy: article.createdBy,
    createdAt: new Date(article.createdAt).toISOString(),
    createdAtMs: article.createdAt,
    updatedAt: new Date(article.updatedAt).toISOString(),
    updatedAtMs: article.updatedAt,
    ...("linkedContentCount" in article
      ? { linkedContentCount: article.linkedContentCount }
      : {}),
  };
}

function formatLinkedContentItem(link: CmsLinkedContentItem) {
  return {
    articleId: link.articleId,
    contentItemId: link.contentItemId,
    relationType: link.relationType,
    linkedAt: new Date(link.linkedAt).toISOString(),
    linkedAtMs: link.linkedAt,
    title: link.title,
    projectSlug: link.projectSlug,
    status: link.status,
    mediaType: link.mediaType,
    generatorTool: link.generatorTool,
    mediaUrl: link.mediaUrl,
    thumbnailUrl: link.thumbnailUrl,
    targetPlatforms: link.targetPlatforms,
    scheduledFor:
      link.scheduledFor != null
        ? new Date(link.scheduledFor).toISOString()
        : null,
    scheduledForMs: link.scheduledFor,
    publishedAt:
      link.publishedAt != null
        ? new Date(link.publishedAt).toISOString()
        : null,
    publishedAtMs: link.publishedAt,
    publishedUrl: link.publishedUrl,
  };
}

function formatStudioItem(item: ContentItem) {
  return {
    id: item.id,
    projectSlug: item.projectSlug,
    title: item.title,
    description: item.description,
    mediaType: item.mediaType,
    status: item.status,
    generatorTool: item.generatorTool,
    mediaUrl: item.mediaUrl,
    thumbnailUrl: item.thumbnailUrl,
    targetPlatforms: item.targetPlatforms,
    caption: item.caption,
    tags: item.tags,
    sourcePrompt: item.sourcePrompt,
    createdBy: item.createdBy,
    createdAt: new Date(item.createdAt).toISOString(),
    createdAtMs: item.createdAt,
    updatedAt: new Date(item.updatedAt).toISOString(),
    updatedAtMs: item.updatedAt,
  };
}

async function resolveArticleTarget(args: {
  id?: string;
  projectSlug?: string;
  slug?: string;
}): Promise<CmsArticle> {
  if (args.id?.trim()) {
    const found = await getArticleById(args.id.trim());
    if (!found) {
      throw new CmsValidationError(`Article '${args.id.trim()}' not found`, 404);
    }
    return found;
  }
  if (args.projectSlug?.trim() && args.slug?.trim()) {
    const normalizedSlug = normalizeCmsSlug(args.slug, "slug");
    const found = await getArticleBySlug(
      args.projectSlug.trim(),
      normalizedSlug,
    );
    if (!found) {
      throw new CmsValidationError(
        `Article '${args.projectSlug.trim()}/${normalizedSlug}' not found`,
        404,
      );
    }
    return found;
  }
  throw new CmsValidationError(
    "Provide either id, or both projectSlug and slug",
  );
}

const PUBLISHABLE_STATUSES = [
  "published",
  "scheduled",
  "draft",
  "archived",
] as const;

export function createCmsMcpServer(actor: KanbanMcpActor): McpServer {
  const server = new McpServer(
    { name: "potencia-cms", version: "1.0.0" },
    {
      instructions:
        "Potencia Website CMS MCP. Create, edit, and publish Markdown website articles across Potencia projects, expose published entries via /api/cms/public, and link or spawn promotional assets in Content Studio (/content). " +
        "Fashion Kingdom looks are a typed catalog (looks + nested pieces) at /api/cms/public/looks. " +
        "Call list_cms_projects and list_articles to inspect existing articles, get_article (by id or projectSlug+slug) for full Markdown and linked Content Studio items, upsert_article to create or update articles, publish_article to publish/schedule/draft/archive with automatic timestamps, and link_content_item / create_studio_item_from_article to connect articles to Content Studio. " +
        "Call list_looks, get_look, upsert_look, publish_look, and delete_look for Fashion Kingdom (and later) look catalogs.",
    },
  );

  server.registerTool(
    "list_cms_projects",
    {
      description:
        "List available dashboard projects (slug, name, tagline) for organizing website articles.",
      inputSchema: {},
    },
    async () => {
      try {
        const projects = await listAvailableCmsProjects();
        return ok({
          projects: projects.map((p) => ({
            slug: p.slug,
            name: p.name,
            tagline: p.tagline ?? "",
          })),
        });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  server.registerTool(
    "list_articles",
    {
      description:
        "List CMS articles with optional filtering by projectSlug, status, locale, category, tag, featured flag, search text, limit, and offset.",
      inputSchema: {
        projectSlug: z
          .string()
          .min(1)
          .max(64)
          .optional()
          .describe("Filter by project slug (e.g. 'lawa')."),
        status: z
          .enum(CMS_ARTICLE_STATUSES)
          .optional()
          .describe("Filter by workflow status."),
        locale: z
          .string()
          .min(2)
          .max(16)
          .optional()
          .describe("Filter by locale (e.g. 'pt-BR', 'en-US')."),
        category: z.string().min(1).max(120).optional(),
        tag: z.string().min(1).max(60).optional(),
        featured: z.boolean().optional(),
        search: z.string().max(200).optional(),
        limit: z.number().int().min(1).max(200).optional(),
        offset: z.number().int().min(0).optional(),
      },
    },
    async (args) => {
      if (!cmsStorageConfigured()) {
        return fail("Database storage is not configured");
      }
      try {
        const articles = await listArticles({
          projectSlug: args.projectSlug,
          status: args.status,
          locale: args.locale,
          category: args.category,
          tag: args.tag,
          featured: args.featured,
          search: args.search,
          limit: args.limit,
          offset: args.offset,
        });
        return ok({
          totalMatched: articles.length,
          articles: articles.map(formatArticle),
        });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  server.registerTool(
    "get_article",
    {
      description:
        "Retrieve full Markdown, SEO metadata, and linked Content Studio items for an article by id OR by projectSlug + slug.",
      inputSchema: {
        id: z
          .string()
          .min(1)
          .max(128)
          .optional()
          .describe("Article ID (e.g. 'cms_...')."),
        projectSlug: z
          .string()
          .min(1)
          .max(64)
          .optional()
          .describe("Project slug (required when looking up by slug)."),
        slug: z
          .string()
          .min(1)
          .max(120)
          .optional()
          .describe("Article slug (used together with projectSlug)."),
      },
    },
    async (args) => {
      if (!cmsStorageConfigured()) {
        return fail("Database storage is not configured");
      }
      try {
        const article = await resolveArticleTarget(args);
        const links = await listArticleLinks(article.id);
        return ok({
          article: formatArticle(article),
          links: links.map(formatLinkedContentItem),
          linkedContentCount: links.length,
        });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  server.registerTool(
    "upsert_article",
    {
      description:
        "Create a new website article (when id is omitted and (projectSlug, slug) is unmatched) or update an existing article by id or (projectSlug, slug).",
      inputSchema: {
        id: z
          .string()
          .min(1)
          .max(128)
          .optional()
          .describe("Existing article ID to update; omit to upsert by (projectSlug, slug) or create."),
        projectSlug: z
          .string()
          .min(1)
          .max(64)
          .optional()
          .describe("Project slug (required when creating or matching by slug)."),
        slug: z
          .string()
          .max(120)
          .optional()
          .describe("URL slug (auto-derived from title when creating if omitted)."),
        title: z
          .string()
          .min(1)
          .max(300)
          .optional()
          .describe("Article title (required when creating a new article)."),
        subtitle: z.string().max(300).nullable().optional(),
        excerpt: z.string().max(1000).nullable().optional(),
        bodyMarkdown: z.string().max(250_000).nullable().optional(),
        status: z.enum(CMS_ARTICLE_STATUSES).optional(),
        locale: z.string().min(2).max(16).optional(),
        category: z.string().max(120).nullable().optional(),
        tags: z.array(z.string().max(60)).optional(),
        coverImageUrl: z.string().max(2048).nullable().optional(),
        coverImageAlt: z.string().max(300).nullable().optional(),
        authorName: z.string().max(120).nullable().optional(),
        seoTitle: z.string().max(200).nullable().optional(),
        seoDescription: z.string().max(500).nullable().optional(),
        canonicalUrl: z.string().max(2048).nullable().optional(),
        readingTimeMinutes: z.number().int().min(1).max(1000).optional(),
        featured: z.boolean().optional(),
        scheduledFor: z
          .union([z.string(), z.number()])
          .nullable()
          .optional()
          .describe("Target schedule timestamp (ISO 8601 string, epoch ms, or null)."),
        publishedAt: z
          .union([z.string(), z.number()])
          .nullable()
          .optional()
          .describe("Publish timestamp (ISO 8601 string, epoch ms, or null)."),
      },
    },
    async (args) => {
      if (!cmsStorageConfigured()) {
        return fail("Database storage is not configured");
      }
      try {
        const coverImageUrl =
          args.coverImageUrl !== undefined
            ? validateCmsUrl(args.coverImageUrl, "coverImageUrl")
            : undefined;
        const canonicalUrl =
          args.canonicalUrl !== undefined
            ? validateCmsUrl(args.canonicalUrl, "canonicalUrl")
            : undefined;
        const locale =
          args.locale !== undefined
            ? parseCmsLocale(args.locale, "locale")
            : undefined;
        const tags =
          args.tags !== undefined ? parseCmsTags(args.tags) : undefined;
        const bodyMarkdown =
          args.bodyMarkdown !== undefined
            ? parseCmsBodyMarkdown(args.bodyMarkdown)
            : undefined;
        const readingTimeMinutes =
          args.readingTimeMinutes !== undefined
            ? parseCmsReadingTime(args.readingTimeMinutes)
            : undefined;
        const scheduledFor =
          args.scheduledFor !== undefined
            ? parseCmsTimestampMs(args.scheduledFor, "scheduledFor")
            : undefined;
        const publishedAt =
          args.publishedAt !== undefined
            ? parseCmsTimestampMs(args.publishedAt, "publishedAt")
            : undefined;

        const buildPatchFields = () => ({
          subtitle:
            args.subtitle !== undefined
              ? parseCmsOptionalString(args.subtitle, "subtitle", 300)
              : undefined,
          excerpt:
            args.excerpt !== undefined
              ? parseCmsOptionalString(args.excerpt, "excerpt", 1000)
              : undefined,
          bodyMarkdown,
          status: args.status,
          locale,
          category:
            args.category !== undefined
              ? parseCmsOptionalString(args.category, "category", 120)
              : undefined,
          tags,
          coverImageUrl,
          coverImageAlt:
            args.coverImageAlt !== undefined
              ? parseCmsOptionalString(args.coverImageAlt, "coverImageAlt", 300)
              : undefined,
          authorName:
            args.authorName !== undefined
              ? parseCmsOptionalString(args.authorName, "authorName", 120)
              : undefined,
          seoTitle:
            args.seoTitle !== undefined
              ? parseCmsOptionalString(args.seoTitle, "seoTitle", 200)
              : undefined,
          seoDescription:
            args.seoDescription !== undefined
              ? parseCmsOptionalString(
                  args.seoDescription,
                  "seoDescription",
                  500,
                )
              : undefined,
          canonicalUrl,
          readingTimeMinutes,
          featured: args.featured,
          scheduledFor,
          publishedAt,
        });

        if (args.id?.trim()) {
          const existing = await getArticleById(args.id.trim());
          if (!existing) {
            return fail(`Article '${args.id.trim()}' not found`);
          }
          const updated = await updateArticle(existing.id, {
            projectSlug: args.projectSlug?.trim() || undefined,
            slug:
              args.slug !== undefined && args.slug.trim() !== ""
                ? normalizeCmsSlug(args.slug, "slug")
                : undefined,
            title: args.title?.trim() || undefined,
            ...buildPatchFields(),
          });
          return ok({
            created: false,
            article: formatArticle(updated),
          });
        }

        const projectSlug = args.projectSlug?.trim();
        if (!projectSlug) {
          return fail(
            "projectSlug is required when creating or matching an article by slug",
          );
        }

        let targetSlug: string | null = null;
        if (args.slug !== undefined && args.slug.trim() !== "") {
          targetSlug = normalizeCmsSlug(args.slug, "slug");
        } else if (args.title?.trim()) {
          targetSlug = resolveArticleSlug(args.title.trim());
        }

        if (!targetSlug) {
          return fail("title or slug is required when id is omitted");
        }

        const matchedBySlug = await getArticleBySlug(projectSlug, targetSlug);
        if (matchedBySlug) {
          const updated = await updateArticle(matchedBySlug.id, {
            title: args.title?.trim() || undefined,
            ...buildPatchFields(),
          });
          return ok({
            created: false,
            article: formatArticle(updated),
          });
        }

        const title = args.title?.trim();
        if (!title) {
          return fail(
            `Article '${projectSlug}/${targetSlug}' not found; title is required to create a new article`,
          );
        }

        const created = await createArticle(
          {
            projectSlug,
            slug: targetSlug,
            title,
            ...buildPatchFields(),
            authorName:
              args.authorName !== undefined
                ? parseCmsOptionalString(args.authorName, "authorName", 120)
                : actor.userName || actor.tokenName || undefined,
          },
          actor.userId,
        );

        return ok({
          created: true,
          article: formatArticle(created),
        });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  server.registerTool(
    "publish_article",
    {
      description:
        "Transition an article to published, scheduled, draft, or archived with automatic publishedAt and scheduledFor handling.",
      inputSchema: {
        id: z.string().min(1).max(128).optional(),
        projectSlug: z.string().min(1).max(64).optional(),
        slug: z.string().min(1).max(120).optional(),
        status: z
          .enum(PUBLISHABLE_STATUSES)
          .default("published")
          .optional()
          .describe("Target status (defaults to 'published')."),
        publishedAt: z
          .union([z.string(), z.number()])
          .nullable()
          .optional()
          .describe("Optional explicit publish timestamp (ISO 8601 or epoch ms)."),
        scheduledFor: z
          .union([z.string(), z.number()])
          .nullable()
          .optional()
          .describe("Required when status is 'scheduled' (ISO 8601 or epoch ms)."),
      },
    },
    async (args) => {
      if (!cmsStorageConfigured()) {
        return fail("Database storage is not configured");
      }
      try {
        const existing = await resolveArticleTarget(args);
        const nextStatus = args.status ?? "published";

        const parsedPublishedAt =
          args.publishedAt !== undefined
            ? parseCmsTimestampMs(args.publishedAt, "publishedAt")
            : undefined;
        const parsedScheduledFor =
          args.scheduledFor !== undefined
            ? parseCmsTimestampMs(args.scheduledFor, "scheduledFor")
            : undefined;

        let nextPublishedAt = existing.publishedAt;
        let nextScheduledFor = existing.scheduledFor;

        if (nextStatus === "published") {
          nextPublishedAt =
            parsedPublishedAt !== undefined
              ? (parsedPublishedAt ?? Date.now())
              : (existing.publishedAt ?? Date.now());
          if (parsedScheduledFor !== undefined) {
            nextScheduledFor = parsedScheduledFor;
          }
        } else if (nextStatus === "scheduled") {
          nextScheduledFor =
            parsedScheduledFor !== undefined
              ? parsedScheduledFor
              : existing.scheduledFor;
          if (nextScheduledFor == null) {
            return fail(
              "scheduledFor is required when transitioning an article to 'scheduled'",
            );
          }
          if (parsedPublishedAt !== undefined) {
            nextPublishedAt = parsedPublishedAt;
          }
        } else if (nextStatus === "draft") {
          nextPublishedAt =
            parsedPublishedAt !== undefined ? parsedPublishedAt : null;
          nextScheduledFor =
            parsedScheduledFor !== undefined ? parsedScheduledFor : null;
        } else {
          if (parsedPublishedAt !== undefined) {
            nextPublishedAt = parsedPublishedAt;
          }
          if (parsedScheduledFor !== undefined) {
            nextScheduledFor = parsedScheduledFor;
          }
        }

        const updated = await updateArticle(existing.id, {
          status: nextStatus,
          publishedAt: nextPublishedAt,
          scheduledFor: nextScheduledFor,
        });

        return ok({
          article: formatArticle(updated),
        });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  server.registerTool(
    "delete_article",
    {
      description:
        "Delete a CMS article (by id or projectSlug + slug) and cascade-delete its Content Studio links.",
      inputSchema: {
        id: z.string().min(1).max(128).optional(),
        projectSlug: z.string().min(1).max(64).optional(),
        slug: z.string().min(1).max(120).optional(),
      },
    },
    async (args) => {
      if (!cmsStorageConfigured()) {
        return fail("Database storage is not configured");
      }
      try {
        const target = await resolveArticleTarget(args);
        const deleted = await deleteArticle(target.id);
        return ok({
          deleted,
          id: target.id,
          projectSlug: target.projectSlug,
          slug: target.slug,
        });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  server.registerTool(
    "link_content_item",
    {
      description:
        "Link an existing Content Studio item to a CMS article (idempotently updates relationType if already linked).",
      inputSchema: {
        articleId: z.string().min(1).max(128),
        contentItemId: z.string().min(1).max(128),
        relationType: z
          .enum(CMS_LINK_RELATIONS)
          .default("promotion")
          .optional()
          .describe("Link relationship ('promotion', 'companion', 'source', or 'embed')."),
      },
    },
    async (args) => {
      if (!cmsStorageConfigured()) {
        return fail("Database storage is not configured");
      }
      try {
        const link = await linkContentItemToArticle({
          articleId: args.articleId,
          contentItemId: args.contentItemId,
          relationType: args.relationType ?? "promotion",
        });
        return ok({ link: formatLinkedContentItem(link) });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  server.registerTool(
    "unlink_content_item",
    {
      description:
        "Remove the link between a CMS article and a Content Studio item (keeps both records intact).",
      inputSchema: {
        articleId: z.string().min(1).max(128),
        contentItemId: z.string().min(1).max(128),
      },
    },
    async ({ articleId, contentItemId }) => {
      if (!cmsStorageConfigured()) {
        return fail("Database storage is not configured");
      }
      try {
        const deleted = await unlinkContentItemFromArticle(
          articleId,
          contentItemId,
        );
        if (!deleted) {
          return fail(
            `Link between article '${articleId}' and content item '${contentItemId}' not found`,
          );
        }
        return ok({
          deleted: true,
          articleId,
          contentItemId,
        });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  server.registerTool(
    "create_studio_item_from_article",
    {
      description:
        "Spawn a new Content Studio deliverable pre-filled from a CMS article (title, excerpt, cover thumbnail, tags, prompt) and link them automatically.",
      inputSchema: {
        articleId: z.string().min(1).max(128),
        title: z.string().min(1).max(300).optional(),
        mediaType: z.enum(MEDIA_TYPES).optional(),
        generatorTool: z.enum(GENERATOR_TOOLS).optional(),
        targetPlatforms: z.array(z.enum(SOCIAL_PLATFORMS)).optional(),
        relationType: z.enum(CMS_LINK_RELATIONS).optional(),
        caption: z.string().max(10000).nullable().optional(),
        sourcePrompt: z.string().max(10000).nullable().optional(),
      },
    },
    async (args) => {
      if (!cmsStorageConfigured()) {
        return fail("Database storage is not configured");
      }
      try {
        const result = await createStudioItemFromArticle(
          args.articleId,
          {
            title: args.title,
            mediaType: args.mediaType,
            generatorTool: args.generatorTool,
            targetPlatforms: args.targetPlatforms,
            relationType: args.relationType,
            caption: args.caption,
            sourcePrompt: args.sourcePrompt,
          },
          actor.userId,
        );
        return ok({
          item: formatStudioItem(result.item),
          link: formatLinkedContentItem(result.link),
        });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  server.registerTool(
    "list_looks",
    {
      description:
        "List CMS looks with nested pieces, filtered by projectSlug, status, search text, limit, and offset.",
      inputSchema: {
        projectSlug: z
          .string()
          .min(1)
          .max(64)
          .optional()
          .describe("Filter by project slug (e.g. 'fashion-kingdom')."),
        status: z.enum(CMS_ARTICLE_STATUSES).optional(),
        search: z.string().max(200).optional(),
        limit: z.number().int().min(1).max(200).optional(),
        offset: z.number().int().min(0).optional(),
      },
    },
    async (args) => {
      if (!cmsStorageConfigured()) {
        return fail("Database storage is not configured");
      }
      try {
        const looks = await listLooks({
          projectSlug: args.projectSlug,
          status: args.status,
          search: args.search,
          limit: args.limit,
          offset: args.offset,
        });
        return ok({
          totalMatched: looks.length,
          looks: looks.map(formatLook),
        });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  server.registerTool(
    "get_look",
    {
      description:
        "Retrieve a look and its nested pieces by id OR by projectSlug + slug.",
      inputSchema: {
        id: z.string().min(1).max(128).optional(),
        projectSlug: z.string().min(1).max(64).optional(),
        slug: z.string().min(1).max(120).optional(),
      },
    },
    async (args) => {
      if (!cmsStorageConfigured()) {
        return fail("Database storage is not configured");
      }
      try {
        const look = await resolveLookTarget(args);
        return ok({ look: formatLook(look) });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  server.registerTool(
    "upsert_look",
    {
      description:
        "Create a look (when id is omitted and (projectSlug, slug) is unmatched) or update an existing look by id or (projectSlug, slug). Omit pieces to leave children. Pass pieces to replace by slug.",
      inputSchema: {
        id: z.string().min(1).max(128).optional(),
        projectSlug: z.string().min(1).max(64).optional(),
        slug: z.string().max(120).optional(),
        lookNumber: z.number().int().min(1).max(9999).optional(),
        character: z.string().min(1).max(120).optional(),
        title: z.string().min(1).max(300).optional(),
        status: z.enum(CMS_ARTICLE_STATUSES).optional(),
        locale: z.string().min(2).max(16).optional(),
        coverImageUrl: z.string().max(2048).nullable().optional(),
        scheduledFor: z.union([z.string(), z.number()]).nullable().optional(),
        publishedAt: z.union([z.string(), z.number()]).nullable().optional(),
        pieces: z
          .array(
            z.object({
              slug: z.string().max(120).optional(),
              name: z.string().min(1).max(200),
              photoUrl: z.string().min(1).max(2048),
              affiliateUrl: z.string().min(1).max(2048),
              sortOrder: z.number().int().min(0).max(999).optional(),
            }),
          )
          .optional(),
      },
    },
    async (args) => {
      if (!cmsStorageConfigured()) {
        return fail("Database storage is not configured");
      }
      try {
        const coverImageUrl =
          args.coverImageUrl !== undefined
            ? args.coverImageUrl === null || args.coverImageUrl === ""
              ? null
              : parseRequiredHttpsUrl(args.coverImageUrl, "coverImageUrl")
            : undefined;
        const locale =
          args.locale !== undefined
            ? parseCmsLocale(args.locale, "locale")
            : undefined;
        const scheduledFor =
          args.scheduledFor !== undefined
            ? parseCmsTimestampMs(args.scheduledFor, "scheduledFor")
            : undefined;
        const publishedAt =
          args.publishedAt !== undefined
            ? parseCmsTimestampMs(args.publishedAt, "publishedAt")
            : undefined;
        const pieces =
          args.pieces !== undefined
            ? parseCmsLookPieces(args.pieces)
            : undefined;
        const lookNumber =
          args.lookNumber !== undefined
            ? parseCmsBoundedInt(args.lookNumber, "lookNumber", {
                min: 1,
                max: 9999,
              })
            : undefined;

        const patchFields = {
          character: args.character?.trim() || undefined,
          title: args.title?.trim() || undefined,
          status: args.status,
          locale,
          coverImageUrl,
          scheduledFor,
          publishedAt,
          lookNumber,
          pieces,
        };

        if (args.id?.trim()) {
          const existing = await getLookById(args.id.trim());
          if (!existing) {
            return fail(`Look '${args.id.trim()}' not found`);
          }
          const updated = await updateLook(existing.id, {
            projectSlug: args.projectSlug?.trim() || undefined,
            slug:
              args.slug !== undefined && args.slug.trim() !== ""
                ? normalizeCmsSlug(args.slug, "slug")
                : undefined,
            ...patchFields,
          });
          return ok({ created: false, look: formatLook(updated) });
        }

        const projectSlug = args.projectSlug?.trim();
        if (!projectSlug) {
          return fail(
            "projectSlug is required when creating or matching a look by slug",
          );
        }

        let targetSlug: string | null = null;
        if (args.slug !== undefined && args.slug.trim() !== "") {
          targetSlug = normalizeCmsSlug(args.slug, "slug");
        } else if (args.character?.trim()) {
          const derived = slugifyCmsTitle(args.character.trim());
          if (!derived) {
            return fail(
              "Could not derive a valid slug from character; provide an explicit slug",
            );
          }
          targetSlug = derived;
        }

        if (!targetSlug) {
          return fail("character or slug is required when id is omitted");
        }

        const matchedBySlug = await getLookBySlug(projectSlug, targetSlug);
        if (matchedBySlug) {
          const updated = await updateLook(matchedBySlug.id, patchFields);
          return ok({ created: false, look: formatLook(updated) });
        }

        const character = args.character?.trim();
        if (!character) {
          return fail(
            `Look '${projectSlug}/${targetSlug}' not found; character is required to create a new look`,
          );
        }
        if (lookNumber == null) {
          return fail("lookNumber is required when creating a look");
        }

        const created = await createLook(
          {
            projectSlug,
            slug: targetSlug,
            lookNumber,
            character,
            title: args.title?.trim() || character,
            ...patchFields,
          },
          actor.userId,
        );

        return ok({ created: true, look: formatLook(created) });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  server.registerTool(
    "publish_look",
    {
      description:
        "Transition a look to published, scheduled, draft, or archived with automatic publishedAt and scheduledFor handling.",
      inputSchema: {
        id: z.string().min(1).max(128).optional(),
        projectSlug: z.string().min(1).max(64).optional(),
        slug: z.string().min(1).max(120).optional(),
        status: z
          .enum(PUBLISHABLE_STATUSES)
          .default("published")
          .optional()
          .describe("Target status (defaults to 'published')."),
        publishedAt: z
          .union([z.string(), z.number()])
          .nullable()
          .optional(),
        scheduledFor: z
          .union([z.string(), z.number()])
          .nullable()
          .optional(),
      },
    },
    async (args) => {
      if (!cmsStorageConfigured()) {
        return fail("Database storage is not configured");
      }
      try {
        const existing = await resolveLookTarget(args);
        const nextStatus = args.status ?? "published";

        const parsedPublishedAt =
          args.publishedAt !== undefined
            ? parseCmsTimestampMs(args.publishedAt, "publishedAt")
            : undefined;
        const parsedScheduledFor =
          args.scheduledFor !== undefined
            ? parseCmsTimestampMs(args.scheduledFor, "scheduledFor")
            : undefined;

        const { nextPublishedAt, nextScheduledFor, error } =
          resolveLookPublishTimestamps(
            nextStatus,
            existing.publishedAt,
            existing.scheduledFor,
            parsedPublishedAt,
            parsedScheduledFor,
          );
        if (error) {
          return fail(error);
        }

        const updated = await updateLook(existing.id, {
          status: nextStatus,
          publishedAt: nextPublishedAt,
          scheduledFor: nextScheduledFor,
        });

        return ok({ look: formatLook(updated) });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  server.registerTool(
    "delete_look",
    {
      description:
        "Delete a CMS look (by id or projectSlug + slug) and cascade-delete its pieces.",
      inputSchema: {
        id: z.string().min(1).max(128).optional(),
        projectSlug: z.string().min(1).max(64).optional(),
        slug: z.string().min(1).max(120).optional(),
      },
    },
    async (args) => {
      if (!cmsStorageConfigured()) {
        return fail("Database storage is not configured");
      }
      try {
        const target = await resolveLookTarget(args);
        const deleted = await deleteLook(target.id);
        return ok({
          deleted,
          id: target.id,
          projectSlug: target.projectSlug,
          slug: target.slug,
        });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  return server;
}

function formatLook(look: CmsLook) {
  return {
    id: look.id,
    projectSlug: look.projectSlug,
    slug: look.slug,
    lookNumber: look.lookNumber,
    character: look.character,
    title: look.title,
    status: look.status,
    locale: look.locale,
    coverImageUrl: look.coverImageUrl,
    scheduledFor:
      look.scheduledFor != null
        ? new Date(look.scheduledFor).toISOString()
        : null,
    scheduledForMs: look.scheduledFor,
    publishedAt:
      look.publishedAt != null
        ? new Date(look.publishedAt).toISOString()
        : null,
    publishedAtMs: look.publishedAt,
    createdBy: look.createdBy,
    createdAt: new Date(look.createdAt).toISOString(),
    createdAtMs: look.createdAt,
    updatedAt: new Date(look.updatedAt).toISOString(),
    updatedAtMs: look.updatedAt,
    pieces: look.pieces.map((piece) => ({
      id: piece.id,
      slug: piece.slug,
      name: piece.name,
      photoUrl: piece.photoUrl,
      affiliateUrl: piece.affiliateUrl,
      sortOrder: piece.sortOrder,
    })),
  };
}

async function resolveLookTarget(args: {
  id?: string;
  projectSlug?: string;
  slug?: string;
}): Promise<CmsLook> {
  if (args.id?.trim()) {
    const found = await getLookById(args.id.trim());
    if (!found) {
      throw new CmsValidationError(`Look '${args.id.trim()}' not found`, 404);
    }
    return found;
  }
  if (args.projectSlug?.trim() && args.slug?.trim()) {
    const normalizedSlug = normalizeCmsSlug(args.slug, "slug");
    const found = await getLookBySlug(args.projectSlug.trim(), normalizedSlug);
    if (!found) {
      throw new CmsValidationError(
        `Look '${args.projectSlug.trim()}/${normalizedSlug}' not found`,
        404,
      );
    }
    return found;
  }
  throw new CmsValidationError(
    "Provide either id, or both projectSlug and slug",
  );
}

function resolveLookPublishTimestamps(
  nextStatus: (typeof PUBLISHABLE_STATUSES)[number],
  existingPublishedAt: number | null,
  existingScheduledFor: number | null,
  parsedPublishedAt: number | null | undefined,
  parsedScheduledFor: number | null | undefined,
): {
  nextPublishedAt: number | null;
  nextScheduledFor: number | null;
  error?: string;
} {
  let nextPublishedAt = existingPublishedAt;
  let nextScheduledFor = existingScheduledFor;

  switch (nextStatus) {
    case "published":
      nextPublishedAt =
        parsedPublishedAt !== undefined
          ? (parsedPublishedAt ?? Date.now())
          : (existingPublishedAt ?? Date.now());
      if (parsedScheduledFor !== undefined) {
        nextScheduledFor = parsedScheduledFor;
      }
      break;
    case "scheduled":
      nextScheduledFor =
        parsedScheduledFor !== undefined
          ? parsedScheduledFor
          : existingScheduledFor;
      if (nextScheduledFor == null) {
        return {
          nextPublishedAt,
          nextScheduledFor,
          error:
            "scheduledFor is required when transitioning a look to 'scheduled'",
        };
      }
      if (parsedPublishedAt !== undefined) {
        nextPublishedAt = parsedPublishedAt;
      }
      break;
    case "draft":
      nextPublishedAt =
        parsedPublishedAt !== undefined ? parsedPublishedAt : null;
      nextScheduledFor =
        parsedScheduledFor !== undefined ? parsedScheduledFor : null;
      break;
    case "archived":
      if (parsedPublishedAt !== undefined) {
        nextPublishedAt = parsedPublishedAt;
      }
      if (parsedScheduledFor !== undefined) {
        nextScheduledFor = parsedScheduledFor;
      }
      break;
    default: {
      const _exhaustive: never = nextStatus;
      return {
        nextPublishedAt,
        nextScheduledFor,
        error: `Unhandled status '${String(_exhaustive)}'`,
      };
    }
  }

  return { nextPublishedAt, nextScheduledFor };
}
