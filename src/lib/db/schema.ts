import { sql } from "drizzle-orm";
import {
  type AnySQLiteColumn,
  sqliteTable,
  text,
  integer,
  real,
  index,
  unique,
  uniqueIndex,
  foreignKey,
} from "drizzle-orm/sqlite-core";

export const apps = sqliteTable("apps", {
  id: text("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  description: text("description"),
  kind: text("kind").notNull().default("kanban"),
  youtubeChannelId: text("youtube_channel_id"),
  createdAt: integer("created_at", { mode: "number" }).notNull(),
});

export const user = sqliteTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: integer("email_verified", { mode: "boolean" }).notNull().default(false),
  image: text("image"),
  createdAt: integer("created_at", { mode: "number" }).notNull(),
  updatedAt: integer("updated_at", { mode: "number" }).notNull(),
});

export const session = sqliteTable("session", {
  id: text("id").primaryKey(),
  expiresAt: integer("expires_at", { mode: "number" }).notNull(),
  token: text("token").notNull().unique(),
  createdAt: integer("created_at", { mode: "number" }).notNull(),
  updatedAt: integer("updated_at", { mode: "number" }).notNull(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
});

export const account = sqliteTable("account", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: integer("access_token_expires_at", { mode: "number" }),
  refreshTokenExpiresAt: integer("refresh_token_expires_at", { mode: "number" }),
  scope: text("scope"),
  password: text("password"),
  createdAt: integer("created_at", { mode: "number" }).notNull(),
  updatedAt: integer("updated_at", { mode: "number" }).notNull(),
});

export const verification = sqliteTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: integer("expires_at", { mode: "number" }).notNull(),
  createdAt: integer("created_at", { mode: "number" }),
  updatedAt: integer("updated_at", { mode: "number" }),
});

