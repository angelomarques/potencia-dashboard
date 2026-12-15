import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { AnalyticsMcpActor } from "@/lib/analytics/mcp/auth";
import {
  normalizeHandle,
  parseAccountDraft,
  parseAnalyticsQuery,
  parseContentItemDraft,
  parseIsoDate,
  parseProjectSlug,
  parseSnapshotDraft,
} from "@/lib/analytics/parse";
import {
  deleteAccount,
  findAccountByPlatformHandle,
  getAccount,
  listAccounts,
  listContentItems,
  listDailySnapshots,
  loadAnalyticsScreen,
  upsertAccount,
  upsertContentItem,
  upsertContentItemsBatch,
  upsertDailySnapshot,
  upsertDailySnapshotsBatch,
} from "@/lib/analytics/repo";
import {
  AnalyticsError,
  CONTENT_TYPES,
  DATE_RANGES,
  SOCIAL_PLATFORMS,
  type SocialAccount,
  type SocialPlatform,
} from "@/lib/analytics/types";
import { listDashboardProjects } from "@/lib/projects/registry";

type ToolResult = {
  content: { type: "text"; text: string }[];
  isError?: boolean;
  structuredContent?: Record<string, unknown>;
};

const MAX_COUNT = 1_000_000_000_000;

const ok = (data: Record<string, unknown>): ToolResult => ({
  content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
  structuredContent: data,
});

const fail = (message: string): ToolResult => ({
  content: [{ type: "text", text: message }],
  isError: true,
});

const nonNegInt = (label: string) =>
  z
    .number()
    .int(`${label} must be an integer`)
    .min(0, `${label} cannot be negative`)
    .max(MAX_COUNT, `${label} exceeds maximum`);

const signedInt = (label: string) =>
  z
    .number()
    .int(`${label} must be an integer`)
    .min(-MAX_COUNT, `${label} is below minimum`)
    .max(MAX_COUNT, `${label} exceeds maximum`);

const accountTargetFields = {
  accountId: z
    .string()
    .min(1)
    .max(120)
    .optional()
    .describe("Account ID (e.g. 'soc_...'). Provide accountId or (platform + handle)."),
  platform: z
    .enum(SOCIAL_PLATFORMS)
    .optional()
    .describe("Social platform when targeting by (platform, handle)."),
  handle: z
    .string()
    .min(1)
    .max(120)
    .optional()
    .describe("Account handle (e.g. '@lawa') when targeting by (platform, handle)."),
};

const snapshotInputFields = {
  ...accountTargetFields,
  snapshotDate: z.string().describe("Snapshot date in YYYY-MM-DD format."),
  views: nonNegInt("views").optional().describe("Total views for the day (default 0)."),
  reach: nonNegInt("reach").optional().describe("Unique accounts reached (default 0)."),
  impressions: nonNegInt("impressions").optional().describe("Total impressions (default 0)."),
  followersTotal: nonNegInt("followersTotal")
    .optional()
    .describe("Total subscribers/followers/contacts as of this date (default 0)."),
  followersDelta: signedInt("followersDelta")
    .optional()
    .describe("Net audience change for the day, positive or negative (default 0)."),
  likes: nonNegInt("likes").optional().describe("Likes/reactions for the day (default 0)."),
  comments: nonNegInt("comments").optional().describe("Comments/replies for the day (default 0)."),
  shares: nonNegInt("shares").optional().describe("Shares/retweets/forwards for the day (default 0)."),
  saves: nonNegInt("saves").optional().describe("Saves/bookmarks for the day (default 0)."),
  clicks: nonNegInt("clicks").optional().describe("Link or profile clicks for the day (default 0)."),
  watchTimeMinutes: nonNegInt("watchTimeMinutes")
    .optional()
    .describe("Watch time in minutes (default 0)."),
  messagesReceived: nonNegInt("messagesReceived")
    .optional()
    .describe("Inbound messages, e.g. WhatsApp/DM (default 0)."),
  messagesSent: nonNegInt("messagesSent")
    .optional()
    .describe("Outbound messages, e.g. WhatsApp broadcasts/DMs (default 0)."),
  estimatedRevenueCents: nonNegInt("estimatedRevenueCents")
    .optional()
    .describe("Estimated revenue in integer USD cents (default 0)."),
  extraMetrics: z
    .record(z.string(), z.unknown())
    .nullable()
    .optional()
    .describe("Optional JSON object with platform-specific extra metrics."),
  sourceAgent: z
    .string()
    .trim()
    .max(120)
    .nullable()
    .optional()
    .describe("Name of the routine agent or collector reporting this snapshot."),
  notes: z
    .string()
    .trim()
    .max(2000)
    .nullable()
    .optional()
    .describe("Optional notes or caveats for this snapshot."),
  recordedAt: z
    .number()
    .int()
    .positive()
    .optional()
    .describe("Optional collection timestamp (epoch ms)."),
};

