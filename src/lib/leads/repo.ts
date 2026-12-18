import "server-only";
import {
  d1Batch,
  d1BatchQuery,
  d1Query,
  type D1QueryResult,
  type D1Statement,
} from "@/lib/db/d1-http";
import { listDashboardProjects } from "@/lib/projects/registry";
import {
  computeLeadsReport,
  computeReportWindows,
  roundPercent,
  type ChannelOutreachBreakdown,
  type LeadsReportSummary,
  type ProjectOutreachBreakdown,
} from "./report";
import {
  LEAD_LOGS_PAGE_SIZE,
  LEADS_PAGE_SIZE,
  OUTREACH_CHANNELS,
  deriveLeadStatusFromOutcome,
  isValidLeadFollowUpFilter,
  isValidLeadSortColumn,
  isValidLeadStatus,
  isValidOutreachChannel,
  isValidOutreachDirection,
  isValidOutreachOutcome,
  isValidSortDirection,
  parsePageLimit,
  parsePageOffset,
  type CreateLeadInput,
  type CreateOutreachLogInput,
  type Lead,
  type LeadFollowUpFilter,
  type LeadOutreachLog,
  type LeadOutreachLogWithLead,
  type LeadSortColumn,
  type LeadStatus,
  type LeadWithStats,
  type OutreachChannel,
  type OutreachDirection,
  type OutreachOutcome,
  type SortDirection,
  type UpdateLeadInput,
} from "./types";

type LeadDbRow = {
  id: string;
  project_slug: string;
  name: string;
  role: string | null;
  email: string | null;
  phone: string | null;
  company: string | null;
  website: string | null;
  linkedin_url: string | null;
  source: string | null;
  status: string;
  notes: string | null;
  message: string | null;
  last_contacted_at: number | null;
  next_follow_up_at: number | null;
  created_by: string | null;
  created_at: number;
  updated_at: number;
  outreach_count?: number;
  last_channel?: string | null;
  last_outcome?: string | null;
  last_log_message?: string | null;
};

type LogDbRow = {
  id: string;
  lead_id: string;
  channel: string;
  direction: string;
  outcome: string;
  subject: string | null;
  message: string | null;
  approached_at: number;
  created_by: string | null;
  created_at: number;
};

type LogWithLeadDbRow = LogDbRow & {
  lead_name?: string | null;
  lead_company?: string | null;
  lead_project_slug?: string | null;
};

type LeadReportSummaryRow = {
  total_leads: number;
  status_new: number;
  status_contacted: number;
  status_replied: number;
  status_meeting_booked: number;
  status_won: number;
  status_lost: number;
  contacted_leads: number;
  engaged_leads: number;
  meetings_booked: number;
  won_leads: number;
  lost_leads: number;
  overdue_follow_ups: number;
  due_today_or_soon_follow_ups: number;
};

type ProjectBreakdownRow = {
  project_slug: string;
  total_leads: number;
  contacted_leads: number;
  replied_leads: number;
  meetings_booked: number;
  won_leads: number;
  lost_leads: number;
  total_logs: number;
};

type ChannelBreakdownRow = {
  channel: string;
  total_logs: number;
  positive_outcomes: number;
};

type ApproachWindowsRow = {
  approaches_today: number;
  approaches_this_week: number;
  leads_approached_today: number;
  leads_approached_this_week: number;
  leads_approached_last_7_days: number;
};

const LEAD_WITH_STATS_SELECT = `
  SELECT
    l.*,
    (SELECT COUNT(*) FROM lead_outreach_logs lg WHERE lg.lead_id = l.id) AS outreach_count,
    (SELECT lg.channel FROM lead_outreach_logs lg WHERE lg.lead_id = l.id ORDER BY lg.approached_at DESC, lg.created_at DESC LIMIT 1) AS last_channel,
    (SELECT lg.outcome FROM lead_outreach_logs lg WHERE lg.lead_id = l.id ORDER BY lg.approached_at DESC, lg.created_at DESC LIMIT 1) AS last_outcome,
    (SELECT lg.message FROM lead_outreach_logs lg WHERE lg.lead_id = l.id ORDER BY lg.approached_at DESC, lg.created_at DESC LIMIT 1) AS last_log_message
  FROM leads l
`;

const LEAD_SORT_SQL: Record<LeadSortColumn, (dir: "ASC" | "DESC") => string> = {
  default: () =>
    "COALESCE(l.last_contacted_at, l.created_at) DESC, l.created_at DESC, l.id DESC",
  name: (dir) => `LOWER(l.name) ${dir}, l.id ${dir}`,
  project: (dir) =>
    `LOWER(l.project_slug) ${dir}, LOWER(l.name) ASC, l.id ${dir}`,
  company: (dir) =>
    `LOWER(COALESCE(l.company, l.website, '')) ${dir}, LOWER(l.name) ASC, l.id ${dir}`,
  status: (dir) => `l.status ${dir}, LOWER(l.name) ASC, l.id ${dir}`,
  lastContactedAt: (dir) => `COALESCE(l.last_contacted_at, 0) ${dir}, l.id ${dir}`,
  nextFollowUpAt: (dir) =>
    `CASE WHEN l.next_follow_up_at IS NULL THEN 1 ELSE 0 END ASC, COALESCE(l.next_follow_up_at, 0) ${dir}, l.id ${dir}`,
};

export interface LeadProjectOption {
  slug: string;
  name: string;
  tagline?: string;
}

export function leadsStorageConfigured(): boolean {
  return Boolean(
    process.env.CLOUDFLARE_ACCOUNT_ID?.trim() &&
      process.env.D1_DATABASE_ID?.trim() &&
      process.env.CLOUDFLARE_API_TOKEN?.trim(),
  );
}

let schemaBootstrapped = false;