export const boards = sqliteTable(
  "boards",
  {
    id: text("id").primaryKey(),
    appId: text("app_id")
      .notNull()
      .references(() => apps.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description"),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: integer("created_at", { mode: "number" }).notNull(),
    updatedAt: integer("updated_at", { mode: "number" }).notNull(),
  },
  (t) => [index("idx_boards_app").on(t.appId)],
);

export const columns = sqliteTable(
  "columns",
  {
    id: text("id").primaryKey(),
    boardId: text("board_id")
      .notNull()
      .references(() => boards.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    position: integer("position").notNull().default(0),
    color: text("color"),
    createdAt: integer("created_at", { mode: "number" }).notNull(),
  },
  (t) => [index("idx_columns_board").on(t.boardId)],
);

export const cards = sqliteTable(
  "cards",
  {
    id: text("id").primaryKey(),
    columnId: text("column_id")
      .notNull()
      .references(() => columns.id, { onDelete: "cascade" }),
    boardId: text("board_id")
      .notNull()
      .references(() => boards.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    description: text("description"),
    position: integer("position").notNull().default(0),
    priority: text("priority").default("medium"),
    assigneeId: text("assignee_id").references(() => user.id, { onDelete: "set null" }),
    dueDate: integer("due_date", { mode: "number" }),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: integer("created_at", { mode: "number" }).notNull(),
    updatedAt: integer("updated_at", { mode: "number" }).notNull(),
  },
  (t) => [
    index("idx_cards_column").on(t.columnId),
    index("idx_cards_board").on(t.boardId),
  ],
);

export type App = typeof apps.$inferSelect;
export type Board = typeof boards.$inferSelect;
export type Column = typeof columns.$inferSelect;
export type Card = typeof cards.$inferSelect;

export const kanbanMcpTokens = sqliteTable(
  "kanban_mcp_tokens",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    tokenPrefix: text("token_prefix").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    lastUsedAt: integer("last_used_at", { mode: "number" }),
    revokedAt: integer("revoked_at", { mode: "number" }),
    createdAt: integer("created_at", { mode: "number" }).notNull(),
  },
  (t) => [
    index("idx_kanban_mcp_tokens_user").on(t.userId),
    index("idx_kanban_mcp_tokens_hash").on(t.tokenHash),
  ],
);

export type KanbanMcpToken = typeof kanbanMcpTokens.$inferSelect;


export const youtubeChannels = sqliteTable("youtube_channels", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  handle: text("handle"),
  youtubeChannelId: text("youtube_channel_id"),
  refreshTokenEnc: text("refresh_token_enc"),
  accessTokenEnc: text("access_token_enc"),
  accessTokenExpiresAt: integer("access_token_expires_at", { mode: "number" }),
  oauthScopes: text("oauth_scopes"),
  tokenStatus: text("token_status").notNull().default("missing"),
  notes: text("notes"),
  createdAt: integer("created_at", { mode: "number" }).notNull(),
  updatedAt: integer("updated_at", { mode: "number" }).notNull(),
});

export const youtubeVideos = sqliteTable(
  "youtube_videos",
  {
    id: text("id").primaryKey(),
    channelId: text("channel_id")
      .notNull()
      .references(() => youtubeChannels.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    description: text("description"),
    tagsJson: text("tags_json"),
    categoryId: text("category_id").default("22"),
    privacyStatus: text("privacy_status").notNull().default("private"),
    madeForKids: integer("made_for_kids", { mode: "boolean" }).notNull().default(false),
    r2Bucket: text("r2_bucket"),
    r2Key: text("r2_key"),
    r2SizeBytes: integer("r2_size_bytes", { mode: "number" }),
    sourcePath: text("source_path"),
    episode: text("episode"),
    status: text("status").notNull().default("pending"),
    youtubeVideoId: text("youtube_video_id"),
    publishError: text("publish_error"),
    metadataJson: text("metadata_json"),
    createdAt: integer("created_at", { mode: "number" }).notNull(),
    updatedAt: integer("updated_at", { mode: "number" }).notNull(),
    publishedAt: integer("published_at", { mode: "number" }),
  },
  (t) => [
    index("idx_yt_videos_channel").on(t.channelId),
    index("idx_yt_videos_status").on(t.status),
  ],
);

export const youtubeUploadJobs = sqliteTable(
  "youtube_upload_jobs",
  {
    id: text("id").primaryKey(),
    videoId: text("video_id")
      .notNull()
      .references(() => youtubeVideos.id, { onDelete: "cascade" }),
    status: text("status").notNull().default("queued"),
    attempt: integer("attempt").notNull().default(0),
    dryRun: integer("dry_run", { mode: "boolean" }).notNull().default(false),
    requestJson: text("request_json"),
    resultJson: text("result_json"),
    error: text("error"),
    createdAt: integer("created_at", { mode: "number" }).notNull(),
    updatedAt: integer("updated_at", { mode: "number" }).notNull(),
    finishedAt: integer("finished_at", { mode: "number" }),
  },
  (t) => [index("idx_yt_jobs_video").on(t.videoId)],
);

export type YoutubeChannel = typeof youtubeChannels.$inferSelect;
export type YoutubeVideo = typeof youtubeVideos.$inferSelect;
export type YoutubeUploadJob = typeof youtubeUploadJobs.$inferSelect;

export const leads = sqliteTable(
  "leads",
  {
    id: text("id").primaryKey(),
    projectSlug: text("project_slug").notNull(),
    name: text("name").notNull(),
    role: text("role"),
    email: text("email"),
    phone: text("phone"),
    company: text("company"),
    website: text("website"),
    linkedinUrl: text("linkedin_url"),
    source: text("source"),
    status: text("status").notNull().default("new"),
    notes: text("notes"),
    message: text("message"),
    lastContactedAt: integer("last_contacted_at", { mode: "number" }),
    nextFollowUpAt: integer("next_follow_up_at", { mode: "number" }),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: integer("created_at", { mode: "number" }).notNull(),
    updatedAt: integer("updated_at", { mode: "number" }).notNull(),
  },
  (t) => [
    index("idx_leads_project_slug").on(t.projectSlug),
    index("idx_leads_status").on(t.status),
    index("idx_leads_last_contacted").on(t.lastContactedAt),
    index("idx_leads_next_follow_up").on(t.nextFollowUpAt),
    index("idx_leads_created_at").on(t.createdAt),
  ],
);

export const leadOutreachLogs = sqliteTable(
  "lead_outreach_logs",
  {
    id: text("id").primaryKey(),
    leadId: text("lead_id")
      .notNull()
      .references(() => leads.id, { onDelete: "cascade" }),
    channel: text("channel").notNull().default("email"),
    direction: text("direction").notNull().default("outbound"),
    outcome: text("outcome").notNull().default("sent"),
    subject: text("subject"),
    message: text("message"),
    approachedAt: integer("approached_at", { mode: "number" }).notNull(),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: integer("created_at", { mode: "number" }).notNull(),
  },
  (t) => [
    index("idx_lead_logs_lead_id").on(t.leadId, t.approachedAt),
    index("idx_lead_logs_approached_at").on(t.approachedAt),
    index("idx_lead_logs_channel").on(t.channel),
  ],
);

export type LeadRow = typeof leads.$inferSelect;
export type LeadOutreachLogRow = typeof leadOutreachLogs.$inferSelect;

export const productionGraphs = sqliteTable(
  "production_graphs",
  {
    id: text("id").primaryKey(),
    appId: text("app_id")
      .notNull()
      .references(() => apps.id, { onDelete: "cascade" }),
    createdAt: integer("created_at", { mode: "number" }).notNull(),
    updatedAt: integer("updated_at", { mode: "number" }).notNull(),
  },
  (t) => [index("idx_production_graphs_app").on(t.appId)],
);

export const productionNodes = sqliteTable(
  "production_nodes",
  {
    id: text("id").primaryKey(),
    graphId: text("graph_id")
      .notNull()
      .references(() => productionGraphs.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    title: text("title").notNull(),
    status: text("status").notNull().default("idle"),
    notes: text("notes"),
    layoutX: integer("layout_x", { mode: "number" }).notNull().default(0),
    layoutY: integer("layout_y", { mode: "number" }).notNull().default(0),
    youtubeVideoId: text("youtube_video_id"),
    createdAt: integer("created_at", { mode: "number" }).notNull(),
    updatedAt: integer("updated_at", { mode: "number" }).notNull(),
  },
  (t) => [index("idx_production_nodes_graph").on(t.graphId)],
);

export const productionEdges = sqliteTable(
  "production_edges",
  {
    id: text("id").primaryKey(),
    graphId: text("graph_id")
      .notNull()
      .references(() => productionGraphs.id, { onDelete: "cascade" }),
    fromNodeId: text("from_node_id")
      .notNull()
      .references(() => productionNodes.id, { onDelete: "cascade" }),
    toNodeId: text("to_node_id")
      .notNull()
      .references(() => productionNodes.id, { onDelete: "cascade" }),
    createdAt: integer("created_at", { mode: "number" }).notNull(),
  },
  (t) => [index("idx_production_edges_graph").on(t.graphId)],
);

export const financeCategories = sqliteTable(
  "finance_categories",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    sortOrder: integer("sort_order", { mode: "number" }).notNull().default(0),
    createdAt: integer("created_at", { mode: "number" }).notNull(),
    updatedAt: integer("updated_at", { mode: "number" }).notNull(),
  },
  (t) => [index("idx_finance_categories_user").on(t.userId, t.sortOrder)],
);

export const financeInstitutions = sqliteTable(
  "finance_institutions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    roleNote: text("role_note").notNull().default(""),
    sortOrder: integer("sort_order", { mode: "number" }).notNull().default(0),
    createdAt: integer("created_at", { mode: "number" }).notNull(),
    updatedAt: integer("updated_at", { mode: "number" }).notNull(),
  },
  (t) => [index("idx_finance_institutions_user").on(t.userId, t.sortOrder)],
);

export const financeTransactions = sqliteTable(
  "finance_transactions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    occurredOn: text("occurred_on").notNull(),
    description: text("description").notNull(),
    categoryId: text("category_id").references(() => financeCategories.id, {
      onDelete: "restrict",
    }),
    type: text("type").notNull(),
    amountCents: integer("amount_cents", { mode: "number" }).notNull(),
    institutionId: text("institution_id").references(() => financeInstitutions.id, {
      onDelete: "restrict",
    }),
    paymentMethod: text("payment_method").notNull(),
    status: text("status").notNull(),
    notes: text("notes"),
    installmentIndex: integer("installment_index", { mode: "number" }),
    installmentCount: integer("installment_count", { mode: "number" }),
    recurrence: text("recurrence").notNull().default("none"),
    recurrenceEndOn: text("recurrence_end_on"),
    owedBackCents: integer("owed_back_cents", { mode: "number" }).notNull().default(0),
    owedBackPending: integer("owed_back_pending", { mode: "boolean" }).notNull().default(false),
    scope: text("scope").notNull().default("personal"),
    revenueStream: text("revenue_stream"),
    transferDirection: text("transfer_direction"),
    entryKind: text("entry_kind").notNull().default("transaction"),
    parentId: text("parent_id").references((): AnySQLiteColumn => financeTransactions.id, {
      onDelete: "set null",
    }),
    createdAt: integer("created_at", { mode: "number" }).notNull(),
    updatedAt: integer("updated_at", { mode: "number" }).notNull(),
  },
  (t) => [
    index("idx_finance_tx_user_date").on(t.userId, t.occurredOn),
    index("idx_finance_tx_category").on(t.categoryId),
    index("idx_finance_tx_institution").on(t.institutionId),
    index("idx_finance_tx_parent").on(t.parentId),
  ],
);

