export type McpAuthKind = "personal-token" | "admin-token" | "env-token";

export interface McpToolDoc {
  name: string;
  summary: string;
  keyArgs?: string[];
  badge?: string;
}

export interface McpStdioProxyDoc {
  scriptPath: string;
  tokenEnvVar: string;
  urlEnvVar: string;
  note: string;
}

export interface McpServerDoc {
  id:
    | "kanban"
    | "leads"
    | "content"
    | "cms"
    | "finance"
    | "queue"
    | "analytics"
    | "downloads";
  serverKey: string;
  name: string;
  tagline: string;
  description: string;
  category:
    | "Workspace"
    | "Growth"
    | "Content"
    | "Operations"
    | "Analytics"
    | "Distribution";
  endpointPath: string;
  transport: string;
  authKind: McpAuthKind;
  authLabel: string;
  authDetails: string;
  tokenPlaceholder: string;
  dashboardPath?: string;
  dashboardLabel?: string;
  publicFeedPath?: string;
  highlights: string[];
  tools: McpToolDoc[];
  stdioProxy?: McpStdioProxyDoc;
}

export const DEFAULT_MCP_BASE_URL = "https://dashboard.potenciaapps.com.br";

export const MCP_CATALOG: readonly McpServerDoc[] = [
  {
    id: "kanban",
    serverKey: "potencia-kanban",
    name: "Kanban MCP",
    tagline: "Projects, sprint columns, and task cards",
    description:
      "Connect AI coding agents directly to Potencia Dashboard Kanban boards. List projects and columns, create tasks, inspect card details, and move work across Backlog, To do, In Progress, Review, and Done with atomic reordering.",
    category: "Workspace",
    endpointPath: "/api/kanban/mcp",
    transport: "Streamable HTTP (stateless JSON)",
    authKind: "personal-token",
    authLabel: "Personal Bearer Token (kbn_)",
    authDetails:
      "Mint one personal kbn_ token in /projects → MCP Access (stored as a SHA-256 hash in D1). The same token works across Kanban, Leads, Content Studio, Website CMS, Finance, Analytics, and Downloads.",
    tokenPlaceholder: "<YOUR_POTENCIA_MCP_TOKEN>",
    dashboardPath: "/projects",
    dashboardLabel: "Open Projects & Boards",
    highlights: [
      "Shared domain layer with the web board UI",
      "Atomic D1 batch card moves & reordering",
      "All created projects and cards are attributed to the token owner",
    ],
    tools: [
      {
        name: "list_projects",
        summary:
          "List available Kanban projects (slug, name, tagline, boardId) along with their status columns.",
      },
      {
        name: "create_project",
        summary:
          "Create a new dashboard project and its default Kanban board columns.",
        keyArgs: ["name", "slug?", "tagline?"],
      },
      {
        name: "list_tasks",
        summary:
          "Retrieve tasks for a project with optional filtering by status column, priority, text search, and limit.",
        keyArgs: ["projectSlug?", "status?", "priority?", "search?", "limit?"],
      },
      {
        name: "get_task",
        summary: "Retrieve full details of a single Kanban task by its cardId.",
        keyArgs: ["cardId"],
      },
      {
        name: "create_task",
        summary:
          "Create a new Kanban task card on a project board (defaults to 'To do' and 'medium' priority).",
        keyArgs: [
          "title",
          "projectSlug?",
          "description?",
          "status?",
          "priority?",
          "position?",
        ],
      },
      {
        name: "change_task_status",
        summary:
          "Move a task card to another status column by name or columnId, with optional target position.",
        keyArgs: ["cardId", "status", "position?"],
      },
      {
        name: "update_task",
        summary:
          "Update title, description, priority, and/or status column of an existing task. Omitted fields stay unchanged.",
        keyArgs: ["cardId", "title?", "description?", "priority?", "status?"],
      },
      {
        name: "list_task_attachments",
        summary:
          "List screenshots and videos attached to a Kanban card, optionally filtered by stage ('report' or 'resolution'), with presigned download URLs.",
        keyArgs: ["cardId", "stage?"],
      },
      {
        name: "attach_task_media_base64",
        summary:
          "Attach a screenshot or short video (≤ 3 MB decoded) directly to a Kanban card in one step (defaults to stage='resolution').",
        keyArgs: ["cardId", "filename", "base64", "mimeType?", "caption?", "stage?"],
      },
      {
        name: "create_task_attachment_upload_url",
        summary:
          "Generate a short-lived presigned R2 PUT URL for uploading larger screenshots or videos (up to 100 MB) to a Kanban card.",
        keyArgs: ["cardId", "filename", "mimeType?", "expiresInSeconds?"],
      },
      {
        name: "register_task_attachment",
        summary:
          "Register a media file previously uploaded to R2 via create_task_attachment_upload_url (defaults to stage='resolution').",
        keyArgs: ["cardId", "uploadKey", "filename", "mimeType?", "caption?", "stage?"],
      },
      {
        name: "delete_task_attachment",
        summary:
          "Delete an attached screenshot or video from a Kanban card (removes both the D1 record and R2 object).",
        keyArgs: ["cardId", "attachmentId"],
      },
    ],
  },
  {
    id: "leads",
    serverKey: "potencia-leads",
    name: "Leads MCP",
    tagline: "Outbound lead tracker, outreach logs, and funnel reporting",
    description:
      "Manage outbound sales pipelines across dashboard projects. Deduplicate leads by email, record multi-channel outreach touches with automatic status progression, schedule follow-ups, and compute real-time conversion reports.",
    category: "Growth",
    endpointPath: "/api/leads/mcp",
    transport: "Streamable HTTP (stateless JSON)",
    authKind: "personal-token",
    authLabel: "Personal Bearer Token (kbn_)",
    authDetails:
      "Uses the same shared personal kbn_ bearer token as all other Potencia MCPs. Mint or revoke tokens anytime from /leads or /projects → MCP Access.",
    tokenPlaceholder: "<YOUR_POTENCIA_MCP_TOKEN>",
    dashboardPath: "/leads",
    dashboardLabel: "Open Leads Tracker",
    highlights: [
      "Built-in email deduplication (return_existing or error)",
      "Automatic status advancement on outreach outcomes",
      "Dual ISO 8601 + epoch-ms timestamps on every response",
    ],
    tools: [
      {
        name: "list_projects",
        summary:
          "List all registered dashboard projects with their slugs, names, taglines, and board IDs.",
      },
      {
        name: "create_project",
        summary:
          "Create a new dashboard project workspace with an automatic default Kanban board.",
        keyArgs: ["name", "slug?", "tagline?"],
      },
      {
        name: "list_leads",
        summary:
          "List outbound leads filtered by projectSlug, status, substring search, and limit (1–500).",
        keyArgs: ["projectSlug?", "status?", "search?", "limit?"],
      },
      {
        name: "get_lead",
        summary:
          "Retrieve full details of a single lead by leadId along with its chronological outreach logs.",
        keyArgs: ["leadId"],
      },
      {
        name: "find_lead_by_email",
        summary:
          "Find leads matching an email address (case-insensitive, trimmed), optionally scoped to a project.",
        keyArgs: ["email", "projectSlug?"],
      },
      {
        name: "create_lead",
        summary:
          "Create a new outbound lead with email deduplication and an optional initialApproach logged immediately.",
        keyArgs: [
          "projectSlug",
          "name",
          "email?",
          "company?",
          "onDuplicate?",
          "initialApproach?",
        ],
      },
      {
        name: "update_lead",
        summary:
          "Update lead metadata, status, nextFollowUpAt, or lastContactedAt. Unspecified fields remain unchanged.",
        keyArgs: ["leadId", "status?", "notes?", "nextFollowUpAt?"],
      },
      {
        name: "delete_lead",
        summary:
          "Delete a lead by leadId and cascade-delete all associated outreach logs.",
        keyArgs: ["leadId"],
      },
      {
        name: "log_approach",
        summary:
          "Record an outreach touch (email, LinkedIn, call, WhatsApp, etc.) with automatic status progression.",
        keyArgs: [
          "leadId",
          "channel?",
          "direction?",
          "outcome?",
          "subject?",
          "message?",
          "nextFollowUpAt?",
        ],
      },
      {
        name: "list_lead_logs",
        summary:
          "Retrieve the complete outreach interaction log history for a specific lead.",
        keyArgs: ["leadId"],
      },
      {
        name: "delete_lead_log",
        summary:
          "Delete an outreach log entry and recalculate the lead's last_contacted_at timestamp.",
        keyArgs: ["leadId", "logId"],
      },
      {
        name: "leads_report",
        summary:
          "Compute real-time outbound funnel metrics, stage counts, reply/conversion rates, and follow-up queues.",
        keyArgs: ["projectSlug?"],
      },
    ],
  },
  {
    id: "content",
    serverKey: "potencia-content",
    name: "Content Studio MCP",
    tagline:
      "AI video & 3D deliverables, clip-anchored review fixes, attachments, and schedule gaps",
    description:
      "Coordinate AI-generated videos, images, and 3D deliverables (Blender, Three.js, Veo, Runway, Sora, Midjourney, HyperFrames) with human reviewers. Fetch timestamped clip change requests, read attached reference files and prompts, submit updated renders, resolve review threads, inspect calendar gaps, and log social performance insights.",
    category: "Content",
    endpointPath: "/api/content/mcp",
    transport: "Streamable HTTP (stateless JSON)",
    authKind: "personal-token",
    authLabel: "Personal Bearer Token (kbn_)",
    authDetails:
      "Uses the same shared personal kbn_ bearer token as all other Potencia MCPs. Mint or revoke tokens anytime from /content → AI MCP Setup or /projects → MCP Access.",
    tokenPlaceholder: "<YOUR_POTENCIA_MCP_TOKEN>",
    dashboardPath: "/content",
    dashboardLabel: "Open Content Studio",
    highlights: [
      "Clip-anchored change requests with start/end seconds & section labels",
      "Reference file attachments (presigned R2 downloadUrl) & inline prompts/scripts",
      "Live posting calendar gap detection & social performance insights",
    ],
    tools: [
      {
        name: "list_content_projects",
        summary:
          "List available dashboard projects (slug, name, tagline) for tagging AI Content Studio deliverables.",
      },
      {
        name: "list_content_items",
        summary:
          "List content deliverables filtered by projectSlug, status, platform, mediaType, open fix state, or search text.",
        keyArgs: [
          "projectSlug?",
          "status?",
          "platform?",
          "mediaType?",
          "hasOpenFixes?",
          "search?",
        ],
      },
      {
        name: "get_content_item",
        summary:
          "Retrieve full details for a content item by ID, including its review thread, open clip fix requests, insight snapshots, and attached inputs.",
        keyArgs: ["id"],
      },
      {
        name: "get_pending_fixes",
        summary:
          "Get all open clip-anchored change requests (clipRange, clipStartSec/EndSec, clipLabel) with parent prompt, mediaUrl, and attachment summaries.",
        keyArgs: ["projectSlug?", "contentItemId?"],
      },
      {
        name: "upsert_content_item",
        summary:
          "Create a new content item (omit id) or update an existing one with mediaUrl, r2Key, generatorTool, status, targetPlatforms, scheduledFor, and sourcePrompt.",
        keyArgs: [
          "id?",
          "projectSlug?",
          "title?",
          "status?",
          "generatorTool?",
          "mediaUrl?",
          "scheduledFor?",
          "sourcePrompt?",
          "formatSlug?",
        ],
      },
      {
        name: "post_review_message",
        summary:
          "Post an agent_update or comment in an item's review thread with optional clip timestamps and moveToInReview status transition.",
        keyArgs: [
          "contentItemId",
          "body",
          "kind?",
          "clipStartSec?",
          "clipEndSec?",
          "clipLabel?",
          "moveToInReview?",
        ],
      },
      {
        name: "resolve_review_comment",
        summary:
          "Mark a clip-anchored change request as resolved or reopened, with an optional agent_update reply and moveToInReview transition.",
        keyArgs: ["messageId", "resolved?", "replyBody?", "moveToInReview?"],
      },
      {
        name: "log_content_insight",
        summary:
          "Log a manual or API-sourced social performance snapshot (views, likes, comments, shares, saves, watch time, CTR, followers) for a content item.",
        keyArgs: [
          "contentItemId",
          "platform",
          "views?",
          "likes?",
          "comments?",
          "shares?",
          "saves?",
          "recordedAt?",
        ],
      },
      {
        name: "get_schedule_gaps",
        summary:
          "Inspect the posting calendar for missing or partial dates that still need content, plus ready items without a scheduled slot.",
        keyArgs: ["projectSlug?", "startDate?", "endDate?", "dailyTarget?"],
      },
      {
        name: "create_content_upload_url",
        summary:
          "Generate a short-lived presigned R2 PUT URL for uploading rendered videos, thumbnails, or reference attachments (up to 100 MB) before calling upsert_content_item or add_content_attachment.",
        keyArgs: [
          "projectSlug",
          "filename",
          "contentType?",
          "purpose?",
          "contentLength?",
          "expiresInSeconds?",
        ],
      },
      {
        name: "list_content_attachments",
        summary:
          "List attached reference files, 3D models, audio, and inline text snippets (prompts, scripts, notes) with short-lived presigned R2 downloadUrl links.",
        keyArgs: ["contentItemId", "kind?", "role?"],
      },
      {
        name: "add_content_attachment",
        summary:
          "Attach a reference file (via r2Key and/or fileUrl) or an inline text snippet (prompt, script, notes) to a content item.",
        keyArgs: [
          "contentItemId",
          "kind",
          "title",
          "role?",
          "textContent?",
          "fileUrl?",
          "r2Key?",
          "notes?",
        ],
      },
      {
        name: "delete_content_attachment",
        summary:
          "Delete an attachment belonging to a content item by attachmentId.",
        keyArgs: ["contentItemId", "attachmentId"],
      },
      {
        name: "list_content_formats",
        summary:
          "List registered video/content formats filtered by outputCategory, orientation, niche, active state, or search text.",
        keyArgs: [
          "outputCategory?",
          "orientation?",
          "niche?",
          "includeInactive?",
          "search?",
        ],
      },
      {
        name: "get_content_format",
        summary:
          "Fetch a single content format by id or slug along with matching content_skills records (skillRecords).",
        keyArgs: ["id?", "slug?"],
      },
      {
        name: "upsert_content_format",
        summary:
          "Idempotently create or update a content format by id or slug (orientations, engine, skills, pacing, scriptTemplate).",
        keyArgs: [
          "id?",
          "slug",
          "name",
          "engine",
          "orientations?",
          "skills?",
          "outputCategory?",
          "isActive?",
        ],
      },
      {
        name: "delete_content_format",
        summary: "Delete a content format by id or slug.",
        keyArgs: ["id?", "slug?"],
      },
      {
        name: "list_content_skills",
        summary:
          "List production skills filtered by scope, active state, or search text (lightweight by default unless includeInstructions is true).",
        keyArgs: [
          "scope?",
          "includeInactive?",
          "includeInstructions?",
          "search?",
        ],
      },
      {
        name: "upsert_content_skill",
        summary:
          "Idempotently create or update a production skill by id or slug with markdown instructions and tags.",
        keyArgs: [
          "id?",
          "slug",
          "name",
          "scope?",
          "instructionsMarkdown?",
          "tags?",
          "isActive?",
        ],
      },
      {
        name: "delete_content_skill",
        summary: "Delete a content skill by id or slug.",
        keyArgs: ["id?", "slug?"],
      },
    ],
  },
  {
    id: "cms",
    serverKey: "potencia-cms",
    name: "Website CMS MCP",
    tagline:
      "Website articles, Fashion Kingdom looks, public feeds, and Content Studio links",
    description:
      "Author, review, schedule, and publish Markdown articles and typed looks organized by project (/cms → /cms/[projectSlug]). Serves published entries per project from the cached public read feeds and links or spawns promotional media deliverables directly in Content Studio.",
    category: "Content",
    endpointPath: "/api/cms/mcp",
    transport: "Streamable HTTP (stateless JSON)",
    authKind: "personal-token",
    authLabel: "Personal Bearer Token (kbn_)",
    authDetails:
      "Uses the same shared personal kbn_ bearer token as all other Potencia MCPs. Mint or revoke tokens anytime from /cms → AI MCP Setup, /cms/[projectSlug] → AI MCP Setup, or /projects → MCP Access.",
    tokenPlaceholder: "<YOUR_POTENCIA_MCP_TOKEN>",
    dashboardPath: "/cms",
    dashboardLabel: "Open Website CMS",
    publicFeedPath: "/api/cms/public",
    highlights: [
      "Project-scoped CMS workspaces (/cms/[projectSlug]) with idempotent upsert_article by (projectSlug, slug)",
      "Unauthenticated public feeds at /api/cms/public?projectSlug=<slug> and /api/cms/public/looks?projectSlug=<slug>",
      "Direct Content Studio integration to link assets or spawn promo items",
    ],
    tools: [
      {
        name: "list_cms_projects",
        summary:
          "List available dashboard projects (slug, name, tagline) for organizing website articles.",
      },
      {
        name: "list_articles",
        summary:
          "List CMS articles filtered by projectSlug, status, locale, category, tag, featured flag, search text, limit, and offset.",
        keyArgs: [
          "projectSlug?",
          "status?",
          "locale?",
          "category?",
          "tag?",
          "featured?",
          "search?",
        ],
      },
      {
        name: "get_article",
        summary:
          "Retrieve full Markdown, SEO metadata, and linked Content Studio items for an article by id or projectSlug + slug.",
        keyArgs: ["id?", "projectSlug?", "slug?"],
      },
      {
        name: "upsert_article",
        summary:
          "Create a new website article (when id is omitted and slug is unmatched) or update an existing one by id or (projectSlug, slug).",
        keyArgs: [
          "id?",
          "projectSlug?",
          "slug?",
          "title?",
          "bodyMarkdown?",
          "status?",
          "locale?",
          "tags?",
        ],
      },
      {
        name: "publish_article",
        summary:
          "Transition an article to published, scheduled, draft, or archived with automatic publishedAt and scheduledFor handling.",
        keyArgs: [
          "id?",
          "projectSlug?",
          "slug?",
          "status?",
          "publishedAt?",
          "scheduledFor?",
        ],
      },
      {
        name: "delete_article",
        summary:
          "Delete a CMS article by id or (projectSlug, slug) and cascade-delete its Content Studio links.",
        keyArgs: ["id?", "projectSlug?", "slug?"],
      },
      {
        name: "link_content_item",
        summary:
          "Link an existing Content Studio item to a CMS article (idempotently updates relationType if already linked).",
        keyArgs: ["articleId", "contentItemId", "relationType?"],
      },
      {
        name: "unlink_content_item",
        summary:
          "Remove the link between a CMS article and a Content Studio item without deleting either record.",
        keyArgs: ["articleId", "contentItemId"],
      },
      {
        name: "create_studio_item_from_article",
        summary:
          "Spawn a new Content Studio deliverable pre-filled from a CMS article and link them automatically.",
        keyArgs: [
          "articleId",
          "title?",
          "mediaType?",
          "generatorTool?",
          "targetPlatforms?",
          "relationType?",
        ],
      },
      {
        name: "list_looks",
        summary:
          "List CMS looks and nested pieces filtered by projectSlug, status, search text, limit, and offset.",
        keyArgs: ["projectSlug?", "status?", "search?"],
      },
      {
        name: "get_look",
        summary:
          "Retrieve a look and its nested pieces by id or projectSlug + slug.",
        keyArgs: ["id?", "projectSlug?", "slug?"],
      },
      {
        name: "upsert_look",
        summary:
          "Create a look or update one by id or (projectSlug, slug). Omit pieces to leave children. Pass pieces to replace by slug.",
        keyArgs: [
          "id?",
          "projectSlug?",
          "slug?",
          "lookNumber?",
          "character?",
          "pieces?",
        ],
      },
      {
        name: "publish_look",
        summary:
          "Transition a look to published, scheduled, draft, or archived with automatic publishedAt and scheduledFor handling.",
        keyArgs: [
          "id?",
          "projectSlug?",
          "slug?",
          "status?",
          "publishedAt?",
          "scheduledFor?",
        ],
      },
      {
        name: "delete_look",
        summary:
          "Delete a CMS look by id or (projectSlug, slug) and cascade-delete its pieces.",
        keyArgs: ["id?", "projectSlug?", "slug?"],
      },
    ],
  },
  {
    id: "finance",
    serverKey: "potencia-finance",
    name: "Finance MCP",
    tagline: "Personal & company ledger, budgets, and income goals",
    description:
      "Read and write personal and company financial ledgers with integer-centavo precision. Track expenses, bills, itemized bill children, installment series, categories, banks/wallets, monthly budgets, income goals, and computed summaries.",
    category: "Operations",
    endpointPath: "/api/finance/mcp",
    transport: "Streamable HTTP (stateless JSON)",
    authKind: "personal-token",
    authLabel: "Personal Bearer Token (kbn_)",
    authDetails:
      "Uses the same shared personal kbn_ bearer token (minted in /projects → MCP Access) and scopes all ledger reads/writes to the token owner. Legacy FINANCE_MCP_TOKEN + FINANCE_MCP_OWNER_EMAIL remain an optional fallback.",
    tokenPlaceholder: "<YOUR_POTENCIA_MCP_TOKEN>",
    dashboardPath: "/financas",
    dashboardLabel: "Open Finanças",
    highlights: [
      "Integer centavos in arguments (R$ 12,34 = 1234) with formatted amountBrl outputs",
      "Supports personal & company scopes, bills, and installment expansion",
      "All overviews and summaries are computed live from ledger rows",
    ],
    tools: [
      {
        name: "list_transactions",
        summary:
          "List ledger rows and bill summaries for a month (YYYY-MM) or year (YYYY), filtered by scope.",
        keyArgs: ["month?", "year?", "scope?"],
      },
      {
        name: "create_transaction",
        summary:
          "Create a ledger row, parent bill, itemized bill child, or expanded monthly installment series.",
        keyArgs: [
          "occurredOn",
          "description",
          "type",
          "amountCents",
          "paymentMethod",
          "status",
        ],
      },
      {
        name: "update_transaction",
        summary:
          "Update an existing ledger row owned by the user. Omitted fields stay unchanged.",
        keyArgs: ["id", "amountCents?", "status?", "categoryId?", "notes?"],
      },
      {
        name: "delete_transaction",
        summary: "Delete one ledger row owned by the user.",
        keyArgs: ["id"],
      },
      {
        name: "mark_transaction_paid",
        summary:
          "Mark a ledger row completed, optionally updating amountCents to the actual settled amount.",
        keyArgs: ["id", "amountCents?"],
      },
      {
        name: "list_categories",
        summary:
          "List expense categories for the user, seeding starter categories on first use.",
      },
      {
        name: "create_category",
        summary: "Create a new expense category.",
        keyArgs: ["name"],
      },
      {
        name: "update_category",
        summary: "Rename an existing expense category.",
        keyArgs: ["id", "name"],
      },
      {
        name: "delete_category",
        summary:
          "Delete a category that has no ledger rows (removes associated budgets).",
        keyArgs: ["id"],
      },
      {
        name: "list_institutions",
        summary: "List banks and wallets along with their short role notes.",
      },
      {
        name: "create_institution",
        summary: "Create a bank or wallet with an optional role note.",
        keyArgs: ["name", "roleNote?"],
      },
      {
        name: "update_institution",
        summary: "Rename an institution or update its role note.",
        keyArgs: ["id", "name", "roleNote?"],
      },
      {
        name: "delete_institution",
        summary: "Delete an institution that has no ledger rows.",
        keyArgs: ["id"],
      },
      {
        name: "list_budgets",
        summary: "List monthly category budgets for a given year (YYYY).",
        keyArgs: ["year"],
      },
      {
        name: "set_budget",
        summary:
          "Set a category budget for a month in centavos (0 removes it), or pass items to replace the whole month.",
        keyArgs: ["yearMonth", "categoryId?", "amountCents?", "items?"],
      },
      {
        name: "list_income_goals",
        summary: "List monthly income targets for a year.",
        keyArgs: ["year"],
      },
      {
        name: "set_income_goal",
        summary:
          "Set a monthly income target by revenue stream, or pass items to replace the entire year.",
        keyArgs: ["year", "month?", "stream?", "amountCents?", "items?"],
      },
      {
        name: "get_overview",
        summary:
          "Computed overview for a month or year: income, paid/pending expenses, net, savings rate, budgets, and goals.",
        keyArgs: ["month?", "year?", "scope?", "asOf?"],
      },
      {
        name: "get_month_summary",
        summary:
          "Computed month summary from the ledger with the same payload as get_overview.",
        keyArgs: ["month", "scope?", "asOf?"],
      },
      {
        name: "get_year_summary",
        summary:
          "Computed year summary from the ledger, including all 12 income-goal months.",
        keyArgs: ["year", "scope?", "asOf?"],
      },
      {
        name: "list_project_incomes",
        summary:
          "List recurring monthly income schedules linked to projects, with received vs. pending progress.",
        keyArgs: ["project?"],
      },
      {
        name: "create_project_income",
        summary:
          "Link a project to recurring monthly income for a fixed number of months and automatically generate monthly pending income transactions.",
        keyArgs: [
          "projectId",
          "amountCents",
          "startOn",
          "monthCount",
          "scope?",
          "revenueStream?",
        ],
      },
      {
        name: "delete_project_income",
        summary:
          "Delete a project recurring income schedule and cancel its remaining pending monthly transactions (received rows are preserved).",
        keyArgs: ["id"],
      },
    ],
  },
  {
    id: "queue",
    serverKey: "potencia-queue",
    name: "Queue MCP",
    tagline: "Persistent cross-environment job queue with atomic claims",
    description:
      "Enqueue, inspect, claim, complete, fail, retry, and cancel asynchronous jobs stored in D1. Supports priority ordering, stale-claim takeover, idempotent state transitions, and opaque JSON payloads.",
    category: "Operations",
    endpointPath: "/api/queue/mcp",
    transport: "Streamable HTTP (stateless JSON)",
    authKind: "personal-token",
    authLabel: "Personal Bearer Token (kbn_)",
    authDetails:
      "Uses the same shared personal kbn_ bearer token as all other Potencia MCPs. Mint or revoke tokens anytime from /projects → MCP Access.",
    tokenPlaceholder: "<YOUR_POTENCIA_MCP_TOKEN>",
    highlights: [
      "Single-statement atomic claim_job & claim_next_job with stale takeover",
      "Idempotent state transitions and opaque JSON payloads without truncation",
      "Priority ordering (urgent > high > medium > low) with FIFO tie-breaking",
    ],
    tools: [
      {
        name: "enqueue_job",
        summary:
          "Create a new job in 'queued' status with an opaque JSON object payload.",
        keyArgs: ["kind", "title", "payload", "queueName?", "priority?", "projectSlug?", "source?"],
      },
      {
        name: "list_jobs",
        summary:
          "List jobs filtered by queueName, status, kind, or projectSlug, with totalMatched before limit.",
        keyArgs: ["queueName?", "status?", "kind?", "projectSlug?", "limit?", "order?"],
      },
      {
        name: "get_job",
        summary: "Fetch a single queue job by ID.",
        keyArgs: ["id"],
      },
      {
        name: "claim_job",
        summary:
          "Atomically claim a queued job or take over a stale running job held by another worker (idempotent for same workerId).",
        keyArgs: ["id", "workerId", "staleAfterMs?"],
      },
      {
        name: "claim_next_job",
        summary:
          "Atomically claim the highest-priority queued (or stale running) job, optionally filtered by kinds.",
        keyArgs: ["workerId", "queueName?", "kinds?", "staleAfterMs?"],
      },
      {
        name: "complete_job",
        summary:
          "Mark a queued, running, or failed job as done with a summary and optional artifacts list.",
        keyArgs: ["id", "summary", "artifacts?"],
      },
      {
        name: "fail_job",
        summary:
          "Mark a queued or running job as failed with an error message (idempotent with identical error).",
        keyArgs: ["id", "error"],
      },
      {
        name: "retry_job",
        summary:
          "Return a failed, cancelled, or stale running job back to queued status, clearing claim and completion metadata.",
        keyArgs: ["id", "staleAfterMs?"],
      },
      {
        name: "cancel_job",
        summary:
          "Cancel a queued, running, or failed job (idempotent when already cancelled).",
        keyArgs: ["id"],
      },
      {
        name: "get_queue_stats",
        summary:
          "Return job counts grouped by status plus total for a queue.",
        keyArgs: ["queueName?"],
      },
    ],
  },
  {
    id: "analytics",
    serverKey: "potencia-analytics",
    name: "Analytics MCP",
    tagline: "Multi-platform social metrics, daily snapshots, and Studio reports",
    description:
      "Push daily social media performance snapshots and per-item content stats across YouTube, TikTok, Instagram, Facebook, and WhatsApp without platform API keys, and query Studio-style analytics overviews grouped by project or platform.",
    category: "Analytics",
    endpointPath: "/api/analytics/mcp",
    transport: "Streamable HTTP (stateless JSON)",
    authKind: "personal-token",
    authLabel: "Personal Bearer Token (kbn_)",
    authDetails:
      "Uses the same shared personal kbn_ bearer token (minted in /projects → MCP Access) and scopes every account and snapshot to the token owner. Legacy ANALYTICS_MCP_TOKEN + ANALYTICS_MCP_OWNER_EMAIL remain an optional fallback.",
    tokenPlaceholder: "<YOUR_POTENCIA_MCP_TOKEN>",
    dashboardPath: "/analytics",
    dashboardLabel: "Open Analytics",
    highlights: [
      "Idempotent daily snapshots & batch backfills (up to 500 per call)",
      "Links social accounts to Dashboard Projects via projectSlug",
      "Covers YouTube, TikTok, Instagram, Facebook, and WhatsApp",
    ],
    tools: [
      {
        name: "list_projects",
        summary:
          "List Dashboard Projects so agents can discover valid projectSlug values for linking social accounts.",
      },
      {
        name: "list_accounts",
        summary:
          "List registered social media accounts for the owner, optionally filtered by platform, projectSlug, or inactive status.",
        keyArgs: ["platform?", "projectSlug?", "includeInactive?"],
      },
      {
        name: "upsert_account",
        summary:
          "Idempotently create or update a social media account keyed by (platform, handle), optionally linked to a Dashboard Project.",
        keyArgs: ["platform", "handle", "displayName", "projectSlug?", "isActive?"],
      },
      {
        name: "delete_account",
        summary:
          "Delete a social media account (and cascade-delete its snapshots and content items) by accountId or (platform, handle).",
        keyArgs: ["accountId?", "platform?", "handle?"],
      },
      {
        name: "record_daily_snapshot",
        summary:
          "Idempotently upsert one daily metrics snapshot for an account on snapshotDate (YYYY-MM-DD).",
        keyArgs: [
          "accountId?",
          "platform?",
          "handle?",
          "snapshotDate",
          "views?",
          "reach?",
          "followersTotal?",
        ],
      },
      {
        name: "record_daily_snapshots_batch",
        summary:
          "Batch upsert up to 500 daily snapshots in one call for 7d/28d Studio backfills.",
        keyArgs: ["snapshots"],
      },
      {
        name: "list_daily_snapshots",
        summary:
          "List recorded daily snapshots filtered by accountId, platform, projectSlug, startDate, endDate, and limit.",
        keyArgs: [
          "accountId?",
          "platform?",
          "projectSlug?",
          "startDate?",
          "endDate?",
          "limit?",
        ],
      },
      {
        name: "upsert_content_item",
        summary:
          "Idempotently create or update a video, short, reel, post, story, broadcast, status, or live item keyed by (account, externalId).",
        keyArgs: [
          "accountId?",
          "platform?",
          "handle?",
          "externalId",
          "title",
          "contentType?",
          "publishedOn",
          "views?",
        ],
      },
      {
        name: "upsert_content_items_batch",
        summary:
          "Batch upsert up to 500 content items in one call (accepting accountId or platform + handle).",
        keyArgs: ["items"],
      },
      {
        name: "list_content_items",
        summary:
          "List recorded content items ordered by views descending, filtered by accountId, platform, projectSlug, contentType, and limit.",
        keyArgs: ["accountId?", "platform?", "projectSlug?", "contentType?", "limit?"],
      },
      {
        name: "get_analytics_overview",
        summary:
          "Compute Studio-style analytics overview: KPIs with period deltas, daily series, platform breakdown, account summaries, and top content.",
        keyArgs: ["platform?", "projectSlug?", "accountId?", "range?", "asOf?"],
      },
    ],
  },
  {
    id: "downloads",
    serverKey: "potencia-downloads",
    name: "Downloads MCP",
    tagline: "Versioned R2 binary distribution & release rollbacks",
    description:
      "Publish and manage downloadable binaries (Android APKs, desktop installers, archives, PDFs) in Cloudflare R2 and serve them live via the public downloads feed with immutable versioned keys and instant rollbacks.",
    category: "Distribution",
    endpointPath: "/api/downloads/mcp",
    transport: "Streamable HTTP + optional local stdio proxy",
    authKind: "admin-token",
    authLabel: "Personal Token (kbn_) + Admin Allowlist",
    authDetails:
      "Uses the same shared personal kbn_ token as all other Potencia MCPs, plus an admin email allowlist (DOWNLOADS_ADMIN_EMAILS; fails closed with 403 if unset).",
    tokenPlaceholder: "<YOUR_POTENCIA_MCP_TOKEN>",
    publicFeedPath: "/api/downloads/public",
    highlights: [
      "Immutable R2 keys (downloads/<slug>/<version>/<fileName>) prevent CDN staleness",
      "Presigned PUT URLs support large binaries up to 500 MB",
      "Version history with one-call rollbackToVersion & protected legacy APK key",
    ],
    tools: [
      {
        name: "list_downloads",
        summary:
          "List cataloged downloads with public R2 URLs, landing URLs, versions, sizes, and dual timestamps.",
        keyArgs: ["includeUnpublished?"],
      },
      {
        name: "get_download",
        summary:
          "Retrieve full details of a single download by slug along with its download_versions history.",
        keyArgs: ["slug"],
      },
      {
        name: "create_upload_url",
        summary:
          "Generate a short-lived presigned R2 PUT URL (60–3600s) and curlExample for large binaries.",
        keyArgs: [
          "slug",
          "version",
          "fileName",
          "contentType?",
          "contentLength?",
          "expiresInSeconds?",
        ],
      },
      {
        name: "create_download",
        summary:
          "Register an uploaded R2 object as a download; HEADs R2 for authoritative size, ETag, and Content-Type.",
        keyArgs: [
          "slug",
          "title",
          "description",
          "platform",
          "version",
          "uploadKey",
        ],
      },
      {
        name: "update_download",
        summary:
          "Edit metadata, publish/unpublish, replace the file with a new version, or roll back via rollbackToVersion.",
        keyArgs: [
          "slug",
          "title?",
          "published?",
          "version?",
          "uploadKey?",
          "rollbackToVersion?",
        ],
      },
      {
        name: "delete_download",
        summary:
          "Delete a download and its version history (confirm: true required), optionally deleting its R2 objects.",
        keyArgs: ["slug", "confirm", "deleteFiles?"],
      },
      {
        name: "upload_file_base64",
        summary:
          "Server-side R2 PUT for small files (≤ 3 MB decoded), returning an uploadKey for create_download or update_download.",
        keyArgs: ["slug", "version", "fileName", "dataBase64", "contentType?"],
      },
      {
        name: "upload_local_file",
        summary:
          "Streams a local file from disk straight to R2, computes SHA-256, infers platform/MIME, and commits the download in one step.",
        keyArgs: ["slug", "version", "filePath", "title?", "description?"],
        badge: "stdio proxy",
      },
    ],
    stdioProxy: {
      scriptPath: "/path/to/potencia-dashboard/scripts/downloads-mcp-stdio.mjs",
      tokenEnvVar: "DOWNLOADS_MCP_TOKEN",
      urlEnvVar: "DOWNLOADS_MCP_URL",
      note: "Adds `upload_local_file` so agents can upload local APKs or installers straight to R2 with SHA-256 verification in one tool call.",
    },
  },
];