export async function ensureLeadsSchema(): Promise<void> {
  if (schemaBootstrapped || !leadsStorageConfigured()) return;

  await d1Batch([
    {
      sql: `CREATE TABLE IF NOT EXISTS leads (
        id TEXT PRIMARY KEY NOT NULL,
        project_slug TEXT NOT NULL,
        name TEXT NOT NULL,
        role TEXT,
        email TEXT,
        phone TEXT,
        company TEXT,
        website TEXT,
        linkedin_url TEXT,
        source TEXT,
        status TEXT NOT NULL DEFAULT 'new',
        notes TEXT,
        message TEXT,
        last_contacted_at INTEGER,
        next_follow_up_at INTEGER,
        created_by TEXT REFERENCES user(id) ON DELETE SET NULL,
        created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
        updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
      )`,
    },
    {
      sql: `CREATE TABLE IF NOT EXISTS lead_outreach_logs (
        id TEXT PRIMARY KEY NOT NULL,
        lead_id TEXT NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
        channel TEXT NOT NULL DEFAULT 'email',
        direction TEXT NOT NULL DEFAULT 'outbound',
        outcome TEXT NOT NULL DEFAULT 'sent',
        subject TEXT,
        message TEXT,
        approached_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
        created_by TEXT REFERENCES user(id) ON DELETE SET NULL,
        created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
      )`,
    },
    {
      sql: `CREATE INDEX IF NOT EXISTS idx_leads_project_slug ON leads(project_slug)`,
    },
    {
      sql: `CREATE INDEX IF NOT EXISTS idx_leads_status ON leads(status)`,
    },
    {
      sql: `CREATE INDEX IF NOT EXISTS idx_leads_last_contacted ON leads(last_contacted_at DESC)`,
    },
    {
      sql: `CREATE INDEX IF NOT EXISTS idx_leads_next_follow_up ON leads(next_follow_up_at ASC)`,
    },
    {
      sql: `CREATE INDEX IF NOT EXISTS idx_lead_logs_lead_id ON lead_outreach_logs(lead_id, approached_at DESC)`,
    },
  ]);

  schemaBootstrapped = true;
}

function cleanOptionalText(val: unknown): string | null {
  if (typeof val !== "string") return null;
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeUrl(val: unknown): string | null {
  const cleaned = cleanOptionalText(val);
  if (!cleaned) return null;
  if (/^https?:\/\//i.test(cleaned)) return cleaned;
  return `https://${cleaned}`;
}

export function mapLeadRow(row: LeadDbRow): LeadWithStats {
  const status: LeadStatus = isValidLeadStatus(row.status) ? row.status : "new";
  const lastChannel: OutreachChannel | null = isValidOutreachChannel(
    row.last_channel,
  )
    ? row.last_channel
    : null;
  const lastOutcome: OutreachOutcome | null = isValidOutreachOutcome(
    row.last_outcome,
  )
    ? row.last_outcome
    : null;

  return {
    id: row.id,
    projectSlug: row.project_slug,
    name: row.name,
    role: row.role ?? null,
    email: row.email ?? null,
    phone: row.phone ?? null,
    company: row.company ?? null,
    website: row.website ?? null,
    linkedinUrl: row.linkedin_url ?? null,
    source: row.source ?? null,
    status,
    notes: row.notes ?? null,
    message: row.message ?? null,
    lastContactedAt:
      row.last_contacted_at != null ? Number(row.last_contacted_at) : null,
    nextFollowUpAt:
      row.next_follow_up_at != null ? Number(row.next_follow_up_at) : null,
    createdBy: row.created_by ?? null,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
    outreachCount: Number(row.outreach_count ?? 0),
    lastChannel,
    lastOutcome,
    lastLogMessage: row.last_log_message ?? null,
  };
}

export function mapLogRow(row: LogDbRow): LeadOutreachLog {
  const channel: OutreachChannel = isValidOutreachChannel(row.channel)
    ? row.channel
    : "other";
  const direction: OutreachDirection = isValidOutreachDirection(row.direction)
    ? row.direction
    : "outbound";
  const outcome: OutreachOutcome = isValidOutreachOutcome(row.outcome)
    ? row.outcome
    : "sent";

  return {
    id: row.id,
    leadId: row.lead_id,
    channel,
    direction,
    outcome,
    subject: row.subject ?? null,
    message: row.message ?? null,
    approachedAt: Number(row.approached_at),
    createdBy: row.created_by ?? null,
    createdAt: Number(row.created_at),
  };
}

export function mapLogWithLeadRow(
  row: LogWithLeadDbRow,
): LeadOutreachLogWithLead {
  return {
    ...mapLogRow(row),
    leadName: row.lead_name ?? null,
    leadCompany: row.lead_company ?? null,
    leadProjectSlug: row.lead_project_slug ?? null,
  };
}

async function withLeadsSchemaRetry<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!/no such table/i.test(msg)) throw err;
    await ensureLeadsSchema();
    return await run();
  }
}

export interface LeadsPageFilters {
  projectSlug?: string;
  status?: LeadStatus;
  followUp?: LeadFollowUpFilter;
  search?: string;
  sortBy?: LeadSortColumn;
  sortDir?: SortDirection;
  limit?: number;
  offset?: number;
  now?: number;
}

export interface LeadsPageResult {
  leads: LeadWithStats[];
  total: number;
  hasMore: boolean;
  nextOffset: number | null;
}