export const financeBudgets = sqliteTable(
  "finance_budgets",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    categoryId: text("category_id")
      .notNull()
      .references(() => financeCategories.id, { onDelete: "cascade" }),
    yearMonth: text("year_month").notNull(),
    amountCents: integer("amount_cents", { mode: "number" }).notNull(),
    createdAt: integer("created_at", { mode: "number" }).notNull(),
    updatedAt: integer("updated_at", { mode: "number" }).notNull(),
  },
  (t) => [index("idx_finance_budgets_user_month").on(t.userId, t.yearMonth)],
);

export const financeIncomeGoals = sqliteTable(
  "finance_income_goals",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    year: integer("year", { mode: "number" }).notNull(),
    month: integer("month", { mode: "number" }).notNull(),
    stream: text("stream").notNull(),
    amountCents: integer("amount_cents", { mode: "number" }).notNull(),
    createdAt: integer("created_at", { mode: "number" }).notNull(),
    updatedAt: integer("updated_at", { mode: "number" }).notNull(),
  },
  (t) => [index("idx_finance_goals_user_year").on(t.userId, t.year, t.month)],
);

export type FinanceCategoryRow = typeof financeCategories.$inferSelect;
export type FinanceInstitutionRow = typeof financeInstitutions.$inferSelect;
export type FinanceTransactionRow = typeof financeTransactions.$inferSelect;
export type FinanceBudgetRow = typeof financeBudgets.$inferSelect;
export type FinanceIncomeGoalRow = typeof financeIncomeGoals.$inferSelect;

