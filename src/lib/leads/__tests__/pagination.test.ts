import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { splitSql } from "../../../../scripts/d1-migrate-lib.mjs";

const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite");

type SqliteDbInstance = {
  db: InstanceType<typeof DatabaseSync>;
  query: <T = Record<string, unknown>>(
    sql: string,
    params?: unknown[],
  ) => Promise<{ results: T[]; meta?: Record<string, unknown> }>;
  batch: (statements: { sql: string; params?: unknown[] }[]) => Promise<void>;
};

const { getTestDb, setTestDb } = vi.hoisted(() => {
  let dbInstance: SqliteDbInstance | null = null;
  return {
    getTestDb: () => dbInstance,
    setTestDb: (inst: SqliteDbInstance | null) => {
      dbInstance = inst;
    },
  };
});

vi.mock("@/lib/db/d1-http", () => ({
  d1Query: async <T = Record<string, unknown>>(
    sql: string,
    params: unknown[] = [],
  ) => {
    const inst = getTestDb();
    if (!inst) throw new Error("Test DB not initialized");
    return inst.query<T>(sql, params);
  },
  d1Batch: async (statements: { sql: string; params?: unknown[] }[]) => {
    const inst = getTestDb();
    if (!inst) throw new Error("Test DB not initialized");
    return inst.batch(statements);
  },
  d1BatchQuery: async (statements: { sql: string; params?: unknown[] }[]) => {
    const inst = getTestDb();
    if (!inst) throw new Error("Test DB not initialized");
    const out = [];
    for (const s of statements) {
      out.push(await inst.query(s.sql, s.params ?? []));
    }
    return out;
  },
}));

vi.mock("@/lib/auth/server", () => ({
  getSession: vi.fn(),
}));

import { getSession } from "@/lib/auth/server";
import { GET as getLeadsRoute } from "@/app/api/leads/route";
import { GET as getLeadLogsRoute } from "@/app/api/leads/logs/route";
import { computeLeadsReport } from "../report";
import {
  addOutreachLog,
  createLead,
  listAllOutreachLogs,
  listLeads,
  listLeadsPage,
  listOutreachLogsPage,
  loadLeadsReport,
  loadLeadsScreen,
} from "../repo";
import { LEADS_PAGE_SIZE } from "../types";

function readMigration(rel: string): string[] {
  const full = path.resolve(process.cwd(), rel);
  return splitSql(readFileSync(full, "utf8"));
}