function buildLeadsPageStatements(filters?: LeadsPageFilters): {
  limit: number;
  offset: number;
  statements: [D1Statement, D1Statement];
} {
  const now =
    typeof filters?.now === "number" && Number.isFinite(filters.now)
      ? filters.now
      : Date.now();
  const { soonHorizonMs } = computeReportWindows(now);
  const limit = parsePageLimit(filters?.limit, LEADS_PAGE_SIZE);
  const offset = parsePageOffset(filters?.offset);

  const whereClauses: string[] = [];
  const params: unknown[] = [];

  if (filters?.projectSlug && filters.projectSlug !== "all") {
    whereClauses.push("l.project_slug = ?");
    params.push(filters.projectSlug);
  }

  if (filters?.status && isValidLeadStatus(filters.status)) {
    whereClauses.push("l.status = ?");
    params.push(filters.status);
  }

  const followUp: LeadFollowUpFilter = isValidLeadFollowUpFilter(
    filters?.followUp,
  )
    ? filters.followUp
    : "all";

  if (followUp === "overdue") {
    whereClauses.push(
      "l.next_follow_up_at IS NOT NULL AND l.next_follow_up_at < ? AND l.status NOT IN ('won', 'lost')",
    );
    params.push(now);
  } else if (followUp === "upcoming") {
    whereClauses.push(
      "l.next_follow_up_at IS NOT NULL AND l.next_follow_up_at <= ? AND l.status NOT IN ('won', 'lost')",
    );
    params.push(soonHorizonMs);
  }

  if (filters?.search && filters.search.trim()) {
    const escaped = filters.search
      .trim()
      .toLowerCase()
      .replace(/[\\%_]/g, "\\$&");
    const q = `%${escaped}%`;
    whereClauses.push(
      `(LOWER(l.name) LIKE ? ESCAPE '\\' OR LOWER(COALESCE(l.email, '')) LIKE ? ESCAPE '\\' OR LOWER(COALESCE(l.company, '')) LIKE ? ESCAPE '\\' OR LOWER(COALESCE(l.website, '')) LIKE ? ESCAPE '\\' OR LOWER(COALESCE(l.role, '')) LIKE ? ESCAPE '\\' OR LOWER(COALESCE(l.phone, '')) LIKE ? ESCAPE '\\' OR LOWER(COALESCE(l.source, '')) LIKE ? ESCAPE '\\' OR LOWER(l.project_slug) LIKE ? ESCAPE '\\')`,
    );
    params.push(q, q, q, q, q, q, q, q);
  }

  const whereSql =
    whereClauses.length > 0 ? `WHERE ${whereClauses.join(" AND ")}` : "";

  const sortBy: LeadSortColumn = isValidLeadSortColumn(filters?.sortBy)
    ? filters.sortBy
    : "default";
  const sortDir: "ASC" | "DESC" =
    isValidSortDirection(filters?.sortDir) && filters.sortDir === "desc"
      ? "DESC"
      : "ASC";
  const orderBySql = LEAD_SORT_SQL[sortBy](sortDir);

  return {
    limit,
    offset,
    statements: [
      {
        sql: `SELECT COUNT(*) AS total FROM leads l ${whereSql}`,
        params,
      },
      {
        sql: `
          ${LEAD_WITH_STATS_SELECT}
          ${whereSql}
          ORDER BY ${orderBySql}
          LIMIT ? OFFSET ?
        `,
        params: [...params, limit + 1, offset],
      },
    ],
  };
}

function assembleLeadsPageFromBatch(
  countRes: D1QueryResult | undefined,
  rowsRes: D1QueryResult | undefined,
  limit: number,
  offset: number,
): LeadsPageResult {
  const total = Number(
    (countRes?.results?.[0] as { total?: number } | undefined)?.total ?? 0,
  );
  const rows = (rowsRes?.results ?? []) as LeadDbRow[];
  const hasMore = rows.length > limit;
  const leads = (hasMore ? rows.slice(0, limit) : rows).map(mapLeadRow);
  const nextOffset = hasMore ? offset + leads.length : null;
  return { leads, total, hasMore, nextOffset };
}

function buildOutboundApproachesCountSubquery(
  projectAndPrefix: string,
  projectParams: unknown[],
  startMs: number,
  endMs: number,
): { sql: string; params: unknown[] } {
  return {
    sql: `(
      SELECT COUNT(*)
      FROM lead_outreach_logs lg
      INNER JOIN leads l ON l.id = lg.lead_id
      WHERE ${projectAndPrefix}lg.direction = 'outbound'
        AND lg.approached_at >= ?
        AND lg.approached_at < ?
    )`,
    params: [...projectParams, startMs, endMs],
  };
}

function buildLeadWindowCountSubquery(
  projectAndPrefix: string,
  projectParams: unknown[],
  startMs: number,
  endMs: number,
): { sql: string; params: unknown[] } {
  return {
    sql: `(
      SELECT COUNT(*) FROM (
        SELECT lg.lead_id
        FROM lead_outreach_logs lg
        INNER JOIN leads l ON l.id = lg.lead_id
        WHERE ${projectAndPrefix}lg.direction = 'outbound'
          AND lg.approached_at >= ?
          AND lg.approached_at < ?
        UNION
        SELECT l.id AS lead_id
        FROM leads l
        WHERE ${projectAndPrefix}l.last_contacted_at IS NOT NULL
          AND l.last_contacted_at >= ?
          AND l.last_contacted_at < ?
          AND NOT EXISTS (
            SELECT 1 FROM lead_outreach_logs lg WHERE lg.lead_id = l.id
          )
      )
    )`,
    params: [
      ...projectParams,
      startMs,
      endMs,
      ...projectParams,
      startMs,
      endMs,
    ],
  };
}

