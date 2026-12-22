import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { splitSql } from "../../../../scripts/d1-migrate-lib.mjs";
import { GET as getStudioFeedRoute } from "@/app/api/content/studio-feed/route";
import { POST as approveRoute } from "@/app/api/content/[id]/approve/route";
import { POST as requestChangesRoute } from "@/app/api/content/[id]/request-changes/route";
import {
  GET as listQueueJobsRoute,
  POST as enqueueJobRoute,
} from "@/app/api/queue/jobs/route";
import {
  createContentItem,
  listReviewMessages,
  upsertContentFormat,
} from "@/lib/content/repo";
import {
  formatScheduledLabel,
  removeStudioFeedItem,
  resolveContentMediaUrl,
  restoreStudioFeedItem,
} from "@/lib/content/studio-feed";
import { enqueueJob, failJob } from "@/lib/queue/repo";

const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite");

type SqliteDbInstance = {
  db: InstanceType<typeof DatabaseSync>;
  query: <T = Record<string, unknown>>(
    sql: string,
    params?: unknown[],
  ) => Promise<{ results: T[]; meta?: Record<string, unknown> }>;
  batchQuery: (
    statements: { sql: string; params?: unknown[] }[],
  ) => Promise<
    { results: Record<string, unknown>[]; meta?: Record<string, unknown> }[]
  >;
  batch: (statements: { sql: string; params?: unknown[] }[]) => Promise<void>;
};

const { getTestDb, setTestDb, getMockSession, setMockSession } = vi.hoisted(
  () => {
    let dbInstance: SqliteDbInstance | null = null;
    let sessionValue: {
      user: { id: string; name: string; email: string };
    } | null = null;
    return {
      getTestDb: () => dbInstance,
      setTestDb: (inst: SqliteDbInstance | null) => {
        dbInstance = inst;
      },
      getMockSession: () => sessionValue,
      setMockSession: (
        val: { user: { id: string; name: string; email: string } } | null,
      ) => {
        sessionValue = val;
      },
    };
  },
);

vi.mock("@/lib/auth/server", () => ({
  getSession: async () => getMockSession(),
}));

