import "server-only";
import { randomUUID } from "node:crypto";
import { d1Batch, d1BatchQuery, d1Query } from "@/lib/db/d1-http";
import { listDashboardProjects } from "@/lib/projects/registry";
import { normalizeHandle } from "./parse";
import { buildAnalyticsReport, enrichTopContentRow } from "./summary";
import {
  ANALYTICS_CONTENT_PAGE_SIZE,
  AnalyticsError,
  CONTENT_TYPES,
  SOCIAL_PLATFORMS,
  type AnalyticsContentSortKey,
  type AnalyticsProjectOption,
  type AnalyticsQuery,
  type AnalyticsScreen,
  type ContentType,
  type SocialAccount,
  type SocialAccountDraft,
  type SocialContentItem,
  type SocialContentItemDraft,
  type SocialDailySnapshot,
  type SocialDailySnapshotDraft,
  type SocialPlatform,
  type TopContentRow,
} from "./types";

type AccountRow = {
  id: string;
  project_slug: string | null;
  platform: string;
  handle: string;
  display_name: string;
  profile_url: string | null;
  avatar_url: string | null;
  notes: string | null;
  is_active: number;
  created_at: number;
  updated_at: number;
};

type SnapshotRow = {
  id: string;
  account_id: string;
  snapshot_date: string;
  views: number;
  reach: number;
  impressions: number;
  followers_total: number;
  followers_delta: number;
  likes: number;
  comments: number;
  shares: number;
  saves: number;
  clicks: number;
  watch_time_minutes: number;
  messages_received: number;
  messages_sent: number;
  estimated_revenue_cents: number;
  extra_metrics_json: string | null;
  source_agent: string | null;
  notes: string | null;
  recorded_at: number;
  created_at: number;
  updated_at: number;
};

type ContentItemRow = {
  id: string;
  account_id: string;
  external_id: string;
  title: string;
  content_type: string;
  published_on: string;
  url: string | null;
  thumbnail_url: string | null;
  views: number;
  likes: number;
  comments: number;
  shares: number;
  saves: number;
  watch_time_minutes: number;
  avg_view_duration_sec: number;
  impressions: number;
  ctr_bps: number;
  reach: number;
  clicks: number;
  followers_gained: number;
  extra_metrics_json: string | null;
  last_synced_at: number;
  created_at: number;
  updated_at: number;
};

type ContentItemJoinedRow = ContentItemRow & {
  account_platform: string;
  account_handle: string;
  account_display_name: string;
  account_project_slug: string | null;
};

const CONTENT_SORT_SQL: Record<
  AnalyticsContentSortKey,
  (dir: "ASC" | "DESC") => string
> = {
  views: (dir) =>
    `c.views ${dir}, (c.likes + c.comments + c.shares + c.saves) ${dir}, c.published_on DESC, c.id ${dir}`,
  likes: (dir) => `c.likes ${dir}, c.views DESC, c.id ${dir}`,
  comments: (dir) => `c.comments ${dir}, c.views DESC, c.id ${dir}`,
  shares: (dir) => `c.shares ${dir}, c.views DESC, c.id ${dir}`,
  watchTimeMinutes: (dir) => `c.watch_time_minutes ${dir}, c.views DESC, c.id ${dir}`,
  publishedOn: (dir) => `c.published_on ${dir}, c.views DESC, c.id ${dir}`,
};

const ACCOUNT_COLUMNS = `
  id, project_slug, platform, handle, display_name, profile_url, avatar_url,
  notes, is_active, created_at, updated_at
`;

const SNAPSHOT_COLUMNS = `
  s.id, s.account_id, s.snapshot_date, s.views, s.reach, s.impressions,
  s.followers_total, s.followers_delta, s.likes, s.comments, s.shares, s.saves,
  s.clicks, s.watch_time_minutes, s.messages_received, s.messages_sent,
  s.estimated_revenue_cents, s.extra_metrics_json, s.source_agent, s.notes,
  s.recorded_at, s.created_at, s.updated_at
`;