function buildLeadsReportStatements(
  projectSlug?: string,
  now: number = Date.now(),
): [D1Statement, D1Statement, D1Statement, D1Statement] {
  const windows = computeReportWindows(now);
  const scopedSlug =
    projectSlug && projectSlug !== "all" ? projectSlug : undefined;
  const projectWhere = scopedSlug ? "WHERE l.project_slug = ?" : "";
  const projectAndPrefix = scopedSlug ? "l.project_slug = ? AND " : "";
  const projectParams = scopedSlug ? [scopedSlug] : [];

  const approachesTodaySub = buildOutboundApproachesCountSubquery(
    projectAndPrefix,
    projectParams,
    windows.startOfTodayMs,
    windows.startOfTomorrowMs,
  );
  const approachesWeekSub = buildOutboundApproachesCountSubquery(
    projectAndPrefix,
    projectParams,
    windows.startOfWeekMs,
    windows.startOfTomorrowMs,
  );
  const leadsTodaySub = buildLeadWindowCountSubquery(
    projectAndPrefix,
    projectParams,
    windows.startOfTodayMs,
    windows.startOfTomorrowMs,
  );
  const leadsWeekSub = buildLeadWindowCountSubquery(
    projectAndPrefix,
    projectParams,
    windows.startOfWeekMs,
    windows.startOfTomorrowMs,
  );
  const leadsLast7DaysSub = buildLeadWindowCountSubquery(
    projectAndPrefix,
    projectParams,
    windows.startOfLast7DaysMs,
    windows.startOfTomorrowMs,
  );

  return [
    {
      sql: `
        SELECT
          COUNT(*) AS total_leads,
          COALESCE(SUM(CASE WHEN l.status NOT IN ('contacted', 'replied', 'meeting_booked', 'won', 'lost') THEN 1 ELSE 0 END), 0) AS status_new,
          COALESCE(SUM(CASE WHEN l.status = 'contacted' THEN 1 ELSE 0 END), 0) AS status_contacted,
          COALESCE(SUM(CASE WHEN l.status = 'replied' THEN 1 ELSE 0 END), 0) AS status_replied,
          COALESCE(SUM(CASE WHEN l.status = 'meeting_booked' THEN 1 ELSE 0 END), 0) AS status_meeting_booked,
          COALESCE(SUM(CASE WHEN l.status = 'won' THEN 1 ELSE 0 END), 0) AS status_won,
          COALESCE(SUM(CASE WHEN l.status = 'lost' THEN 1 ELSE 0 END), 0) AS status_lost,
          COALESCE(SUM(CASE
            WHEN l.status != 'new'
              OR l.last_contacted_at IS NOT NULL
              OR EXISTS (SELECT 1 FROM lead_outreach_logs lg WHERE lg.lead_id = l.id)
            THEN 1 ELSE 0 END), 0) AS contacted_leads,
          COALESCE(SUM(CASE WHEN l.status IN ('replied', 'meeting_booked', 'won') THEN 1 ELSE 0 END), 0) AS engaged_leads,
          COALESCE(SUM(CASE WHEN l.status IN ('meeting_booked', 'won') THEN 1 ELSE 0 END), 0) AS meetings_booked,
          COALESCE(SUM(CASE WHEN l.status = 'won' THEN 1 ELSE 0 END), 0) AS won_leads,
          COALESCE(SUM(CASE WHEN l.status = 'lost' THEN 1 ELSE 0 END), 0) AS lost_leads,
          COALESCE(SUM(CASE
            WHEN l.next_follow_up_at IS NOT NULL
              AND l.next_follow_up_at < ?
              AND l.status NOT IN ('won', 'lost')
            THEN 1 ELSE 0 END), 0) AS overdue_follow_ups,
          COALESCE(SUM(CASE
            WHEN l.next_follow_up_at IS NOT NULL
              AND l.next_follow_up_at >= ?
              AND l.next_follow_up_at <= ?
              AND l.status NOT IN ('won', 'lost')
            THEN 1 ELSE 0 END), 0) AS due_today_or_soon_follow_ups
        FROM leads l
        ${projectWhere}
      `,
      params: [
        windows.now,
        windows.now,
        windows.soonHorizonMs,
        ...projectParams,
      ],
    },
    {
      sql: `
        SELECT
          l.project_slug AS project_slug,
          COUNT(*) AS total_leads,
          COALESCE(SUM(CASE
            WHEN l.status != 'new'
              OR l.last_contacted_at IS NOT NULL
              OR COALESCE(lc.cnt, 0) > 0
            THEN 1 ELSE 0 END), 0) AS contacted_leads,
          COALESCE(SUM(CASE WHEN l.status IN ('replied', 'meeting_booked', 'won') THEN 1 ELSE 0 END), 0) AS replied_leads,
          COALESCE(SUM(CASE WHEN l.status IN ('meeting_booked', 'won') THEN 1 ELSE 0 END), 0) AS meetings_booked,
          COALESCE(SUM(CASE WHEN l.status = 'won' THEN 1 ELSE 0 END), 0) AS won_leads,
          COALESCE(SUM(CASE WHEN l.status = 'lost' THEN 1 ELSE 0 END), 0) AS lost_leads,
          COALESCE(SUM(COALESCE(lc.cnt, 0)), 0) AS total_logs
        FROM leads l
        LEFT JOIN (
          SELECT lead_id, COUNT(*) AS cnt
          FROM lead_outreach_logs
          GROUP BY lead_id
        ) lc ON lc.lead_id = l.id
        ${projectWhere}
        GROUP BY l.project_slug
        ORDER BY total_leads DESC
      `,
      params: projectParams,
    },
    {
      sql: `
        SELECT
          lg.channel AS channel,
          COUNT(*) AS total_logs,
          COALESCE(SUM(CASE WHEN lg.outcome IN ('replied', 'interested', 'meeting_booked') THEN 1 ELSE 0 END), 0) AS positive_outcomes
        FROM lead_outreach_logs lg
        INNER JOIN leads l ON l.id = lg.lead_id
        ${projectWhere}
        GROUP BY lg.channel
      `,
      params: projectParams,
    },
    {
      sql: `
        SELECT
          ${approachesTodaySub.sql} AS approaches_today,
          ${approachesWeekSub.sql} AS approaches_this_week,
          ${leadsTodaySub.sql} AS leads_approached_today,
          ${leadsWeekSub.sql} AS leads_approached_this_week,
          ${leadsLast7DaysSub.sql} AS leads_approached_last_7_days
      `,
      params: [
        ...approachesTodaySub.params,
        ...approachesWeekSub.params,
        ...leadsTodaySub.params,
        ...leadsWeekSub.params,
        ...leadsLast7DaysSub.params,
      ],
    },
  ];
}