const contentItemInputFields = {
  ...accountTargetFields,
  externalId: z
    .string()
    .min(1)
    .max(200)
    .describe("Platform-specific stable item ID (e.g. YouTube video ID, TikTok post ID)."),
  title: z.string().min(1).max(300).describe("Content title or caption headline."),
  contentType: z
    .enum(CONTENT_TYPES)
    .optional()
    .describe(
      "Content format: video, short, reel, post (default), story, broadcast, status, live, or other.",
    ),
  publishedOn: z.string().describe("Publication date in YYYY-MM-DD format."),
  url: z.string().max(1000).nullable().optional().describe("Optional canonical URL (http/https)."),
  thumbnailUrl: z
    .string()
    .max(1000)
    .nullable()
    .optional()
    .describe("Optional thumbnail URL (http/https)."),
  views: nonNegInt("views").optional().describe("Cumulative views (default 0)."),
  likes: nonNegInt("likes").optional().describe("Cumulative likes (default 0)."),
  comments: nonNegInt("comments").optional().describe("Cumulative comments (default 0)."),
  shares: nonNegInt("shares").optional().describe("Cumulative shares (default 0)."),
  saves: nonNegInt("saves").optional().describe("Cumulative saves (default 0)."),
  watchTimeMinutes: nonNegInt("watchTimeMinutes")
    .optional()
    .describe("Cumulative watch time in minutes (default 0)."),
  avgViewDurationSec: nonNegInt("avgViewDurationSec")
    .optional()
    .describe("Average view duration in seconds (default 0)."),
  impressions: nonNegInt("impressions").optional().describe("Cumulative impressions (default 0)."),
  ctrBps: nonNegInt("ctrBps")
    .optional()
    .describe("Click-through rate in basis points (e.g. 450 = 4.50%, default 0)."),
  reach: nonNegInt("reach").optional().describe("Cumulative unique reach (default 0)."),
  clicks: nonNegInt("clicks").optional().describe("Cumulative clicks (default 0)."),
  followersGained: signedInt("followersGained")
    .optional()
    .describe("Net followers/subscribers gained from this content item (default 0)."),
  extraMetrics: z
    .record(z.string(), z.unknown())
    .nullable()
    .optional()
    .describe("Optional JSON object with platform-specific extra metrics."),
  lastSyncedAt: z
    .number()
    .int()
    .positive()
    .optional()
    .describe("Optional sync timestamp (epoch ms)."),
};

/**
 * Resolves a social account owned by `userId` by `accountId` or `(platform, handle)`.
 * Throws a 404 AnalyticsError when missing so routine agents know to call `upsert_account` first.
 */
export async function resolveAccount(
  userId: string,
  target: {
    accountId?: string;
    platform?: SocialPlatform;
    handle?: string;
  },
): Promise<SocialAccount> {
  const cleanId = target.accountId?.trim();
  if (cleanId) {
    const account = await getAccount(userId, cleanId);
    if (!account) {
      throw new AnalyticsError(
        `Social account '${cleanId}' not found. Call upsert_account first.`,
        404,
      );
    }
    return account;
  }

  if (target.platform && target.handle?.trim()) {
    const normalized = normalizeHandle(target.handle);
    const account = await findAccountByPlatformHandle(
      userId,
      target.platform,
      normalized,
    );
    if (!account) {
      throw new AnalyticsError(
        `Social account (${target.platform}, ${normalized}) not found. Call upsert_account first.`,
        404,
      );
    }
    return account;
  }

  throw new AnalyticsError("Provide accountId, or both platform and handle", 400);
}

