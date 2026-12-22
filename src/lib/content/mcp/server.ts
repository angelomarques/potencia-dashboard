import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { buildScheduleCalendar } from "@/lib/content/calendar";
import {
  addContentAttachment,
  addInsight,
  addReviewMessage,
  contentStorageConfigured,
  createContentItem,
  deleteContentAttachment,
  deleteContentFormat,
  deleteContentSkill,
  getContentAttachmentById,
  getContentFormat,
  getContentItemById,
  listAvailableContentProjects,
  listContentAttachments,
  listContentFormats,
  listContentItems,
  listContentSkills,
  listContentSkillsBySlugs,
  listInsights,
  listPendingFixes,
  listReviewMessages,
  resolveReviewMessage,
  updateContentItem,
  upsertContentFormat,
  upsertContentSkill,
} from "@/lib/content/repo";
import {
  ATTACHMENT_KINDS,
  ATTACHMENT_ROLES,
  CONTENT_STATUSES,
  FORMAT_ORIENTATIONS,
  FORMAT_OUTPUT_CATEGORIES,
  FORMAT_SCENE_ARCHITECTURES,
  formatClipRange,
  GENERATOR_TOOLS,
  INSIGHT_SOURCES,
  MEDIA_TYPES,
  REVIEW_AUTHOR_TYPES,
  REVIEW_MESSAGE_KINDS,
  SKILL_SCOPES,
  SOCIAL_PLATFORMS,
  type ContentAttachment,
  type ContentFormat,
  type ContentInsight,
  type ContentItem,
  type ContentItemWithStats,
  type ContentReviewMessage,
  type ContentSkill,
} from "@/lib/content/types";
import {
  buildContentR2Key,
  ContentValidationError,
  MAX_CONTENT_UPLOAD_BYTES,
  parseClipSeconds,
  parseCreateAttachmentBody,
  parseOptionalString,
  parseRequiredString,
  parseTimestampMs,
  parseUploadPurpose,
  resolveAndValidateAttachmentContentType,
  resolveAndValidateMediaContentType,
  validateCalendarQuery,
  validateContentEntityLookup,
  validateContentUrl,
  validateR2KeyInput,
  validateUpsertContentFormatBody,
  validateUpsertContentSkillBody,
} from "@/lib/content/validation";
import type { KanbanMcpActor } from "@/lib/kanban/mcp/tokens";
import { presignR2GetUrl, presignR2PutUrl } from "@/lib/r2/client";
import { r2Configured } from "@/lib/r2/config";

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
  if (err instanceof ContentValidationError) {
    return fail(err.message);
  }
  return fail(err instanceof Error ? err.message : String(err));
}

function formatContentItem(item: ContentItem | ContentItemWithStats) {
  return {
    id: item.id,
    projectSlug: item.projectSlug,
    title: item.title,
    description: item.description,
    mediaType: item.mediaType,
    status: item.status,
    generatorTool: item.generatorTool,
    mediaUrl: item.mediaUrl,
    r2Key: item.r2Key,
    thumbnailUrl: item.thumbnailUrl,
    durationSeconds: item.durationSeconds,
    targetPlatforms: item.targetPlatforms,
    caption: item.caption,
    tags: item.tags,
    scheduledFor:
      item.scheduledFor != null
        ? new Date(item.scheduledFor).toISOString()
        : null,
    scheduledForMs: item.scheduledFor,
    publishedAt:
      item.publishedAt != null
        ? new Date(item.publishedAt).toISOString()
        : null,
    publishedAtMs: item.publishedAt,
    publishedUrl: item.publishedUrl,
    externalPostIds: item.externalPostIds,
    sourcePrompt: item.sourcePrompt,
    formatSlug: item.formatSlug,
    createdBy: item.createdBy,
    createdAt: new Date(item.createdAt).toISOString(),
    createdAtMs: item.createdAt,
    updatedAt: new Date(item.updatedAt).toISOString(),
    updatedAtMs: item.updatedAt,
    ...("openFixCount" in item
      ? {
          openFixCount: item.openFixCount,
          messageCount: item.messageCount,
          attachmentCount: item.attachmentCount,
          latestViews: item.latestViews,
          latestLikes: item.latestLikes,
          latestEngagementRate: item.latestEngagementRate,
        }
      : {}),
  };
}

function formatReviewMessage(msg: ContentReviewMessage) {
  return {
    id: msg.id,
    contentItemId: msg.contentItemId,
    authorType: msg.authorType,
    authorName: msg.authorName,
    kind: msg.kind,
    body: msg.body,
    clipRange: formatClipRange(msg.clipStartSec, msg.clipEndSec),
    clipStartSec: msg.clipStartSec,
    clipEndSec: msg.clipEndSec,
    clipLabel: msg.clipLabel,
    status: msg.status,
    resolvedAt:
      msg.resolvedAt != null ? new Date(msg.resolvedAt).toISOString() : null,
    resolvedAtMs: msg.resolvedAt,
    resolvedBy: msg.resolvedBy,
    createdBy: msg.createdBy,
    createdAt: new Date(msg.createdAt).toISOString(),
    createdAtMs: msg.createdAt,
  };
}

function formatInsight(insight: ContentInsight) {
  return {
    id: insight.id,
    contentItemId: insight.contentItemId,
    platform: insight.platform,
    source: insight.source,
    externalPostId: insight.externalPostId,
    recordedAt: new Date(insight.recordedAt).toISOString(),
    recordedAtMs: insight.recordedAt,
    views: insight.views,
    likes: insight.likes,
    comments: insight.comments,
    shares: insight.shares,
    saves: insight.saves,
    watchTimeSeconds: insight.watchTimeSeconds,
    avgViewDurationSeconds: insight.avgViewDurationSeconds,
    ctrPercent: insight.ctrPercent,
    followersGained: insight.followersGained,
    notes: insight.notes,
    createdBy: insight.createdBy,
    createdAt: new Date(insight.createdAt).toISOString(),
    createdAtMs: insight.createdAt,
  };
}

const ATTACHMENT_PRESIGN_TTL_SECONDS = 900;