function assembleLeadsReportFromBatch(
  summaryRes: D1QueryResult | undefined,
  byProjectRes: D1QueryResult | undefined,
  byChannelRes: D1QueryResult | undefined,
  windowsRes: D1QueryResult | undefined,
): LeadsReportSummary {
  const summaryRow = (summaryRes?.results?.[0] ?? {}) as Partial<LeadReportSummaryRow>;
  const totalLeads = Number(summaryRow.total_leads ?? 0);
  const contactedLeads = Number(summaryRow.contacted_leads ?? 0);
  const uncontactedLeads = Math.max(0, totalLeads - contactedLeads);
  const engagedLeads = Number(summaryRow.engaged_leads ?? 0);
  const meetingsBooked = Number(summaryRow.meetings_booked ?? 0);
  const wonLeads = Number(summaryRow.won_leads ?? 0);
  const lostLeads = Number(summaryRow.lost_leads ?? 0);
  const overdueFollowUps = Number(summaryRow.overdue_follow_ups ?? 0);
  const dueTodayOrSoonFollowUps = Number(
    summaryRow.due_today_or_soon_follow_ups ?? 0,
  );

  const byStatus: Record<LeadStatus, number> = {
    new: Number(summaryRow.status_new ?? 0),
    contacted: Number(summaryRow.status_contacted ?? 0),
    replied: Number(summaryRow.status_replied ?? 0),
    meeting_booked: Number(summaryRow.status_meeting_booked ?? 0),
    won: Number(summaryRow.status_won ?? 0),
    lost: Number(summaryRow.status_lost ?? 0),
  };

  const byProjectRows = (byProjectRes?.results ?? []) as ProjectBreakdownRow[];
  const byProject: ProjectOutreachBreakdown[] = byProjectRows.map((row) => {
    const projTotalLeads = Number(row.total_leads ?? 0);
    const projContactedLeads = Number(row.contacted_leads ?? 0);
    const projRepliedLeads = Number(row.replied_leads ?? 0);
    return {
      projectSlug: row.project_slug,
      totalLeads: projTotalLeads,
      contactedLeads: projContactedLeads,
      repliedLeads: projRepliedLeads,
      meetingsBooked: Number(row.meetings_booked ?? 0),
      wonLeads: Number(row.won_leads ?? 0),
      lostLeads: Number(row.lost_leads ?? 0),
      totalLogs: Number(row.total_logs ?? 0),
      replyRatePercent: roundPercent(projRepliedLeads, projContactedLeads),
    };
  });

  const channelMap = new Map<
    OutreachChannel,
    { totalLogs: number; positiveOutcomes: number }
  >();
  for (const ch of OUTREACH_CHANNELS) {
    channelMap.set(ch, { totalLogs: 0, positiveOutcomes: 0 });
  }
  const byChannelRows = (byChannelRes?.results ?? []) as ChannelBreakdownRow[];
  let totalLogsAcrossChannels = 0;
  for (const row of byChannelRows) {
    const channel: OutreachChannel = isValidOutreachChannel(row.channel)
      ? row.channel
      : "other";
    const totalLogs = Number(row.total_logs ?? 0);
    const positiveOutcomes = Number(row.positive_outcomes ?? 0);
    totalLogsAcrossChannels += totalLogs;
    const prev = channelMap.get(channel) ?? {
      totalLogs: 0,
      positiveOutcomes: 0,
    };
    channelMap.set(channel, {
      totalLogs: prev.totalLogs + totalLogs,
      positiveOutcomes: prev.positiveOutcomes + positiveOutcomes,
    });
  }

  const byChannel: ChannelOutreachBreakdown[] = OUTREACH_CHANNELS.map(
    (channel) => {
      const s = channelMap.get(channel) ?? {
        totalLogs: 0,
        positiveOutcomes: 0,
      };
      return {
        channel,
        totalLogs: s.totalLogs,
        positiveOutcomes: s.positiveOutcomes,
        positiveRatePercent: roundPercent(s.positiveOutcomes, s.totalLogs),
      };
    },
  ).filter((c) => c.totalLogs > 0);

  const windowsRow = (windowsRes?.results?.[0] ?? {}) as Partial<ApproachWindowsRow>;
  const approachesToday = Number(windowsRow.approaches_today ?? 0);
  const approachesThisWeek = Number(windowsRow.approaches_this_week ?? 0);
  const leadsApproachedToday = Number(windowsRow.leads_approached_today ?? 0);
  const leadsApproachedThisWeek = Number(
    windowsRow.leads_approached_this_week ?? 0,
  );
  const leadsApproachedLast7Days = Number(
    windowsRow.leads_approached_last_7_days ?? 0,
  );

  const totalOutreachLogs = totalLogsAcrossChannels;
  const avgTouchesPerContactedLead =
    contactedLeads > 0
      ? Math.round((totalOutreachLogs / contactedLeads) * 10) / 10
      : 0;

  return {
    totalLeads,
    contactedLeads,
    uncontactedLeads,
    engagedLeads,
    meetingsBooked,
    wonLeads,
    lostLeads,
    totalOutreachLogs,
    leadsApproachedToday,
    leadsApproachedThisWeek,
    leadsApproachedLast7Days,
    approachesToday,
    approachesThisWeek,
    avgTouchesPerContactedLead,
    contactRatePercent: roundPercent(contactedLeads, totalLeads),
    replyRatePercent: roundPercent(engagedLeads, contactedLeads),
    conversionRatePercent: roundPercent(wonLeads, totalLeads),
    overdueFollowUps,
    dueTodayOrSoonFollowUps,
    byStatus,
    byProject,
    byChannel,
  };
}

export async function listAvailableLeadProjects(): Promise<
  LeadProjectOption[]
> {
  try {
    const registryProjects = await listDashboardProjects();
    return registryProjects.map((p) => ({
      slug: p.slug,
      name: p.name,
      tagline: p.tagline,
    }));
  } catch (err) {
    console.error("[leads] failed to list dashboard projects", err);
    return [];
  }
}

export async function loadLeadsReport(
  projectSlug?: string,
  now: number = Date.now(),
): Promise<LeadsReportSummary> {
  if (!leadsStorageConfigured()) {
    return computeLeadsReport([], [], now);
  }

  const statements = buildLeadsReportStatements(projectSlug, now);
  const [summaryRes, byProjectRes, byChannelRes, windowsRes] =
    await withLeadsSchemaRetry(() => d1BatchQuery(statements));

  return assembleLeadsReportFromBatch(
    summaryRes,
    byProjectRes,
    byChannelRes,
    windowsRes,
  );
}

export async function listLeadsPage(
  filters?: LeadsPageFilters,
): Promise<LeadsPageResult> {
  if (!leadsStorageConfigured()) {
    return { leads: [], total: 0, hasMore: false, nextOffset: null };
  }

  const { limit, offset, statements } = buildLeadsPageStatements(filters);
  const [countRes, rowsRes] = await withLeadsSchemaRetry(() =>
    d1BatchQuery(statements),
  );
  return assembleLeadsPageFromBatch(countRes, rowsRes, limit, offset);
}

export async function listOutreachLogsPage(filters?: {
  projectSlug?: string;
  limit?: number;
  offset?: number;
}): Promise<{
  logs: LeadOutreachLogWithLead[];
  total: number;
  hasMore: boolean;
  nextOffset: number | null;
}> {
  if (!leadsStorageConfigured()) {
    return { logs: [], total: 0, hasMore: false, nextOffset: null };
  }

  const limit = parsePageLimit(filters?.limit, LEAD_LOGS_PAGE_SIZE);
  const offset = parsePageOffset(filters?.offset);
  const params: unknown[] = [];
  let whereSql = "";

  if (filters?.projectSlug && filters.projectSlug !== "all") {
    whereSql = "WHERE l.project_slug = ?";
    params.push(filters.projectSlug);
  }

  const [countRes, rowsRes] = await withLeadsSchemaRetry(() =>
    d1BatchQuery([
      {
        sql: `
          SELECT COUNT(*) AS total
          FROM lead_outreach_logs lg
          LEFT JOIN leads l ON l.id = lg.lead_id
          ${whereSql}
        `,
        params,
      },
      {
        sql: `
          SELECT
            lg.*,
            l.name AS lead_name,
            l.company AS lead_company,
            l.project_slug AS lead_project_slug
          FROM lead_outreach_logs lg
          LEFT JOIN leads l ON l.id = lg.lead_id
          ${whereSql}
          ORDER BY lg.approached_at DESC, lg.created_at DESC, lg.id DESC
          LIMIT ? OFFSET ?
        `,
        params: [...params, limit + 1, offset],
      },
    ]),
  );

  const total = Number(
    (countRes?.results?.[0] as { total?: number } | undefined)?.total ?? 0,
  );
  const rows = (rowsRes?.results ?? []) as LogWithLeadDbRow[];
  const hasMore = rows.length > limit;
  const logs = (hasMore ? rows.slice(0, limit) : rows).map(mapLogWithLeadRow);
  const nextOffset = hasMore ? offset + logs.length : null;

  return { logs, total, hasMore, nextOffset };
}

