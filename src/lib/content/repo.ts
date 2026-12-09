import "server-only";
import { d1Batch, d1Query } from "@/lib/db/d1-http";
import { listDashboardProjects } from "@/lib/projects/registry";
import {
  computeEngagementRatePercent,
  dedupeLatestInsights,
} from "./insights";
import {
  isValidAttachmentKind,
  isValidAttachmentRole,
  isValidContentStatus,
  isValidGeneratorTool,
  isValidInsightSource,
  isValidMediaType,
  isValidReviewAuthorType,
  isValidReviewMessageKind,
  isValidReviewMessageStatus,
  isValidSocialPlatform,
  type AttachmentKind,
  type AttachmentRole,
  type ContentAttachment,
  type ContentInsight,
  type ContentItem,
  type ContentItemWithStats,
  type ContentReviewMessage,
  type ContentStatus,
  type CreateContentAttachmentInput,
  type CreateContentItemInput,
  type CreateInsightInput,
  type CreateReviewMessageInput,
  type GeneratorTool,
  type InsightSource,
  type MediaType,
  type PendingFixItem,
  type ReviewAuthorType,
  type ReviewMessageKind,
  type ReviewMessageStatus,
  type SocialPlatform,
  type UpdateContentItemInput,
} from "./types";

type ContentItemDbRow = {
  id: string;
  project_slug: string;
  title: string;
  description: string | null;
  media_type: string;
  status: string;
  generator_tool: string;
  media_url: string | null;
  r2_key: string | null;
  thumbnail_url: string | null;
  duration_seconds: number | null;
  target_platforms_json: string;
  caption: string | null;
  tags_json: string;
  scheduled_for: number | null;
  published_at: number | null;
  published_url: string | null;
  external_post_ids_json: string;
  source_prompt: string | null;
  created_by: string | null;
  created_at: number;
  updated_at: number;
  open_fix_count?: number;
  message_count?: number;
  attachment_count?: number;
};

type ContentAttachmentDbRow = {
  id: string;
  content_item_id: string;
  kind: string;
  role: string;
  title: string;
  notes: string | null;
  text_content: string | null;
  file_url: string | null;
  r2_key: string | null;
  file_name: string | null;
  content_type: string | null;
  size_bytes: number | null;
  created_by: string | null;
  created_at: number;
};

type ReviewMessageDbRow = {
  id: string;
  content_item_id: string;
  author_type: string;
  author_name: string;
  kind: string;
  body: string;
  clip_start_sec: number | null;
  clip_end_sec: number | null;
  clip_label: string | null;
  status: string;
  resolved_at: number | null;
  resolved_by: string | null;
  created_by: string | null;
  created_at: number;
};

type PendingFixDbRow = ReviewMessageDbRow & {
  item_title: string;
  project_slug: string;
  media_url: string | null;
  generator_tool: string;
  item_status: string;
};

type InsightDbRow = {
  id: string;
  content_item_id: string;
  platform: string;
  source: string;
  external_post_id: string | null;
  recorded_at: number;
  views: number;
  likes: number;
  comments: number;
  shares: number;
  saves: number;
  watch_time_seconds: number;
  avg_view_duration_seconds: number | null;
  ctr_percent: number | null;
  followers_gained: number;
  notes: string | null;
  raw_payload_json: string | null;
  created_by: string | null;
  created_at: number;
};

export interface ContentProjectOption {
  slug: string;
  name: string;
  tagline?: string;
}

export function contentStorageConfigured(): boolean {
  return Boolean(
    process.env.CLOUDFLARE_ACCOUNT_ID?.trim() &&
      process.env.D1_DATABASE_ID?.trim() &&
      process.env.CLOUDFLARE_API_TOKEN?.trim(),
  );
}

let schemaBootstrapped = false;