export const downloads = sqliteTable(
  "downloads",
  {
    id: text("id").primaryKey(),
    slug: text("slug").notNull().unique(),
    title: text("title").notNull(),
    description: text("description").notNull(),
    platform: text("platform").notNull(),
    version: text("version").notNull(),
    r2Key: text("r2_key").notNull(),
    fileName: text("file_name").notNull(),
    sizeBytes: integer("size_bytes", { mode: "number" }).notNull(),
    contentType: text("content_type").notNull(),
    etag: text("etag"),
    sha256: text("sha256"),
    published: integer("published", { mode: "boolean" }).notNull().default(true),
    sortOrder: integer("sort_order", { mode: "number" }).notNull().default(0),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: integer("created_at", { mode: "number" }).notNull(),
    updatedAt: integer("updated_at", { mode: "number" }).notNull(),
    fileUpdatedAt: integer("file_updated_at", { mode: "number" }).notNull(),
  },
  (t) => [
    index("idx_downloads_published_sort").on(t.published, t.sortOrder, t.title),
  ],
);

export const downloadVersions = sqliteTable(
  "download_versions",
  {
    id: text("id").primaryKey(),
    downloadId: text("download_id")
      .notNull()
      .references(() => downloads.id, { onDelete: "cascade" }),
    version: text("version").notNull(),
    r2Key: text("r2_key").notNull(),
    fileName: text("file_name").notNull(),
    sizeBytes: integer("size_bytes", { mode: "number" }).notNull(),
    contentType: text("content_type").notNull(),
    etag: text("etag"),
    sha256: text("sha256"),
    createdAt: integer("created_at", { mode: "number" }).notNull(),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
  },
  (t) => [
    index("idx_download_versions_download").on(t.downloadId, t.createdAt),
    index("idx_download_versions_lookup").on(t.downloadId, t.version, t.createdAt),
  ],
);