export function getMcpCatalogStats(catalog: readonly McpServerDoc[] = MCP_CATALOG) {
  const serverCount = catalog.length;
  const totalTools = catalog.reduce((sum, server) => sum + server.tools.length, 0);
  const stdioProxyCount = catalog.filter((server) => Boolean(server.stdioProxy)).length;
  return { serverCount, totalTools, stdioProxyCount };
}

export function buildAntigravityConfig(
  server: McpServerDoc,
  baseUrl: string = DEFAULT_MCP_BASE_URL,
): string {
  const cleanBase = baseUrl.replace(/\/+$/, "");
  return JSON.stringify(
    {
      mcpServers: {
        [server.serverKey]: {
          serverUrl: `${cleanBase}${server.endpointPath}`,
          headers: {
            Authorization: `Bearer ${server.tokenPlaceholder}`,
          },
        },
      },
    },
    null,
    2,
  );
}

export function buildCursorConfig(
  server: McpServerDoc,
  baseUrl: string = DEFAULT_MCP_BASE_URL,
): string {
  const cleanBase = baseUrl.replace(/\/+$/, "");
  return JSON.stringify(
    {
      mcpServers: {
        [server.serverKey]: {
          url: `${cleanBase}${server.endpointPath}`,
          headers: {
            Authorization: `Bearer ${server.tokenPlaceholder}`,
          },
        },
      },
    },
    null,
    2,
  );
}

export function buildStdioConfig(
  server: McpServerDoc,
  baseUrl: string = DEFAULT_MCP_BASE_URL,
): string | null {
  if (!server.stdioProxy) return null;
  const cleanBase = baseUrl.replace(/\/+$/, "");
  return JSON.stringify(
    {
      mcpServers: {
        [server.serverKey]: {
          command: "node",
          args: [server.stdioProxy.scriptPath],
          env: {
            [server.stdioProxy.tokenEnvVar]: server.tokenPlaceholder,
            [server.stdioProxy.urlEnvVar]: `${cleanBase}${server.endpointPath}`,
          },
        },
      },
    },
    null,
    2,
  );
}