function createBatchAccountResolver(userId: string) {
  const byId = new Map<string, SocialAccount>();
  const byPlatformHandle = new Map<string, SocialAccount>();

  return async (target: {
    accountId?: string;
    platform?: SocialPlatform;
    handle?: string;
  }): Promise<SocialAccount> => {
    const cleanId = target.accountId?.trim();
    if (cleanId) {
      const cached = byId.get(cleanId);
      if (cached) return cached;
      const account = await resolveAccount(userId, { accountId: cleanId });
      byId.set(account.id, account);
      byPlatformHandle.set(`${account.platform}\0${account.handle}`, account);
      return account;
    }

    if (target.platform && target.handle?.trim()) {
      const normalized = normalizeHandle(target.handle);
      const key = `${target.platform}\0${normalized}`;
      const cached = byPlatformHandle.get(key);
      if (cached) return cached;
      const account = await resolveAccount(userId, {
        platform: target.platform,
        handle: normalized,
      });
      byId.set(account.id, account);
      byPlatformHandle.set(key, account);
      return account;
    }

    throw new AnalyticsError("Provide accountId, or both platform and handle", 400);
  };
}

export function createAnalyticsMcpServer(actor: AnalyticsMcpActor): McpServer {
  const server = new McpServer(
    { name: "potencia-analytics", version: "1.0.0" },
    {
      instructions:
        "Potencia social media analytics MCP for routine agents. Use this server to log daily social media " +
        "snapshots and content item metrics across youtube, tiktok, instagram, facebook, and whatsapp " +
        "(each optionally linked to a Dashboard Project projectSlug) without needing platform APIs, and to " +
        "read back Studio-style analytics overviews. Call list_projects to discover valid projectSlug values, " +
        "upsert_account to register or update a social account by (platform, handle), record_daily_snapshot or " +
        "record_daily_snapshots_batch for daily metrics, upsert_content_item or upsert_content_items_batch for " +
        "per-post/video stats, and get_analytics_overview for aggregated reports.",
    },
  );

  const userId = actor.userId;

  server.registerTool(
    "list_projects",
    {
      description:
        "List Dashboard Projects so agents can discover valid projectSlug values for linking social accounts.",
      inputSchema: {},
    },
    async () => {
      try {
        const projects = await listDashboardProjects();
        return ok({
          projects: projects.map((project) => ({
            slug: project.slug,
            name: project.name,
            tagline: project.tagline,
            kind: project.kind,
            youtubeChannelId: project.youtubeChannelId,
            boardId: project.boardId,
          })),
        });
      } catch (err) {
        return fail(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.registerTool(
    "list_accounts",
    {
      description:
        "List registered social media accounts for this owner, optionally filtered by platform, projectSlug, or inactive status.",
      inputSchema: {
        platform: z
          .enum(SOCIAL_PLATFORMS)
          .optional()
          .describe("Filter by platform (youtube, tiktok, instagram, facebook, whatsapp)."),
        projectSlug: z
          .string()
          .max(64)
          .optional()
          .describe("Filter by linked Dashboard Project slug."),
        includeInactive: z
          .boolean()
          .optional()
          .describe("Include inactive accounts (default false)."),
      },
    },
    async ({ platform, projectSlug, includeInactive }) => {
      try {
        const cleanProjectSlug =
          projectSlug !== undefined ? parseProjectSlug(projectSlug) : undefined;
        const accounts = await listAccounts(userId, {
          platform,
          projectSlug: cleanProjectSlug,
          activeOnly: !(includeInactive ?? false),
        });
        return ok({ accounts });
      } catch (err) {
        return fail(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.registerTool(
    "upsert_account",
    {
      description:
        "Idempotently create or update a social media account keyed by (platform, handle), optionally linked to a Dashboard Project projectSlug.",
      inputSchema: {
        platform: z
          .enum(SOCIAL_PLATFORMS)
          .describe("Platform: youtube, tiktok, instagram, facebook, or whatsapp."),
        handle: z
          .string()
          .min(1)
          .max(120)
          .describe("Account handle (e.g. '@lawa', '+5511999999999')."),
        displayName: z
          .string()
          .min(1)
          .max(120)
          .describe("Human-readable account or channel name."),
        projectSlug: z
          .string()
          .max(64)
          .nullable()
          .optional()
          .describe(
            "Optional Dashboard Project slug to link (omit on update to preserve existing; pass null to unlink).",
          ),
        profileUrl: z
          .string()
          .max(500)
          .nullable()
          .optional()
          .describe("Optional profile URL (http or https)."),
        avatarUrl: z
          .string()
          .max(500)
          .nullable()
          .optional()
          .describe("Optional avatar image URL (http or https)."),
        notes: z
          .string()
          .max(2000)
          .nullable()
          .optional()
          .describe("Optional account notes."),
        isActive: z
          .boolean()
          .optional()
          .describe("Whether the account is active (default true)."),
      },
    },
    async (args) => {
      try {
        const draft = parseAccountDraft(args);
        if (args.projectSlug === undefined) {
          delete draft.projectSlug;
        }
        const account = await upsertAccount(userId, draft);
        return ok({ account });
      } catch (err) {
        return fail(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.registerTool(
    "delete_account",
    {
      description:
        "Delete a social media account (and cascade-delete its snapshots and content items) by accountId or (platform, handle).",
      inputSchema: accountTargetFields,
    },
    async ({ accountId, platform, handle }) => {
      try {
        const account = await resolveAccount(userId, { accountId, platform, handle });
        await deleteAccount(userId, account.id);
        return ok({ deleted: account.id });
      } catch (err) {
        return fail(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.registerTool(
    "record_daily_snapshot",
    {
      description:
        "Idempotently upsert one daily metrics snapshot for an account (identified by accountId or platform + handle) on snapshotDate (YYYY-MM-DD).",
      inputSchema: snapshotInputFields,
    },
    async (args) => {
      try {
        const { accountId, platform, handle, ...metrics } = args;
        const account = await resolveAccount(userId, { accountId, platform, handle });
        const draft = parseSnapshotDraft({ ...metrics, accountId: account.id });
        const snapshot = await upsertDailySnapshot(userId, draft);
        return ok({ snapshot, account });
      } catch (err) {
        return fail(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.registerTool(
    "record_daily_snapshots_batch",
    {
      description:
        "Batch upsert an array of daily snapshots (each accepting accountId or platform + handle). Ideal for backfilling 7d/28d from a Studio screen.",
      inputSchema: {
        snapshots: z
          .array(z.object(snapshotInputFields))
          .max(500, "Batch is limited to 500 snapshots per call")
          .describe("Array of daily snapshots to upsert."),
      },
    },
    async ({ snapshots }) => {
      try {
        const resolveCached = createBatchAccountResolver(userId);
        const drafts = [];
        for (const item of snapshots) {
          const { accountId, platform, handle, ...metrics } = item;
          const account = await resolveCached({ accountId, platform, handle });
          drafts.push(parseSnapshotDraft({ ...metrics, accountId: account.id }));
        }
        const saved = await upsertDailySnapshotsBatch(userId, drafts);
        return ok({ count: saved.length, snapshots: saved });
      } catch (err) {
        return fail(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.registerTool(
    "list_daily_snapshots",
    {
      description:
        "List recorded daily snapshots with optional filtering by accountId, platform, projectSlug, startDate, endDate, and limit.",
      inputSchema: {
        accountId: z.string().min(1).max(120).optional().describe("Filter by social account ID."),
        platform: z.enum(SOCIAL_PLATFORMS).optional().describe("Filter by platform."),
        projectSlug: z
          .string()
          .max(64)
          .optional()
          .describe("Filter by Dashboard Project slug."),
        startDate: z.string().optional().describe("Inclusive start date (YYYY-MM-DD)."),
        endDate: z.string().optional().describe("Inclusive end date (YYYY-MM-DD)."),
        limit: z
          .number()
          .int()
          .min(1)
          .max(1000)
          .optional()
          .describe("Maximum number of snapshots to return."),
      },
    },
    async ({ accountId, platform, projectSlug, startDate, endDate, limit }) => {
      try {
        const cleanProjectSlug =
          projectSlug !== undefined ? parseProjectSlug(projectSlug) ?? undefined : undefined;
        const cleanStart = startDate?.trim()
          ? parseIsoDate(startDate, "startDate")
          : undefined;
        const cleanEnd = endDate?.trim() ? parseIsoDate(endDate, "endDate") : undefined;
        const rows = await listDailySnapshots(userId, {
          accountId: accountId?.trim() || undefined,
          platform,
          projectSlug: cleanProjectSlug,
          startDate: cleanStart,
          endDate: cleanEnd,
        });
        const snapshots = limit !== undefined ? rows.slice(0, limit) : rows;
        return ok({ snapshots });
      } catch (err) {
        return fail(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.registerTool(
    "upsert_content_item",
    {
      description:
        "Idempotently create or update a video, short, reel, post, story, broadcast, status, or live item keyed by (account, externalId).",
      inputSchema: contentItemInputFields,
    },
    async (args) => {
      try {
        const { accountId, platform, handle, ...item } = args;
        const account = await resolveAccount(userId, { accountId, platform, handle });
        const draft = parseContentItemDraft({ ...item, accountId: account.id });
        const contentItem = await upsertContentItem(userId, draft);
        return ok({ contentItem, account });
      } catch (err) {
        return fail(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.registerTool(
    "upsert_content_items_batch",
    {
      description:
        "Batch upsert multiple content items in one call (each accepting accountId or platform + handle).",
      inputSchema: {
        items: z
          .array(z.object(contentItemInputFields))
          .max(500, "Batch is limited to 500 content items per call")
          .describe("Array of content items to upsert."),
      },
    },
    async ({ items }) => {
      try {
        const resolveCached = createBatchAccountResolver(userId);
        const drafts = [];
        for (const entry of items) {
          const { accountId, platform, handle, ...item } = entry;
          const account = await resolveCached({ accountId, platform, handle });
          drafts.push(parseContentItemDraft({ ...item, accountId: account.id }));
        }
        const contentItems = await upsertContentItemsBatch(userId, drafts);
        return ok({ count: contentItems.length, contentItems });
      } catch (err) {
        return fail(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.registerTool(
    "list_content_items",
    {
      description:
        "List recorded content items ordered by views descending, with optional filtering by accountId, platform, projectSlug, contentType, and limit.",
      inputSchema: {
        accountId: z.string().min(1).max(120).optional().describe("Filter by social account ID."),
        platform: z.enum(SOCIAL_PLATFORMS).optional().describe("Filter by platform."),
        projectSlug: z
          .string()
          .max(64)
          .optional()
          .describe("Filter by Dashboard Project slug."),
        contentType: z.enum(CONTENT_TYPES).optional().describe("Filter by content format."),
        limit: z
          .number()
          .int()
          .min(1)
          .max(500)
          .optional()
          .describe("Maximum number of content items to return (1..500)."),
      },
    },
    async ({ accountId, platform, projectSlug, contentType, limit }) => {
      try {
        const cleanProjectSlug =
          projectSlug !== undefined ? parseProjectSlug(projectSlug) ?? undefined : undefined;
        const contentItems = await listContentItems(userId, {
          accountId: accountId?.trim() || undefined,
          platform,
          projectSlug: cleanProjectSlug,
          contentType,
          limit,
        });
        return ok({ contentItems });
      } catch (err) {
        return fail(err instanceof Error ? err.message : String(err));
      }
    },
  );

  server.registerTool(
    "get_analytics_overview",
    {
      description:
        "Compute Studio-style social media analytics overview: KPIs with period deltas, daily series, platform breakdown, account summaries, and top content.",
      inputSchema: {
        platform: z
          .enum(["all", ...SOCIAL_PLATFORMS])
          .optional()
          .describe("Filter by platform or 'all' (default 'all')."),
        projectSlug: z
          .string()
          .max(64)
          .optional()
          .describe("Filter by Dashboard Project slug."),
        accountId: z
          .string()
          .min(1)
          .max(120)
          .optional()
          .describe("Filter by social account ID."),
        range: z
          .enum(DATE_RANGES)
          .optional()
          .describe("Date range window: 7d, 28d (default), 90d, 365d, or all."),
        asOf: z
          .string()
          .optional()
          .describe("Anchor date in YYYY-MM-DD format (defaults to today in America/Sao_Paulo)."),
      },
    },
    async ({ platform, projectSlug, accountId, range, asOf }) => {
      try {
        const query = parseAnalyticsQuery({
          platform,
          projectSlug,
          accountId,
          range,
          asOf,
        });
        const screen = await loadAnalyticsScreen(userId, query);
        return ok({
          storageConfigured: screen.storageConfigured,
          projects: screen.projects,
          accounts: screen.accounts,
          report: screen.report,
        });
      } catch (err) {
        return fail(err instanceof Error ? err.message : String(err));
      }
    },
  );

  return server;
}