export type DownloadRow = typeof downloads.$inferSelect;
export type DownloadVersionRow = typeof downloadVersions.$inferSelect;

export const socialAccounts = sqliteTable(
  "social_accounts",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    projectSlug: text("project_slug"),
    platform: text("platform").notNull(),
    handle: text("handle").notNull(),
    displayName: text("display_name").notNull(),
    profileUrl: text("profile_url"),
    avatarUrl: text("avatar_url"),
    notes: text("notes"),
    isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
    createdAt: integer("created_at", { mode: "number" }).notNull(),
    updatedAt: integer("updated_at", { mode: "number" }).notNull(),
  },
  (t) => [
    unique("uq_social_accounts_user_platform_handle").on(t.userId, t.platform, t.handle),
    index("idx_social_accounts_user_platform").on(t.userId, t.platform, t.isActive),
    index("idx_social_accounts_user_project").on(t.userId, t.projectSlug),
  ],
);

export const socialDailySnapshots = sqliteTable(
  "social_daily_snapshots",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accountId: text("account_id")
      .notNull()
      .references(() => socialAccounts.id, { onDelete: "cascade" }),
    snapshotDate: text("snapshot_date").notNull(),
    views: integer("views", { mode: "number" }).notNull().default(0),
    reach: integer("reach", { mode: "number" }).notNull().default(0),
    impressions: integer("impressions", { mode: "number" }).notNull().default(0),
    followersTotal: integer("followers_total", { mode: "number" }).notNull().default(0),
    followersDelta: integer("followers_delta", { mode: "number" }).notNull().default(0),
    likes: integer("likes", { mode: "number" }).notNull().default(0),
    comments: integer("comments", { mode: "number" }).notNull().default(0),
    shares: integer("shares", { mode: "number" }).notNull().default(0),
    saves: integer("saves", { mode: "number" }).notNull().default(0),
    clicks: integer("clicks", { mode: "number" }).notNull().default(0),
    watchTimeMinutes: integer("watch_time_minutes", { mode: "number" }).notNull().default(0),
    messagesReceived: integer("messages_received", { mode: "number" }).notNull().default(0),
    messagesSent: integer("messages_sent", { mode: "number" }).notNull().default(0),
    estimatedRevenueCents: integer("estimated_revenue_cents", { mode: "number" })
      .notNull()
      .default(0),
    extraMetricsJson: text("extra_metrics_json"),
    sourceAgent: text("source_agent"),
    notes: text("notes"),
    recordedAt: integer("recorded_at", { mode: "number" }).notNull(),
    createdAt: integer("created_at", { mode: "number" }).notNull(),
    updatedAt: integer("updated_at", { mode: "number" }).notNull(),
  },
  (t) => [
    unique("uq_social_snapshots_account_date").on(t.accountId, t.snapshotDate),
    index("idx_social_snapshots_user_date").on(t.userId, t.snapshotDate),
    index("idx_social_snapshots_account_date").on(t.accountId, t.snapshotDate),
  ],
);