export async function loadLeadsScreen(options?: {
  projectSlug?: string;
  limit?: number;
  now?: number;
}): Promise<{
  projects: LeadProjectOption[];
  leads: LeadWithStats[];
  totalLeads: number;
  hasMoreLeads: boolean;
  nextLeadsOffset: number | null;
  report: LeadsReportSummary;
  nowMs: number;
}> {
  const now =
    typeof options?.now === "number" && Number.isFinite(options.now)
      ? options.now
      : Date.now();

  if (!leadsStorageConfigured()) {
    return {
      projects: await listAvailableLeadProjects(),
      leads: [],
      totalLeads: 0,
      hasMoreLeads: false,
      nextLeadsOffset: null,
      report: computeLeadsReport([], [], now),
      nowMs: now,
    };
  }

  const pageQuery = buildLeadsPageStatements({
    projectSlug: options?.projectSlug,
    limit: options?.limit,
    offset: 0,
    now,
  });
  const reportStatements = buildLeadsReportStatements(
    options?.projectSlug,
    now,
  );

  const [
    appsRes,
    leadsCountRes,
    leadsRowsRes,
    reportSummaryRes,
    reportByProjectRes,
    reportByChannelRes,
    reportWindowsRes,
  ] = await withLeadsSchemaRetry(() =>
    d1BatchQuery([
      {
        sql: `SELECT slug, name, description FROM apps ORDER BY created_at ASC, name ASC`,
      },
      ...pageQuery.statements,
      ...reportStatements,
    ]),
  );

  const projects: LeadProjectOption[] = (
    (appsRes?.results ?? []) as {
      slug: string;
      name: string;
      description: string | null;
    }[]
  )
    .filter((row) => Boolean(row.slug))
    .map((row) => ({
      slug: row.slug,
      name: row.name || row.slug,
      tagline: row.description?.trim() ?? "",
    }));

  const page = assembleLeadsPageFromBatch(
    leadsCountRes,
    leadsRowsRes,
    pageQuery.limit,
    pageQuery.offset,
  );

  const report = assembleLeadsReportFromBatch(
    reportSummaryRes,
    reportByProjectRes,
    reportByChannelRes,
    reportWindowsRes,
  );

  return {
    projects,
    leads: page.leads,
    totalLeads: page.total,
    hasMoreLeads: page.hasMore,
    nextLeadsOffset: page.nextOffset,
    report,
    nowMs: now,
  };
}

export async function listLeads(filters?: {
  projectSlug?: string;
  status?: LeadStatus;
  search?: string;
  limit?: number;
}): Promise<LeadWithStats[]> {
  await ensureLeadsSchema();

  const whereClauses: string[] = [];
  const params: unknown[] = [];

  if (filters?.projectSlug && filters.projectSlug !== "all") {
    whereClauses.push("l.project_slug = ?");
    params.push(filters.projectSlug);
  }

  if (filters?.status && isValidLeadStatus(filters.status)) {
    whereClauses.push("l.status = ?");
    params.push(filters.status);
  }

  if (filters?.search && filters.search.trim()) {
    const q = `%${filters.search.trim().toLowerCase()}%`;
    whereClauses.push(
      `(LOWER(l.name) LIKE ? OR LOWER(COALESCE(l.email, '')) LIKE ? OR LOWER(COALESCE(l.company, '')) LIKE ? OR LOWER(COALESCE(l.website, '')) LIKE ? OR LOWER(COALESCE(l.role, '')) LIKE ?)`,
    );
    params.push(q, q, q, q, q);
  }

  const whereSql =
    whereClauses.length > 0 ? `WHERE ${whereClauses.join(" AND ")}` : "";

  let limitClause = "";
  if (filters?.limit && filters.limit > 0) {
    limitClause = "LIMIT ?";
    params.push(Math.floor(filters.limit));
  }

  const sql = `
    SELECT
      l.*,
      (SELECT COUNT(*) FROM lead_outreach_logs lg WHERE lg.lead_id = l.id) AS outreach_count,
      (SELECT lg.channel FROM lead_outreach_logs lg WHERE lg.lead_id = l.id ORDER BY lg.approached_at DESC, lg.created_at DESC LIMIT 1) AS last_channel,
      (SELECT lg.outcome FROM lead_outreach_logs lg WHERE lg.lead_id = l.id ORDER BY lg.approached_at DESC, lg.created_at DESC LIMIT 1) AS last_outcome,
      (SELECT lg.message FROM lead_outreach_logs lg WHERE lg.lead_id = l.id ORDER BY lg.approached_at DESC, lg.created_at DESC LIMIT 1) AS last_log_message
    FROM leads l
    ${whereSql}
    ORDER BY COALESCE(l.last_contacted_at, l.created_at) DESC, l.created_at DESC
    ${limitClause}
  `;

  const { results } = await d1Query<LeadDbRow>(sql, params);
  return results.map(mapLeadRow);
}

export async function getLeadById(id: string): Promise<LeadWithStats | null> {
  await ensureLeadsSchema();

  const sql = `
    SELECT
      l.*,
      (SELECT COUNT(*) FROM lead_outreach_logs lg WHERE lg.lead_id = l.id) AS outreach_count,
      (SELECT lg.channel FROM lead_outreach_logs lg WHERE lg.lead_id = l.id ORDER BY lg.approached_at DESC, lg.created_at DESC LIMIT 1) AS last_channel,
      (SELECT lg.outcome FROM lead_outreach_logs lg WHERE lg.lead_id = l.id ORDER BY lg.approached_at DESC, lg.created_at DESC LIMIT 1) AS last_outcome,
      (SELECT lg.message FROM lead_outreach_logs lg WHERE lg.lead_id = l.id ORDER BY lg.approached_at DESC, lg.created_at DESC LIMIT 1) AS last_log_message
    FROM leads l
    WHERE l.id = ?
    LIMIT 1
  `;

  const { results } = await d1Query<LeadDbRow>(sql, [id]);
  return results[0] ? mapLeadRow(results[0]) : null;
}

