import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { splitSql } from "../../../../scripts/d1-migrate-lib.mjs";
import { clearMemoryRateLimits } from "@/lib/daisy/ratelimit";
import {
  createUserMcpToken,
  revokeUserMcpToken,
} from "@/lib/kanban/mcp/tokens";
import { authenticateAnalyticsMcpHeader } from "../mcp/auth";
import { createAnalyticsMcpServer } from "../mcp/server";
import { DELETE, GET, POST } from "@/app/api/analytics/mcp/route";

const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite");

type SqliteDbInstance = {
  db: InstanceType<typeof DatabaseSync>;
  query: <T = Record<string, unknown>>(
    sql: string,
    params?: unknown[],
  ) => Promise<{ results: T[]; meta?: Record<string, unknown> }>;
  batch: (statements: { sql: string; params?: unknown[] }[]) => Promise<void>;
};

const { getTestDb, setTestDb, mockEnv } = vi.hoisted(() => {
  let dbInstance: SqliteDbInstance | null = null;
  const envState: {
    ANALYTICS_MCP_TOKEN: string | undefined;
    ANALYTICS_MCP_OWNER_EMAIL: string | undefined;
    UPSTASH_REDIS_REST_URL: string | undefined;
    UPSTASH_REDIS_REST_TOKEN: string | undefined;
  } = {
    ANALYTICS_MCP_TOKEN: undefined,
    ANALYTICS_MCP_OWNER_EMAIL: undefined,
    UPSTASH_REDIS_REST_URL: undefined,
    UPSTASH_REDIS_REST_TOKEN: undefined,
  };
  return {
    getTestDb: () => dbInstance,
    setTestDb: (inst: SqliteDbInstance | null) => {
      dbInstance = inst;
    },
    mockEnv: envState,
  };
});

vi.mock("@/env", () => ({
  env: mockEnv,
}));

vi.mock("@/lib/db/d1-http", () => ({
  d1Query: async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => {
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
    for (const statement of statements) {
      out.push(await inst.query(statement.sql, statement.params ?? []));
    }
    return out;
  },
}));

function readMigration(rel: string): string[] {
  return splitSql(readFileSync(path.resolve(process.cwd(), rel), "utf8"));
}