export const socialContentItems = sqliteTable(
  "social_content_items",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accountId: text("account_id")
      .notNull()
      .references(() => socialAccounts.id, { onDelete: "cascade" }),
    externalId: text("external_id").notNull(),
    title: text("title").notNull(),
    contentType: text("content_type").notNull().default("post"),
    publishedOn: text("published_on").notNull(),
    url: text("url"),
    thumbnailUrl: text("thumbnail_url"),
    views: integer("views", { mode: "number" }).notNull().default(0),
    likes: integer("likes", { mode: "number" }).notNull().default(0),
    comments: integer("comments", { mode: "number" }).notNull().default(0),
    shares: integer("shares", { mode: "number" }).notNull().default(0),
    saves: integer("saves", { mode: "number" }).notNull().default(0),
    watchTimeMinutes: integer("watch_time_minutes", { mode: "number" }).notNull().default(0),
    avgViewDurationSec: integer("avg_view_duration_sec", { mode: "number" })
      .notNull()
      .default(0),
    impressions: integer("impressions", { mode: "number" }).notNull().default(0),
    ctrBps: integer("ctr_bps", { mode: "number" }).notNull().default(0),
    reach: integer("reach", { mode: "number" }).notNull().default(0),
    clicks: integer("clicks", { mode: "number" }).notNull().default(0),
    followersGained: integer("followers_gained", { mode: "number" }).notNull().default(0),
    extraMetricsJson: text("extra_metrics_json"),
    lastSyncedAt: integer("last_synced_at", { mode: "number" }).notNull(),
    createdAt: integer("created_at", { mode: "number" }).notNull(),
    updatedAt: integer("updated_at", { mode: "number" }).notNull(),
  },
  (t) => [
    unique("uq_social_content_account_external").on(t.accountId, t.externalId),
    index("idx_social_content_user_published").on(t.userId, t.publishedOn),
    index("idx_social_content_account_views").on(t.accountId, t.views),
  ],
);

export type SocialAccountRow = typeof socialAccounts.$inferSelect;
export type SocialDailySnapshotRow = typeof socialDailySnapshots.$inferSelect;
export type SocialContentItemRow = typeof socialContentItems.$inferSelect;

export const contentItems = sqliteTable(
  "content_items",
  {
    id: text("id").primaryKey(),
    projectSlug: text("project_slug").notNull(),
    title: text("title").notNull(),
    description: text("description"),
    mediaType: text("media_type").notNull().default("video"),
    status: text("status").notNull().default("in_review"),
    generatorTool: text("generator_tool").notNull().default("other"),
    mediaUrl: text("media_url"),
    r2Key: text("r2_key"),
    thumbnailUrl: text("thumbnail_url"),
    durationSeconds: real("duration_seconds"),
    targetPlatformsJson: text("target_platforms_json").notNull().default("[]"),
    caption: text("caption"),
    tagsJson: text("tags_json").notNull().default("[]"),
    scheduledFor: integer("scheduled_for", { mode: "number" }),
    publishedAt: integer("published_at", { mode: "number" }),
    publishedUrl: text("published_url"),
    externalPostIdsJson: text("external_post_ids_json").notNull().default("{}"),
    sourcePrompt: text("source_prompt"),
    formatSlug: text("format_slug"),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: integer("created_at", { mode: "number" }).notNull(),
    updatedAt: integer("updated_at", { mode: "number" }).notNull(),
  },
  (t) => [
    index("idx_content_items_project_slug").on(t.projectSlug),
    index("idx_content_items_status").on(t.status),
    index("idx_content_items_scheduled_for").on(t.scheduledFor),
    index("idx_content_items_created_at").on(t.createdAt),
  ],
);

export const contentReviewMessages = sqliteTable(
  "content_review_messages",
  {
    id: text("id").primaryKey(),
    contentItemId: text("content_item_id")
      .notNull()
      .references(() => contentItems.id, { onDelete: "cascade" }),
    authorType: text("author_type").notNull().default("human"),
    authorName: text("author_name").notNull(),
    kind: text("kind").notNull().default("comment"),
    body: text("body").notNull(),
    clipStartSec: real("clip_start_sec"),
    clipEndSec: real("clip_end_sec"),
    clipLabel: text("clip_label"),
    status: text("status").notNull().default("open"),
    resolvedAt: integer("resolved_at", { mode: "number" }),
    resolvedBy: text("resolved_by"),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: integer("created_at", { mode: "number" }).notNull(),
  },
  (t) => [
    index("idx_content_review_item").on(t.contentItemId, t.createdAt),
    index("idx_content_review_status").on(t.status, t.kind),
  ],
);