export async function ensureContentSchema(): Promise<void> {
  if (schemaBootstrapped || !contentStorageConfigured()) return;

  await d1Batch([
    {
      sql: `CREATE TABLE IF NOT EXISTS content_items (
        id TEXT PRIMARY KEY NOT NULL,
        project_slug TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT,
        media_type TEXT NOT NULL DEFAULT 'video',
        status TEXT NOT NULL DEFAULT 'in_review',
        generator_tool TEXT NOT NULL DEFAULT 'other',
        media_url TEXT,
        r2_key TEXT,
        thumbnail_url TEXT,
        duration_seconds REAL,
        target_platforms_json TEXT NOT NULL DEFAULT '[]',
        caption TEXT,
        tags_json TEXT NOT NULL DEFAULT '[]',
        scheduled_for INTEGER,
        published_at INTEGER,
        published_url TEXT,
        external_post_ids_json TEXT NOT NULL DEFAULT '{}',
        source_prompt TEXT,
        created_by TEXT REFERENCES user(id) ON DELETE SET NULL,
        created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
        updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
      )`,
    },
    {
      sql: `CREATE TABLE IF NOT EXISTS content_review_messages (
        id TEXT PRIMARY KEY NOT NULL,
        content_item_id TEXT NOT NULL REFERENCES content_items(id) ON DELETE CASCADE,
        author_type TEXT NOT NULL DEFAULT 'human',
        author_name TEXT NOT NULL,
        kind TEXT NOT NULL DEFAULT 'comment',
        body TEXT NOT NULL,
        clip_start_sec REAL,
        clip_end_sec REAL,
        clip_label TEXT,
        status TEXT NOT NULL DEFAULT 'open',
        resolved_at INTEGER,
        resolved_by TEXT,
        created_by TEXT REFERENCES user(id) ON DELETE SET NULL,
        created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
      )`,
    },
    {
      sql: `CREATE TABLE IF NOT EXISTS content_insights (
        id TEXT PRIMARY KEY NOT NULL,
        content_item_id TEXT NOT NULL REFERENCES content_items(id) ON DELETE CASCADE,
        platform TEXT NOT NULL,
        source TEXT NOT NULL DEFAULT 'manual',
        external_post_id TEXT,
        recorded_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
        views INTEGER NOT NULL DEFAULT 0,
        likes INTEGER NOT NULL DEFAULT 0,
        comments INTEGER NOT NULL DEFAULT 0,
        shares INTEGER NOT NULL DEFAULT 0,
        saves INTEGER NOT NULL DEFAULT 0,
        watch_time_seconds INTEGER NOT NULL DEFAULT 0,
        avg_view_duration_seconds REAL,
        ctr_percent REAL,
        followers_gained INTEGER NOT NULL DEFAULT 0,
        notes TEXT,
        raw_payload_json TEXT,
        created_by TEXT REFERENCES user(id) ON DELETE SET NULL,
        created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
      )`,
    },
    {
      sql: `CREATE TABLE IF NOT EXISTS content_attachments (
        id TEXT PRIMARY KEY NOT NULL,
        content_item_id TEXT NOT NULL REFERENCES content_items(id) ON DELETE CASCADE,
        kind TEXT NOT NULL DEFAULT 'file',
        role TEXT NOT NULL DEFAULT 'reference',
        title TEXT NOT NULL,
        notes TEXT,
        text_content TEXT,
        file_url TEXT,
        r2_key TEXT,
        file_name TEXT,
        content_type TEXT,
        size_bytes INTEGER,
        created_by TEXT REFERENCES user(id) ON DELETE SET NULL,
        created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
      )`,
    },
    {
      sql: `CREATE INDEX IF NOT EXISTS idx_content_items_project_slug ON content_items(project_slug)`,
    },
    {
      sql: `CREATE INDEX IF NOT EXISTS idx_content_items_status ON content_items(status)`,
    },
    {
      sql: `CREATE INDEX IF NOT EXISTS idx_content_items_scheduled_for ON content_items(scheduled_for)`,
    },
    {
      sql: `CREATE INDEX IF NOT EXISTS idx_content_items_created_at ON content_items(created_at DESC)`,
    },
    {
      sql: `CREATE INDEX IF NOT EXISTS idx_content_review_item ON content_review_messages(content_item_id, created_at ASC)`,
    },
    {
      sql: `CREATE INDEX IF NOT EXISTS idx_content_review_status ON content_review_messages(status, kind)`,
    },
    {
      sql: `CREATE INDEX IF NOT EXISTS idx_content_insights_item ON content_insights(content_item_id, recorded_at DESC)`,
    },
    {
      sql: `CREATE INDEX IF NOT EXISTS idx_content_insights_platform ON content_insights(platform, recorded_at DESC)`,
    },
    {
      sql: `CREATE INDEX IF NOT EXISTS idx_content_insights_recorded_at ON content_insights(recorded_at DESC)`,
    },
    {
      sql: `CREATE INDEX IF NOT EXISTS idx_content_attachments_item ON content_attachments(content_item_id, created_at ASC)`,
    },
  ]);

  schemaBootstrapped = true;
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

function normalizeNonNegativeNullableNumber(
  val: unknown,
  fieldName: string,
): number | null {
  if (val == null) return null;
  if (typeof val !== "number" || !Number.isFinite(val) || val < 0) {
    throw new Error(`${fieldName} must be a non-negative finite number`);
  }
  return val;
}

function normalizeNullableEpochMs(
  val: unknown,
  fieldName: string,
): number | null {
  if (val == null) return null;
  if (typeof val !== "number" || !Number.isFinite(val)) {
    throw new Error(`${fieldName} must be a finite epoch timestamp in ms`);
  }
  return Math.trunc(val);
}

function normalizeNonNegativeInt(val: unknown, fieldName: string): number {
  if (val == null) return 0;
  if (typeof val !== "number" || !Number.isFinite(val) || val < 0) {
    throw new Error(`${fieldName} must be a non-negative number`);
  }
  return Math.trunc(val);
}

function normalizeInteger(val: unknown, fieldName: string): number {
  if (val == null) return 0;
  if (typeof val !== "number" || !Number.isFinite(val)) {
    throw new Error(`${fieldName} must be a finite number`);
  }
  return Math.trunc(val);
}

function parseTargetPlatformsJson(raw: string | null | undefined): SocialPlatform[] {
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

function parseExternalPostIdsJson(
  raw: string | null | undefined,
): Partial<Record<SocialPlatform, string>> {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    const out: Partial<Record<SocialPlatform, string>> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (isValidSocialPlatform(key) && typeof value === "string") {
        const trimmed = value.trim();
        if (trimmed) out[key] = trimmed;
      }
    }
    return out;
  } catch {
    return {};
  }
}

function normalizeTargetPlatformsInput(
  platforms: SocialPlatform[] | undefined,
): SocialPlatform[] {
  if (!platforms) return [];
  const seen = new Set<SocialPlatform>();
  for (const p of platforms) {
    if (!isValidSocialPlatform(p)) {
      throw new Error(`Invalid social platform '${String(p)}'`);
    }
    seen.add(p);
  }
  return Array.from(seen);
}

function normalizeTagsInput(tags: string[] | undefined): string[] {
  if (!tags) return [];
  const seen = new Set<string>();
  for (const tag of tags) {
    if (typeof tag !== "string") continue;
    const trimmed = tag.trim();
    if (trimmed) seen.add(trimmed);
  }
  return Array.from(seen);
}

function normalizeExternalPostIdsInput(
  map: Partial<Record<SocialPlatform, string>> | undefined,
): Partial<Record<SocialPlatform, string>> {
  if (!map) return {};
  const out: Partial<Record<SocialPlatform, string>> = {};
  for (const [key, value] of Object.entries(map)) {
    if (!isValidSocialPlatform(key)) {
      throw new Error(`Invalid social platform '${key}' in externalPostIds`);
    }
    if (typeof value === "string") {
      const trimmed = value.trim();
      if (trimmed) out[key] = trimmed;
    }
  }
  return out;
}