function createSqliteTestDb(): SqliteDbInstance {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");

  const migrations = [
    ...readMigration("migrations/0001_init.sql"),
    ...readMigration("migrations/0002_add_todo_column.sql"),
    ...readMigration("migrations/0002_youtube.sql"),
    ...readMigration("migrations/0005_kanban_mcp_tokens.sql"),
    ...readMigration("migrations/0006_leads_outbound.sql"),
    ...readMigration("migrations/0007_video_editor.sql"),
    ...readMigration("migrations/0017_leads_message.sql"),
  ];
  for (const stmt of migrations) {
    db.exec(stmt);
  }

  db.prepare(
    `INSERT INTO user (id, name, email, email_verified, image, created_at, updated_at)
     VALUES (?, ?, ?, 1, NULL, ?, ?)`,
  ).run("user_alice", "Alice", "alice@potencia.test", 1000, 1000);

  db.prepare(
    `INSERT INTO apps (id, slug, name, description, created_at)
     VALUES (?, ?, ?, ?, ?)`,
  ).run("app_potencia", "potencia", "Potencia", "Second test app", 2000);

  const query = async <T = Record<string, unknown>>(
    sql: string,
    params: unknown[] = [],
  ): Promise<{ results: T[]; meta?: Record<string, unknown> }> => {
    const st = db.prepare(sql);
    if (st.columns().length > 0) {
      return { results: st.all(...params) as T[] };
    }
    const r = st.run(...params);
    return { results: [], meta: { changes: Number(r.changes) } };
  };

  const batch = async (
    statements: { sql: string; params?: unknown[] }[],
  ): Promise<void> => {
    db.exec("BEGIN");
    try {
      for (const s of statements) {
        const st = db.prepare(s.sql);
        const params = s.params ?? [];
        if (st.columns().length > 0) {
          st.all(...params);
        } else {
          st.run(...params);
        }
      }
      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
  };

  return { db, query, batch };
}

describe("Leads server pagination, SQL report parity, and API routes", () => {
  let testDb: SqliteDbInstance;

  beforeEach(() => {
    process.env.CLOUDFLARE_ACCOUNT_ID = "dummy-account-id";
    process.env.D1_DATABASE_ID = "dummy-database-id";
    process.env.CLOUDFLARE_API_TOKEN = "dummy-api-token";

    testDb = createSqliteTestDb();
    setTestDb(testDb);
    vi.mocked(getSession).mockResolvedValue({
      user: { id: "user_alice", email: "alice@potencia.test", name: "Alice" },
    } as Awaited<ReturnType<typeof getSession>>);
  });

  afterEach(() => {
    setTestDb(null);
    testDb.db.close();
    vi.mocked(getSession).mockReset();
  });

  it("listLeadsPage paginates, filters by project/status/followUp/search, and sorts with nulls last", async () => {
    const now = new Date(2026, 4, 15, 12, 0, 0).getTime();

    const a = await createLead({
      projectSlug: "lawa",
      name: "Alice Martin",
      company: "Alpha Legal",
      role: "Managing Partner",
      email: "alice@alpha.test",
      phone: "+55 11 91111-1111",
      source: "LinkedIn",
      status: "contacted",
      message: "Pitch sent to Alice",
      nextFollowUpAt: now - 60_000, // overdue
    });

    const b = await createLead({
      projectSlug: "potencia",
      name: "Bruno Costa",
      website: "https://bruno-studio.dev",
      source: "100%_referral",
      status: "replied",
      nextFollowUpAt: now + 3_600_000, // upcoming within 72h
    });

    const c = await createLead({
      projectSlug: "lawa",
      name: "Carla Dias",
      company: "Zeta Corp",
      status: "won",
      nextFollowUpAt: now - 10_000, // won -> excluded from overdue/upcoming
    });

    const d = await createLead({
      projectSlug: "lawa",
      name: "Daniel Nogueira",
      company: "Beta Tech",
      status: "new",
      nextFollowUpAt: null, // null follow-up
    });

    // Pagination page 1 & page 2
    const page1 = await listLeadsPage({ limit: 2, offset: 0, now });
    expect(page1.total).toBe(4);
    expect(page1.leads).toHaveLength(2);
    expect(page1.hasMore).toBe(true);
    expect(page1.nextOffset).toBe(2);

    const page2 = await listLeadsPage({ limit: 2, offset: 2, now });
    expect(page2.total).toBe(4);
    expect(page2.leads).toHaveLength(2);
    expect(page2.hasMore).toBe(false);
    expect(page2.nextOffset).toBeNull();

    // Limit clamping (0 -> 1, 999 -> 200) and negative offset clamping
    const clampedMin = await listLeadsPage({ limit: 0, offset: -5, now });
    expect(clampedMin.leads).toHaveLength(1);
    expect(clampedMin.hasMore).toBe(true);

    // Filter by projectSlug & status
    const lawaWon = await listLeadsPage({
      projectSlug: "lawa",
      status: "won",
      now,
    });
    expect(lawaWon.total).toBe(1);
    expect(lawaWon.leads[0]?.id).toBe(c.lead.id);

    // Follow-up filters
    const overdue = await listLeadsPage({ followUp: "overdue", now });
    expect(overdue.leads.map((l) => l.id)).toEqual([a.lead.id]);
    expect(overdue.leads[0]?.message).toBe("Pitch sent to Alice");

    const upcoming = await listLeadsPage({ followUp: "upcoming", now });
    expect(upcoming.total).toBe(2);
    expect(new Set(upcoming.leads.map((l) => l.id))).toEqual(
      new Set([a.lead.id, b.lead.id]),
    );

    const upcomingByName = await listLeadsPage({
      followUp: "upcoming",
      sortBy: "name",
      sortDir: "asc",
      now,
    });
    expect(upcomingByName.leads.map((l) => l.id)).toEqual([
      a.lead.id,
      b.lead.id,
    ]);

    // Search across phone, website, source (with literal %/_ escaping), projectSlug
    const byPhone = await listLeadsPage({ search: "91111-1111", now });
    expect(byPhone.leads.map((l) => l.id)).toEqual([a.lead.id]);

    const byWebsite = await listLeadsPage({ search: "bruno-studio", now });
    expect(byWebsite.leads.map((l) => l.id)).toEqual([b.lead.id]);

    const byPercent = await listLeadsPage({ search: "100%_", now });
    expect(byPercent.leads.map((l) => l.id)).toEqual([b.lead.id]);

    const byProject = await listLeadsPage({ search: "potencia", now });
    expect(byProject.leads.map((l) => l.id)).toEqual([b.lead.id]);

    // Sort by name asc / desc
    const byNameAsc = await listLeadsPage({
      sortBy: "name",
      sortDir: "asc",
      now,
    });
    expect(byNameAsc.leads.map((l) => l.name)).toEqual([
      "Alice Martin",
      "Bruno Costa",
      "Carla Dias",
      "Daniel Nogueira",
    ]);

    const byNameDesc = await listLeadsPage({
      sortBy: "name",
      sortDir: "desc",
      now,
    });
    expect(byNameDesc.leads.map((l) => l.name)).toEqual([
      "Daniel Nogueira",
      "Carla Dias",
      "Bruno Costa",
      "Alice Martin",
    ]);

    // Sort by company (falls back to website when company is null)
    const byCompanyAsc = await listLeadsPage({
      sortBy: "company",
      sortDir: "asc",
      now,
    });
    expect(byCompanyAsc.leads.map((l) => l.id)).toEqual([
      a.lead.id, // Alpha Legal
      d.lead.id, // Beta Tech
      b.lead.id, // https://bruno-studio.dev
      c.lead.id, // Zeta Corp
    ]);

    // Sort by nextFollowUpAt keeps NULLs last for BOTH asc and desc
    const followUpAsc = await listLeadsPage({
      sortBy: "nextFollowUpAt",
      sortDir: "asc",
      now,
    });
    expect(followUpAsc.leads.map((l) => l.id)).toEqual([
      a.lead.id, // now - 60_000
      c.lead.id, // now - 10_000
      b.lead.id, // now + 3_600_000
      d.lead.id, // null (last!)
    ]);

    const followUpDesc = await listLeadsPage({
      sortBy: "nextFollowUpAt",
      sortDir: "desc",
      now,
    });
    expect(followUpDesc.leads.map((l) => l.id)).toEqual([
      b.lead.id, // now + 3_600_000
      c.lead.id, // now - 10_000
      a.lead.id, // now - 60_000
      d.lead.id, // null (still last!)
    ]);
  });

  it("listOutreachLogsPage paginates reverse-chronologically, includes lead metadata, and filters by project", async () => {
    const l1 = await createLead({
      projectSlug: "lawa",
      name: "Helena Rocha",
      company: "Rocha Advogados",
    });
    const l2 = await createLead({
      projectSlug: "potencia",
      name: "Igor Almeida",
      company: "Almeida Media",
    });

    const log1 = await addOutreachLog({
      leadId: l1.lead.id,
      channel: "email",
      direction: "outbound",
      outcome: "sent",
      subject: "Touch 1",
      approachedAt: 1_700_000_001_000,
    });
    const log2 = await addOutreachLog({
      leadId: l2.lead.id,
      channel: "linkedin",
      direction: "outbound",
      outcome: "replied",
      subject: "Touch 2",
      approachedAt: 1_700_000_002_000,
    });
    const log3 = await addOutreachLog({
      leadId: l1.lead.id,
      channel: "whatsapp",
      direction: "inbound",
      outcome: "interested",
      subject: "Touch 3",
      approachedAt: 1_700_000_003_000,
    });

    const page1 = await listOutreachLogsPage({ limit: 2, offset: 0 });
    expect(page1.total).toBe(3);
    expect(page1.hasMore).toBe(true);
    expect(page1.nextOffset).toBe(2);
    expect(page1.logs.map((lg) => lg.id)).toEqual([log3.log.id, log2.log.id]);
    expect(page1.logs[0]).toMatchObject({
      leadName: "Helena Rocha",
      leadCompany: "Rocha Advogados",
      leadProjectSlug: "lawa",
    });
    expect(page1.logs[1]).toMatchObject({
      leadName: "Igor Almeida",
      leadCompany: "Almeida Media",
      leadProjectSlug: "potencia",
    });

    const page2 = await listOutreachLogsPage({ limit: 2, offset: 2 });
    expect(page2.total).toBe(3);
    expect(page2.hasMore).toBe(false);
    expect(page2.nextOffset).toBeNull();
    expect(page2.logs.map((lg) => lg.id)).toEqual([log1.log.id]);

    const lawaOnly = await listOutreachLogsPage({
      projectSlug: "lawa",
      limit: 10,
      offset: 0,
    });
    expect(lawaOnly.total).toBe(2);
    expect(lawaOnly.hasMore).toBe(false);
    expect(lawaOnly.logs.map((lg) => lg.id)).toEqual([log3.log.id, log1.log.id]);
  });

  it("loadLeadsReport matches computeLeadsReport across statuses, channels, follow-ups, and fallback timestamps", async () => {
    const now = new Date(2026, 4, 15, 14, 0, 0).getTime(); // Friday
    const earlierToday = new Date(2026, 4, 15, 9, 30, 0).getTime();
    const tuesday = new Date(2026, 4, 12, 11, 0, 0).getTime();
    const sixDaysAgo = new Date(2026, 4, 9, 18, 0, 0).getTime();
    const tenDaysAgo = new Date(2026, 4, 5, 10, 0, 0).getTime();

    // Empty DB parity
    expect(await loadLeadsReport(undefined, now)).toEqual(
      computeLeadsReport([], [], now),
    );

    // 1. Lawa lead with multiple outbound + inbound logs today
    const lead1 = await createLead({
      projectSlug: "lawa",
      name: "Lead Multi Today",
      status: "new",
      nextFollowUpAt: now - 10_000, // overdue
    });
    await addOutreachLog({
      leadId: lead1.lead.id,
      channel: "email",
      direction: "outbound",
      outcome: "sent",
      approachedAt: earlierToday,
    });
    await addOutreachLog({
      leadId: lead1.lead.id,
      channel: "email",
      direction: "outbound",
      outcome: "sent",
      approachedAt: earlierToday + 5_000,
    });
    await addOutreachLog({
      leadId: lead1.lead.id,
      channel: "email",
      direction: "inbound",
      outcome: "replied",
      approachedAt: earlierToday + 10_000,
    });

    // 2. Lawa lead with ONLY an inbound log today (must NOT count as approached today)
    const lead2 = await createLead({
      projectSlug: "lawa",
      name: "Lead Inbound Only",
      status: "new",
      nextFollowUpAt: now, // dueTodayOrSoonFollowUps (>= now && <= soonHorizon)
    });
    await addOutreachLog({
      leadId: lead2.lead.id,
      channel: "whatsapp",
      direction: "inbound",
      outcome: "interested",
      approachedAt: earlierToday,
    });

    // 3. Lawa lead with NO logs and last_contacted_at today (fallback path!)
    const lead3 = await createLead({
      projectSlug: "lawa",
      name: "Lead Fallback Today",
      status: "contacted",
      nextFollowUpAt: now + 3_600_000,
    });
    testDb.db
      .prepare(`UPDATE leads SET last_contacted_at = ? WHERE id = ?`)
      .run(earlierToday, lead3.lead.id);

    // 4. Potencia lead contacted this week (Tuesday) + won with past follow-up (ignored)
    const lead4 = await createLead({
      projectSlug: "potencia",
      name: "Lead Won Tuesday",
      status: "meeting_booked",
      nextFollowUpAt: now - 50_000,
    });
    await addOutreachLog({
      leadId: lead4.lead.id,
      channel: "cold_call",
      direction: "outbound",
      outcome: "meeting_booked",
      approachedAt: tuesday,
      explicitStatus: "won",
    });

    // 5. Potencia lead contacted 6 days ago (in last 7 days, outside this week)
    const lead5 = await createLead({
      projectSlug: "potencia",
      name: "Lead Six Days Ago",
      status: "new",
    });
    await addOutreachLog({
      leadId: lead5.lead.id,
      channel: "linkedin",
      direction: "outbound",
      outcome: "no_answer",
      approachedAt: sixDaysAgo,
    });

    // 6. Potencia lead contacted 10 days ago with NO logs (fallback, outside 7 days) + lost
    const lead6 = await createLead({
      projectSlug: "potencia",
      name: "Lead Lost Old",
      status: "lost",
      nextFollowUpAt: now + 1000,
    });
    testDb.db
      .prepare(`UPDATE leads SET last_contacted_at = ? WHERE id = ?`)
      .run(tenDaysAgo, lead6.lead.id);

    // 7. Completely uncontacted new lead
    await createLead({
      projectSlug: "lawa",
      name: "Lead Uncontacted",
      status: "new",
    });

    // Global parity
    const [allLeads, allLogs, sqlGlobalReport] = await Promise.all([
      listLeads(),
      listAllOutreachLogs(),
      loadLeadsReport(undefined, now),
    ]);
    const expectedGlobalReport = computeLeadsReport(allLeads, allLogs, now);
    expect(sqlGlobalReport).toEqual(expectedGlobalReport);

    // Scoped project parity
    const [lawaLeads, lawaLogs, sqlLawaReport] = await Promise.all([
      listLeads({ projectSlug: "lawa" }),
      listAllOutreachLogs({ projectSlug: "lawa" }),
      loadLeadsReport("lawa", now),
    ]);
    const expectedLawaReport = computeLeadsReport(lawaLeads, lawaLogs, now);
    expect(sqlLawaReport).toEqual(expectedLawaReport);
  });

  it("loadLeadsScreen bounds the returned leads page while computing full report totals", async () => {
    const now = Date.now();
    for (let i = 0; i < 55; i++) {
      await createLead({
        projectSlug: i % 2 === 0 ? "lawa" : "potencia",
        name: `Prospect ${String(i).padStart(2, "0")}`,
        status: i < 5 ? "won" : "new",
      });
    }

    const screen = await loadLeadsScreen({ now });
    expect(screen.leads).toHaveLength(LEADS_PAGE_SIZE);
    expect(screen.totalLeads).toBe(55);
    expect(screen.hasMoreLeads).toBe(true);
    expect(screen.nextLeadsOffset).toBe(LEADS_PAGE_SIZE);
    expect(screen.report.totalLeads).toBe(55);
    expect(screen.report.wonLeads).toBe(5);
    expect(screen.projects.map((p) => p.slug)).toContain("lawa");
    expect(screen.projects.map((p) => p.slug)).toContain("potencia");

    const scopedScreen = await loadLeadsScreen({
      projectSlug: "potencia",
      limit: 5,
      now,
    });
    expect(scopedScreen.leads).toHaveLength(5);
    expect(scopedScreen.totalLeads).toBe(27);
    expect(scopedScreen.hasMoreLeads).toBe(true);
    expect(scopedScreen.nextLeadsOffset).toBe(5);
    expect(scopedScreen.report.totalLeads).toBe(27);
  });

  it("GET /api/leads and GET /api/leads/logs enforce auth, handle unconfigured storage, and support pagination", async () => {
    // 1. Unauthenticated -> 401
    vi.mocked(getSession).mockResolvedValueOnce(null);
    const unauthLeads = await getLeadsRoute(
      new NextRequest("http://localhost/api/leads?paginated=1"),
    );
    expect(unauthLeads.status).toBe(401);

    vi.mocked(getSession).mockResolvedValueOnce(null);
    const unauthLogs = await getLeadLogsRoute(
      new NextRequest("http://localhost/api/leads/logs"),
    );
    expect(unauthLogs.status).toBe(401);

    // Seed leads & logs
    const l1 = await createLead({
      projectSlug: "lawa",
      name: "Zoe First",
      nextFollowUpAt: null,
      initialApproach: {
        channel: "email",
        outcome: "sent",
        subject: "Hi Zoe",
        approachedAt: 1_700_000_001_000,
      },
    });
    const l2 = await createLead({
      projectSlug: "lawa",
      name: "Amy Second",
      nextFollowUpAt: 1_700_000_500_000,
      initialApproach: {
        channel: "linkedin",
        outcome: "replied",
        subject: "Hi Amy",
        approachedAt: 1_700_000_002_000,
      },
    });
    await createLead({
      projectSlug: "potencia",
      name: "Max Third",
      nextFollowUpAt: 1_700_000_100_000,
      initialApproach: {
        channel: "whatsapp",
        outcome: "sent",
        subject: "Hi Max",
        approachedAt: 1_700_000_003_000,
      },
    });

    // 2. Paginated GET /api/leads with includeReport=1 and boundary validation
    const pagedRes = await getLeadsRoute(
      new NextRequest(
        "http://localhost/api/leads?paginated=1&limit=2&offset=0&sortBy=nextFollowUpAt&sortDir=asc&includeReport=1",
      ),
    );
    expect(pagedRes.status).toBe(200);
    const pagedJson = await pagedRes.json();
    expect(pagedJson.storageConfigured).toBe(true);
    expect(pagedJson.total).toBe(3);
    expect(pagedJson.hasMore).toBe(true);
    expect(pagedJson.nextOffset).toBe(2);
    expect(pagedJson.leads.map((l: { name: string }) => l.name)).toEqual([
      "Max Third",
      "Amy Second",
    ]);
    expect(pagedJson.report.totalLeads).toBe(3);

    // 3. Paginated GET /api/leads without includeReport omits report
    const page2Res = await getLeadsRoute(
      new NextRequest(
        "http://localhost/api/leads?limit=2&offset=2&sortBy=nextFollowUpAt&sortDir=asc&followUp=invalid_value",
      ),
    );
    expect(page2Res.status).toBe(200);
    const page2Json = await page2Res.json();
    expect(page2Json.leads.map((l: { id: string }) => l.id)).toEqual([
      l1.lead.id,
    ]);
    expect(page2Json.hasMore).toBe(false);
    expect(page2Json.nextOffset).toBeNull();
    expect(page2Json.report).toBeUndefined();

    // 4. Legacy non-paginated GET /api/leads keeps existing shape
    const legacyRes = await getLeadsRoute(
      new NextRequest("http://localhost/api/leads"),
    );
    expect(legacyRes.status).toBe(200);
    const legacyJson = await legacyRes.json();
    expect(legacyJson.storageConfigured).toBe(true);
    expect(Array.isArray(legacyJson.projects)).toBe(true);
    expect(legacyJson.leads).toHaveLength(3);
    expect(legacyJson.logs).toHaveLength(3);
    expect(legacyJson.report.totalLeads).toBe(3);
    expect(legacyJson.hasMore).toBeUndefined();

    // 5. GET /api/leads/logs paginated + project filter
    const logsRes = await getLeadLogsRoute(
      new NextRequest("http://localhost/api/leads/logs?project=lawa&limit=1&offset=0"),
    );
    expect(logsRes.status).toBe(200);
    const logsJson = await logsRes.json();
    expect(logsJson.storageConfigured).toBe(true);
    expect(logsJson.total).toBe(2);
    expect(logsJson.hasMore).toBe(true);
    expect(logsJson.nextOffset).toBe(1);
    expect(logsJson.logs).toHaveLength(1);
    expect(logsJson.logs[0]).toMatchObject({
      leadId: l2.lead.id,
      leadName: "Amy Second",
      leadProjectSlug: "lawa",
    });

    // 6. Unconfigured storage handling
    delete process.env.CLOUDFLARE_ACCOUNT_ID;
    const unconfLeads = await getLeadsRoute(
      new NextRequest("http://localhost/api/leads?paginated=1"),
    );
    expect(unconfLeads.status).toBe(200);
    expect(await unconfLeads.json()).toEqual({
      storageConfigured: false,
      leads: [],
      total: 0,
      hasMore: false,
      nextOffset: null,
    });

    const unconfLogs = await getLeadLogsRoute(
      new NextRequest("http://localhost/api/leads/logs"),
    );
    expect(unconfLogs.status).toBe(200);
    expect(await unconfLogs.json()).toEqual({
      storageConfigured: false,
      logs: [],
      total: 0,
      hasMore: false,
      nextOffset: null,
    });
  });
});
