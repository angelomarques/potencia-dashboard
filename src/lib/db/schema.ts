import { type AnySQLiteColumn, sqliteTable, text, integer, index } from "drizzle-orm/sqlite-core";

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