async function serializeAttachmentForMcp(attachment: ContentAttachment) {
  let downloadUrl: string | null = null;
  let downloadUrlExpiresInSeconds: number | null = null;

  if (attachment.r2Key) {
    if (r2Configured()) {
      try {
        const signed = await presignR2GetUrl({
          key: attachment.r2Key,
          expiresInSeconds: ATTACHMENT_PRESIGN_TTL_SECONDS,
        });
        downloadUrl = signed.url;
        downloadUrlExpiresInSeconds =
          signed.expiresIn ?? ATTACHMENT_PRESIGN_TTL_SECONDS;
      } catch {
        downloadUrl = null;
        downloadUrlExpiresInSeconds = null;
      }
    }
  } else if (attachment.fileUrl && /^https?:\/\//i.test(attachment.fileUrl)) {
    downloadUrl = attachment.fileUrl;
  }

  return {
    id: attachment.id,
    contentItemId: attachment.contentItemId,
    kind: attachment.kind,
    role: attachment.role,
    title: attachment.title,
    notes: attachment.notes,
    textContent: attachment.textContent,
    fileUrl: attachment.fileUrl,
    r2Key: attachment.r2Key,
    fileName: attachment.fileName,
    contentType: attachment.contentType,
    sizeBytes: attachment.sizeBytes,
    downloadUrl,
    downloadUrlExpiresInSeconds,
    createdBy: attachment.createdBy,
    createdAt: new Date(attachment.createdAt).toISOString(),
    createdAtMs: attachment.createdAt,
  };
}

function formatContentFormat(format: ContentFormat) {
  return {
    id: format.id,
    slug: format.slug,
    name: format.name,
    orientations: format.orientations,
    defaultOrientation: format.defaultOrientation,
    lengthRange: format.lengthRange,
    engine: format.engine,
    skills: format.skills,
    outputCategory: format.outputCategory,
    supportedNiches: format.supportedNiches,
    sceneArchitecture: format.sceneArchitecture,
    pacingMinSec: format.pacingMinSec,
    pacingMaxSec: format.pacingMaxSec,
    animationNotes: format.animationNotes,
    scriptTemplate: format.scriptTemplate,
    isActive: format.isActive,
    createdBy: format.createdBy,
    createdAt: new Date(format.createdAt).toISOString(),
    createdAtMs: format.createdAt,
    updatedAt: new Date(format.updatedAt).toISOString(),
    updatedAtMs: format.updatedAt,
  };
}

function formatContentSkill(
  skill: ContentSkill,
  opts: { includeInstructions?: boolean } = {},
) {
  const includeInstructions = opts.includeInstructions ?? true;
  return {
    id: skill.id,
    slug: skill.slug,
    name: skill.name,
    description: skill.description,
    scope: skill.scope,
    sourcePath: skill.sourcePath,
    ...(includeInstructions
      ? { instructionsMarkdown: skill.instructionsMarkdown }
      : {}),
    tags: skill.tags,
    isActive: skill.isActive,
    createdBy: skill.createdBy,
    createdAt: new Date(skill.createdAt).toISOString(),
    createdAtMs: skill.createdAt,
    updatedAt: new Date(skill.updatedAt).toISOString(),
    updatedAtMs: skill.updatedAt,
  };
}