function createSqliteTestDb(): SqliteDbInstance {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  for (const stmt of [
    ...readMigration("migrations/0001_init.sql"),
    ...readMigration("migrations/0005_kanban_mcp_tokens.sql"),
    ...readMigration("migrations/0007_video_editor.sql"),
    ...readMigration("migrations/0012_social_analytics.sql"),
  ]) {
    db.exec(stmt);
  }
  const insertUser = db.prepare(
    `INSERT INTO user (id, name, email, email_verified, image, created_at, updated_at)
     VALUES (?, ?, ?, 1, NULL, ?, ?)`,
  );
  insertUser.run("user_alice", "Alice", "alice@potencia.test", 1, 1);
  insertUser.run("user_bob", "Bob", "bob@potencia.test", 1, 1);

  const query = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => {
    const st = db.prepare(sql);
    if (st.columns().length > 0) return { results: st.all(...(params as never[])) as T[] };
    const run = st.run(...(params as never[]));
    return { results: [] as T[], meta: { changes: Number(run.changes) } };
  };
  const batch = async (statements: { sql: string; params?: unknown[] }[]) => {
    db.exec("BEGIN");
    try {
      for (const statement of statements) {
        await query(statement.sql, statement.params ?? []);
      }
      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
  };
  return { db, query, batch };
}

const TOOL_NAMES = [
  "delete_account",
  "get_analytics_overview",
  "list_accounts",
  "list_content_items",
  "list_daily_snapshots",
  "list_projects",
  "record_daily_snapshot",
  "record_daily_snapshots_batch",
  "upsert_account",
  "upsert_content_item",
  "upsert_content_items_batch",
];

describe("analytics MCP tools", () => {
  const envBackup = {
    CLOUDFLARE_ACCOUNT_ID: process.env.CLOUDFLARE_ACCOUNT_ID,
    D1_DATABASE_ID: process.env.D1_DATABASE_ID,
    CLOUDFLARE_API_TOKEN: process.env.CLOUDFLARE_API_TOKEN,
  };
  let testDb: SqliteDbInstance;
  let client: Client;

  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const res = await client.callTool({ name, arguments: args });
    const content = "content" in res && Array.isArray(res.content) ? res.content : [];
    const first = content[0] as { text?: string } | undefined;
    const text = typeof first?.text === "string" ? first.text : "";
    const isError = "isError" in res ? Boolean(res.isError) : false;
    return {
      isError,
      text,
      json: isError || !text ? null : (JSON.parse(text) as Record<string, unknown>),
    };
  };

  beforeEach(async () => {
    process.env.CLOUDFLARE_ACCOUNT_ID = "acct";
    process.env.D1_DATABASE_ID = "db";
    process.env.CLOUDFLARE_API_TOKEN = "token";
    clearMemoryRateLimits();
    testDb = createSqliteTestDb();
    setTestDb(testDb);
    const server = createAnalyticsMcpServer({
      userId: "user_alice",
      email: "alice@potencia.test",
    });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    client = new Client({ name: "analytics-test", version: "1.0.0" });
    await client.connect(clientTransport);
  });

  afterEach(async () => {
    await client.close();
    setTestDb(null);
    testDb.db.close();
    process.env.CLOUDFLARE_ACCOUNT_ID = envBackup.CLOUDFLARE_ACCOUNT_ID;
    process.env.D1_DATABASE_ID = envBackup.D1_DATABASE_ID;
    process.env.CLOUDFLARE_API_TOKEN = envBackup.CLOUDFLARE_API_TOKEN;
  });

  it("lists all analytics MCP tools", async () => {
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual(TOOL_NAMES);
  });

  it("runs full routine agent workflow: projects, accounts, idempotent snapshots, batches, content, and overview", async () => {
    // 1. Discover Dashboard Projects
    const projectsRes = await call("list_projects");
    expect(projectsRes.isError).toBe(false);
    const projects = projectsRes.json?.projects as { slug: string; name: string }[];
    expect(projects.some((p) => p.slug === "lawa")).toBe(true);
    expect(projects.some((p) => p.slug === "youtube")).toBe(true);

    // 2. Recording snapshot for unregistered account guides agent to call upsert_account first
    const missingAccountSnap = await call("record_daily_snapshot", {
      platform: "youtube",
      handle: "@LawaChannel",
      snapshotDate: "2026-03-28",
      views: 100,
    });
    expect(missingAccountSnap.isError).toBe(true);
    expect(missingAccountSnap.text).toContain("upsert_account");

    // 3. Upsert social accounts linked to projectSlug
    const ytUpsert = await call("upsert_account", {
      platform: "youtube",
      handle: " @LawaChannel ",
      displayName: "Lawa Official",
      projectSlug: "lawa",
      profileUrl: "https://youtube.com/@LawaChannel",
      notes: "Primary YT channel",
    });
    expect(ytUpsert.isError).toBe(false);
    const ytAccount = ytUpsert.json?.account as {
      id: string;
      handle: string;
      projectSlug: string | null;
      displayName: string;
    };
    expect(ytAccount.handle).toBe("@lawachannel");
    expect(ytAccount.projectSlug).toBe("lawa");

    // Idempotent upsert omitting projectSlug preserves existing projectSlug
    const ytUpdated = await call("upsert_account", {
      platform: "youtube",
      handle: "@lawachannel",
      displayName: "Lawa Studio",
      notes: "Updated name",
    });
    expect(ytUpdated.isError).toBe(false);
    const ytUpdatedAccount = ytUpdated.json?.account as {
      id: string;
      projectSlug: string | null;
      displayName: string;
    };
    expect(ytUpdatedAccount.id).toBe(ytAccount.id);
    expect(ytUpdatedAccount.displayName).toBe("Lawa Studio");
    expect(ytUpdatedAccount.projectSlug).toBe("lawa");

    const ttUpsert = await call("upsert_account", {
      platform: "tiktok",
      handle: "@lawa.tt",
      displayName: "Lawa TikTok",
      projectSlug: "lawa",
    });
    expect(ttUpsert.isError).toBe(false);
    const ttAccount = ttUpsert.json?.account as { id: string };

    const waUpsert = await call("upsert_account", {
      platform: "whatsapp",
      handle: "+5511999999999",
      displayName: "Empire Support",
      projectSlug: "youtube",
    });
    expect(waUpsert.isError).toBe(false);
    const waAccount = waUpsert.json?.account as { id: string };

    const inactiveUpsert = await call("upsert_account", {
      platform: "facebook",
      handle: "archived.page",
      displayName: "Archived Page",
      projectSlug: "lawa",
      isActive: false,
    });
    expect(inactiveUpsert.isError).toBe(false);

    // Filter list_accounts by projectSlug, platform, and includeInactive
    const activeLawa = await call("list_accounts", { projectSlug: "lawa" });
    expect((activeLawa.json?.accounts as unknown[]).length).toBe(2);
    const allLawa = await call("list_accounts", {
      projectSlug: "lawa",
      includeInactive: true,
    });
    expect((allLawa.json?.accounts as unknown[]).length).toBe(3);
    const ytOnly = await call("list_accounts", { platform: "youtube" });
    expect((ytOnly.json?.accounts as { id: string }[]).map((a) => a.id)).toEqual([
      ytAccount.id,
    ]);

    // 4. Record daily snapshot twice on the same day by (platform, handle) -> idempotent
    const snap1 = await call("record_daily_snapshot", {
      platform: "youtube",
      handle: "@LAWACHANNEL",
      snapshotDate: "2026-03-27",
      views: 500,
      reach: 400,
      impressions: 900,
      followersTotal: 1_200,
      followersDelta: 15,
      likes: 40,
      comments: 5,
      shares: 3,
      saves: 2,
      watchTimeMinutes: 300,
      estimatedRevenueCents: 1_500,
      extraMetrics: { avgRetentionPct: 54.2 },
      sourceAgent: "yt-studio-routine",
    });
    expect(snap1.isError).toBe(false);
    const firstSnap = snap1.json?.snapshot as { id: string; views: number; extraMetricsJson: string };
    expect((snap1.json?.account as { id: string }).id).toBe(ytAccount.id);

    const snap1Corrected = await call("record_daily_snapshot", {
      platform: "youtube",
      handle: "@lawachannel",
      snapshotDate: "2026-03-27",
      views: 750,
      reach: 550,
      impressions: 1_100,
      followersTotal: 1_225,
      followersDelta: 25,
      likes: 60,
      comments: 8,
      shares: 4,
      saves: 3,
      watchTimeMinutes: 420,
      estimatedRevenueCents: 2_000,
      extraMetrics: { avgRetentionPct: 58.1 },
      sourceAgent: "yt-studio-routine",
      notes: "End-of-day reconciliation",
    });
    expect(snap1Corrected.isError).toBe(false);
    const updatedSnap = snap1Corrected.json?.snapshot as {
      id: string;
      views: number;
      extraMetricsJson: string | null;
      notes: string | null;
    };
    expect(updatedSnap.id).toBe(firstSnap.id);
    expect(updatedSnap.views).toBe(750);
    expect(JSON.parse(updatedSnap.extraMetricsJson ?? "{}")).toEqual({
      avgRetentionPct: 58.1,
    });
    expect(updatedSnap.notes).toBe("End-of-day reconciliation");

    // 5. Batch backfill snapshots across accounts (mixing accountId and platform+handle)
    const batchSnaps = await call("record_daily_snapshots_batch", {
      snapshots: [
        {
          platform: "youtube",
          handle: "@lawachannel",
          snapshotDate: "2026-03-28",
          views: 250,
          reach: 200,
          followersTotal: 1_235,
          followersDelta: 10,
          likes: 20,
          comments: 3,
          shares: 2,
          watchTimeMinutes: 180,
          estimatedRevenueCents: 800,
          sourceAgent: "yt-studio-routine",
        },
        {
          accountId: ttAccount.id,
          snapshotDate: "2026-03-28",
          views: 1_200,
          reach: 1_000,
          followersTotal: 3_400,
          followersDelta: 45,
          likes: 150,
          comments: 12,
          shares: 18,
          saves: 20,
          sourceAgent: "tt-studio-routine",
        },
        {
          platform: "whatsapp",
          handle: "+5511999999999",
          snapshotDate: "2026-03-28",
          reach: 300,
          followersTotal: 900,
          followersDelta: 5,
          messagesReceived: 65,
          messagesSent: 110,
          sourceAgent: "wa-routine",
        },
      ],
    });
    expect(batchSnaps.isError).toBe(false);
    expect(batchSnaps.json?.count).toBe(3);

    const listedLawaSnaps = await call("list_daily_snapshots", {
      projectSlug: "lawa",
      startDate: "2026-03-27",
      endDate: "2026-03-28",
    });
    expect((listedLawaSnaps.json?.snapshots as unknown[]).length).toBe(3);

    const limitedSnaps = await call("list_daily_snapshots", {
      projectSlug: "lawa",
      limit: 2,
    });
    expect((limitedSnaps.json?.snapshots as unknown[]).length).toBe(2);

    // 6. Upsert individual and batched content items
    const contentSingle = await call("upsert_content_item", {
      platform: "youtube",
      handle: "@lawachannel",
      externalId: "yt_vid_1",
      title: "How Lawa Automates Contracts",
      contentType: "video",
      publishedOn: "2026-03-25",
      url: "https://youtube.com/watch?v=yt_vid_1",
      views: 600,
      likes: 50,
      comments: 6,
      shares: 4,
      watchTimeMinutes: 300,
      avgViewDurationSec: 45,
      impressions: 2_000,
      ctrBps: 520,
      reach: 550,
      clicks: 104,
      followersGained: 15,
      extraMetrics: { trafficSource: "browse" },
    });
    expect(contentSingle.isError).toBe(false);
    const singleItem = contentSingle.json?.contentItem as {
      id: string;
      extraMetricsJson: string | null;
    };
    expect(JSON.parse(singleItem.extraMetricsJson ?? "{}")).toEqual({
      trafficSource: "browse",
    });

    const contentBatch = await call("upsert_content_items_batch", {
      items: [
        {
          platform: "youtube",
          handle: "@lawachannel",
          externalId: "yt_vid_1",
          title: "How Lawa Automates Contracts (Updated)",
          contentType: "video",
          publishedOn: "2026-03-25",
          views: 900,
          likes: 75,
          comments: 10,
          shares: 5,
          saves: 10,
          watchTimeMinutes: 460,
          followersGained: 22,
        },
        {
          accountId: ttAccount.id,
          externalId: "tt_post_9",
          title: "Lawa 30s Demo",
          contentType: "short",
          publishedOn: "2026-03-28",
          views: 1_500,
          likes: 180,
          comments: 14,
          shares: 26,
          saves: 30,
          reach: 1_300,
          followersGained: 40,
        },
        {
          accountId: waAccount.id,
          externalId: "wa_bcast_1",
          title: "March Product Digest",
          contentType: "broadcast",
          publishedOn: "2026-03-28",
          reach: 280,
          clicks: 42,
        },
      ],
    });
    expect(contentBatch.isError).toBe(false);
    expect(contentBatch.json?.count).toBe(3);

    const lawaShorts = await call("list_content_items", {
      projectSlug: "lawa",
      contentType: "short",
    });
    expect(lawaShorts.isError).toBe(false);
    const shortItems = lawaShorts.json?.contentItems as { externalId: string }[];
    expect(shortItems.map((i) => i.externalId)).toEqual(["tt_post_9"]);

    const lawaVideos = await call("list_content_items", {
      projectSlug: "lawa",
      platform: "youtube",
      limit: 5,
    });
    const ytItems = lawaVideos.json?.contentItems as { id: string; views: number }[];
    expect(ytItems).toHaveLength(1);
    expect(ytItems[0]?.id).toBe(singleItem.id);
    expect(ytItems[0]?.views).toBe(900);

    // 7. Read Studio-style analytics overview filtered by projectSlug and platform
    const lawaOverviewRes = await call("get_analytics_overview", {
      projectSlug: "lawa",
      range: "7d",
      asOf: "2026-03-28",
    });
    expect(lawaOverviewRes.isError).toBe(false);
    expect(lawaOverviewRes.json?.storageConfigured).toBe(true);
    const lawaReport = lawaOverviewRes.json?.report as {
      overview: {
        views: number;
        followersTotal: number;
        followersDelta: number;
        watchTimeMinutes: number;
        estimatedRevenueCents: number;
        activeAccountsCount: number;
        totalAccountsCount: number;
      };
      platformBreakdown: { platform: string; views: number }[];
      topContent: { externalId: string; engagementRatePct: number }[];
    };
    // YouTube: 750 + 250 = 1000; TikTok: 1200 => total 2200
    expect(lawaReport.overview.views).toBe(2_200);
    // Active accounts followersTotal: 1235 (YT) + 3400 (TT) = 4635 (archived FB excluded)
    expect(lawaReport.overview.followersTotal).toBe(4_635);
    expect(lawaReport.overview.followersDelta).toBe(80);
    expect(lawaReport.overview.watchTimeMinutes).toBe(600);
    expect(lawaReport.overview.estimatedRevenueCents).toBe(2_800);
    expect(lawaReport.overview.activeAccountsCount).toBe(2);
    expect(lawaReport.overview.totalAccountsCount).toBe(3);
    expect(lawaReport.topContent[0]?.externalId).toBe("tt_post_9");

    const lawaYtOverview = await call("get_analytics_overview", {
      projectSlug: "lawa",
      platform: "youtube",
      range: "7d",
      asOf: "2026-03-28",
    });
    const lawaYtReport = lawaYtOverview.json?.report as {
      overview: { views: number; followersTotal: number };
      kpis: { key: string }[];
    };
    expect(lawaYtReport.overview.views).toBe(1_000);
    expect(lawaYtReport.overview.followersTotal).toBe(1_235);
    expect(lawaYtReport.kpis.map((k) => k.key)).toEqual([
      "views",
      "watchTimeMinutes",
      "followersDelta",
      "engagement",
    ]);

    // 8. Owner isolation check (Bob cannot see or write to Alice's accounts)
    const bobServer = createAnalyticsMcpServer({
      userId: "user_bob",
      email: "bob@potencia.test",
    });
    const [bobClientTransport, bobServerTransport] = InMemoryTransport.createLinkedPair();
    await bobServer.connect(bobServerTransport);
    const bob = new Client({ name: "bob", version: "1.0.0" });
    await bob.connect(bobClientTransport);

    const bobAccounts = await bob.callTool({ name: "list_accounts", arguments: {} });
    const bobAccText = ((bobAccounts.content as { text?: string }[])[0]?.text ?? "{}");
    expect(JSON.parse(bobAccText).accounts).toEqual([]);

    const bobWrite = await bob.callTool({
      name: "record_daily_snapshot",
      arguments: {
        accountId: ytAccount.id,
        snapshotDate: "2026-03-28",
        views: 999,
      },
    });
    expect(bobWrite.isError).toBe(true);
    await bob.close();

    // 9. Delete account by (platform, handle)
    const delRes = await call("delete_account", {
      platform: "tiktok",
      handle: "@lawa.tt",
    });
    expect(delRes.isError).toBe(false);
    expect(delRes.json?.deleted).toBe(ttAccount.id);

    const delAgain = await call("delete_account", { accountId: ttAccount.id });
    expect(delAgain.isError).toBe(true);
  });
});