vi.mock("@/lib/db/d1-http", () => ({
  d1Query: async <T = Record<string, unknown>>(
    sql: string,
    params: unknown[] = [],
  ) => {
    const inst = getTestDb();
    if (!inst) throw new Error("Test DB not initialized");
    return inst.query<T>(sql, params);
  },
  d1BatchQuery: async (statements: { sql: string; params?: unknown[] }[]) => {
    const inst = getTestDb();
    if (!inst) throw new Error("Test DB not initialized");
    return inst.batchQuery(statements);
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

  const migrations = [
    ...readMigration("migrations/0001_init.sql"),
    ...readMigration("migrations/0002_add_todo_column.sql"),
    ...readMigration("migrations/0002_youtube.sql"),
    ...readMigration("migrations/0007_video_editor.sql"),
    ...readMigration("migrations/0012_ai_content_studio.sql"),
    ...readMigration("migrations/0013_content_attachments.sql"),
    ...readMigration("migrations/0015_content_formats_and_skills.sql"),
    ...readMigration("migrations/0016_queue_jobs.sql"),
  ];
  for (const stmt of migrations) {
    db.exec(stmt);
  }

  db.prepare(
    `INSERT INTO user (id, name, email, email_verified, image, created_at, updated_at)
     VALUES (?, ?, ?, 1, NULL, ?, ?)`,
  ).run("user_angelo", "Angelo", "angelo@potencia.test", 1000, 1000);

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

  const batchQuery = async (
    statements: { sql: string; params?: unknown[] }[],
  ) => {
    db.exec("BEGIN");
    try {
      const results = statements.map((s) => {
        const st = db.prepare(s.sql);
        const params = s.params ?? [];
        if (st.columns().length > 0) {
          return { results: st.all(...params) as Record<string, unknown>[] };
        }
        const r = st.run(...params);
        return { results: [], meta: { changes: Number(r.changes) } };
      });
      db.exec("COMMIT");
      return results;
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
  };

  const batch = async (
    statements: { sql: string; params?: unknown[] }[],
  ): Promise<void> => {
    await batchQuery(statements);
  };

  return { db, query, batchQuery, batch };
}

function nextReq(
  url: string,
  init?: ConstructorParameters<typeof NextRequest>[1],
) {
  return new NextRequest(url, init);
}

describe("Content Studio feed & queue REST API routes", () => {
  let testDb: SqliteDbInstance;

  beforeEach(() => {
    process.env.CLOUDFLARE_ACCOUNT_ID = "dummy-account-id";
    process.env.D1_DATABASE_ID = "dummy-database-id";
    process.env.CLOUDFLARE_API_TOKEN = "dummy-api-token";

    testDb = createSqliteTestDb();
    setTestDb(testDb);
    setMockSession({
      user: {
        id: "user_angelo",
        name: "Angelo",
        email: "angelo@potencia.test",
      },
    });
  });

  afterEach(() => {
    setTestDb(null);
    testDb.db.close();
  });

  it("enforces session authentication (401) across all 4 routes", async () => {
    setMockSession(null);

    const responses = await Promise.all([
      getStudioFeedRoute(nextReq("http://localhost:3000/api/content/studio-feed")),
      approveRoute(
        nextReq("http://localhost:3000/api/content/ci_1/approve", {
          method: "POST",
        }),
        { params: Promise.resolve({ id: "ci_1" }) },
      ),
      requestChangesRoute(
        nextReq("http://localhost:3000/api/content/ci_1/request-changes", {
          method: "POST",
          body: JSON.stringify({ changes: "Fix audio" }),
        }),
        { params: Promise.resolve({ id: "ci_1" }) },
      ),
      listQueueJobsRoute(nextReq("http://localhost:3000/api/queue/jobs")),
      enqueueJobRoute(
        nextReq("http://localhost:3000/api/queue/jobs", {
          method: "POST",
          body: JSON.stringify({
            kind: "render",
            title: "Render clip",
            payload: { kind: "render" },
          }),
        }),
      ),
    ]);

    for (const res of responses) {
      expect(res.status).toBe(401);
    }
  });

  it("filters studio feed videos, maps format orientations, and joins queue jobs", async () => {
    await upsertContentFormat({
      slug: "diorama-short",
      name: "Diorama Short",
      orientations: ["9:16"],
      defaultOrientation: "9:16",
      engine: "HyperFrames + Three.js",
    });
    await upsertContentFormat({
      slug: "history-doc",
      name: "History Doc",
      orientations: ["16:9"],
      defaultOrientation: "16:9",
      engine: "FFmpeg",
    });

    const verticalReview = await createContentItem({
      projectSlug: "lawa",
      title: "Vertical review video",
      mediaType: "video",
      status: "in_review",
      formatSlug: "diorama-short",
      r2Key: "potencia-dashboard/content/lawa/clip.mp4",
    });
    const horizontalChanges = await createContentItem({
      projectSlug: "alpha",
      title: "Horizontal changes video",
      mediaType: "video",
      status: "changes_requested",
      formatSlug: "history-doc",
      mediaUrl: "https://cdn.example.com/alpha.mp4",
    });
    const readyVideo = await createContentItem({
      projectSlug: "lawa",
      title: "Ready video",
      mediaType: "video",
      status: "ready",
      formatSlug: "diorama-short",
    });
    const scheduledVideo = await createContentItem({
      projectSlug: "alpha",
      title: "Scheduled video",
      mediaType: "video",
      status: "scheduled",
      scheduledFor: Date.UTC(2026, 4, 9, 12, 0, 0),
    });
    await createContentItem({
      projectSlug: "lawa",
      title: "Archived video",
      mediaType: "video",
      status: "archived",
    });
    await createContentItem({
      projectSlug: "lawa",
      title: "Static image",
      mediaType: "image",
      status: "in_review",
    });

    const olderJob = await enqueueJob(
      {
        queueName: "studio",
        kind: "render",
        title: "Initial render",
        projectSlug: "lawa",
        payload: { kind: "render", contentItemId: verticalReview.id },
      },
      1_000,
    );
    await failJob({ id: olderJob.id, error: "FFmpeg crashed" }, 2_000);
    const newerJob = await enqueueJob(
      {
        queueName: "studio",
        kind: "prompt_edit",
        title: "Retrying hook edit",
        projectSlug: "lawa",
        payload: { kind: "prompt_edit", contentItemId: verticalReview.id },
      },
      3_000,
    );
    await enqueueJob(
      {
        queueName: "studio",
        kind: "rebuild",
        title: "Project fallback rebuild",
        projectSlug: "alpha",
        payload: { kind: "rebuild" },
      },
      4_000,
    );

    const reviewRes = await getStudioFeedRoute(
      nextReq("http://localhost:3000/api/content/studio-feed"),
    );
    expect(reviewRes.status).toBe(200);
    const reviewBody = await reviewRes.json();

    expect(reviewBody.storageConfigured).toBe(true);
    expect(reviewBody.items.map((item: { id: string }) => item.id).sort()).toEqual(
      [verticalReview.id, horizontalChanges.id].sort(),
    );

    const verticalEntry = reviewBody.items.find(
      (item: { id: string }) => item.id === verticalReview.id,
    );
    expect(verticalEntry.orientation).toBe("vertical");
    expect(verticalEntry.mediaUrl).toBe(
      "/api/content/media?key=potencia-dashboard%2Fcontent%2Flawa%2Fclip.mp4",
    );
    expect(verticalEntry.pendingJobCount).toBe(1);
    expect(verticalEntry.latestJob?.id).toBe(newerJob.id);

    const horizontalEntry = reviewBody.items.find(
      (item: { id: string }) => item.id === horizontalChanges.id,
    );
    expect(horizontalEntry.orientation).toBe("horizontal");
    expect(horizontalEntry.mediaUrl).toBe("https://cdn.example.com/alpha.mp4");
    expect(horizontalEntry.pendingJobCount).toBe(1);
    expect(horizontalEntry.latestJob?.title).toBe("Project fallback rebuild");

    expect(reviewBody.queueStats.counts.total).toBe(3);
    expect(reviewBody.queueStats.counts.queued).toBe(2);
    expect(reviewBody.queueStats.counts.failed).toBe(1);

    const allRes = await getStudioFeedRoute(
      nextReq("http://localhost:3000/api/content/studio-feed?filter=all"),
    );
    expect(allRes.status).toBe(200);
    const allBody = await allRes.json();
    expect(allBody.items.map((item: { id: string }) => item.id).sort()).toEqual(
      [
        verticalReview.id,
        horizontalChanges.id,
        readyVideo.id,
        scheduledVideo.id,
      ].sort(),
    );

    expect(formatScheduledLabel(scheduledVideo.scheduledFor, "scheduled")).toBe(
      "Scheduled for 5/9",
    );
    expect(
      formatScheduledLabel(scheduledVideo.scheduledFor, "scheduled_native"),
    ).toBe("Scheduled (Native) · 5/9");
    expect(formatScheduledLabel(null, "scheduled_native")).toBe(
      "Scheduled (Native)",
    );
    expect(formatScheduledLabel(null, "in_review")).toBe("In Review");
    expect(
      resolveContentMediaUrl({ mediaUrl: " https://a.com/v.mp4 ", r2Key: "k" }),
    ).toBe("https://a.com/v.mp4");
  });

  it("approves a video, enqueues agent_task, and removes it from review feed", async () => {
    const item = await createContentItem({
      projectSlug: "lawa",
      title: "Launch Reel",
      mediaType: "video",
      status: "in_review",
      targetPlatforms: ["tiktok", "instagram"],
      scheduledFor: Date.UTC(2026, 5, 1, 15, 0, 0),
    });

    const res = await approveRoute(
      nextReq(`http://localhost:3000/api/content/${item.id}/approve`, {
        method: "POST",
      }),
      { params: Promise.resolve({ id: item.id }) },
    );
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body.item.status).toBe("ready");
    expect(body.message.kind).toBe("approval");
    expect(body.job.queueName).toBe("studio");
    expect(body.job.kind).toBe("agent_task");
    expect(body.job.priority).toBe("medium");
    expect(body.job.payload.contentItemId).toBe(item.id);
    expect(body.job.payload.reviewMessageId).toBe(body.message.id);
    expect(body.job.payload.action).toBe("approve");

    const messages = await listReviewMessages(item.id);
    expect(messages).toHaveLength(1);
    expect(messages[0].kind).toBe("approval");

    const feedRes = await getStudioFeedRoute(
      nextReq("http://localhost:3000/api/content/studio-feed?filter=review"),
    );
    const feedBody = await feedRes.json();
    expect(feedBody.items).toHaveLength(0);
  });

  it("validates request-changes and enqueues scoped prompt_edit jobs", async () => {
    const item = await createContentItem({
      projectSlug: "alpha",
      title: "Explainer Cut",
      mediaType: "video",
      status: "scheduled",
    });

    const emptyRes = await requestChangesRoute(
      nextReq(`http://localhost:3000/api/content/${item.id}/request-changes`, {
        method: "POST",
        body: JSON.stringify({ changes: "   " }),
      }),
      { params: Promise.resolve({ id: item.id }) },
    );
    expect(emptyRes.status).toBe(400);

    const badRangeRes = await requestChangesRoute(
      nextReq(`http://localhost:3000/api/content/${item.id}/request-changes`, {
        method: "POST",
        body: JSON.stringify({
          changes: "Tighten pacing",
          clipStartSec: 12,
          clipEndSec: 5,
        }),
      }),
      { params: Promise.resolve({ id: item.id }) },
    );
    expect(badRangeRes.status).toBe(400);

    const beatRes = await requestChangesRoute(
      nextReq(`http://localhost:3000/api/content/${item.id}/request-changes`, {
        method: "POST",
        body: JSON.stringify({
          changes: "Speed up transition",
          clipStartSec: 4,
          clipEndSec: 9.5,
        }),
      }),
      { params: Promise.resolve({ id: item.id }) },
    );
    expect(beatRes.status).toBe(201);
    const beatBody = await beatRes.json();

    expect(beatBody.item.status).toBe("changes_requested");
    expect(beatBody.message.kind).toBe("change_request");
    expect(beatBody.message.clipStartSec).toBe(4);
    expect(beatBody.message.clipEndSec).toBe(9.5);
    expect(beatBody.job.kind).toBe("prompt_edit");
    expect(beatBody.job.priority).toBe("high");
    expect(beatBody.job.payload.scope).toBe("beat");
    expect(beatBody.job.payload.editRequestId).toBe(beatBody.message.id);
    expect(beatBody.job.payload.syncToMcp).toBe(true);
    expect(beatBody.job.payload.contentItemId).toBe(item.id);
    expect(beatBody.job.payload.clips).toEqual([
      {
        startSec: 4,
        endSec: 9.5,
        durationSec: 5.5,
        label: "0:04 - 0:09.5",
      },
    ]);

    const multiClipRes = await requestChangesRoute(
      nextReq(`http://localhost:3000/api/content/${item.id}/request-changes`, {
        method: "POST",
        body: JSON.stringify({
          changes: "Tighten cuts on both moments",
          clips: [
            { startSec: 15.2, endSec: 22.5 },
            { startSec: 3.5, endSec: 8 },
          ],
        }),
      }),
      { params: Promise.resolve({ id: item.id }) },
    );
    expect(multiClipRes.status).toBe(201);
    const multiClipBody = await multiClipRes.json();

    expect(multiClipBody.message.clipStartSec).toBe(3.5);
    expect(multiClipBody.message.clipEndSec).toBe(22.5);
    expect(multiClipBody.message.clipLabel).toBe("0:03.5 - 0:08, 0:15.2 - 0:22.5");
    expect(multiClipBody.job.title).toContain("2 clips");
    expect(multiClipBody.job.payload.scope).toBe("beat");
    expect(multiClipBody.job.payload.clipStartSec).toBe(3.5);
    expect(multiClipBody.job.payload.clipEndSec).toBe(22.5);
    expect(multiClipBody.job.payload.clips).toEqual([
      {
        startSec: 3.5,
        endSec: 8,
        durationSec: 4.5,
        label: "0:03.5 - 0:08",
      },
      {
        startSec: 15.2,
        endSec: 22.5,
        durationSec: 7.3,
        label: "0:15.2 - 0:22.5",
      },
    ]);
    expect(multiClipBody.job.payload.agentPrompt).toContain("3.5s-8s");
    expect(multiClipBody.job.payload.agentPrompt).toContain("15.2s-22.5s");

    const badClipsRes = await requestChangesRoute(
      nextReq(`http://localhost:3000/api/content/${item.id}/request-changes`, {
        method: "POST",
        body: JSON.stringify({
          changes: "Bad clip range",
          clips: [{ startSec: 10, endSec: 4 }],
        }),
      }),
      { params: Promise.resolve({ id: item.id }) },
    );
    expect(badClipsRes.status).toBe(400);

    const projectRes = await requestChangesRoute(
      nextReq(`http://localhost:3000/api/content/${item.id}/request-changes`, {
        method: "POST",
        body: JSON.stringify({
          changes: "Shift grade warmer across video",
          clipStartSec: null,
          clipEndSec: null,
        }),
      }),
      { params: Promise.resolve({ id: item.id }) },
    );
    expect(projectRes.status).toBe(201);
    const projectBody = await projectRes.json();

    expect(projectBody.job.payload.scope).toBe("project");
    expect(projectBody.job.payload.clips).toEqual([]);
    expect(projectBody.job.payload.editRequestId).toBe(projectBody.message.id);
    expect(projectBody.job.payload.syncToMcp).toBe(true);
  });

  it("enqueues, lists, filters, includes stats, and rejects invalid input on /api/queue/jobs", async () => {
    const createOne = await enqueueJobRoute(
      nextReq("http://localhost:3000/api/queue/jobs", {
        method: "POST",
        body: JSON.stringify({
          queueName: "studio",
          kind: "render",
          title: "Render Alpha",
          priority: "high",
          projectSlug: "alpha",
          payload: { kind: "render", quality: "final" },
        }),
      }),
    );
    expect(createOne.status).toBe(201);
    const createdOneBody = await createOne.json();

    const createTwo = await enqueueJobRoute(
      nextReq("http://localhost:3000/api/queue/jobs", {
        method: "POST",
        body: JSON.stringify({
          queueName: "studio",
          kind: "rebuild",
          title: "Rebuild Beta",
          projectSlug: "beta",
          payload: { kind: "rebuild" },
        }),
      }),
    );
    expect(createTwo.status).toBe(201);
    const createdTwoBody = await createTwo.json();

    await failJob({ id: createdTwoBody.job.id, error: "Boom" });

    const listFilteredRes = await listQueueJobsRoute(
      nextReq(
        "http://localhost:3000/api/queue/jobs?status=queued&projectSlug=alpha&includeStats=true",
      ),
    );
    expect(listFilteredRes.status).toBe(200);
    const listFilteredBody = await listFilteredRes.json();

    expect(listFilteredBody.jobs).toHaveLength(1);
    expect(listFilteredBody.jobs[0].id).toBe(createdOneBody.job.id);
    expect(listFilteredBody.totalMatched).toBe(1);
    expect(listFilteredBody.stats.counts.queued).toBe(1);
    expect(listFilteredBody.stats.counts.failed).toBe(1);
    expect(listFilteredBody.stats.counts.total).toBe(2);

    const badPostRes = await enqueueJobRoute(
      nextReq("http://localhost:3000/api/queue/jobs", {
        method: "POST",
        body: JSON.stringify({
          kind: "render",
          title: "",
          payload: "not-an-object",
        }),
      }),
    );
    expect(badPostRes.status).toBe(400);

    const badLimitRes = await listQueueJobsRoute(
      nextReq("http://localhost:3000/api/queue/jobs?limit=abc"),
    );
    expect(badLimitRes.status).toBe(400);

    const badStatusRes = await listQueueJobsRoute(
      nextReq("http://localhost:3000/api/queue/jobs?status=unknown"),
    );
    expect(badStatusRes.status).toBe(400);
  });

  it("removes liked items from feed state and restores cleanly on rollback", () => {
    const feed = [{ id: "v1" }, { id: "v2" }, { id: "v3" }];

    const afterFirst = removeStudioFeedItem(feed, "v1", 0);
    expect(afterFirst.items.map((x) => x.id)).toEqual(["v2", "v3"]);
    expect(afterFirst.activeIndex).toBe(0);
    expect(afterFirst.removedIndex).toBe(0);

    const afterLast = removeStudioFeedItem(feed, "v3", 2);
    expect(afterLast.items.map((x) => x.id)).toEqual(["v1", "v2"]);
    expect(afterLast.activeIndex).toBe(1);
    expect(afterLast.removedIndex).toBe(2);

    const afterOnly = removeStudioFeedItem([{ id: "v1" }], "v1", 0);
    expect(afterOnly.items).toEqual([]);
    expect(afterOnly.activeIndex).toBe(0);

    const restored = restoreStudioFeedItem(afterFirst.items, { id: "v1" }, 0);
    expect(restored.map((x) => x.id)).toEqual(["v1", "v2", "v3"]);

    const deduped = restoreStudioFeedItem(restored, { id: "v1" }, 0);
    expect(deduped.map((x) => x.id)).toEqual(["v1", "v2", "v3"]);
  });
});