const CONTENT_COLUMNS = `
  c.id, c.account_id, c.external_id, c.title, c.content_type, c.published_on,
  c.url, c.thumbnail_url, c.views, c.likes, c.comments, c.shares, c.saves,
  c.watch_time_minutes, c.avg_view_duration_sec, c.impressions, c.ctr_bps,
  c.reach, c.clicks, c.followers_gained, c.extra_metrics_json,
  c.last_synced_at, c.created_at, c.updated_at
`;

const BATCH_CHUNK_SIZE = 50;

export function analyticsStorageConfigured(): boolean {
  return Boolean(
    process.env.CLOUDFLARE_ACCOUNT_ID?.trim() &&
      process.env.D1_DATABASE_ID?.trim() &&
      process.env.CLOUDFLARE_API_TOKEN?.trim(),
  );
}

function asEnum<T extends string>(
  value: unknown,
  allowed: readonly T[],
  label: string,
): T {
  if (typeof value === "string" && (allowed as readonly string[]).includes(value)) {
    return value as T;
  }
  throw new AnalyticsError(`Invalid ${label}`, 500);
}

function mapAccount(row: AccountRow): SocialAccount {
  return {
    id: row.id,
    projectSlug: row.project_slug ?? null,
    platform: asEnum(row.platform, SOCIAL_PLATFORMS, "platform"),
    handle: row.handle,
    displayName: row.display_name,
    profileUrl: row.profile_url,
    avatarUrl: row.avatar_url,
    notes: row.notes,
    isActive: Number(row.is_active) === 1,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
}

function mapSnapshot(row: SnapshotRow): SocialDailySnapshot {
  return {
    id: row.id,
    accountId: row.account_id,
    snapshotDate: row.snapshot_date,
    views: Number(row.views),
    reach: Number(row.reach),
    impressions: Number(row.impressions),
    followersTotal: Number(row.followers_total),
    followersDelta: Number(row.followers_delta),
    likes: Number(row.likes),
    comments: Number(row.comments),
    shares: Number(row.shares),
    saves: Number(row.saves),
    clicks: Number(row.clicks),
    watchTimeMinutes: Number(row.watch_time_minutes),
    messagesReceived: Number(row.messages_received),
    messagesSent: Number(row.messages_sent),
    estimatedRevenueCents: Number(row.estimated_revenue_cents),
    extraMetricsJson: row.extra_metrics_json,
    sourceAgent: row.source_agent,
    notes: row.notes,
    recordedAt: Number(row.recorded_at),
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
}

function mapContentItem(row: ContentItemRow): SocialContentItem {
  return {
    id: row.id,
    accountId: row.account_id,
    externalId: row.external_id,
    title: row.title,
    contentType: asEnum(row.content_type, CONTENT_TYPES, "content type"),
    publishedOn: row.published_on,
    url: row.url,
    thumbnailUrl: row.thumbnail_url,
    views: Number(row.views),
    likes: Number(row.likes),
    comments: Number(row.comments),
    shares: Number(row.shares),
    saves: Number(row.saves),
    watchTimeMinutes: Number(row.watch_time_minutes),
    avgViewDurationSec: Number(row.avg_view_duration_sec),
    impressions: Number(row.impressions),
    ctrBps: Number(row.ctr_bps),
    reach: Number(row.reach),
    clicks: Number(row.clicks),
    followersGained: Number(row.followers_gained),
    extraMetricsJson: row.extra_metrics_json,
    lastSyncedAt: Number(row.last_synced_at),
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
}

async function runBatched(
  statements: { sql: string; params?: unknown[] }[],
): Promise<void> {
  for (let i = 0; i < statements.length; i += BATCH_CHUNK_SIZE) {
    await d1Batch(statements.slice(i, i + BATCH_CHUNK_SIZE));
  }
}

async function assertAccountsOwned(userId: string, accountIds: string[]): Promise<void> {
  const uniqueIds = Array.from(new Set(accountIds));
  if (uniqueIds.length === 0) return;
  const placeholders = uniqueIds.map(() => "?").join(", ");
  const { results } = await d1Query<{ id: string }>(
    `SELECT id FROM social_accounts WHERE user_id = ? AND id IN (${placeholders})`,
    [userId, ...uniqueIds],
  );
  const owned = new Set(results.map((r) => r.id));
  for (const id of uniqueIds) {
    if (!owned.has(id)) {
      throw new AnalyticsError("Social account not found", 404);
    }
  }
}

export async function findUserIdByEmail(email: string): Promise<string | null> {
  const { results } = await d1Query<{ id: string }>(
    `SELECT id FROM user WHERE lower(email) = lower(?) LIMIT 1`,
    [email.trim()],
  );
  return results[0]?.id ?? null;
}

export async function listAccounts(
  userId: string,
  filters: {
    platform?: SocialPlatform;
    projectSlug?: string | null;
    activeOnly?: boolean;
  } = {},
): Promise<SocialAccount[]> {
  const where: string[] = ["user_id = ?"];
  const params: unknown[] = [userId];

  if (filters.platform) {
    where.push("platform = ?");
    params.push(filters.platform);
  }
  if (typeof filters.projectSlug === "string" && filters.projectSlug.trim()) {
    where.push("project_slug = ?");
    params.push(filters.projectSlug.trim().toLowerCase());
  }
  if (filters.activeOnly) {
    where.push("is_active = 1");
  }

  const { results } = await d1Query<AccountRow>(
    `SELECT ${ACCOUNT_COLUMNS}
     FROM social_accounts
     WHERE ${where.join(" AND ")}
     ORDER BY is_active DESC, platform ASC, display_name ASC`,
    params,
  );
  return results.map(mapAccount);
}

export async function getAccount(
  userId: string,
  id: string,
): Promise<SocialAccount | null> {
  const { results } = await d1Query<AccountRow>(
    `SELECT ${ACCOUNT_COLUMNS}
     FROM social_accounts
     WHERE id = ? AND user_id = ?
     LIMIT 1`,
    [id, userId],
  );
  return results[0] ? mapAccount(results[0]) : null;
}

export async function findAccountByPlatformHandle(
  userId: string,
  platform: SocialPlatform,
  handle: string,
): Promise<SocialAccount | null> {
  const normalized = normalizeHandle(handle);
  const { results } = await d1Query<AccountRow>(
    `SELECT ${ACCOUNT_COLUMNS}
     FROM social_accounts
     WHERE user_id = ? AND platform = ? AND lower(handle) = lower(?)
     LIMIT 1`,
    [userId, platform, normalized],
  );
  return results[0] ? mapAccount(results[0]) : null;
}

export async function upsertAccount(
  userId: string,
  draft: SocialAccountDraft,
): Promise<SocialAccount> {
  const normalizedHandle = normalizeHandle(draft.handle);
  const now = Date.now();
  const id = `soc_${randomUUID()}`;
  const hasExplicitProject = draft.projectSlug !== undefined;
  const projectSlugValue = draft.projectSlug ?? null;

  const updateProjectClause = hasExplicitProject
    ? "project_slug = excluded.project_slug,"
    : "";

  await d1Query(
    `INSERT INTO social_accounts (
      id, user_id, project_slug, platform, handle, display_name,
      profile_url, avatar_url, notes, is_active, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id, platform, handle)
    DO UPDATE SET
      ${updateProjectClause}
      display_name = excluded.display_name,
      profile_url = excluded.profile_url,
      avatar_url = excluded.avatar_url,
      notes = excluded.notes,
      is_active = excluded.is_active,
      updated_at = excluded.updated_at`,
    [
      id,
      userId,
      projectSlugValue,
      draft.platform,
      normalizedHandle,
      draft.displayName,
      draft.profileUrl,
      draft.avatarUrl,
      draft.notes,
      draft.isActive ? 1 : 0,
      now,
      now,
    ],
  );

  const saved = await findAccountByPlatformHandle(userId, draft.platform, normalizedHandle);
  if (!saved) {
    throw new AnalyticsError("Failed to read upserted social account", 500);
  }
  return saved;
}

export async function deleteAccount(userId: string, id: string): Promise<void> {
  const existing = await getAccount(userId, id);
  if (!existing) throw new AnalyticsError("Social account not found", 404);
  await d1Query(`DELETE FROM social_accounts WHERE id = ? AND user_id = ?`, [
    id,
    userId,
  ]);
}

function buildSnapshotUpsertStatement(
  userId: string,
  draft: SocialDailySnapshotDraft,
  now: number,
): { sql: string; params: unknown[] } {
  const recordedAt = draft.recordedAt ?? now;
  return {
    sql: `INSERT INTO social_daily_snapshots (
      id, user_id, account_id, snapshot_date, views, reach, impressions,
      followers_total, followers_delta, likes, comments, shares, saves, clicks,
      watch_time_minutes, messages_received, messages_sent, estimated_revenue_cents,
      extra_metrics_json, source_agent, notes, recorded_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(account_id, snapshot_date)
    DO UPDATE SET
      views = excluded.views,
      reach = excluded.reach,
      impressions = excluded.impressions,
      followers_total = excluded.followers_total,
      followers_delta = excluded.followers_delta,
      likes = excluded.likes,
      comments = excluded.comments,
      shares = excluded.shares,
      saves = excluded.saves,
      clicks = excluded.clicks,
      watch_time_minutes = excluded.watch_time_minutes,
      messages_received = excluded.messages_received,
      messages_sent = excluded.messages_sent,
      estimated_revenue_cents = excluded.estimated_revenue_cents,
      extra_metrics_json = excluded.extra_metrics_json,
      source_agent = excluded.source_agent,
      notes = excluded.notes,
      recorded_at = excluded.recorded_at,
      updated_at = excluded.updated_at`,
    params: [
      `snp_${randomUUID()}`,
      userId,
      draft.accountId,
      draft.snapshotDate,
      draft.views,
      draft.reach,
      draft.impressions,
      draft.followersTotal,
      draft.followersDelta,
      draft.likes,
      draft.comments,
      draft.shares,
      draft.saves,
      draft.clicks,
      draft.watchTimeMinutes,
      draft.messagesReceived,
      draft.messagesSent,
      draft.estimatedRevenueCents,
      draft.extraMetricsJson,
      draft.sourceAgent,
      draft.notes,
      recordedAt,
      now,
      now,
    ],
  };
}

export async function upsertDailySnapshot(
  userId: string,
  draft: SocialDailySnapshotDraft,
): Promise<SocialDailySnapshot> {
  await assertAccountsOwned(userId, [draft.accountId]);
  const now = Date.now();
  const stmt = buildSnapshotUpsertStatement(userId, draft, now);
  await d1Query(stmt.sql, stmt.params);

  const { results } = await d1Query<SnapshotRow>(
    `SELECT ${SNAPSHOT_COLUMNS}
     FROM social_daily_snapshots s
     WHERE s.user_id = ? AND s.account_id = ? AND s.snapshot_date = ?
     LIMIT 1`,
    [userId, draft.accountId, draft.snapshotDate],
  );
  if (!results[0]) {
    throw new AnalyticsError("Failed to read upserted daily snapshot", 500);
  }
  return mapSnapshot(results[0]);
}

export async function upsertDailySnapshotsBatch(
  userId: string,
  drafts: SocialDailySnapshotDraft[],
): Promise<SocialDailySnapshot[]> {
  if (drafts.length === 0) return [];
  const deduped = new Map<string, SocialDailySnapshotDraft>();
  for (const draft of drafts) {
    deduped.set(`${draft.accountId}\0${draft.snapshotDate}`, draft);
  }
  const uniqueDrafts = Array.from(deduped.values());
  const accountIds = Array.from(new Set(uniqueDrafts.map((d) => d.accountId)));
  await assertAccountsOwned(userId, accountIds);

  const now = Date.now();
  await runBatched(
    uniqueDrafts.map((draft) => buildSnapshotUpsertStatement(userId, draft, now)),
  );

  let minDate = uniqueDrafts[0].snapshotDate;
  let maxDate = uniqueDrafts[0].snapshotDate;
  for (const draft of uniqueDrafts) {
    if (draft.snapshotDate < minDate) minDate = draft.snapshotDate;
    if (draft.snapshotDate > maxDate) maxDate = draft.snapshotDate;
  }

  const placeholders = accountIds.map(() => "?").join(", ");
  const { results } = await d1Query<SnapshotRow>(
    `SELECT ${SNAPSHOT_COLUMNS}
     FROM social_daily_snapshots s
     WHERE s.user_id = ?
       AND s.account_id IN (${placeholders})
       AND s.snapshot_date >= ?
       AND s.snapshot_date <= ?`,
    [userId, ...accountIds, minDate, maxDate],
  );
  const byKey = new Map<string, SocialDailySnapshot>();
  for (const row of results) {
    const mapped = mapSnapshot(row);
    byKey.set(`${mapped.accountId}\0${mapped.snapshotDate}`, mapped);
  }
  return uniqueDrafts
    .map((draft) => byKey.get(`${draft.accountId}\0${draft.snapshotDate}`))
    .filter((item): item is SocialDailySnapshot => Boolean(item));
}

export async function listDailySnapshots(
  userId: string,
  filters: {
    accountId?: string;
    platform?: SocialPlatform;
    projectSlug?: string;
    startDate?: string;
    endDate?: string;
  } = {},
): Promise<SocialDailySnapshot[]> {
  const where: string[] = ["s.user_id = ?"];
  const params: unknown[] = [userId];

  if (filters.accountId) {
    where.push("s.account_id = ?");
    params.push(filters.accountId);
  }
  if (filters.platform) {
    where.push("a.platform = ?");
    params.push(filters.platform);
  }
  if (filters.projectSlug) {
    where.push("a.project_slug = ?");
    params.push(filters.projectSlug.trim().toLowerCase());
  }
  if (filters.startDate) {
    where.push("s.snapshot_date >= ?");
    params.push(filters.startDate);
  }
  if (filters.endDate) {
    where.push("s.snapshot_date <= ?");
    params.push(filters.endDate);
  }

  const joinAccounts = Boolean(filters.platform || filters.projectSlug);
  const fromClause = joinAccounts
    ? "FROM social_daily_snapshots s JOIN social_accounts a ON s.account_id = a.id"
    : "FROM social_daily_snapshots s";

  const { results } = await d1Query<SnapshotRow>(
    `SELECT ${SNAPSHOT_COLUMNS}
     ${fromClause}
     WHERE ${where.join(" AND ")}
     ORDER BY s.snapshot_date ASC, s.recorded_at ASC`,
    params,
  );
  return results.map(mapSnapshot);
}

export async function deleteDailySnapshot(userId: string, id: string): Promise<void> {
  const { results } = await d1Query<{ id: string }>(
    `SELECT id FROM social_daily_snapshots WHERE id = ? AND user_id = ? LIMIT 1`,
    [id, userId],
  );
  if (!results[0]) {
    throw new AnalyticsError("Daily snapshot not found", 404);
  }
  await d1Query(`DELETE FROM social_daily_snapshots WHERE id = ? AND user_id = ?`, [
    id,
    userId,
  ]);
}

function buildContentUpsertStatement(
  userId: string,
  draft: SocialContentItemDraft,
  now: number,
): { sql: string; params: unknown[] } {
  const lastSyncedAt = draft.lastSyncedAt ?? now;
  return {
    sql: `INSERT INTO social_content_items (
      id, user_id, account_id, external_id, title, content_type, published_on,
      url, thumbnail_url, views, likes, comments, shares, saves,
      watch_time_minutes, avg_view_duration_sec, impressions, ctr_bps,
      reach, clicks, followers_gained, extra_metrics_json,
      last_synced_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(account_id, external_id)
    DO UPDATE SET
      title = excluded.title,
      content_type = excluded.content_type,
      published_on = excluded.published_on,
      url = excluded.url,
      thumbnail_url = excluded.thumbnail_url,
      views = excluded.views,
      likes = excluded.likes,
      comments = excluded.comments,
      shares = excluded.shares,
      saves = excluded.saves,
      watch_time_minutes = excluded.watch_time_minutes,
      avg_view_duration_sec = excluded.avg_view_duration_sec,
      impressions = excluded.impressions,
      ctr_bps = excluded.ctr_bps,
      reach = excluded.reach,
      clicks = excluded.clicks,
      followers_gained = excluded.followers_gained,
      extra_metrics_json = excluded.extra_metrics_json,
      last_synced_at = excluded.last_synced_at,
      updated_at = excluded.updated_at`,
    params: [
      `cnt_${randomUUID()}`,
      userId,
      draft.accountId,
      draft.externalId,
      draft.title,
      draft.contentType,
      draft.publishedOn,
      draft.url,
      draft.thumbnailUrl,
      draft.views,
      draft.likes,
      draft.comments,
      draft.shares,
      draft.saves,
      draft.watchTimeMinutes,
      draft.avgViewDurationSec,
      draft.impressions,
      draft.ctrBps,
      draft.reach,
      draft.clicks,
      draft.followersGained,
      draft.extraMetricsJson,
      lastSyncedAt,
      now,
      now,
    ],
  };
}

export async function upsertContentItem(
  userId: string,
  draft: SocialContentItemDraft,
): Promise<SocialContentItem> {
  await assertAccountsOwned(userId, [draft.accountId]);
  const now = Date.now();
  const stmt = buildContentUpsertStatement(userId, draft, now);
  await d1Query(stmt.sql, stmt.params);

  const { results } = await d1Query<ContentItemRow>(
    `SELECT ${CONTENT_COLUMNS}
     FROM social_content_items c
     WHERE c.user_id = ? AND c.account_id = ? AND c.external_id = ?
     LIMIT 1`,
    [userId, draft.accountId, draft.externalId],
  );
  if (!results[0]) {
    throw new AnalyticsError("Failed to read upserted content item", 500);
  }
  return mapContentItem(results[0]);
}

export async function upsertContentItemsBatch(
  userId: string,
  drafts: SocialContentItemDraft[],
): Promise<SocialContentItem[]> {
  if (drafts.length === 0) return [];
  const deduped = new Map<string, SocialContentItemDraft>();
  for (const draft of drafts) {
    deduped.set(`${draft.accountId}\0${draft.externalId}`, draft);
  }
  const uniqueDrafts = Array.from(deduped.values());
  const accountIds = Array.from(new Set(uniqueDrafts.map((d) => d.accountId)));
  await assertAccountsOwned(userId, accountIds);

  const now = Date.now();
  await runBatched(
    uniqueDrafts.map((draft) => buildContentUpsertStatement(userId, draft, now)),
  );

  const placeholders = accountIds.map(() => "?").join(", ");
  const { results } = await d1Query<ContentItemRow>(
    `SELECT ${CONTENT_COLUMNS}
     FROM social_content_items c
     WHERE c.user_id = ? AND c.account_id IN (${placeholders})`,
    [userId, ...accountIds],
  );
  const byKey = new Map<string, SocialContentItem>();
  for (const row of results) {
    const mapped = mapContentItem(row);
    byKey.set(`${mapped.accountId}\0${mapped.externalId}`, mapped);
  }
  return uniqueDrafts
    .map((draft) => byKey.get(`${draft.accountId}\0${draft.externalId}`))
    .filter((item): item is SocialContentItem => Boolean(item));
}

export async function listContentItems(
  userId: string,
  filters: {
    accountId?: string;
    platform?: SocialPlatform;
    projectSlug?: string;
    contentType?: ContentType;
    limit?: number;
  } = {},
): Promise<SocialContentItem[]> {
  const where: string[] = ["c.user_id = ?"];
  const params: unknown[] = [userId];

  if (filters.accountId) {
    where.push("c.account_id = ?");
    params.push(filters.accountId);
  }
  if (filters.platform) {
    where.push("a.platform = ?");
    params.push(filters.platform);
  }
  if (filters.projectSlug) {
    where.push("a.project_slug = ?");
    params.push(filters.projectSlug.trim().toLowerCase());
  }
  if (filters.contentType) {
    where.push("c.content_type = ?");
    params.push(filters.contentType);
  }

  const joinAccounts = Boolean(filters.platform || filters.projectSlug);
  const fromClause = joinAccounts
    ? "FROM social_content_items c JOIN social_accounts a ON c.account_id = a.id"
    : "FROM social_content_items c";

  const limitClause =
    typeof filters.limit === "number" && filters.limit > 0
      ? `LIMIT ${Math.min(500, Math.trunc(filters.limit))}`
      : "";

  const { results } = await d1Query<ContentItemRow>(
    `SELECT ${CONTENT_COLUMNS}
     ${fromClause}
     WHERE ${where.join(" AND ")}
     ORDER BY c.views DESC, c.published_on DESC
     ${limitClause}`,
    params,
  );
  return results.map(mapContentItem);
}

export async function listContentItemsPage(
  userId: string,
  filters: {
    accountId?: string;
    platform?: SocialPlatform;
    projectSlug?: string;
    contentType?: ContentType;
    asOf?: string;
    search?: string;
    sortBy?: AnalyticsContentSortKey;
    sortDir?: "asc" | "desc";
    limit?: number;
    offset?: number;
  } = {},
): Promise<{
  items: SocialContentItem[];
  rows: TopContentRow[];
  total: number;
  hasMore: boolean;
  nextOffset: number | null;
}> {
  const where: string[] = ["c.user_id = ?"];
  const params: unknown[] = [userId];

  const accountId = filters.accountId?.trim();
  if (accountId) {
    where.push("c.account_id = ?");
    params.push(accountId);
  }
  if (filters.platform) {
    where.push("a.platform = ?");
    params.push(filters.platform);
  }
  const projectSlug = filters.projectSlug?.trim().toLowerCase();
  if (projectSlug) {
    where.push("a.project_slug = ?");
    params.push(projectSlug);
  }
  if (filters.contentType) {
    where.push("c.content_type = ?");
    params.push(filters.contentType);
  }
  const asOf = filters.asOf?.trim();
  if (asOf) {
    where.push("c.published_on <= ?");
    params.push(asOf);
  }
  const search = filters.search?.trim();
  if (search) {
    const escaped = search.toLowerCase().replace(/[\\%_]/g, "\\$&");
    const pattern = `%${escaped}%`;
    where.push(
      `(lower(c.title) LIKE ? ESCAPE '\\' OR lower(a.display_name) LIKE ? ESCAPE '\\' OR lower(a.handle) LIKE ? ESCAPE '\\' OR lower(c.external_id) LIKE ? ESCAPE '\\')`,
    );
    params.push(pattern, pattern, pattern, pattern);
  }

  const rawLimit =
    typeof filters.limit === "number" && Number.isFinite(filters.limit)
      ? Math.trunc(filters.limit)
      : ANALYTICS_CONTENT_PAGE_SIZE;
  const limit = Math.min(200, Math.max(1, rawLimit));

  const rawOffset =
    typeof filters.offset === "number" && Number.isFinite(filters.offset)
      ? Math.trunc(filters.offset)
      : 0;
  const offset = Math.max(0, rawOffset);

  const sortKey: AnalyticsContentSortKey =
    filters.sortBy && Object.hasOwn(CONTENT_SORT_SQL, filters.sortBy)
      ? filters.sortBy
      : "views";
  const sortDirection: "ASC" | "DESC" = filters.sortDir === "asc" ? "ASC" : "DESC";
  const orderBySql = CONTENT_SORT_SQL[sortKey](sortDirection);
  const whereSql = where.join(" AND ");

  const [countRes, rowsRes] = await d1BatchQuery([
    {
      sql: `SELECT COUNT(*) AS total
       FROM social_content_items c
       JOIN social_accounts a ON c.account_id = a.id
       WHERE ${whereSql}`,
      params,
    },
    {
      sql: `SELECT ${CONTENT_COLUMNS},
         a.platform AS account_platform,
         a.handle AS account_handle,
         a.display_name AS account_display_name,
         a.project_slug AS account_project_slug
       FROM social_content_items c
       JOIN social_accounts a ON c.account_id = a.id
       WHERE ${whereSql}
       ORDER BY ${orderBySql}
       LIMIT ? OFFSET ?`,
      params: [...params, limit + 1, offset],
    },
  ]);

  const total = Number(
    (countRes?.results[0] as { total?: number } | undefined)?.total ?? 0,
  );
  const rawRows = (rowsRes?.results ?? []) as ContentItemJoinedRow[];
  const hasMore = rawRows.length > limit;
  const pageRows = hasMore ? rawRows.slice(0, limit) : rawRows;
  const nextOffset = hasMore ? offset + pageRows.length : null;

  const items: SocialContentItem[] = [];
  const rows: TopContentRow[] = [];
  for (const raw of pageRows) {
    const item = mapContentItem(raw);
    items.push(item);
    rows.push(
      enrichTopContentRow(item, {
        platform: asEnum(raw.account_platform, SOCIAL_PLATFORMS, "platform"),
        handle: raw.account_handle,
        displayName: raw.account_display_name,
        projectSlug: raw.account_project_slug ?? null,
      }),
    );
  }

  return {
    items,
    rows,
    total,
    hasMore,
    nextOffset,
  };
}

export async function deleteContentItem(userId: string, id: string): Promise<void> {
  const { results } = await d1Query<{ id: string }>(
    `SELECT id FROM social_content_items WHERE id = ? AND user_id = ? LIMIT 1`,
    [id, userId],
  );
  if (!results[0]) {
    throw new AnalyticsError("Content item not found", 404);
  }
  await d1Query(`DELETE FROM social_content_items WHERE id = ? AND user_id = ?`, [
    id,
    userId,
  ]);
}

async function listProjectOptionsSafe(): Promise<AnalyticsProjectOption[]> {
  try {
    const projects = await listDashboardProjects();
    return projects.map((project) => ({
      slug: project.slug,
      name: project.name,
    }));
  } catch {
    return [];
  }
}

export async function loadAnalyticsScreen(
  userId: string,
  query: AnalyticsQuery,
): Promise<AnalyticsScreen> {
  if (!analyticsStorageConfigured()) {
    return {
      storageConfigured: false,
      accounts: [],
      projects: [],
      report: buildAnalyticsReport({
        accounts: [],
        snapshots: [],
        contentItems: [],
        query,
      }),
      contentTotal: 0,
      contentHasMore: false,
    };
  }

  const [accounts, projects, snapshots, contentPage] = await Promise.all([
    listAccounts(userId),
    listProjectOptionsSafe(),
    listDailySnapshots(userId, { endDate: query.asOf }),
    listContentItemsPage(userId, {
      platform: query.platform === "all" ? undefined : query.platform,
      projectSlug: query.projectSlug ?? undefined,
      accountId: query.accountId ?? undefined,
      asOf: query.asOf,
      limit: ANALYTICS_CONTENT_PAGE_SIZE,
      offset: 0,
    }),
  ]);

  return {
    storageConfigured: true,
    accounts,
    projects,
    report: buildAnalyticsReport({
      accounts,
      snapshots,
      contentItems: contentPage.items,
      query,
    }),
    contentTotal: contentPage.total,
    contentHasMore: contentPage.hasMore,
  };
}