describe("analytics MCP auth and HTTP route", () => {
  const envBackup = {
    CLOUDFLARE_ACCOUNT_ID: process.env.CLOUDFLARE_ACCOUNT_ID,
    D1_DATABASE_ID: process.env.D1_DATABASE_ID,
    CLOUDFLARE_API_TOKEN: process.env.CLOUDFLARE_API_TOKEN,
  };
  let testDb: SqliteDbInstance;

  beforeEach(() => {
    process.env.CLOUDFLARE_ACCOUNT_ID = "acct";
    process.env.D1_DATABASE_ID = "db";
    process.env.CLOUDFLARE_API_TOKEN = "token";
    clearMemoryRateLimits();
    mockEnv.ANALYTICS_MCP_TOKEN = undefined;
    mockEnv.ANALYTICS_MCP_OWNER_EMAIL = undefined;
    testDb = createSqliteTestDb();
    setTestDb(testDb);
  });

  afterEach(() => {
    setTestDb(null);
    testDb.db.close();
    mockEnv.ANALYTICS_MCP_TOKEN = undefined;
    mockEnv.ANALYTICS_MCP_OWNER_EMAIL = undefined;
    process.env.CLOUDFLARE_ACCOUNT_ID = envBackup.CLOUDFLARE_ACCOUNT_ID;
    process.env.D1_DATABASE_ID = envBackup.D1_DATABASE_ID;
    process.env.CLOUDFLARE_API_TOKEN = envBackup.CLOUDFLARE_API_TOKEN;
  });

  it("authenticates bearer token + owner email in constant time", async () => {
    const lookup = async (email: string) =>
      email === "alice@potencia.test" ? "user_alice" : null;

    expect(
      await authenticateAnalyticsMcpHeader("Bearer abc", undefined, undefined, lookup),
    ).toEqual({ ok: false, status: 503, code: "analytics_mcp_not_configured" });

    expect(
      await authenticateAnalyticsMcpHeader(
        null,
        "x".repeat(24),
        "alice@potencia.test",
        lookup,
      ),
    ).toEqual({ ok: false, status: 401, code: "missing_authorization" });

    expect(
      await authenticateAnalyticsMcpHeader(
        "Bearer nope-nope-nope-nope-nope",
        "y".repeat(24),
        "alice@potencia.test",
        lookup,
      ),
    ).toEqual({ ok: false, status: 401, code: "unauthorized" });

    expect(
      await authenticateAnalyticsMcpHeader(
        `Bearer ${"z".repeat(24)}`,
        "z".repeat(24),
        "missing@potencia.test",
        lookup,
      ),
    ).toEqual({ ok: false, status: 403, code: "owner_not_found" });

    expect(
      await authenticateAnalyticsMcpHeader(
        `Bearer ${"z".repeat(24)}`,
        "z".repeat(24),
        "alice@potencia.test",
        lookup,
      ),
    ).toEqual({
      ok: true,
      actor: { userId: "user_alice", email: "alice@potencia.test" },
    });
  });

  it("enforces 401 / 403 / 405 / 200 across shared kbn_ tokens and legacy env fallback on the Streamable HTTP route", async () => {
    // 401 when Authorization header is missing (even with legacy env vars unset)
    const missingWithoutEnv = await POST(
      new Request("http://localhost/api/analytics/mcp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      }),
    );
    expect(missingWithoutEnv.status).toBe(401);
    expect(missingWithoutEnv.headers.get("WWW-Authenticate")).toBe(
      'Bearer realm="analytics-mcp"',
    );
    expect(
      ((await missingWithoutEnv.json()) as { error: { message: string } }).error
        .message,
    ).toBe("missing_authorization");

    // 401 when non-kbn_ bearer token is sent and legacy env vars are unset
    const unknownWithoutEnv = await POST(
      new Request("http://localhost/api/analytics/mcp", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${"x".repeat(32)}`,
        },
        body: "{}",
      }),
    );
    expect(unknownWithoutEnv.status).toBe(401);
    expect(
      ((await unknownWithoutEnv.json()) as { error: { message: string } }).error
        .message,
    ).toBe("unauthorized");

    // 200 with personal kbn_ token even when ANALYTICS_MCP_TOKEN is unset
    const kbnCreated = await createUserMcpToken("user_alice", "Analytics Agent");
    const kbnListRes = await POST(
      new Request("http://localhost/api/analytics/mcp", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          authorization: `Bearer ${kbnCreated.token}`,
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/list",
          params: {},
        }),
      }),
    );
    expect(kbnListRes.status).toBe(200);
    const kbnListJson = (await kbnListRes.json()) as {
      result?: { tools?: { name: string }[] };
    };
    expect(kbnListJson.result?.tools?.map((t) => t.name).sort()).toEqual(TOOL_NAMES);

    // 401 after revoking personal kbn_ token
    await revokeUserMcpToken("user_alice", kbnCreated.record.id);
    const kbnRevokedRes = await POST(
      new Request("http://localhost/api/analytics/mcp", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          authorization: `Bearer ${kbnCreated.token}`,
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 2,
          method: "tools/list",
          params: {},
        }),
      }),
    );
    expect(kbnRevokedRes.status).toBe(401);

    const token = "a".repeat(32);
    mockEnv.ANALYTICS_MCP_TOKEN = token;
    mockEnv.ANALYTICS_MCP_OWNER_EMAIL = "unknown@potencia.test";

    // 401 missing authorization
    const missingAuth = await POST(
      new Request("http://localhost/api/analytics/mcp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      }),
    );
    expect(missingAuth.status).toBe(401);
    expect(missingAuth.headers.get("WWW-Authenticate")).toBe(
      'Bearer realm="analytics-mcp"',
    );
    expect(missingAuth.headers.get("Cache-Control")).toBe("no-store");
    expect(((await missingAuth.json()) as { error: { message: string } }).error.message).toBe(
      "missing_authorization",
    );

    // 401 wrong bearer token
    const wrongAuth = await POST(
      new Request("http://localhost/api/analytics/mcp", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${"b".repeat(32)}`,
        },
        body: "{}",
      }),
    );
    expect(wrongAuth.status).toBe(401);
    expect(((await wrongAuth.json()) as { error: { message: string } }).error.message).toBe(
      "unauthorized",
    );

    // 403 unknown owner email
    const unknownOwner = await POST(
      new Request("http://localhost/api/analytics/mcp", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${token}`,
        },
        body: "{}",
      }),
    );
    expect(unknownOwner.status).toBe(403);
    expect(unknownOwner.headers.get("WWW-Authenticate")).toBeNull();
    expect(((await unknownOwner.json()) as { error: { message: string } }).error.message).toBe(
      "owner_not_found",
    );

    // Configure valid owner
    mockEnv.ANALYTICS_MCP_OWNER_EMAIL = "alice@potencia.test";

    // 405 on GET and DELETE
    const getRes = await GET(
      new Request("http://localhost/api/analytics/mcp", {
        method: "GET",
        headers: { authorization: `Bearer ${token}` },
      }),
    );
    expect(getRes.status).toBe(405);
    expect(getRes.headers.get("Allow")).toBe("POST");

    const delRes = await DELETE(
      new Request("http://localhost/api/analytics/mcp", {
        method: "DELETE",
        headers: { authorization: `Bearer ${token}` },
      }),
    );
    expect(delRes.status).toBe(405);
    expect(delRes.headers.get("Allow")).toBe("POST");

    // 200 valid Streamable HTTP JSON-RPC initialize & tools/list
    const initRes = await POST(
      new Request("http://localhost/api/analytics/mcp", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: {
            protocolVersion: "2025-03-26",
            capabilities: {},
            clientInfo: { name: "route-test", version: "1.0.0" },
          },
        }),
      }),
    );
    expect(initRes.status).toBe(200);
    const initJson = (await initRes.json()) as {
      result?: { serverInfo?: { name?: string; version?: string } };
    };
    expect(initJson.result?.serverInfo).toEqual({
      name: "potencia-analytics",
      version: "1.0.0",
    });

    const listRes = await POST(
      new Request("http://localhost/api/analytics/mcp", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 2,
          method: "tools/list",
          params: {},
        }),
      }),
    );
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as {
      result?: { tools?: { name: string }[] };
    };
    expect(listJson.result?.tools?.map((t) => t.name).sort()).toEqual(TOOL_NAMES);
  });
});