export const contentInsights = sqliteTable(
  "content_insights",
  {
    id: text("id").primaryKey(),
    contentItemId: text("content_item_id")
      .notNull()
      .references(() => contentItems.id, { onDelete: "cascade" }),
    platform: text("platform").notNull(),
    source: text("source").notNull().default("manual"),
    externalPostId: text("external_post_id"),
    recordedAt: integer("recorded_at", { mode: "number" }).notNull(),
    views: integer("views", { mode: "number" }).notNull().default(0),
    likes: integer("likes", { mode: "number" }).notNull().default(0),
    comments: integer("comments", { mode: "number" }).notNull().default(0),
    shares: integer("shares", { mode: "number" }).notNull().default(0),
    saves: integer("saves", { mode: "number" }).notNull().default(0),
    watchTimeSeconds: integer("watch_time_seconds", { mode: "number" }).notNull().default(0),
    avgViewDurationSeconds: real("avg_view_duration_seconds"),
    ctrPercent: real("ctr_percent"),
    followersGained: integer("followers_gained", { mode: "number" }).notNull().default(0),
    notes: text("notes"),
    rawPayloadJson: text("raw_payload_json"),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: integer("created_at", { mode: "number" }).notNull(),
  },
  (t) => [
    index("idx_content_insights_item").on(t.contentItemId, t.recordedAt),
    index("idx_content_insights_platform").on(t.platform, t.recordedAt),
    index("idx_content_insights_recorded_at").on(t.recordedAt),
  ],
);

export const contentAttachments = sqliteTable(
  "content_attachments",
  {
    id: text("id").primaryKey(),
    contentItemId: text("content_item_id")
      .notNull()
      .references(() => contentItems.id, { onDelete: "cascade" }),
    kind: text("kind").notNull().default("file"),
    role: text("role").notNull().default("reference"),
    title: text("title").notNull(),
    notes: text("notes"),
    textContent: text("text_content"),
    fileUrl: text("file_url"),
    r2Key: text("r2_key"),
    fileName: text("file_name"),
    contentType: text("content_type"),
    sizeBytes: integer("size_bytes", { mode: "number" }),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: integer("created_at", { mode: "number" }).notNull(),
  },
  (t) => [
    index("idx_content_attachments_item").on(t.contentItemId, t.createdAt),
  ],
);

export const contentFormats = sqliteTable(
  "content_formats",
  {
    id: text("id").primaryKey(),
    slug: text("slug").notNull().unique(),
    name: text("name").notNull(),
    orientationsJson: text("orientations_json").notNull().default('["16:9"]'),
    defaultOrientation: text("default_orientation").notNull().default("16:9"),
    lengthRange: text("length_range").notNull().default(""),
    engine: text("engine").notNull(),
    skillsJson: text("skills_json").notNull().default("[]"),
    outputCategory: text("output_category").notNull().default("shorts"),
    supportedNichesJson: text("supported_niches_json").notNull().default("[]"),
    sceneArchitecture: text("scene_architecture")
      .notNull()
      .default("single_hyperframes"),
    pacingMinSec: real("pacing_min_sec").notNull().default(2.0),
    pacingMaxSec: real("pacing_max_sec").notNull().default(4.0),
    animationNotes: text("animation_notes").notNull().default(""),
    scriptTemplate: text("script_template").notNull().default(""),
    isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: integer("created_at", { mode: "number" }).notNull(),
    updatedAt: integer("updated_at", { mode: "number" }).notNull(),
  },
  (t) => [
    index("idx_content_formats_slug").on(t.slug),
    index("idx_content_formats_output_category").on(t.outputCategory),
    index("idx_content_formats_is_active").on(t.isActive),
  ],
);