export function createContentMcpServer(actor: KanbanMcpActor): McpServer {
  const server = new McpServer(
    { name: "potencia-content", version: "1.0.0" },
    {
      instructions:
        "Potencia AI Content Studio MCP. Coordinate video/image/3D deliverables (Blender, Three.js, Veo, Runway, Sora, Midjourney, HyperFrames) with human reviewers. " +
        "Call list_content_projects and list_content_items to inspect existing content. " +
        "Call get_pending_fixes to see clip-timestamped change requests (start/end seconds, clipLabel, parent sourcePrompt, mediaUrl, and attachment summaries) so you know exactly which clips to re-render. " +
        "Use create_content_upload_url to generate a short-lived presigned R2 PUT URL for uploading rendered videos, thumbnails, or reference files (up to 100 MB), then pass the returned r2Key and mediaUrl/fileUrl to upsert_content_item or add_content_attachment. " +
        "Use list_content_attachments, add_content_attachment, and delete_content_attachment to read reference files (with short-lived presigned downloadUrl links), inline prompts/scripts, or attach generated assets. " +
        "Use list_content_formats, get_content_format, upsert_content_format, delete_content_format, list_content_skills, upsert_content_skill, and delete_content_skill to manage shared video formats and production skills. " +
        "Use upsert_content_item to submit new assets or updated renders, post_review_message / resolve_review_comment to communicate in the review thread and move items back to in_review, log_content_insight to record metrics, and get_schedule_gaps to find missing calendar days.",
    },
  );

  server.registerTool(
    "list_content_projects",
    {
      description:
        "List available dashboard projects (slug, name, tagline) for tagging AI Content Studio deliverables.",
      inputSchema: {},
    },
    async () => {
      try {
        const projects = await listAvailableContentProjects();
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
    "list_content_items",
    {
      description:
        "List content deliverables with optional filtering by projectSlug, status, platform, mediaType, open fix state, or search text.",
      inputSchema: {
        projectSlug: z
          .string()
          .min(1)
          .max(64)
          .optional()
          .describe("Filter by project slug (e.g. 'lawa')."),
        status: z
          .enum(CONTENT_STATUSES)
          .optional()
          .describe("Filter by pipeline status."),
        platform: z
          .enum(SOCIAL_PLATFORMS)
          .optional()
          .describe("Filter by target social platform."),
        mediaType: z
          .enum(MEDIA_TYPES)
          .optional()
          .describe("Filter by media type ('video', 'image', or 'carousel')."),
        hasOpenFixes: z
          .boolean()
          .optional()
          .describe(
            "When true, only items with open clip change requests; when false, only items without open fix requests.",
          ),
        search: z
          .string()
          .max(200)
          .optional()
          .describe(
            "Case-insensitive search across title, description, caption, sourcePrompt, tags, and projectSlug.",
          ),
      },
    },
    async ({
      projectSlug,
      status,
      platform,
      mediaType,
      hasOpenFixes,
      search,
    }) => {
      if (!contentStorageConfigured()) {
        return fail("Database storage is not configured");
      }
      try {
        const items = await listContentItems({
          projectSlug,
          status,
          platform,
          mediaType,
          hasOpenFixes,
          search,
        });
        return ok({
          totalMatched: items.length,
          items: items.map(formatContentItem),
        });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  server.registerTool(
    "get_content_item",
    {
      description:
        "Retrieve full details for a content item by ID, including its chronological review thread, open clip fix requests, insight snapshots, and attached reference files/snippets.",
      inputSchema: {
        id: z
          .string()
          .min(1)
          .max(128)
          .describe("Content item ID (e.g. 'ci_...')."),
      },
    },
    async ({ id }) => {
      if (!contentStorageConfigured()) {
        return fail("Database storage is not configured");
      }
      try {
        const item = await getContentItemById(id);
        if (!item) {
          return fail(`Content item '${id}' not found`);
        }
        const [messages, insights, rawAttachments] = await Promise.all([
          listReviewMessages(id),
          listInsights({ contentItemId: id }),
          listContentAttachments(id),
        ]);
        const attachments = await Promise.all(
          rawAttachments.map(serializeAttachmentForMcp),
        );
        const openFixes = messages.filter(
          (m) => m.kind === "change_request" && m.status === "open",
        );

        return ok({
          item: formatContentItem(item),
          messages: messages.map(formatReviewMessage),
          openFixes: openFixes.map(formatReviewMessage),
          insights: insights.map(formatInsight),
          attachments,
          attachmentCount: attachments.length,
        });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  server.registerTool(
    "get_pending_fixes",
    {
      description:
        "Get all open clip-anchored change requests across content items (or scoped to a project/item), with formatted clipRange, clipStartSec/clipEndSec, clipLabel, parent item details (title, projectSlug, mediaUrl, generatorTool, sourcePrompt), and attachment summaries.",
      inputSchema: {
        projectSlug: z
          .string()
          .min(1)
          .max(64)
          .optional()
          .describe("Optional project slug filter."),
        contentItemId: z
          .string()
          .min(1)
          .max(128)
          .optional()
          .describe("Optional content item ID filter."),
      },
    },
    async ({ projectSlug, contentItemId }) => {
      if (!contentStorageConfigured()) {
        return fail("Database storage is not configured");
      }
      try {
        const fixes = await listPendingFixes({ projectSlug, contentItemId });
        const uniqueItemIds = Array.from(
          new Set(fixes.map((f) => f.contentItemId)),
        );
        const parentEntries = await Promise.all(
          uniqueItemIds.map(async (id) => {
            const [item, rawAttachments] = await Promise.all([
              getContentItemById(id),
              listContentAttachments(id),
            ]);
            const serialized = await Promise.all(
              rawAttachments.map(serializeAttachmentForMcp),
            );
            return [id, item, serialized] as const;
          }),
        );
        const parentById = new Map<string, ContentItem>();
        const attachmentsByItemId = new Map<
          string,
          Awaited<ReturnType<typeof serializeAttachmentForMcp>>[]
        >();
        for (const [id, item, serialized] of parentEntries) {
          if (item) parentById.set(id, item);
          attachmentsByItemId.set(id, serialized);
        }

        const formattedFixes = fixes.map((fix) => {
          const parent = parentById.get(fix.contentItemId);
          const itemAttachments =
            attachmentsByItemId.get(fix.contentItemId) ?? [];
          return {
            id: fix.id,
            messageId: fix.id,
            contentItemId: fix.contentItemId,
            authorType: fix.authorType,
            authorName: fix.authorName,
            kind: fix.kind,
            status: fix.status,
            body: fix.body,
            clipRange: formatClipRange(fix.clipStartSec, fix.clipEndSec),
            clipStartSec: fix.clipStartSec,
            clipEndSec: fix.clipEndSec,
            clipLabel: fix.clipLabel,
            createdAt: new Date(fix.createdAt).toISOString(),
            createdAtMs: fix.createdAt,
            title: parent?.title ?? fix.itemTitle,
            itemTitle: fix.itemTitle,
            projectSlug: parent?.projectSlug ?? fix.projectSlug,
            mediaUrl: parent?.mediaUrl ?? fix.mediaUrl,
            r2Key: parent?.r2Key ?? null,
            generatorTool: parent?.generatorTool ?? fix.generatorTool,
            itemStatus: parent?.status ?? fix.itemStatus,
            sourcePrompt: parent?.sourcePrompt ?? null,
            attachmentCount: itemAttachments.length,
            attachments: itemAttachments.map((att) => ({
              id: att.id,
              kind: att.kind,
              role: att.role,
              title: att.title,
              notes: att.notes,
              fileName: att.fileName,
              contentType: att.contentType,
              fileUrl: att.fileUrl,
              downloadUrl: att.downloadUrl,
            })),
            item: parent
              ? formatContentItem(parent)
              : {
                  id: fix.contentItemId,
                  title: fix.itemTitle,
                  projectSlug: fix.projectSlug,
                  mediaUrl: fix.mediaUrl,
                  generatorTool: fix.generatorTool,
                  status: fix.itemStatus,
                  sourcePrompt: null,
                },
          };
        });

        return ok({
          totalPending: formattedFixes.length,
          fixes: formattedFixes,
        });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  server.registerTool(
    "upsert_content_item",
    {
      description:
        "Create a new content item (when id is omitted) or update an existing one (when id is provided). Supports setting mediaUrl, r2Key, thumbnailUrl, durationSeconds, generatorTool, targetPlatforms, status, scheduledFor (ISO 8601 or epoch ms), caption, and sourcePrompt.",
      inputSchema: {
        id: z
          .string()
          .min(1)
          .max(128)
          .optional()
          .describe("Existing content item ID to update; omit to create a new item."),
        projectSlug: z
          .string()
          .min(1)
          .max(64)
          .optional()
          .describe("Project slug (required when creating a new item)."),
        title: z
          .string()
          .min(1)
          .max(300)
          .optional()
          .describe("Content title (required when creating a new item)."),
        description: z.string().max(10000).nullable().optional(),
        mediaType: z.enum(MEDIA_TYPES).optional(),
        status: z
          .enum(CONTENT_STATUSES)
          .optional()
          .describe(
            "Pipeline status. Use 'scheduled' for Scheduled (Dashboard) or 'scheduled_native' for Scheduled (Native), which automatically deletes the item's R2 media file.",
          ),
        generatorTool: z.enum(GENERATOR_TOOLS).optional(),
        mediaUrl: z
          .string()
          .max(2048)
          .nullable()
          .optional()
          .describe("HTTP(S) URL or '/api/content/media?key=...' path."),
        r2Key: z.string().max(512).nullable().optional(),
        thumbnailUrl: z.string().max(2048).nullable().optional(),
        durationSeconds: z.number().nonnegative().nullable().optional(),
        targetPlatforms: z.array(z.enum(SOCIAL_PLATFORMS)).optional(),
        caption: z.string().max(10000).nullable().optional(),
        tags: z.array(z.string().max(100)).optional(),
        scheduledFor: z
          .union([z.string(), z.number()])
          .nullable()
          .optional()
          .describe("Target publish slot (ISO 8601 string, epoch ms, or null to clear)."),
        publishedAt: z
          .union([z.string(), z.number()])
          .nullable()
          .optional()
          .describe("Published timestamp (ISO 8601 string, epoch ms, or null to clear)."),
        publishedUrl: z.string().max(2048).nullable().optional(),
        externalPostIds: z
          .record(z.string(), z.string().nullable())
          .optional()
          .describe("Map of social platform to external post ID."),
        sourcePrompt: z
          .string()
          .max(10000)
          .nullable()
          .optional()
          .describe("Generation prompt, Blender/Three.js scene notes, or seed instructions."),
        formatSlug: z
          .string()
          .max(128)
          .nullable()
          .optional()
          .describe("Optional content format slug (e.g. 'explainer-short')."),
      },
    },
    async (args) => {
      if (!contentStorageConfigured()) {
        return fail("Database storage is not configured");
      }
      try {
        const mediaUrl =
          args.mediaUrl !== undefined
            ? validateContentUrl(args.mediaUrl, "mediaUrl", {
                allowRelativePath: true,
              })
            : undefined;
        const thumbnailUrl =
          args.thumbnailUrl !== undefined
            ? validateContentUrl(args.thumbnailUrl, "thumbnailUrl", {
                allowRelativePath: true,
              })
            : undefined;
        const publishedUrl =
          args.publishedUrl !== undefined
            ? validateContentUrl(args.publishedUrl, "publishedUrl")
            : undefined;
        const r2Key =
          args.r2Key !== undefined
            ? validateR2KeyInput(args.r2Key, "r2Key")
            : undefined;
        const scheduledFor =
          args.scheduledFor !== undefined
            ? parseTimestampMs(args.scheduledFor, "scheduledFor")
            : undefined;
        const publishedAt =
          args.publishedAt !== undefined
            ? parseTimestampMs(args.publishedAt, "publishedAt")
            : undefined;

        let externalPostIds: Partial<Record<(typeof SOCIAL_PLATFORMS)[number], string>> | undefined;
        if (args.externalPostIds !== undefined) {
          externalPostIds = {};
          for (const [k, v] of Object.entries(args.externalPostIds)) {
            if (!SOCIAL_PLATFORMS.includes(k as (typeof SOCIAL_PLATFORMS)[number])) {
              return fail(`Invalid social platform '${k}' in externalPostIds`);
            }
            if (typeof v === "string" && v.trim()) {
              externalPostIds[k as (typeof SOCIAL_PLATFORMS)[number]] = v.trim();
            }
          }
        }

        if (args.id) {
          const existing = await getContentItemById(args.id);
          if (!existing) {
            return fail(`Content item '${args.id}' not found`);
          }

          const updated = await updateContentItem(args.id, {
            projectSlug: args.projectSlug,
            title: args.title,
            description:
              args.description !== undefined
                ? parseOptionalString(args.description, "description")
                : undefined,
            mediaType: args.mediaType,
            status: args.status,
            generatorTool: args.generatorTool,
            mediaUrl,
            r2Key,
            thumbnailUrl,
            durationSeconds: args.durationSeconds,
            targetPlatforms: args.targetPlatforms,
            caption:
              args.caption !== undefined
                ? parseOptionalString(args.caption, "caption")
                : undefined,
            tags: args.tags,
            scheduledFor,
            publishedAt,
            publishedUrl,
            externalPostIds,
            sourcePrompt:
              args.sourcePrompt !== undefined
                ? parseOptionalString(args.sourcePrompt, "sourcePrompt")
                : undefined,
            formatSlug:
              args.formatSlug !== undefined
                ? parseOptionalString(args.formatSlug, "formatSlug", 128)
                : undefined,
          });

          return ok({
            created: false,
            item: formatContentItem(updated),
          });
        }

        const projectSlug = args.projectSlug?.trim();
        if (!projectSlug) {
          return fail("projectSlug is required when creating a new content item");
        }
        const title = args.title?.trim();
        if (!title) {
          return fail("title is required when creating a new content item");
        }

        const created = await createContentItem(
          {
            projectSlug,
            title,
            description: args.description,
            mediaType: args.mediaType,
            status: args.status,
            generatorTool: args.generatorTool,
            mediaUrl,
            r2Key,
            thumbnailUrl,
            durationSeconds: args.durationSeconds,
            targetPlatforms: args.targetPlatforms,
            caption: args.caption,
            tags: args.tags,
            scheduledFor,
            publishedAt,
            publishedUrl,
            externalPostIds,
            sourcePrompt: args.sourcePrompt,
            formatSlug:
              args.formatSlug !== undefined
                ? parseOptionalString(args.formatSlug, "formatSlug", 128)
                : undefined,
          },
          actor.userId,
        );

        return ok({
          created: true,
          item: formatContentItem(created),
        });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  server.registerTool(
    "post_review_message",
    {
      description:
        "Post a message in a content item's review thread (defaults to authorType 'agent', kind 'agent_update'). Supports clip timestamps (clipStartSec, clipEndSec, clipLabel) and optionally transitioning the item back to 'in_review' after fixes.",
      inputSchema: {
        contentItemId: z
          .string()
          .min(1)
          .max(128)
          .describe("Target content item ID."),
        body: z
          .string()
          .min(1)
          .max(10000)
          .describe("Review message or update body."),
        kind: z
          .enum(REVIEW_MESSAGE_KINDS)
          .default("agent_update")
          .optional()
          .describe("Message kind (defaults to 'agent_update')."),
        authorType: z
          .enum(REVIEW_AUTHOR_TYPES)
          .default("agent")
          .optional()
          .describe("Author type (defaults to 'agent')."),
        authorName: z
          .string()
          .max(120)
          .optional()
          .describe("Display name for the author (defaults to MCP token name or 'AI Agent')."),
        clipStartSec: z
          .union([z.number(), z.string()])
          .nullable()
          .optional()
          .describe("Optional clip start offset in seconds or 'mm:ss' format."),
        clipEndSec: z
          .union([z.number(), z.string()])
          .nullable()
          .optional()
          .describe("Optional clip end offset in seconds or 'mm:ss' format."),
        clipLabel: z
          .string()
          .max(200)
          .nullable()
          .optional()
          .describe("Optional clip section label (e.g. 'Hook transition')."),
        moveToInReview: z
          .boolean()
          .optional()
          .describe(
            "When true, transitions the content item status back to 'in_review' (e.g. after uploading a fixed render).",
          ),
        autoTransitionStatus: z
          .boolean()
          .default(true)
          .optional()
          .describe(
            "Whether change_request / approval messages automatically transition status (default true).",
          ),
      },
    },
    async (args) => {
      if (!contentStorageConfigured()) {
        return fail("Database storage is not configured");
      }
      try {
        const clipStartSec = parseClipSeconds(
          args.clipStartSec,
          "clipStartSec",
        );
        const clipEndSec = parseClipSeconds(args.clipEndSec, "clipEndSec");
        if (
          clipStartSec != null &&
          clipEndSec != null &&
          clipEndSec < clipStartSec
        ) {
          return fail("clipEndSec cannot be less than clipStartSec");
        }

        const authorName =
          args.authorName?.trim() || actor.tokenName || "AI Agent";

        const res = await addReviewMessage(
          {
            contentItemId: args.contentItemId,
            authorType: args.authorType ?? "agent",
            authorName,
            kind: args.kind ?? "agent_update",
            body: args.body,
            clipStartSec,
            clipEndSec,
            clipLabel: args.clipLabel,
            autoTransitionStatus: args.autoTransitionStatus !== false,
          },
          actor.userId,
        );

        let finalItem = res.item;
        if (args.moveToInReview === true && finalItem.status !== "in_review") {
          finalItem = await updateContentItem(args.contentItemId, {
            status: "in_review",
          });
        }

        return ok({
          message: formatReviewMessage(res.message),
          item: formatContentItem(finalItem),
        });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  server.registerTool(
    "resolve_review_comment",
    {
      description:
        "Mark a review message (e.g. a clip-anchored change request) as resolved or reopened, with an optional agent_update reply posted in the same content thread.",
      inputSchema: {
        messageId: z
          .string()
          .min(1)
          .max(128)
          .describe("ID of the review message to resolve or reopen."),
        resolved: z
          .boolean()
          .default(true)
          .optional()
          .describe("True to mark resolved (default), false to reopen."),
        replyBody: z
          .string()
          .max(10000)
          .optional()
          .describe(
            "Optional agent_update message posted into the same content item's review thread.",
          ),
        authorName: z
          .string()
          .max(120)
          .optional()
          .describe("Optional resolver/author name (defaults to MCP token name or 'AI Agent')."),
        moveToInReview: z
          .boolean()
          .optional()
          .describe(
            "When true, transitions the parent content item status to 'in_review'.",
          ),
      },
    },
    async (args) => {
      if (!contentStorageConfigured()) {
        return fail("Database storage is not configured");
      }
      try {
        const resolvedFlag = args.resolved !== false;
        const resolverName =
          args.authorName?.trim() || actor.tokenName || "AI Agent";

        const message = await resolveReviewMessage(args.messageId, {
          resolved: resolvedFlag,
          resolvedBy: resolverName,
        });

        let replyMessage: ContentReviewMessage | null = null;
        let item: ContentItem | null = null;

        if (args.replyBody && args.replyBody.trim()) {
          const replyRes = await addReviewMessage(
            {
              contentItemId: message.contentItemId,
              authorType: "agent",
              authorName: resolverName,
              kind: "agent_update",
              body: args.replyBody.trim(),
            },
            actor.userId,
          );
          replyMessage = replyRes.message;
          item = replyRes.item;
        } else {
          item = await getContentItemById(message.contentItemId);
        }

        if (
          args.moveToInReview === true &&
          item &&
          item.status !== "in_review"
        ) {
          item = await updateContentItem(item.id, { status: "in_review" });
        }

        return ok({
          message: formatReviewMessage(message),
          replyMessage: replyMessage ? formatReviewMessage(replyMessage) : null,
          item: item ? formatContentItem(item) : null,
        });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  server.registerTool(
    "log_content_insight",
    {
      description:
        "Log a manual or API-sourced social performance snapshot for a content item.",
      inputSchema: {
        contentItemId: z
          .string()
          .min(1)
          .max(128)
          .describe("Content item ID."),
        platform: z.enum(SOCIAL_PLATFORMS).describe("Social platform."),
        source: z
          .enum(INSIGHT_SOURCES)
          .default("manual")
          .optional()
          .describe("Data source (defaults to 'manual')."),
        views: z.number().int().nonnegative().optional(),
        likes: z.number().int().nonnegative().optional(),
        comments: z.number().int().nonnegative().optional(),
        shares: z.number().int().nonnegative().optional(),
        saves: z.number().int().nonnegative().optional(),
        watchTimeSeconds: z.number().int().nonnegative().optional(),
        avgViewDurationSeconds: z.number().nonnegative().nullable().optional(),
        ctrPercent: z.number().nonnegative().nullable().optional(),
        followersGained: z.number().int().optional(),
        recordedAt: z
          .union([z.string(), z.number()])
          .optional()
          .describe("Snapshot timestamp (ISO 8601 string or epoch ms; defaults to now)."),
        externalPostId: z.string().max(256).nullable().optional(),
        notes: z.string().max(2000).nullable().optional(),
      },
    },
    async (args) => {
      if (!contentStorageConfigured()) {
        return fail("Database storage is not configured");
      }
      try {
        const recordedAt =
          args.recordedAt !== undefined
            ? (parseTimestampMs(args.recordedAt, "recordedAt") ?? undefined)
            : undefined;

        const insight = await addInsight(
          {
            contentItemId: args.contentItemId,
            platform: args.platform,
            source: args.source ?? "manual",
            views: args.views,
            likes: args.likes,
            comments: args.comments,
            shares: args.shares,
            saves: args.saves,
            watchTimeSeconds: args.watchTimeSeconds,
            avgViewDurationSeconds: args.avgViewDurationSeconds,
            ctrPercent: args.ctrPercent,
            followersGained: args.followersGained,
            recordedAt,
            externalPostId: args.externalPostId,
            notes: args.notes,
          },
          actor.userId,
        );

        return ok({ insight: formatInsight(insight) });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  server.registerTool(
    "get_schedule_gaps",
    {
      description:
        "Inspect the posting calendar for missing or partial dates that still need content, along with ready items that do not have a scheduled slot yet.",
      inputSchema: {
        projectSlug: z
          .string()
          .min(1)
          .max(64)
          .optional()
          .describe("Optional project slug filter."),
        startDate: z
          .string()
          .optional()
          .describe("Start date YYYY-MM-DD (defaults to first day of current UTC month)."),
        endDate: z
          .string()
          .optional()
          .describe("End date YYYY-MM-DD (defaults to last day of current UTC month)."),
        dailyTarget: z
          .number()
          .int()
          .nonnegative()
          .default(1)
          .optional()
          .describe("Expected number of posts per day (default 1)."),
      },
    },
    async ({ projectSlug, startDate, endDate, dailyTarget }) => {
      if (!contentStorageConfigured()) {
        return fail("Database storage is not configured");
      }
      try {
        const query = validateCalendarQuery({
          startDate,
          endDate,
          dailyTarget: dailyTarget ?? 1,
        });

        const items = await listContentItems({ projectSlug });
        const calendar = buildScheduleCalendar({
          items,
          startDate: query.startDate,
          endDate: query.endDate,
          dailyTarget: query.dailyTarget,
        });

        const gapDays = calendar.days
          .filter((d) => d.state === "missing" || d.state === "partial")
          .map((d) => ({
            date: d.date,
            state: d.state,
            scheduledCount: d.scheduledCount,
            postedCount: d.postedCount,
            targetCount: d.targetCount,
            missingCount: d.missingCount,
          }));

        const missingDates = calendar.days
          .filter((d) => d.state === "missing")
          .map((d) => d.date);

        const partialDates = calendar.days
          .filter((d) => d.state === "partial")
          .map((d) => ({
            date: d.date,
            currentCount: d.scheduledCount + d.postedCount,
            targetCount: d.targetCount,
            missingCount: d.missingCount,
          }));

        const readyUnscheduledItems = items
          .filter((item) => item.status === "ready" && item.scheduledFor == null)
          .map(formatContentItem);

        return ok({
          summary: {
            startDate: calendar.startDate,
            endDate: calendar.endDate,
            dailyTarget: calendar.dailyTarget,
            totalDays: calendar.totalDays,
            coveredDays: calendar.coveredDays,
            missingDays: calendar.missingDays,
            partialDays: calendar.partialDays,
            totalScheduled: calendar.totalScheduled,
            totalPosted: calendar.totalPosted,
            readyUnscheduledCount: calendar.readyUnscheduledCount,
          },
          calendar,
          gapDays,
          missingDates,
          partialDates,
          readyUnscheduledItems,
        });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  server.registerTool(
    "create_content_upload_url",
    {
      description:
        "Generate a short-lived presigned R2 PUT URL for uploading a rendered video, thumbnail (purpose='media', default), or reference attachment (purpose='attachment') up to 100 MB. Upload bytes directly via HTTP PUT with the returned headers, then pass r2Key and mediaUrl/thumbnailUrl to upsert_content_item (or r2Key and fileUrl to add_content_attachment).",
      inputSchema: {
        projectSlug: z
          .string()
          .min(1)
          .max(64)
          .describe("Target project slug (e.g. 'fashion-kingdom')."),
        filename: z
          .string()
          .min(1)
          .max(180)
          .describe(
            "Filename with extension (e.g. 'reel.mp4', 'thumbnail.jpg', 'script.md').",
          ),
        contentType: z
          .string()
          .min(1)
          .max(120)
          .optional()
          .describe("Optional MIME type (inferred from filename if omitted)."),
        purpose: z
          .enum(["media", "attachment"])
          .optional()
          .describe(
            "Upload purpose: 'media' (default, video/image deliverables & thumbnails) or 'attachment' (reference files, audio, scripts, 3D models, JSON, PDF, ZIP).",
          ),
        contentLength: z
          .number()
          .int()
          .positive()
          .optional()
          .describe(
            "Optional expected file size in bytes (validated against the 100 MB limit).",
          ),
        expiresInSeconds: z
          .number()
          .int()
          .min(60)
          .max(3600)
          .optional()
          .describe("Presigned URL TTL in seconds (60..3600, default 900)."),
      },
    },
    async ({
      projectSlug,
      filename,
      contentType,
      purpose,
      contentLength,
      expiresInSeconds,
    }) => {
      if (!r2Configured()) {
        return fail("R2 is not configured (CLOUDFLARE_R2_* / R2_* env)");
      }
      try {
        const safeProjectSlug = parseRequiredString(
          projectSlug,
          "projectSlug",
          64,
        );
        const safeFilename = parseRequiredString(filename, "filename", 180);
        const resolvedPurpose = parseUploadPurpose(purpose);

        if (
          contentLength !== undefined &&
          contentLength > MAX_CONTENT_UPLOAD_BYTES
        ) {
          throw new ContentValidationError(
            `File size exceeds maximum allowed size of ${MAX_CONTENT_UPLOAD_BYTES} bytes (100 MB)`,
            413,
          );
        }

        const resolvedContentType =
          resolvedPurpose === "attachment"
            ? resolveAndValidateAttachmentContentType(contentType, safeFilename)
            : resolveAndValidateMediaContentType(contentType, safeFilename);

        const r2Key = buildContentR2Key(safeProjectSlug, safeFilename, {
          purpose: resolvedPurpose,
        });
        const signed = await presignR2PutUrl({
          key: r2Key,
          contentType: resolvedContentType,
          expiresInSeconds: expiresInSeconds ?? 900,
        });
        const mediaUrl = `/api/content/media?key=${encodeURIComponent(r2Key)}`;

        return ok({
          r2Key: signed.key,
          bucket: signed.bucket,
          uploadUrl: signed.url,
          method: "PUT",
          headers: {
            "Content-Type": resolvedContentType,
          },
          contentType: resolvedContentType,
          purpose: resolvedPurpose,
          expiresInSeconds: signed.expiresIn,
          maxBytes: MAX_CONTENT_UPLOAD_BYTES,
          mediaUrl,
          fileUrl: mediaUrl,
        });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  server.registerTool(
    "list_content_attachments",
    {
      description:
        "List attachments (reference files, 3D models, audio, prompts, scripts, notes) for a content item, returning inline textContent and short-lived presigned downloadUrl links for R2 files.",
      inputSchema: {
        contentItemId: z
          .string()
          .min(1)
          .max(128)
          .describe("Target content item ID."),
        kind: z
          .enum(ATTACHMENT_KINDS)
          .optional()
          .describe("Optional filter by attachment kind ('file' or 'text')."),
        role: z
          .enum(ATTACHMENT_ROLES)
          .optional()
          .describe("Optional filter by attachment role."),
      },
    },
    async ({ contentItemId, kind, role }) => {
      if (!contentStorageConfigured()) {
        return fail("Database storage is not configured");
      }
      try {
        const item = await getContentItemById(contentItemId);
        if (!item) {
          return fail(`Content item '${contentItemId}' not found`);
        }

        const rawAttachments = await listContentAttachments(contentItemId, {
          kind,
          role,
        });
        const attachments = await Promise.all(
          rawAttachments.map(serializeAttachmentForMcp),
        );

        return ok({
          contentItemId,
          count: attachments.length,
          attachments,
        });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  server.registerTool(
    "add_content_attachment",
    {
      description:
        "Attach a reference file (via r2Key and/or fileUrl) or an inline text snippet (prompt, script, notes) to a content item.",
      inputSchema: {
        contentItemId: z
          .string()
          .min(1)
          .max(128)
          .describe("Target content item ID."),
        kind: z
          .enum(ATTACHMENT_KINDS)
          .describe("Attachment kind: 'file' or 'text'."),
        title: z
          .string()
          .min(1)
          .max(200)
          .describe("Display title for the attachment."),
        role: z
          .enum(ATTACHMENT_ROLES)
          .optional()
          .describe("Attachment role (defaults to 'reference')."),
        notes: z
          .string()
          .max(10000)
          .nullable()
          .optional()
          .describe("Optional usage notes or guidance for AI tools/reviewers."),
        textContent: z
          .string()
          .max(100_000)
          .nullable()
          .optional()
          .describe("Inline text content (required when kind is 'text')."),
        fileUrl: z
          .string()
          .max(2048)
          .nullable()
          .optional()
          .describe(
            "HTTP(S) URL or '/api/content/media?key=...' path (for file attachments).",
          ),
        r2Key: z
          .string()
          .max(512)
          .nullable()
          .optional()
          .describe("R2 object key (for file attachments stored in R2)."),
        fileName: z
          .string()
          .max(255)
          .nullable()
          .optional()
          .describe("Original file name."),
        contentType: z
          .string()
          .max(255)
          .nullable()
          .optional()
          .describe("MIME content type."),
        sizeBytes: z
          .number()
          .int()
          .nonnegative()
          .nullable()
          .optional()
          .describe("File size in bytes."),
      },
    },
    async (args) => {
      if (!contentStorageConfigured()) {
        return fail("Database storage is not configured");
      }
      try {
        const item = await getContentItemById(args.contentItemId);
        if (!item) {
          return fail(`Content item '${args.contentItemId}' not found`);
        }

        const parsed = parseCreateAttachmentBody(
          args as Record<string, unknown>,
          args.contentItemId,
        );
        const created = await addContentAttachment(parsed, actor.userId);
        const attachment = await serializeAttachmentForMcp(created);

        return ok({ attachment });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  server.registerTool(
    "delete_content_attachment",
    {
      description:
        "Delete an attachment belonging to a content item (verifies content item ownership).",
      inputSchema: {
        contentItemId: z
          .string()
          .min(1)
          .max(128)
          .describe("Parent content item ID."),
        attachmentId: z
          .string()
          .min(1)
          .max(128)
          .describe("Attachment ID to delete (e.g. 'cat_...')."),
      },
    },
    async ({ contentItemId, attachmentId }) => {
      if (!contentStorageConfigured()) {
        return fail("Database storage is not configured");
      }
      try {
        const existing = await getContentAttachmentById(attachmentId);
        if (!existing || existing.contentItemId !== contentItemId) {
          return fail(
            `Attachment '${attachmentId}' not found for content item '${contentItemId}'`,
          );
        }

        const deleted = await deleteContentAttachment(attachmentId);
        if (!deleted) {
          return fail(
            `Attachment '${attachmentId}' not found for content item '${contentItemId}'`,
          );
        }

        return ok({
          deleted: true,
          attachmentId,
        });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  server.registerTool(
    "list_content_formats",
    {
      description:
        "List registered video/content formats with optional filtering by outputCategory, orientation, supported niche, inactive state, or text search.",
      inputSchema: {
        outputCategory: z
          .enum(FORMAT_OUTPUT_CATEGORIES)
          .optional()
          .describe("Filter by output category ('shorts', 'series', 'docs', or 'brand')."),
        orientation: z
          .enum(FORMAT_ORIENTATIONS)
          .optional()
          .describe("Filter by supported orientation ('16:9', '9:16', or '1:1')."),
        niche: z
          .string()
          .max(128)
          .optional()
          .describe("Filter by supported niche slug/name (case-insensitive exact match)."),
        includeInactive: z
          .boolean()
          .default(false)
          .optional()
          .describe("Include inactive formats (defaults to false)."),
        search: z
          .string()
          .max(200)
          .optional()
          .describe("Case-insensitive search across slug, name, engine, notes, niches, and skills."),
      },
    },
    async ({ outputCategory, orientation, niche, includeInactive, search }) => {
      if (!contentStorageConfigured()) {
        return fail("Database storage is not configured");
      }
      try {
        const formats = await listContentFormats({
          outputCategory,
          orientation,
          niche,
          includeInactive: includeInactive ?? false,
          search,
        });
        return ok({
          totalMatched: formats.length,
          formats: formats.map(formatContentFormat),
        });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  server.registerTool(
    "get_content_format",
    {
      description:
        "Fetch a single content format by id or slug along with full skillRecords matching its skills list.",
      inputSchema: {
        id: z
          .string()
          .min(1)
          .max(128)
          .optional()
          .describe("Format ID (e.g. 'fmt_...')."),
        slug: z
          .string()
          .min(1)
          .max(128)
          .optional()
          .describe("Unique format slug (e.g. 'explainer-short')."),
      },
    },
    async (args) => {
      if (!contentStorageConfigured()) {
        return fail("Database storage is not configured");
      }
      try {
        const lookup = validateContentEntityLookup(args);
        const format = await getContentFormat(lookup);
        if (!format) {
          return fail("Content format not found");
        }
        const skillRecords = await listContentSkillsBySlugs(format.skills);
        return ok({
          format: formatContentFormat(format),
          skillRecords: skillRecords.map((s) => formatContentSkill(s)),
        });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  server.registerTool(
    "upsert_content_format",
    {
      description:
        "Idempotently create or update a content format by id or slug. Omitted optional fields keep their existing values on update or use schema defaults on insert.",
      inputSchema: {
        id: z
          .string()
          .min(1)
          .max(128)
          .optional()
          .describe("Optional format ID; omit to match by slug or generate a new 'fmt_...' ID."),
        slug: z
          .string()
          .min(1)
          .max(128)
          .describe("Unique format slug (lowercase letters, digits, hyphens, underscores)."),
        name: z.string().min(1).max(200).describe("Human-readable format name."),
        orientations: z
          .array(z.enum(FORMAT_ORIENTATIONS))
          .min(1)
          .optional()
          .describe("Supported aspect ratios (e.g. ['16:9', '9:16'])."),
        defaultOrientation: z
          .enum(FORMAT_ORIENTATIONS)
          .optional()
          .describe("Default aspect ratio ('16:9', '9:16', or '1:1')."),
        lengthRange: z
          .string()
          .max(120)
          .optional()
          .describe("Target duration range description (e.g. '45-60s')."),
        engine: z
          .string()
          .min(1)
          .max(120)
          .describe("Primary rendering engine (e.g. 'hyperframes', 'blender', 'ffmpeg')."),
        skills: z
          .array(z.string().max(128))
          .optional()
          .describe("Ordered list of skill slugs used by this format."),
        outputCategory: z
          .enum(FORMAT_OUTPUT_CATEGORIES)
          .optional()
          .describe("Output category ('shorts', 'series', 'docs', or 'brand')."),
        supportedNiches: z
          .array(z.string().max(128))
          .optional()
          .describe("Supported niche tags."),
        sceneArchitecture: z
          .enum(FORMAT_SCENE_ARCHITECTURES)
          .optional()
          .describe(
            "Scene architecture ('modular_chapters', 'single_hyperframes', 'ffmpeg_batch', or 'unknown').",
          ),
        pacingMinSec: z
          .number()
          .nonnegative()
          .optional()
          .describe("Minimum seconds per beat/shot (>= 0)."),
        pacingMaxSec: z
          .number()
          .nonnegative()
          .optional()
          .describe("Maximum seconds per beat/shot (>= pacingMinSec)."),
        animationNotes: z
          .string()
          .max(20000)
          .optional()
          .describe("Animation, camera, and motion direction notes."),
        scriptTemplate: z
          .string()
          .max(50000)
          .optional()
          .describe("Reusable script/prompt template."),
        isActive: z
          .boolean()
          .optional()
          .describe("Whether the format is active (defaults to true on insert)."),
      },
    },
    async (args) => {
      if (!contentStorageConfigured()) {
        return fail("Database storage is not configured");
      }
      try {
        const input = validateUpsertContentFormatBody(args);
        const result = await upsertContentFormat(input, actor.userId);
        return ok({
          format: formatContentFormat(result.format),
          created: result.created,
        });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  server.registerTool(
    "delete_content_format",
    {
      description: "Delete a content format by id or slug.",
      inputSchema: {
        id: z.string().min(1).max(128).optional().describe("Format ID."),
        slug: z.string().min(1).max(128).optional().describe("Format slug."),
      },
    },
    async (args) => {
      if (!contentStorageConfigured()) {
        return fail("Database storage is not configured");
      }
      try {
        const lookup = validateContentEntityLookup(args);
        const deleted = await deleteContentFormat(lookup);
        if (!deleted) {
          return fail("Content format not found");
        }
        return ok({ ok: true, id: deleted.id });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  server.registerTool(
    "list_content_skills",
    {
      description:
        "List production skills with optional filtering by scope, inactive state, or search text. Omits instructionsMarkdown unless includeInstructions is true.",
      inputSchema: {
        scope: z
          .enum(SKILL_SCOPES)
          .optional()
          .describe("Filter by skill scope ('local' or 'global')."),
        includeInactive: z
          .boolean()
          .default(false)
          .optional()
          .describe("Include inactive skills (defaults to false)."),
        includeInstructions: z
          .boolean()
          .default(false)
          .optional()
          .describe("Include instructionsMarkdown in each item (defaults to false)."),
        search: z
          .string()
          .max(200)
          .optional()
          .describe("Case-insensitive search across slug, name, description, and tags."),
      },
    },
    async ({ scope, includeInactive, includeInstructions, search }) => {
      if (!contentStorageConfigured()) {
        return fail("Database storage is not configured");
      }
      try {
        const withInstructions = includeInstructions === true;
        const skills = await listContentSkills({
          scope,
          includeInactive: includeInactive ?? false,
          includeInstructions: withInstructions,
          search,
        });
        return ok({
          totalMatched: skills.length,
          skills: skills.map((s) =>
            formatContentSkill(s, { includeInstructions: withInstructions }),
          ),
        });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  server.registerTool(
    "upsert_content_skill",
    {
      description:
        "Idempotently create or update a production skill by id or slug. Omitted optional fields keep their existing values on update or use schema defaults on insert.",
      inputSchema: {
        id: z
          .string()
          .min(1)
          .max(128)
          .optional()
          .describe("Optional skill ID; omit to match by slug or generate a new 'skl_...' ID."),
        slug: z
          .string()
          .min(1)
          .max(128)
          .describe("Unique skill slug (lowercase letters, digits, hyphens, underscores)."),
        name: z.string().min(1).max(200).describe("Human-readable skill name."),
        description: z
          .string()
          .max(5000)
          .optional()
          .describe("Short skill summary."),
        scope: z
          .enum(SKILL_SCOPES)
          .optional()
          .describe("Skill scope ('local' or 'global')."),
        sourcePath: z
          .string()
          .max(1000)
          .nullable()
          .optional()
          .describe("Optional source file path (e.g. '.agents/skills/.../SKILL.md')."),
        instructionsMarkdown: z
          .string()
          .max(200_000)
          .optional()
          .describe("Full markdown instructions for the skill."),
        tags: z
          .array(z.string().max(100))
          .optional()
          .describe("Skill classification tags."),
        isActive: z
          .boolean()
          .optional()
          .describe("Whether the skill is active (defaults to true on insert)."),
      },
    },
    async (args) => {
      if (!contentStorageConfigured()) {
        return fail("Database storage is not configured");
      }
      try {
        const input = validateUpsertContentSkillBody(args);
        const result = await upsertContentSkill(input, actor.userId);
        return ok({
          skill: formatContentSkill(result.skill),
          created: result.created,
        });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  server.registerTool(
    "delete_content_skill",
    {
      description: "Delete a content skill by id or slug.",
      inputSchema: {
        id: z.string().min(1).max(128).optional().describe("Skill ID."),
        slug: z.string().min(1).max(128).optional().describe("Skill slug."),
      },
    },
    async (args) => {
      if (!contentStorageConfigured()) {
        return fail("Database storage is not configured");
      }
      try {
        const lookup = validateContentEntityLookup(args);
        const deleted = await deleteContentSkill(lookup);
        if (!deleted) {
          return fail("Content skill not found");
        }
        return ok({ ok: true, id: deleted.id });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  return server;
}