/**
 * Leads whose email matches `email` (trimmed, case-insensitive), optionally
 * scoped to one project. Used by the Leads MCP for dedupe.
 */
export async function findLeadByEmail(
  email: string,
  projectSlug?: string,
): Promise<LeadWithStats[]> {
  await ensureLeadsSchema();

  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail) return [];

  const whereClauses: string[] = ["LOWER(TRIM(COALESCE(l.email, ''))) = ?"];
  const params: unknown[] = [cleanEmail];

  if (projectSlug && projectSlug !== "all") {
    whereClauses.push("l.project_slug = ?");
    params.push(projectSlug.trim());
  }

  const whereSql = `WHERE ${whereClauses.join(" AND ")}`;
  const sql = `
    SELECT
      l.*,
      (SELECT COUNT(*) FROM lead_outreach_logs lg WHERE lg.lead_id = l.id) AS outreach_count,
      (SELECT lg.channel FROM lead_outreach_logs lg WHERE lg.lead_id = l.id ORDER BY lg.approached_at DESC, lg.created_at DESC LIMIT 1) AS last_channel,
      (SELECT lg.outcome FROM lead_outreach_logs lg WHERE lg.lead_id = l.id ORDER BY lg.approached_at DESC, lg.created_at DESC LIMIT 1) AS last_outcome,
      (SELECT lg.message FROM lead_outreach_logs lg WHERE lg.lead_id = l.id ORDER BY lg.approached_at DESC, lg.created_at DESC LIMIT 1) AS last_log_message
    FROM leads l
    ${whereSql}
    ORDER BY COALESCE(l.last_contacted_at, l.created_at) DESC, l.created_at DESC
  `;

  const { results } = await d1Query<LeadDbRow>(sql, params);
  return results.map(mapLeadRow);
}

export async function listLogsForLead(
  leadId: string,
): Promise<LeadOutreachLog[]> {
  await ensureLeadsSchema();

  const { results } = await d1Query<LogDbRow>(
    `SELECT * FROM lead_outreach_logs
     WHERE lead_id = ?
     ORDER BY approached_at DESC, created_at DESC`,
    [leadId],
  );
  return results.map(mapLogRow);
}

export async function listAllOutreachLogs(filters?: {
  projectSlug?: string;
  limit?: number;
}): Promise<LeadOutreachLog[]> {
  await ensureLeadsSchema();

  const params: unknown[] = [];
  let whereSql = "";

  if (filters?.projectSlug && filters.projectSlug !== "all") {
    whereSql = `WHERE lg.lead_id IN (SELECT id FROM leads WHERE project_slug = ?)`;
    params.push(filters.projectSlug);
  }

  const limitClause =
    filters?.limit && filters.limit > 0 ? `LIMIT ${Number(filters.limit)}` : "";

  const { results } = await d1Query<LogDbRow>(
    `SELECT lg.* FROM lead_outreach_logs lg
     ${whereSql}
     ORDER BY lg.approached_at DESC, lg.created_at DESC
     ${limitClause}`,
    params,
  );
  return results.map(mapLogRow);
}