export function mapContentItemRow(row: ContentItemDbRow): ContentItem {
  const mediaType: MediaType = isValidMediaType(row.media_type)
    ? row.media_type
    : "video";
  const status: ContentStatus = isValidContentStatus(row.status)
    ? row.status
    : "in_review";
  const generatorTool: GeneratorTool = isValidGeneratorTool(row.generator_tool)
    ? row.generator_tool
    : "other";

  return {
    id: row.id,
    projectSlug: row.project_slug,
    title: row.title,
    description: row.description ?? null,
    mediaType,
    status,
    generatorTool,
    mediaUrl: row.media_url ?? null,
    r2Key: row.r2_key ?? null,
    thumbnailUrl: row.thumbnail_url ?? null,
    durationSeconds: toNullableNumber(row.duration_seconds),
    targetPlatforms: parseTargetPlatformsJson(row.target_platforms_json),
    caption: row.caption ?? null,
    tags: parseTagsJson(row.tags_json),
    scheduledFor: toNullableNumber(row.scheduled_for),
    publishedAt: toNullableNumber(row.published_at),
    publishedUrl: row.published_url ?? null,
    externalPostIds: parseExternalPostIdsJson(row.external_post_ids_json),
    sourcePrompt: row.source_prompt ?? null,
    createdBy: row.created_by ?? null,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
}

export function mapReviewMessageRow(
  row: ReviewMessageDbRow,
): ContentReviewMessage {
  const authorType: ReviewAuthorType = isValidReviewAuthorType(row.author_type)
    ? row.author_type
    : "human";
  const kind: ReviewMessageKind = isValidReviewMessageKind(row.kind)
    ? row.kind
    : "comment";
  const status: ReviewMessageStatus = isValidReviewMessageStatus(row.status)
    ? row.status
    : "open";

  return {
    id: row.id,
    contentItemId: row.content_item_id,
    authorType,
    authorName: row.author_name,
    kind,
    body: row.body,
    clipStartSec: toNullableNumber(row.clip_start_sec),
    clipEndSec: toNullableNumber(row.clip_end_sec),
    clipLabel: row.clip_label ?? null,
    status,
    resolvedAt: toNullableNumber(row.resolved_at),
    resolvedBy: row.resolved_by ?? null,
    createdBy: row.created_by ?? null,
    createdAt: Number(row.created_at),
  };
}

export function mapPendingFixRow(row: PendingFixDbRow): PendingFixItem {
  const message = mapReviewMessageRow(row);
  const generatorTool: GeneratorTool = isValidGeneratorTool(row.generator_tool)
    ? row.generator_tool
    : "other";
  const itemStatus: ContentStatus = isValidContentStatus(row.item_status)
    ? row.item_status
    : "in_review";

  return {
    ...message,
    itemTitle: row.item_title,
    projectSlug: row.project_slug,
    mediaUrl: row.media_url ?? null,
    generatorTool,
    itemStatus,
  };
}

export function mapInsightRow(row: InsightDbRow): ContentInsight {
  const platform: SocialPlatform = isValidSocialPlatform(row.platform)
    ? row.platform
    : "youtube";
  const source: InsightSource = isValidInsightSource(row.source)
    ? row.source
    : "manual";

  return {
    id: row.id,
    contentItemId: row.content_item_id,
    platform,
    source,
    externalPostId: row.external_post_id ?? null,
    recordedAt: Number(row.recorded_at),
    views: Number(row.views ?? 0),
    likes: Number(row.likes ?? 0),
    comments: Number(row.comments ?? 0),
    shares: Number(row.shares ?? 0),
    saves: Number(row.saves ?? 0),
    watchTimeSeconds: Number(row.watch_time_seconds ?? 0),
    avgViewDurationSeconds: toNullableNumber(row.avg_view_duration_seconds),
    ctrPercent: toNullableNumber(row.ctr_percent),
    followersGained: Number(row.followers_gained ?? 0),
    notes: row.notes ?? null,
    rawPayloadJson: row.raw_payload_json ?? null,
    createdBy: row.created_by ?? null,
    createdAt: Number(row.created_at),
  };
}

export function mapContentAttachmentRow(
  row: ContentAttachmentDbRow,
): ContentAttachment {
  const kind: AttachmentKind = isValidAttachmentKind(row.kind)
    ? row.kind
    : "file";
  const role: AttachmentRole = isValidAttachmentRole(row.role)
    ? row.role
    : "reference";

  return {
    id: row.id,
    contentItemId: row.content_item_id,
    kind,
    role,
    title: row.title,
    notes: row.notes ?? null,
    textContent: row.text_content ?? null,
    fileUrl: row.file_url ?? null,
    r2Key: row.r2_key ?? null,
    fileName: row.file_name ?? null,
    contentType: row.content_type ?? null,
    sizeBytes: toNullableNumber(row.size_bytes),
    createdBy: row.created_by ?? null,
    createdAt: Number(row.created_at),
  };
}

export async function listAvailableContentProjects(): Promise<
  ContentProjectOption[]
> {
  let registryProjects: Awaited<ReturnType<typeof listDashboardProjects>> = [];
  try {
    registryProjects = await listDashboardProjects();
  } catch (err) {
    console.error("[content] failed to list dashboard projects", err);
  }
  const bySlug = new Map<string, ContentProjectOption>();

  for (const p of registryProjects) {
    bySlug.set(p.slug, {
      slug: p.slug,
      name: p.name,
      tagline: p.tagline,
    });
  }

  if (contentStorageConfigured()) {
    try {
      const { results } = await d1Query<{
        slug: string;
        name: string;
        description: string | null;
      }>(`SELECT slug, name, description FROM apps ORDER BY created_at ASC`);
      for (const row of results) {
        if (row.slug && !bySlug.has(row.slug)) {
          bySlug.set(row.slug, {
            slug: row.slug,
            name: row.name || row.slug,
            tagline: row.description ?? undefined,
          });
        }
      }
    } catch {
      // Fall back to static registry if apps table query fails
    }
  }

  return Array.from(bySlug.values());
}

async function fetchInsightsForItemIds(
  itemIds: string[],
): Promise<ContentInsight[]> {
  if (itemIds.length === 0) return [];

  const chunkSize = 50;
  const allRows: InsightDbRow[] = [];

  for (let i = 0; i < itemIds.length; i += chunkSize) {
    const chunk = itemIds.slice(i, i + chunkSize);
    const placeholders = chunk.map(() => "?").join(", ");
    const { results } = await d1Query<InsightDbRow>(
      `SELECT * FROM content_insights
       WHERE content_item_id IN (${placeholders})
       ORDER BY recorded_at DESC, created_at DESC`,
      chunk,
    );
    allRows.push(...results);
  }

  return allRows.map(mapInsightRow);
}

export async function listContentItems(filters?: {
  projectSlug?: string;
  status?: ContentStatus;
  platform?: SocialPlatform;
  mediaType?: MediaType;
  hasOpenFixes?: boolean;
  search?: string;
}): Promise<ContentItemWithStats[]> {
  await ensureContentSchema();

  const whereClauses: string[] = [];
  const params: unknown[] = [];

  if (filters?.projectSlug && filters.projectSlug !== "all") {
    whereClauses.push("ci.project_slug = ?");
    params.push(filters.projectSlug.trim());
  }

  if (filters?.status && isValidContentStatus(filters.status)) {
    whereClauses.push("ci.status = ?");
    params.push(filters.status);
  }

  if (filters?.mediaType && isValidMediaType(filters.mediaType)) {
    whereClauses.push("ci.media_type = ?");
    params.push(filters.mediaType);
  }

  if (filters?.platform && isValidSocialPlatform(filters.platform)) {
    whereClauses.push(
      `json_valid(ci.target_platforms_json) AND EXISTS (SELECT 1 FROM json_each(ci.target_platforms_json) je WHERE je.value = ?)`,
    );
    params.push(filters.platform);
  }

  if (filters?.hasOpenFixes === true) {
    whereClauses.push(
      `EXISTS (SELECT 1 FROM content_review_messages crm WHERE crm.content_item_id = ci.id AND crm.kind = 'change_request' AND crm.status = 'open')`,
    );
  } else if (filters?.hasOpenFixes === false) {
    whereClauses.push(
      `NOT EXISTS (SELECT 1 FROM content_review_messages crm WHERE crm.content_item_id = ci.id AND crm.kind = 'change_request' AND crm.status = 'open')`,
    );
  }

  if (filters?.search && filters.search.trim()) {
    const q = `%${filters.search.trim().toLowerCase()}%`;
    whereClauses.push(
      `(LOWER(ci.title) LIKE ? OR LOWER(COALESCE(ci.description, '')) LIKE ? OR LOWER(COALESCE(ci.caption, '')) LIKE ? OR LOWER(COALESCE(ci.source_prompt, '')) LIKE ? OR LOWER(ci.tags_json) LIKE ? OR LOWER(ci.project_slug) LIKE ?)`,
    );
    params.push(q, q, q, q, q, q);
  }

  const whereSql =
    whereClauses.length > 0 ? `WHERE ${whereClauses.join(" AND ")}` : "";

  const sql = `
    SELECT
      ci.*,
      (SELECT COUNT(*) FROM content_review_messages crm WHERE crm.content_item_id = ci.id AND crm.kind = 'change_request' AND crm.status = 'open') AS open_fix_count,
      (SELECT COUNT(*) FROM content_review_messages crm WHERE crm.content_item_id = ci.id) AS message_count,
      (SELECT COUNT(*) FROM content_attachments ca WHERE ca.content_item_id = ci.id) AS attachment_count
    FROM content_items ci
    ${whereSql}
    ORDER BY COALESCE(ci.scheduled_for, ci.updated_at, ci.created_at) DESC, ci.created_at DESC
  `;

  const { results } = await d1Query<ContentItemDbRow>(sql, params);
  if (results.length === 0) return [];

  const insights = await fetchInsightsForItemIds(results.map((r) => r.id));
  const latestSnapshots = dedupeLatestInsights(insights);

  const statsByItem = new Map<
    string,
    {
      views: number;
      likes: number;
      comments: number;
      shares: number;
      saves: number;
    }
  >();

  for (const snap of latestSnapshots) {
    const bucket = statsByItem.get(snap.contentItemId) ?? {
      views: 0,
      likes: 0,
      comments: 0,
      shares: 0,
      saves: 0,
    };
    bucket.views += snap.views;
    bucket.likes += snap.likes;
    bucket.comments += snap.comments;
    bucket.shares += snap.shares;
    bucket.saves += snap.saves;
    statsByItem.set(snap.contentItemId, bucket);
  }

  return results.map((row) => {
    const base = mapContentItemRow(row);
    const agg = statsByItem.get(row.id) ?? {
      views: 0,
      likes: 0,
      comments: 0,
      shares: 0,
      saves: 0,
    };
    return {
      ...base,
      openFixCount: Number(row.open_fix_count ?? 0),
      messageCount: Number(row.message_count ?? 0),
      attachmentCount: Number(row.attachment_count ?? 0),
      latestViews: agg.views,
      latestLikes: agg.likes,
      latestEngagementRate: computeEngagementRatePercent(agg),
    };
  });
}

export async function getContentItemById(
  id: string,
): Promise<ContentItem | null> {
  await ensureContentSchema();

  const { results } = await d1Query<ContentItemDbRow>(
    `SELECT * FROM content_items WHERE id = ? LIMIT 1`,
    [id],
  );
  return results[0] ? mapContentItemRow(results[0]) : null;
}

export async function createContentItem(
  input: CreateContentItemInput,
  createdBy?: string | null,
): Promise<ContentItem> {
  await ensureContentSchema();

  const title = input.title?.trim();
  if (!title) {
    throw new Error("Content item title is required");
  }
  const projectSlug = input.projectSlug?.trim();
  if (!projectSlug) {
    throw new Error("Project slug is required");
  }

  const mediaType: MediaType =
    input.mediaType !== undefined ? input.mediaType : "video";
  if (!isValidMediaType(mediaType)) {
    throw new Error(`Invalid mediaType '${String(input.mediaType)}'`);
  }

  const status: ContentStatus =
    input.status !== undefined ? input.status : "in_review";
  if (!isValidContentStatus(status)) {
    throw new Error(`Invalid status '${String(input.status)}'`);
  }

  const generatorTool: GeneratorTool =
    input.generatorTool !== undefined ? input.generatorTool : "other";
  if (!isValidGeneratorTool(generatorTool)) {
    throw new Error(`Invalid generatorTool '${String(input.generatorTool)}'`);
  }

  const durationSeconds = normalizeNonNegativeNullableNumber(
    input.durationSeconds,
    "durationSeconds",
  );
  const scheduledFor = normalizeNullableEpochMs(
    input.scheduledFor,
    "scheduledFor",
  );
  const publishedAt = normalizeNullableEpochMs(
    input.publishedAt,
    "publishedAt",
  );
  const targetPlatforms = normalizeTargetPlatformsInput(input.targetPlatforms);
  const tags = normalizeTagsInput(input.tags);
  const externalPostIds = normalizeExternalPostIdsInput(input.externalPostIds);

  const id = `ci_${crypto.randomUUID()}`;
  const now = Date.now();

  await d1Query(
    `INSERT INTO content_items (
      id, project_slug, title, description, media_type, status, generator_tool,
      media_url, r2_key, thumbnail_url, duration_seconds,
      target_platforms_json, caption, tags_json,
      scheduled_for, published_at, published_url, external_post_ids_json,
      source_prompt, created_by, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      projectSlug,
      title,
      cleanOptionalText(input.description),
      mediaType,
      status,
      generatorTool,
      cleanOptionalText(input.mediaUrl),
      cleanOptionalText(input.r2Key),
      cleanOptionalText(input.thumbnailUrl),
      durationSeconds,
      JSON.stringify(targetPlatforms),
      cleanOptionalText(input.caption),
      JSON.stringify(tags),
      scheduledFor,
      publishedAt,
      cleanOptionalText(input.publishedUrl),
      JSON.stringify(externalPostIds),
      cleanOptionalText(input.sourcePrompt),
      createdBy ?? null,
      now,
      now,
    ],
  );

  const created = await getContentItemById(id);
  if (!created) {
    throw new Error("Failed to load newly created content item");
  }
  return created;
}

export async function updateContentItem(
  id: string,
  input: UpdateContentItemInput,
): Promise<ContentItem> {
  await ensureContentSchema();

  const existing = await getContentItemById(id);
  if (!existing) {
    throw new Error("Content item not found");
  }

  const nextTitle =
    input.title !== undefined ? input.title.trim() : existing.title;
  if (!nextTitle) {
    throw new Error("Content item title cannot be empty");
  }

  const nextProjectSlug =
    input.projectSlug !== undefined
      ? input.projectSlug.trim()
      : existing.projectSlug;
  if (!nextProjectSlug) {
    throw new Error("Project slug cannot be empty");
  }

  let nextMediaType = existing.mediaType;
  if (input.mediaType !== undefined) {
    if (!isValidMediaType(input.mediaType)) {
      throw new Error(`Invalid mediaType '${String(input.mediaType)}'`);
    }
    nextMediaType = input.mediaType;
  }

  let nextStatus = existing.status;
  if (input.status !== undefined) {
    if (!isValidContentStatus(input.status)) {
      throw new Error(`Invalid status '${String(input.status)}'`);
    }
    nextStatus = input.status;
  }

  let nextGeneratorTool = existing.generatorTool;
  if (input.generatorTool !== undefined) {
    if (!isValidGeneratorTool(input.generatorTool)) {
      throw new Error(
        `Invalid generatorTool '${String(input.generatorTool)}'`,
      );
    }
    nextGeneratorTool = input.generatorTool;
  }

  const nextDescription =
    input.description !== undefined
      ? cleanOptionalText(input.description)
      : existing.description;
  const nextMediaUrl =
    input.mediaUrl !== undefined
      ? cleanOptionalText(input.mediaUrl)
      : existing.mediaUrl;
  const nextR2Key =
    input.r2Key !== undefined ? cleanOptionalText(input.r2Key) : existing.r2Key;
  const nextThumbnailUrl =
    input.thumbnailUrl !== undefined
      ? cleanOptionalText(input.thumbnailUrl)
      : existing.thumbnailUrl;
  const nextDurationSeconds =
    input.durationSeconds !== undefined
      ? normalizeNonNegativeNullableNumber(
          input.durationSeconds,
          "durationSeconds",
        )
      : existing.durationSeconds;
  const nextTargetPlatforms =
    input.targetPlatforms !== undefined
      ? normalizeTargetPlatformsInput(input.targetPlatforms)
      : existing.targetPlatforms;
  const nextCaption =
    input.caption !== undefined
      ? cleanOptionalText(input.caption)
      : existing.caption;
  const nextTags =
    input.tags !== undefined ? normalizeTagsInput(input.tags) : existing.tags;
  const nextScheduledFor =
    input.scheduledFor !== undefined
      ? normalizeNullableEpochMs(input.scheduledFor, "scheduledFor")
      : existing.scheduledFor;
  const nextPublishedAt =
    input.publishedAt !== undefined
      ? normalizeNullableEpochMs(input.publishedAt, "publishedAt")
      : existing.publishedAt;
  const nextPublishedUrl =
    input.publishedUrl !== undefined
      ? cleanOptionalText(input.publishedUrl)
      : existing.publishedUrl;
  const nextExternalPostIds =
    input.externalPostIds !== undefined
      ? normalizeExternalPostIdsInput(input.externalPostIds)
      : existing.externalPostIds;
  const nextSourcePrompt =
    input.sourcePrompt !== undefined
      ? cleanOptionalText(input.sourcePrompt)
      : existing.sourcePrompt;

  const now = Date.now();

  await d1Query(
    `UPDATE content_items
     SET project_slug = ?,
         title = ?,
         description = ?,
         media_type = ?,
         status = ?,
         generator_tool = ?,
         media_url = ?,
         r2_key = ?,
         thumbnail_url = ?,
         duration_seconds = ?,
         target_platforms_json = ?,
         caption = ?,
         tags_json = ?,
         scheduled_for = ?,
         published_at = ?,
         published_url = ?,
         external_post_ids_json = ?,
         source_prompt = ?,
         updated_at = ?
     WHERE id = ?`,
    [
      nextProjectSlug,
      nextTitle,
      nextDescription,
      nextMediaType,
      nextStatus,
      nextGeneratorTool,
      nextMediaUrl,
      nextR2Key,
      nextThumbnailUrl,
      nextDurationSeconds,
      JSON.stringify(nextTargetPlatforms),
      nextCaption,
      JSON.stringify(nextTags),
      nextScheduledFor,
      nextPublishedAt,
      nextPublishedUrl,
      JSON.stringify(nextExternalPostIds),
      nextSourcePrompt,
      now,
      id,
    ],
  );

  const updated = await getContentItemById(id);
  if (!updated) {
    throw new Error("Failed to load updated content item");
  }
  return updated;
}

export async function deleteContentItem(id: string): Promise<boolean> {
  await ensureContentSchema();

  const existing = await getContentItemById(id);
  if (!existing) return false;

  await d1Batch([
    {
      sql: `DELETE FROM content_review_messages WHERE content_item_id = ?`,
      params: [id],
    },
    {
      sql: `DELETE FROM content_insights WHERE content_item_id = ?`,
      params: [id],
    },
    {
      sql: `DELETE FROM content_attachments WHERE content_item_id = ?`,
      params: [id],
    },
    {
      sql: `DELETE FROM content_items WHERE id = ?`,
      params: [id],
    },
  ]);

  return true;
}

export async function listReviewMessages(
  contentItemId: string,
): Promise<ContentReviewMessage[]> {
  await ensureContentSchema();

  const { results } = await d1Query<ReviewMessageDbRow>(
    `SELECT * FROM content_review_messages
     WHERE content_item_id = ?
     ORDER BY created_at ASC, id ASC`,
    [contentItemId],
  );
  return results.map(mapReviewMessageRow);
}

export async function addReviewMessage(
  input: CreateReviewMessageInput,
  createdBy?: string | null,
): Promise<{ message: ContentReviewMessage; item: ContentItem }> {
  await ensureContentSchema();

  const item = await getContentItemById(input.contentItemId);
  if (!item) {
    throw new Error("Content item not found");
  }

  const authorName = input.authorName?.trim();
  if (!authorName) {
    throw new Error("authorName is required");
  }

  const body = input.body?.trim();
  if (!body) {
    throw new Error("Review message body is required");
  }

  const authorType: ReviewAuthorType =
    input.authorType !== undefined ? input.authorType : "human";
  if (!isValidReviewAuthorType(authorType)) {
    throw new Error(`Invalid authorType '${String(input.authorType)}'`);
  }

  const kind: ReviewMessageKind =
    input.kind !== undefined ? input.kind : "comment";
  if (!isValidReviewMessageKind(kind)) {
    throw new Error(`Invalid review message kind '${String(input.kind)}'`);
  }

  const clipStartSec = normalizeNonNegativeNullableNumber(
    input.clipStartSec,
    "clipStartSec",
  );
  const clipEndSec = normalizeNonNegativeNullableNumber(
    input.clipEndSec,
    "clipEndSec",
  );
  if (
    clipStartSec != null &&
    clipEndSec != null &&
    clipEndSec < clipStartSec
  ) {
    throw new Error("clipEndSec cannot be less than clipStartSec");
  }

  let nextItemStatus: ContentStatus | null = null;
  if (input.autoTransitionStatus !== false) {
    if (
      kind === "change_request" &&
      (item.status === "in_review" || item.status === "ready")
    ) {
      nextItemStatus = "changes_requested";
    } else if (
      kind === "approval" &&
      (item.status === "in_review" || item.status === "changes_requested")
    ) {
      nextItemStatus = "ready";
    }
  }

  const id = `crm_${crypto.randomUUID()}`;
  const now = Date.now();

  const statements: { sql: string; params: unknown[] }[] = [
    {
      sql: `INSERT INTO content_review_messages (
        id, content_item_id, author_type, author_name, kind, body,
        clip_start_sec, clip_end_sec, clip_label, status,
        resolved_at, resolved_by, created_by, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', NULL, NULL, ?, ?)`,
      params: [
        id,
        input.contentItemId,
        authorType,
        authorName,
        kind,
        body,
        clipStartSec,
        clipEndSec,
        cleanOptionalText(input.clipLabel),
        createdBy ?? null,
        now,
      ],
    },
  ];

  if (nextItemStatus !== null) {
    statements.push({
      sql: `UPDATE content_items SET status = ?, updated_at = ? WHERE id = ?`,
      params: [nextItemStatus, now, input.contentItemId],
    });
  }

  await d1Batch(statements);

  const { results: msgRows } = await d1Query<ReviewMessageDbRow>(
    `SELECT * FROM content_review_messages WHERE id = ? LIMIT 1`,
    [id],
  );
  const updatedItem = await getContentItemById(input.contentItemId);
  if (!msgRows[0] || !updatedItem) {
    throw new Error("Failed to load created review message");
  }

  return {
    message: mapReviewMessageRow(msgRows[0]),
    item: updatedItem,
  };
}

export async function resolveReviewMessage(
  messageId: string,
  opts: { resolved: boolean; resolvedBy: string },
): Promise<ContentReviewMessage> {
  await ensureContentSchema();

  const { results: existingRows } = await d1Query<ReviewMessageDbRow>(
    `SELECT * FROM content_review_messages WHERE id = ? LIMIT 1`,
    [messageId],
  );
  if (!existingRows[0]) {
    throw new Error("Review message not found");
  }

  const nextStatus: ReviewMessageStatus = opts.resolved ? "resolved" : "open";
  const resolvedAt = opts.resolved ? Date.now() : null;
  const resolvedBy = opts.resolved ? cleanOptionalText(opts.resolvedBy) : null;

  await d1Query(
    `UPDATE content_review_messages
     SET status = ?, resolved_at = ?, resolved_by = ?
     WHERE id = ?`,
    [nextStatus, resolvedAt, resolvedBy, messageId],
  );

  const { results: updatedRows } = await d1Query<ReviewMessageDbRow>(
    `SELECT * FROM content_review_messages WHERE id = ? LIMIT 1`,
    [messageId],
  );
  if (!updatedRows[0]) {
    throw new Error("Failed to load updated review message");
  }
  return mapReviewMessageRow(updatedRows[0]);
}

export async function listPendingFixes(filters?: {
  projectSlug?: string;
  contentItemId?: string;
}): Promise<PendingFixItem[]> {
  await ensureContentSchema();

  const whereClauses: string[] = [
    "m.kind = 'change_request'",
    "m.status = 'open'",
  ];
  const params: unknown[] = [];

  if (filters?.projectSlug && filters.projectSlug !== "all") {
    whereClauses.push("ci.project_slug = ?");
    params.push(filters.projectSlug.trim());
  }

  if (filters?.contentItemId) {
    whereClauses.push("m.content_item_id = ?");
    params.push(filters.contentItemId);
  }

  const { results } = await d1Query<PendingFixDbRow>(
    `SELECT
       m.*,
       ci.title AS item_title,
       ci.project_slug AS project_slug,
       ci.media_url AS media_url,
       ci.generator_tool AS generator_tool,
       ci.status AS item_status
     FROM content_review_messages m
     INNER JOIN content_items ci ON ci.id = m.content_item_id
     WHERE ${whereClauses.join(" AND ")}
     ORDER BY m.created_at ASC, m.id ASC`,
    params,
  );

  return results.map(mapPendingFixRow);
}

export async function listInsights(filters?: {
  contentItemId?: string;
  projectSlug?: string;
  platform?: SocialPlatform;
}): Promise<ContentInsight[]> {
  await ensureContentSchema();

  const whereClauses: string[] = [];
  const params: unknown[] = [];
  let joinSql = "";

  if (filters?.projectSlug && filters.projectSlug !== "all") {
    joinSql = "INNER JOIN content_items ci ON ci.id = ins.content_item_id";
    whereClauses.push("ci.project_slug = ?");
    params.push(filters.projectSlug.trim());
  }

  if (filters?.contentItemId) {
    whereClauses.push("ins.content_item_id = ?");
    params.push(filters.contentItemId);
  }

  if (filters?.platform && isValidSocialPlatform(filters.platform)) {
    whereClauses.push("ins.platform = ?");
    params.push(filters.platform);
  }

  const whereSql =
    whereClauses.length > 0 ? `WHERE ${whereClauses.join(" AND ")}` : "";

  const { results } = await d1Query<InsightDbRow>(
    `SELECT ins.*
     FROM content_insights ins
     ${joinSql}
     ${whereSql}
     ORDER BY ins.recorded_at DESC, ins.created_at DESC`,
    params,
  );

  return results.map(mapInsightRow);
}

export async function addInsight(
  input: CreateInsightInput,
  createdBy?: string | null,
): Promise<ContentInsight> {
  await ensureContentSchema();

  const item = await getContentItemById(input.contentItemId);
  if (!item) {
    throw new Error("Content item not found");
  }

  if (!isValidSocialPlatform(input.platform)) {
    throw new Error(`Invalid social platform '${String(input.platform)}'`);
  }

  const source: InsightSource =
    input.source !== undefined ? input.source : "manual";
  if (!isValidInsightSource(source)) {
    throw new Error(`Invalid insight source '${String(input.source)}'`);
  }

  const now = Date.now();
  const recordedAt =
    input.recordedAt !== undefined
      ? (normalizeNullableEpochMs(input.recordedAt, "recordedAt") ?? now)
      : now;

  const views = normalizeNonNegativeInt(input.views, "views");
  const likes = normalizeNonNegativeInt(input.likes, "likes");
  const comments = normalizeNonNegativeInt(input.comments, "comments");
  const shares = normalizeNonNegativeInt(input.shares, "shares");
  const saves = normalizeNonNegativeInt(input.saves, "saves");
  const watchTimeSeconds = normalizeNonNegativeInt(
    input.watchTimeSeconds,
    "watchTimeSeconds",
  );
  const avgViewDurationSeconds = normalizeNonNegativeNullableNumber(
    input.avgViewDurationSeconds,
    "avgViewDurationSeconds",
  );
  const ctrPercent = normalizeNonNegativeNullableNumber(
    input.ctrPercent,
    "ctrPercent",
  );
  const followersGained = normalizeInteger(
    input.followersGained,
    "followersGained",
  );

  const id = `cin_${crypto.randomUUID()}`;

  await d1Query(
    `INSERT INTO content_insights (
      id, content_item_id, platform, source, external_post_id, recorded_at,
      views, likes, comments, shares, saves, watch_time_seconds,
      avg_view_duration_seconds, ctr_percent, followers_gained,
      notes, raw_payload_json, created_by, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      input.contentItemId,
      input.platform,
      source,
      cleanOptionalText(input.externalPostId),
      recordedAt,
      views,
      likes,
      comments,
      shares,
      saves,
      watchTimeSeconds,
      avgViewDurationSeconds,
      ctrPercent,
      followersGained,
      cleanOptionalText(input.notes),
      cleanOptionalText(input.rawPayloadJson),
      createdBy ?? null,
      now,
    ],
  );

  const { results } = await d1Query<InsightDbRow>(
    `SELECT * FROM content_insights WHERE id = ? LIMIT 1`,
    [id],
  );
  if (!results[0]) {
    throw new Error("Failed to load newly created insight");
  }
  return mapInsightRow(results[0]);
}

export async function deleteInsight(id: string): Promise<boolean> {
  await ensureContentSchema();

  const { results } = await d1Query<{ id: string }>(
    `SELECT id FROM content_insights WHERE id = ? LIMIT 1`,
    [id],
  );
  if (!results[0]) return false;

  await d1Query(`DELETE FROM content_insights WHERE id = ?`, [id]);
  return true;
}

export async function listContentAttachments(
  contentItemId: string,
  filters?: { kind?: AttachmentKind; role?: AttachmentRole },
): Promise<ContentAttachment[]> {
  await ensureContentSchema();

  const whereClauses: string[] = ["content_item_id = ?"];
  const params: unknown[] = [contentItemId];

  if (filters?.kind && isValidAttachmentKind(filters.kind)) {
    whereClauses.push("kind = ?");
    params.push(filters.kind);
  }

  if (filters?.role && isValidAttachmentRole(filters.role)) {
    whereClauses.push("role = ?");
    params.push(filters.role);
  }

  const { results } = await d1Query<ContentAttachmentDbRow>(
    `SELECT * FROM content_attachments
     WHERE ${whereClauses.join(" AND ")}
     ORDER BY created_at ASC, rowid ASC`,
    params,
  );
  return results.map(mapContentAttachmentRow);
}

export async function getContentAttachmentById(
  id: string,
): Promise<ContentAttachment | null> {
  await ensureContentSchema();

  const { results } = await d1Query<ContentAttachmentDbRow>(
    `SELECT * FROM content_attachments WHERE id = ? LIMIT 1`,
    [id],
  );
  return results[0] ? mapContentAttachmentRow(results[0]) : null;
}

export async function addContentAttachment(
  input: CreateContentAttachmentInput,
  createdBy?: string | null,
): Promise<ContentAttachment> {
  await ensureContentSchema();

  const item = await getContentItemById(input.contentItemId);
  if (!item) {
    throw new Error("Content item not found");
  }

  if (!isValidAttachmentKind(input.kind)) {
    throw new Error(`Invalid attachment kind '${String(input.kind)}'`);
  }

  const role: AttachmentRole =
    input.role !== undefined ? input.role : "reference";
  if (!isValidAttachmentRole(role)) {
    throw new Error(`Invalid attachment role '${String(input.role)}'`);
  }

  const title = input.title?.trim();
  if (!title) {
    throw new Error("Attachment title is required");
  }

  const notes = cleanOptionalText(input.notes);
  const textContent = cleanOptionalText(input.textContent);
  const fileUrl = cleanOptionalText(input.fileUrl);
  const r2Key = cleanOptionalText(input.r2Key);
  const fileName = cleanOptionalText(input.fileName);
  const contentType = cleanOptionalText(input.contentType);

  let sizeBytes: number | null = null;
  if (input.sizeBytes != null) {
    if (
      typeof input.sizeBytes !== "number" ||
      !Number.isInteger(input.sizeBytes) ||
      input.sizeBytes < 0
    ) {
      throw new Error("sizeBytes must be a non-negative integer");
    }
    sizeBytes = input.sizeBytes;
  }

  if (input.kind === "text" && !textContent) {
    throw new Error("textContent is required for text attachments");
  }
  if (input.kind === "file" && !fileUrl && !r2Key) {
    throw new Error("Either fileUrl or r2Key is required for file attachments");
  }

  const id = `cat_${crypto.randomUUID()}`;
  const now = Date.now();

  await d1Query(
    `INSERT INTO content_attachments (
      id, content_item_id, kind, role, title, notes, text_content,
      file_url, r2_key, file_name, content_type, size_bytes,
      created_by, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      input.contentItemId,
      input.kind,
      role,
      title,
      notes,
      textContent,
      fileUrl,
      r2Key,
      fileName,
      contentType,
      sizeBytes,
      createdBy ?? null,
      now,
    ],
  );

  const created = await getContentAttachmentById(id);
  if (!created) {
    throw new Error("Failed to load newly created content attachment");
  }
  return created;
}

export async function deleteContentAttachment(id: string): Promise<boolean> {
  await ensureContentSchema();

  const { results } = await d1Query<{ id: string }>(
    `SELECT id FROM content_attachments WHERE id = ? LIMIT 1`,
    [id],
  );
  if (!results[0]) return false;

  await d1Query(`DELETE FROM content_attachments WHERE id = ?`, [id]);
  return true;
}
