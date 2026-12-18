import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { splitSql } from "../../../../scripts/d1-migrate-lib.mjs";
import {
  deleteAccount,
  deleteContentItem,
  deleteDailySnapshot,
  findAccountByPlatformHandle,
  findUserIdByEmail,
  getAccount,
  listAccounts,
  listContentItems,
  listContentItemsPage,
  listDailySnapshots,
  loadAnalyticsScreen,
  upsertAccount,
  upsertContentItem,
  upsertContentItemsBatch,
  upsertDailySnapshot,
  upsertDailySnapshotsBatch,
} from "../repo";
import { parseAnalyticsQuery } from "../parse";
import { ANALYTICS_CONTENT_PAGE_SIZE, AnalyticsError } from "../types";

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
    ...readMigration("migrations/0007_video_editor.sql"),
    ...readMigration("migrations/0012_social_analytics.sql"),
  ]) {
    db.exec(stmt);
  }
  db.prepare(
    `INSERT INTO user (id, name, email, email_verified, image, created_at, updated_at)
     VALUES (?, ?, ?, 1, NULL, ?, ?)`,
  ).run("user_alice", "Alice", "alice@potencia.test", 1, 1);
  db.prepare(
    `INSERT INTO user (id, name, email, email_verified, image, created_at, updated_at)
     VALUES (?, ?, ?, 1, NULL, ?, ?)`,
  ).run("user_bob", "Bob", "bob@potencia.test", 1, 1);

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