export async function createLead(
  input: CreateLeadInput,
): Promise<{ lead: LeadWithStats; initialLog: LeadOutreachLog | null }> {
  await ensureLeadsSchema();

  const name = input.name?.trim();
  if (!name) {
    throw new Error("Lead name is required");
  }
  const projectSlug = input.projectSlug?.trim() || "lawa";

  const id = `lead_${crypto.randomUUID()}`;
  const now = Date.now();

  let status: LeadStatus = isValidLeadStatus(input.status)
    ? input.status
    : "new";
  let lastContactedAt: number | null = null;

  if (input.initialApproach) {
    const approachedAt =
      typeof input.initialApproach.approachedAt === "number" &&
      !Number.isNaN(input.initialApproach.approachedAt)
        ? input.initialApproach.approachedAt
        : now;
    lastContactedAt = approachedAt;
    const outcome = isValidOutreachOutcome(input.initialApproach.outcome)
      ? input.initialApproach.outcome
      : "sent";
    status = deriveLeadStatusFromOutcome(status, outcome);
  }

  await d1Query(
    `INSERT INTO leads (
      id, project_slug, name, role, email, phone, company, website, linkedin_url,
      source, status, notes, message, last_contacted_at, next_follow_up_at, created_by, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      projectSlug,
      name,
      cleanOptionalText(input.role),
      cleanOptionalText(input.email),
      cleanOptionalText(input.phone),
      cleanOptionalText(input.company),
      normalizeUrl(input.website),
      normalizeUrl(input.linkedinUrl),
      cleanOptionalText(input.source),
      status,
      cleanOptionalText(input.notes),
      cleanOptionalText(input.message),
      lastContactedAt,
      input.nextFollowUpAt ?? null,
      input.createdBy ?? null,
      now,
      now,
    ],
  );

  let initialLog: LeadOutreachLog | null = null;
  if (input.initialApproach) {
    const logRes = await addOutreachLog({
      leadId: id,
      channel: input.initialApproach.channel,
      direction: input.initialApproach.direction ?? "outbound",
      outcome: input.initialApproach.outcome ?? "sent",
      subject: input.initialApproach.subject ?? null,
      message: input.initialApproach.message ?? null,
      approachedAt: lastContactedAt ?? now,
      autoUpdateStatus: true,
      createdBy: input.createdBy ?? null,
    });
    initialLog = logRes.log;
    return { lead: logRes.lead, initialLog };
  }

  const created = await getLeadById(id);
  if (!created) {
    throw new Error("Failed to load newly created lead");
  }
  return { lead: created, initialLog: null };
}

export async function updateLead(
  id: string,
  input: UpdateLeadInput,
): Promise<LeadWithStats> {
  await ensureLeadsSchema();

  const existing = await getLeadById(id);
  if (!existing) {
    throw new Error("Lead not found");
  }

  const nextName =
    input.name !== undefined ? input.name.trim() : existing.name;
  if (!nextName) {
    throw new Error("Lead name cannot be empty");
  }

  const nextProjectSlug =
    input.projectSlug !== undefined
      ? input.projectSlug.trim() || existing.projectSlug
      : existing.projectSlug;

  const nextStatus: LeadStatus =
    input.status !== undefined && isValidLeadStatus(input.status)
      ? input.status
      : existing.status;

  const nextRole =
    input.role !== undefined ? cleanOptionalText(input.role) : existing.role;
  const nextEmail =
    input.email !== undefined ? cleanOptionalText(input.email) : existing.email;
  const nextPhone =
    input.phone !== undefined ? cleanOptionalText(input.phone) : existing.phone;
  const nextCompany =
    input.company !== undefined
      ? cleanOptionalText(input.company)
      : existing.company;
  const nextWebsite =
    input.website !== undefined
      ? normalizeUrl(input.website)
      : existing.website;
  const nextLinkedin =
    input.linkedinUrl !== undefined
      ? normalizeUrl(input.linkedinUrl)
      : existing.linkedinUrl;
  const nextSource =
    input.source !== undefined
      ? cleanOptionalText(input.source)
      : existing.source;
  const nextNotes =
    input.notes !== undefined ? cleanOptionalText(input.notes) : existing.notes;
  const nextMessage =
    input.message !== undefined
      ? cleanOptionalText(input.message)
      : existing.message;
  const nextLastContactedAt =
    input.lastContactedAt !== undefined
      ? input.lastContactedAt
      : existing.lastContactedAt;
  const nextFollowUpAt =
    input.nextFollowUpAt !== undefined
      ? input.nextFollowUpAt
      : existing.nextFollowUpAt;

  const now = Date.now();

  await d1Query(
    `UPDATE leads
     SET project_slug = ?,
         name = ?,
         role = ?,
         email = ?,
         phone = ?,
         company = ?,
         website = ?,
         linkedin_url = ?,
         source = ?,
         status = ?,
         notes = ?,
         message = ?,
         last_contacted_at = ?,
         next_follow_up_at = ?,
         updated_at = ?
     WHERE id = ?`,
    [
      nextProjectSlug,
      nextName,
      nextRole,
      nextEmail,
      nextPhone,
      nextCompany,
      nextWebsite,
      nextLinkedin,
      nextSource,
      nextStatus,
      nextNotes,
      nextMessage,
      nextLastContactedAt,
      nextFollowUpAt,
      now,
      id,
    ],
  );

  const updated = await getLeadById(id);
  if (!updated) {
    throw new Error("Failed to load updated lead");
  }
  return updated;
}

export async function deleteLead(id: string): Promise<boolean> {
  await ensureLeadsSchema();
  const existing = await getLeadById(id);
  if (!existing) return false;

  await d1Batch([
    {
      sql: `DELETE FROM lead_outreach_logs WHERE lead_id = ?`,
      params: [id],
    },
    {
      sql: `DELETE FROM leads WHERE id = ?`,
      params: [id],
    },
  ]);

  return true;
}

export async function addOutreachLog(
  input: CreateOutreachLogInput,
): Promise<{ log: LeadOutreachLog; lead: LeadWithStats }> {
  await ensureLeadsSchema();

  const existingLead = await getLeadById(input.leadId);
  if (!existingLead) {
    throw new Error("Lead not found");
  }

  const id = `log_${crypto.randomUUID()}`;
  const now = Date.now();
  const approachedAt =
    typeof input.approachedAt === "number" && !Number.isNaN(input.approachedAt)
      ? input.approachedAt
      : now;

  const channel: OutreachChannel = isValidOutreachChannel(input.channel)
    ? input.channel
    : "email";
  const direction: OutreachDirection = isValidOutreachDirection(input.direction)
    ? input.direction
    : "outbound";
  const outcome: OutreachOutcome = isValidOutreachOutcome(input.outcome)
    ? input.outcome
    : "sent";

  await d1Query(
    `INSERT INTO lead_outreach_logs (
      id, lead_id, channel, direction, outcome, subject, message, approached_at, created_by, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      input.leadId,
      channel,
      direction,
      outcome,
      cleanOptionalText(input.subject),
      cleanOptionalText(input.message),
      approachedAt,
      input.createdBy ?? null,
      now,
    ],
  );

  const nextLastContactedAt = Math.max(
    existingLead.lastContactedAt ?? 0,
    approachedAt,
  );

  let nextStatus: LeadStatus = existingLead.status;
  if (input.explicitStatus && isValidLeadStatus(input.explicitStatus)) {
    nextStatus = input.explicitStatus;
  } else if (input.autoUpdateStatus !== false) {
    nextStatus = deriveLeadStatusFromOutcome(existingLead.status, outcome);
  }

  const nextFollowUpAt =
    input.nextFollowUpAt !== undefined
      ? input.nextFollowUpAt
      : existingLead.nextFollowUpAt;

  await d1Query(
    `UPDATE leads
     SET last_contacted_at = ?,
         status = ?,
         next_follow_up_at = ?,
         updated_at = ?
     WHERE id = ?`,
    [nextLastContactedAt, nextStatus, nextFollowUpAt, now, input.leadId],
  );

  const { results: logRows } = await d1Query<LogDbRow>(
    `SELECT * FROM lead_outreach_logs WHERE id = ? LIMIT 1`,
    [id],
  );
  const updatedLead = await getLeadById(input.leadId);
  if (!logRows[0] || !updatedLead) {
    throw new Error("Failed to fetch created outreach log");
  }

  return {
    log: mapLogRow(logRows[0]),
    lead: updatedLead,
  };
}

export async function deleteOutreachLog(
  leadId: string,
  logId: string,
): Promise<LeadWithStats | null> {
  await ensureLeadsSchema();

  await d1Query(
    `DELETE FROM lead_outreach_logs WHERE id = ? AND lead_id = ?`,
    [logId, leadId],
  );

  const { results } = await d1Query<{ max_approached: number | null }>(
    `SELECT MAX(approached_at) AS max_approached FROM lead_outreach_logs WHERE lead_id = ?`,
    [leadId],
  );
  const maxApproached =
    results[0]?.max_approached != null
      ? Number(results[0].max_approached)
      : null;

  await d1Query(
    `UPDATE leads SET last_contacted_at = ?, updated_at = ? WHERE id = ?`,
    [maxApproached, Date.now(), leadId],
  );

  return getLeadById(leadId);
}

export type { Lead };
