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
  listDailySnapshots,
  loadAnalyticsScreen,
  upsertAccount,
  upsertContentItem,
  upsertContentItemsBatch,
  upsertDailySnapshot,
  upsertDailySnapshotsBatch,
} from "../repo";
import { parseAnalyticsQuery } from "../parse";
import { AnalyticsError } from "../types";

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
  });
});