describe("analytics D1 repository and 0012 migration", () => {
  const envBackup = {
    CLOUDFLARE_ACCOUNT_ID: process.env.CLOUDFLARE_ACCOUNT_ID,
    D1_DATABASE_ID: process.env.D1_DATABASE_ID,
    CLOUDFLARE_API_TOKEN: process.env.CLOUDFLARE_API_TOKEN,
  };

  beforeEach(() => {
    setTestDb(createSqliteTestDb());
    process.env.CLOUDFLARE_ACCOUNT_ID = "acc_test";
    process.env.D1_DATABASE_ID = "db_test";
    process.env.CLOUDFLARE_API_TOKEN = "tok_test";
  });

  afterEach(() => {
    getTestDb()?.db.close();
    setTestDb(null);
    process.env.CLOUDFLARE_ACCOUNT_ID = envBackup.CLOUDFLARE_ACCOUNT_ID;
    process.env.D1_DATABASE_ID = envBackup.D1_DATABASE_ID;
    process.env.CLOUDFLARE_API_TOKEN = envBackup.CLOUDFLARE_API_TOKEN;
  });

  it("upserts accounts idempotently, preserves ownership, and filters by projectSlug", async () => {
    expect(await findUserIdByEmail("ALICE@potencia.test")).toBe("user_alice");

    const first = await upsertAccount("user_alice", {
      platform: "youtube",
      handle: "  @LawaChannel ",
      displayName: "Lawa Channel",
      projectSlug: "lawa",
      profileUrl: null,
      avatarUrl: null,
      notes: "initial",
      isActive: true,
    });
    expect(first.handle).toBe("@lawachannel");
    expect(first.projectSlug).toBe("lawa");

    // Idempotent upsert on same (user_id, platform, handle) keeps same ID
    const updated = await upsertAccount("user_alice", {
      platform: "youtube",
      handle: "@lawachannel",
      displayName: "Lawa Official",
      profileUrl: "https://youtube.com/@lawachannel",
      avatarUrl: null,
      notes: "updated",
      isActive: true,
    });
    expect(updated.id).toBe(first.id);
    expect(updated.displayName).toBe("Lawa Official");
    expect(updated.projectSlug).toBe("lawa");

    await upsertAccount("user_alice", {
      platform: "whatsapp",
      handle: "+5511999999999",
      displayName: "General Support",
      projectSlug: null,
      profileUrl: null,
      avatarUrl: null,
      notes: null,
      isActive: true,
    });

    expect(await listAccounts("user_alice")).toHaveLength(2);
    expect(await listAccounts("user_alice", { projectSlug: "lawa" })).toHaveLength(1);
    expect(await listAccounts("user_bob")).toHaveLength(0);
    expect(await getAccount("user_bob", first.id)).toBeNull();
    expect((await findAccountByPlatformHandle("user_alice", "youtube", "@LAWACHANNEL"))?.id).toBe(
      first.id,
    );
  });

  it("upserts daily snapshots & content items idempotently and loads AnalyticsScreen", async () => {
    const yt = await upsertAccount("user_alice", {
      platform: "youtube",
      handle: "@lawa",
      displayName: "Lawa YT",
      projectSlug: "lawa",
      profileUrl: null,
      avatarUrl: null,
      notes: null,
      isActive: true,
    });

    const s1 = await upsertDailySnapshot("user_alice", {
      accountId: yt.id,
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
      clicks: 25,
      watchTimeMinutes: 300,
      messagesReceived: 0,
      messagesSent: 0,
      estimatedRevenueCents: 1_500,
      extraMetricsJson: null,
      sourceAgent: "yt-routine",
      notes: null,
      recordedAt: 1000,
    });

    const s1Updated = await upsertDailySnapshot("user_alice", {
      accountId: yt.id,
      snapshotDate: "2026-03-27",
      views: 650,
      reach: 450,
      impressions: 1_000,
      followersTotal: 1_210,
      followersDelta: 25,
      likes: 50,
      comments: 6,
      shares: 4,
      saves: 5,
      clicks: 30,
      watchTimeMinutes: 360,
      messagesReceived: 0,
      messagesSent: 0,
      estimatedRevenueCents: 1_800,
      extraMetricsJson: null,
      sourceAgent: "yt-routine",
      notes: "corrected",
      recordedAt: 2000,
    });
    expect(s1Updated.id).toBe(s1.id);
    expect(s1Updated.views).toBe(650);

    const batchSnapshots = await upsertDailySnapshotsBatch("user_alice", [
      {
        accountId: yt.id,
        snapshotDate: "2026-03-28",
        views: 350,
        reach: 250,
        impressions: 600,
        followersTotal: 1_220,
        followersDelta: 10,
        likes: 20,
        comments: 3,
        shares: 2,
        saves: 0,
        clicks: 10,
        watchTimeMinutes: 140,
        messagesReceived: 0,
        messagesSent: 0,
        estimatedRevenueCents: 700,
        extraMetricsJson: null,
        sourceAgent: "yt-routine",
        notes: null,
        recordedAt: 3000,
      },
    ]);
    expect(batchSnapshots).toHaveLength(1);
    expect(await listDailySnapshots("user_alice", { projectSlug: "lawa" })).toHaveLength(2);

    const item = await upsertContentItem("user_alice", {
      accountId: yt.id,
      externalId: "yt_vid_1",
      title: "Demo Video",
      contentType: "video",
      publishedOn: "2026-03-25",
      url: "https://youtube.com/watch?v=1",
      thumbnailUrl: null,
      views: 500,
      likes: 50,
      comments: 5,
      shares: 5,
      saves: 0,
      watchTimeMinutes: 250,
      avgViewDurationSec: 30,
      impressions: 1_000,
      ctrBps: 450,
      reach: 450,
      clicks: 45,
      followersGained: 12,
      extraMetricsJson: null,
      lastSyncedAt: 1000,
    });

    await upsertContentItemsBatch("user_alice", [
      {
        accountId: yt.id,
        externalId: "yt_vid_1",
        title: "Demo Video Updated",
        contentType: "video",
        publishedOn: "2026-03-25",
        url: "https://youtube.com/watch?v=1",
        thumbnailUrl: null,
        views: 900,
        likes: 80,
        comments: 8,
        shares: 2,
        saves: 0,
        watchTimeMinutes: 400,
        avgViewDurationSec: 32,
        impressions: 1_500,
        ctrBps: 500,
        reach: 800,
        clicks: 75,
        followersGained: 20,
        extraMetricsJson: null,
        lastSyncedAt: 2000,
      },
    ]);

    const items = await listContentItems("user_alice", { projectSlug: "lawa" });
    expect(items).toHaveLength(1);
    expect(items[0]?.id).toBe(item.id);
    expect(items[0]?.views).toBe(900);

    // Cross-user write is rejected
    await expect(
      upsertDailySnapshot("user_bob", {
        ...s1Updated,
        accountId: yt.id,
      }),
    ).rejects.toThrow(AnalyticsError);

    const screen = await loadAnalyticsScreen(
      "user_alice",
      parseAnalyticsQuery({ projectSlug: "lawa", range: "7d", asOf: "2026-03-28" }),
    );
    expect(screen.storageConfigured).toBe(true);
    expect(screen.projects.some((p) => p.slug === "lawa")).toBe(true);
    expect(screen.report.overview.views).toBe(1_000);
    expect(screen.report.overview.followersTotal).toBe(1_220);
    expect(screen.report.topContent[0]?.engagementRatePct).toBe(10);
    expect(screen.contentTotal).toBe(1);
    expect(screen.contentHasMore).toBe(false);

    await deleteDailySnapshot("user_alice", batchSnapshots[0]!.id);
    await expect(deleteDailySnapshot("user_alice", batchSnapshots[0]!.id)).rejects.toThrow(
      AnalyticsError,
    );
    await deleteContentItem("user_alice", item.id);
    await expect(deleteContentItem("user_alice", item.id)).rejects.toThrow(AnalyticsError);
    await deleteAccount("user_alice", yt.id);
    await expect(deleteAccount("user_alice", yt.id)).rejects.toThrow(AnalyticsError);
    expect(await listAccounts("user_alice")).toHaveLength(0);
  });

  it("falls back to empty projects array when apps table query fails", async () => {
    const db = getTestDb()!.db;
    db.exec("DROP TABLE production_edges");
    db.exec("DROP TABLE production_nodes");
    db.exec("DROP TABLE production_graphs");
    db.exec("DROP TABLE cards");
    db.exec("DROP TABLE columns");
    db.exec("DROP TABLE boards");
    db.exec("DROP TABLE apps");

    const screen = await loadAnalyticsScreen(
      "user_alice",
      parseAnalyticsQuery({ asOf: "2026-03-28" }),
    );
    expect(screen.storageConfigured).toBe(true);
    expect(screen.projects).toEqual([]);
  });

  it("returns unconfigured screen gracefully when D1 env is missing", async () => {
    delete process.env.CLOUDFLARE_ACCOUNT_ID;
    const screen = await loadAnalyticsScreen(
      "user_alice",
      parseAnalyticsQuery({ asOf: "2026-03-28" }),
    );
    expect(screen.storageConfigured).toBe(false);
    expect(screen.accounts).toEqual([]);
    expect(screen.projects).toEqual([]);
    expect(screen.report.overview.views).toBe(0);
    expect(screen.contentTotal).toBe(0);
    expect(screen.contentHasMore).toBe(false);
  });

  it("paginates, filters, searches, sorts, and enriches content rows in listContentItemsPage", async () => {
    const yt = await upsertAccount("user_alice", {
      platform: "youtube",
      handle: "@LawaChannel",
      displayName: "Lawa Official",
      projectSlug: "lawa",
      profileUrl: null,
      avatarUrl: null,
      notes: null,
      isActive: true,
    });
    const ig = await upsertAccount("user_alice", {
      platform: "instagram",
      handle: "@potencia.ig",
      displayName: "Potencia 100% IG",
      projectSlug: "potencia",
      profileUrl: null,
      avatarUrl: null,
      notes: null,
      isActive: true,
    });

    await upsertContentItemsBatch("user_alice", [
      {
        accountId: yt.id,
        externalId: "yt_1",
        title: "Deep Dive Video",
        contentType: "video",
        publishedOn: "2026-03-20",
        url: null,
        thumbnailUrl: null,
        views: 1_000,
        likes: 80,
        comments: 15,
        shares: 5,
        saves: 0,
        watchTimeMinutes: 500,
        avgViewDurationSec: 120,
        impressions: 2_000,
        ctrBps: 500,
        reach: 900,
        clicks: 40,
        followersGained: 10,
        extraMetricsJson: null,
        lastSyncedAt: 1000,
      },
      {
        accountId: yt.id,
        externalId: "yt_2",
        title: "Quick Tip Short",
        contentType: "short",
        publishedOn: "2026-03-25",
        url: null,
        thumbnailUrl: null,
        views: 2_500,
        likes: 40,
        comments: 30,
        shares: 20,
        saves: 10,
        watchTimeMinutes: 90,
        avgViewDurationSec: 25,
        impressions: 4_000,
        ctrBps: 600,
        reach: 2_200,
        clicks: 20,
        followersGained: 15,
        extraMetricsJson: null,
        lastSyncedAt: 1000,
      },
      {
        accountId: ig.id,
        externalId: "ig_special_9",
        title: "Zero Views Reach Fallback",
        contentType: "reel",
        publishedOn: "2026-03-22",
        url: null,
        thumbnailUrl: null,
        views: 0,
        likes: 30,
        comments: 10,
        shares: 5,
        saves: 5,
        watchTimeMinutes: 0,
        avgViewDurationSec: 0,
        impressions: 800,
        ctrBps: 0,
        reach: 500,
        clicks: 12,
        followersGained: 4,
        extraMetricsJson: null,
        lastSyncedAt: 1000,
      },
      {
        accountId: yt.id,
        externalId: "yt_future",
        title: "Scheduled Future Upload",
        contentType: "video",
        publishedOn: "2026-04-05",
        url: null,
        thumbnailUrl: null,
        views: 9_999,
        likes: 999,
        comments: 99,
        shares: 99,
        saves: 99,
        watchTimeMinutes: 999,
        avgViewDurationSec: 180,
        impressions: 12_000,
        ctrBps: 700,
        reach: 8_000,
        clicks: 100,
        followersGained: 50,
        extraMetricsJson: null,
        lastSyncedAt: 1000,
      },
    ]);

    // Default page sorted by views DESC, respecting asOf
    const page1 = await listContentItemsPage("user_alice", {
      asOf: "2026-03-28",
      limit: 2,
      offset: 0,
    });
    expect(page1.total).toBe(3);
    expect(page1.hasMore).toBe(true);
    expect(page1.nextOffset).toBe(2);
    expect(page1.rows.map((r) => r.externalId)).toEqual(["yt_2", "yt_1"]);
    expect(page1.rows[0]).toMatchObject({
      platform: "youtube",
      accountHandle: "@lawachannel",
      accountDisplayName: "Lawa Official",
      projectSlug: "lawa",
      engagement: 100,
      engagementRatePct: 4,
    });

    const page2 = await listContentItemsPage("user_alice", {
      asOf: "2026-03-28",
      limit: 2,
      offset: 2,
    });
    expect(page2.total).toBe(3);
    expect(page2.hasMore).toBe(false);
    expect(page2.nextOffset).toBeNull();
    expect(page2.rows.map((r) => r.externalId)).toEqual(["ig_special_9"]);
    // Uses reach as denominator when views === 0 (50 / 500 = 10%)
    expect(page2.rows[0]?.engagement).toBe(50);
    expect(page2.rows[0]?.engagementRatePct).toBe(10);

    // Search across title, displayName (escaping %), handle, externalId
    const byHandle = await listContentItemsPage("user_alice", {
      asOf: "2026-03-28",
      search: "LAWACHANNEL",
    });
    expect(byHandle.total).toBe(2);

    const byPercentLiteral = await listContentItemsPage("user_alice", {
      asOf: "2026-03-28",
      search: "100%",
    });
    expect(byPercentLiteral.rows.map((r) => r.externalId)).toEqual(["ig_special_9"]);

    const byExternalId = await listContentItemsPage("user_alice", {
      asOf: "2026-03-28",
      search: "ig_special_9",
    });
    expect(byExternalId.rows.map((r) => r.externalId)).toEqual(["ig_special_9"]);

    // ContentType filter
    const shorts = await listContentItemsPage("user_alice", {
      asOf: "2026-03-28",
      contentType: "short",
    });
    expect(shorts.total).toBe(1);
    expect(shorts.rows[0]?.externalId).toBe("yt_2");

    // Sort variations
    const byLikesDesc = await listContentItemsPage("user_alice", {
      asOf: "2026-03-28",
      sortBy: "likes",
      sortDir: "desc",
    });
    expect(byLikesDesc.rows.map((r) => r.externalId)).toEqual([
      "yt_1",
      "yt_2",
      "ig_special_9",
    ]);

    const byCommentsAsc = await listContentItemsPage("user_alice", {
      asOf: "2026-03-28",
      sortBy: "comments",
      sortDir: "asc",
    });
    expect(byCommentsAsc.rows.map((r) => r.externalId)).toEqual([
      "ig_special_9",
      "yt_1",
      "yt_2",
    ]);

    const bySharesDesc = await listContentItemsPage("user_alice", {
      asOf: "2026-03-28",
      sortBy: "shares",
      sortDir: "desc",
    });
    expect(bySharesDesc.rows[0]?.externalId).toBe("yt_2");

    const byWatchTimeDesc = await listContentItemsPage("user_alice", {
      asOf: "2026-03-28",
      sortBy: "watchTimeMinutes",
      sortDir: "desc",
    });
    expect(byWatchTimeDesc.rows[0]?.externalId).toBe("yt_1");

    const byPublishedAsc = await listContentItemsPage("user_alice", {
      asOf: "2026-03-28",
      sortBy: "publishedOn",
      sortDir: "asc",
    });
    expect(byPublishedAsc.rows.map((r) => r.externalId)).toEqual([
      "yt_1",
      "ig_special_9",
      "yt_2",
    ]);

    // Clamping limit (<=0 -> 1) and negative offset (<0 -> 0)
    const clamped = await listContentItemsPage("user_alice", {
      asOf: "2026-03-28",
      limit: 0,
      offset: -5,
    });
    expect(clamped.rows).toHaveLength(1);
    expect(clamped.hasMore).toBe(true);
    expect(clamped.nextOffset).toBe(1);
  });

  it("bounds loadAnalyticsScreen initial content load to ANALYTICS_CONTENT_PAGE_SIZE", async () => {
    const yt = await upsertAccount("user_alice", {
      platform: "youtube",
      handle: "@bulkchannel",
      displayName: "Bulk Channel",
      projectSlug: "lawa",
      profileUrl: null,
      avatarUrl: null,
      notes: null,
      isActive: true,
    });
    const ig = await upsertAccount("user_alice", {
      platform: "instagram",
      handle: "@otherchannel",
      displayName: "Other Channel",
      projectSlug: "potencia",
      profileUrl: null,
      avatarUrl: null,
      notes: null,
      isActive: true,
    });

    const bulkCount = ANALYTICS_CONTENT_PAGE_SIZE + 5;
    await upsertContentItemsBatch("user_alice", [
      ...Array.from({ length: bulkCount }, (_, idx) => ({
        accountId: yt.id,
        externalId: `bulk_${idx}`,
        title: `Bulk Video ${idx}`,
        contentType: "video" as const,
        publishedOn: "2026-03-25",
        url: null,
        thumbnailUrl: null,
        views: 100 + idx,
        likes: 10,
        comments: 1,
        shares: 0,
        saves: 0,
        watchTimeMinutes: 20,
        avgViewDurationSec: 30,
        impressions: 500,
        ctrBps: 400,
        reach: 90,
        clicks: 5,
        followersGained: 1,
        extraMetricsJson: null,
        lastSyncedAt: 1000,
      })),
      {
        accountId: ig.id,
        externalId: "ig_excluded_by_project",
        title: "Potencia Reel",
        contentType: "reel",
        publishedOn: "2026-03-25",
        url: null,
        thumbnailUrl: null,
        views: 50_000,
        likes: 500,
        comments: 20,
        shares: 10,
        saves: 5,
        watchTimeMinutes: 100,
        avgViewDurationSec: 20,
        impressions: 70_000,
        ctrBps: 500,
        reach: 45_000,
        clicks: 100,
        followersGained: 20,
        extraMetricsJson: null,
        lastSyncedAt: 1000,
      },
    ]);

    const screen = await loadAnalyticsScreen(
      "user_alice",
      parseAnalyticsQuery({ projectSlug: "lawa", asOf: "2026-03-28" }),
    );
    expect(screen.contentTotal).toBe(bulkCount);
    expect(screen.contentHasMore).toBe(true);
    expect(screen.report.topContent).toHaveLength(ANALYTICS_CONTENT_PAGE_SIZE);
    expect(screen.report.topContent[0]?.externalId).toBe(`bulk_${bulkCount - 1}`);
  });
});