export const contentSkills = sqliteTable(
  "content_skills",
  {
    id: text("id").primaryKey(),
    slug: text("slug").notNull().unique(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    scope: text("scope").notNull().default("local"),
    sourcePath: text("source_path"),
    instructionsMarkdown: text("instructions_markdown").notNull().default(""),
    tagsJson: text("tags_json").notNull().default("[]"),
    isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: integer("created_at", { mode: "number" }).notNull(),
    updatedAt: integer("updated_at", { mode: "number" }).notNull(),
  },
  (t) => [
    index("idx_content_skills_slug").on(t.slug),
    index("idx_content_skills_scope").on(t.scope),
  ],
);

export type ContentItemRow = typeof contentItems.$inferSelect;
export type ContentReviewMessageRow = typeof contentReviewMessages.$inferSelect;
export type ContentInsightRow = typeof contentInsights.$inferSelect;
export type ContentAttachmentRow = typeof contentAttachments.$inferSelect;
export type ContentFormatRow = typeof contentFormats.$inferSelect;
export type ContentSkillRow = typeof contentSkills.$inferSelect;

export const queueJobs = sqliteTable(
  "queue_jobs",
  {
    id: text("id").primaryKey(),
    queueName: text("queue_name").notNull().default("studio"),
    kind: text("kind").notNull(),
    status: text("status").notNull().default("queued"),
    priority: text("priority").notNull().default("medium"),
    title: text("title").notNull(),
    projectSlug: text("project_slug"),
    source: text("source").notNull().default("vercel"),
    payload: text("payload").notNull().default("{}"),
    createdAt: integer("created_at", { mode: "number" }).notNull(),
    updatedAt: integer("updated_at", { mode: "number" }).notNull(),
    claimedAt: integer("claimed_at", { mode: "number" }),
    claimedBy: text("claimed_by"),
    completedAt: integer("completed_at", { mode: "number" }),
    attempts: integer("attempts", { mode: "number" }).notNull().default(0),
    resultSummary: text("result_summary"),
    artifacts: text("artifacts"),
    error: text("error"),
  },
  (t) => [
    index("idx_queue_jobs_queue_status_created").on(
      t.queueName,
      t.status,
      t.createdAt,
    ),
    index("idx_queue_jobs_queue_project_created").on(
      t.queueName,
      t.projectSlug,
      t.createdAt,
    ),
    index("idx_queue_jobs_claim_next")
      .on(t.queueName, t.priority, t.createdAt, t.id)
      .where(sql`${t.status} = 'queued'`),
  ],
);

export type QueueJobRow = typeof queueJobs.$inferSelect;

export const goals = sqliteTable(
  "goals",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    trackingKind: text("tracking_kind").notNull(),
    periodKind: text("period_kind").notNull(),
    periodDay: text("period_day"),
    periodMonth: text("period_month"),
    periodYear: integer("period_year", { mode: "number" }),
    unitKind: text("unit_kind"),
    currency: text("currency"),
    unitNoun: text("unit_noun"),
    targetMinor: integer("target_minor", { mode: "number" }),
    parentId: text("parent_id"),
    sortOrder: integer("sort_order", { mode: "number" }).notNull().default(0),
    createdAt: integer("created_at", { mode: "number" }).notNull(),
    updatedAt: integer("updated_at", { mode: "number" }).notNull(),
  },
  (t) => [
    unique("goals_id_user_unique").on(t.id, t.userId),
    foreignKey({
      columns: [t.parentId, t.userId],
      foreignColumns: [t.id, t.userId],
    }).onDelete("restrict"),
    index("idx_goals_user_period").on(
      t.userId,
      t.periodKind,
      t.periodDay,
      t.periodMonth,
      t.periodYear,
    ),
    index("idx_goals_parent").on(t.parentId),
  ],
);

export const goalLogs = sqliteTable(
  "goal_logs",
  {
    id: text("id").primaryKey(),
    goalId: text("goal_id")
      .notNull()
      .references(() => goals.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    amountMinor: integer("amount_minor", { mode: "number" }).notNull(),
    note: text("note"),
    loggedOn: text("logged_on").notNull(),
    createdAt: integer("created_at", { mode: "number" }).notNull(),
  },
  (t) => [
    uniqueIndex("idx_goal_logs_complete_once")
      .on(t.goalId)
      .where(sql`${t.kind} = 'complete'`),
    index("idx_goal_logs_goal").on(t.goalId),
    index("idx_goal_logs_user_on").on(t.userId, t.loggedOn),
  ],
);

export type GoalTableRow = typeof goals.$inferSelect;
export type GoalLogTableRow = typeof goalLogs.$inferSelect;

