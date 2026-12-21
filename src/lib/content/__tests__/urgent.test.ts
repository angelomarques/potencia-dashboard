import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { splitSql } from "../../../../scripts/d1-migrate-lib.mjs";
import {
  GET as getUrgent,
  POST as postUrgent,
} from "@/app/api/content/urgent/route";
import type { ProjectPostingFrequency } from "../calendar";
import type { ContentItem } from "../types";
import {
  computeUrgentCreations,
  getWeeklyPublishDayOffsets,
  toDateMiddayUtcMs,
} from "../urgent";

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
    ...readMigration("migrations/0018_content_posting_frequencies.sql"),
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
  ): Promise<
    { results: Record<string, unknown>[]; meta?: Record<string, unknown> }[]
  > => {
    const results: {
      results: Record<string, unknown>[];
      meta?: Record<string, unknown>;
    }[] = [];
    for (const s of statements) {
      results.push(await query<Record<string, unknown>>(s.sql, s.params ?? []));
    }
    return results;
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

  return { db, query, batchQuery, batch };
}

function makeItem(overrides: Partial<ContentItem> = {}): ContentItem {
  return {
    id: `ci_${Math.random().toString(36).slice(2, 10)}`,
    projectSlug: "empire-oddities",
    title: "Test Video",
    description: null,
    mediaType: "video",
    status: "scheduled",
    generatorTool: "hyperframes",
    mediaUrl: null,
    r2Key: null,
    thumbnailUrl: null,
    durationSeconds: 30,
    targetPlatforms: ["youtube"],
    caption: null,
    tags: [],
    scheduledFor: null,
    publishedAt: null,
    publishedUrl: null,
    externalPostIds: {},
    sourcePrompt: null,
    formatSlug: null,
    createdBy: null,
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
    ...overrides,
  };
}

function nextReq(
  url: string,
  init?: ConstructorParameters<typeof NextRequest>[1],
) {
  return new NextRequest(url, init);
}

describe("Urgent Creations - Domain", () => {
  const defaultFrequencies: ProjectPostingFrequency[] = [
    { projectSlug: "empire-oddities", targetCount: 2, period: "day" },
    { projectSlug: "fashion-kingdom", targetCount: 2, period: "day" },
    { projectSlug: "beyond-maps", targetCount: 2, period: "week" },
  ];

  const projectNames: Record<string, string> = {
    "empire-oddities": "Empire Oddities",
    "fashion-kingdom": "Fashion Kingdom",
    "beyond-maps": "Beyond Maps",
  };

  it("surfaces Beyond Maps 2/week as #1 urgent when tomorrow is its next publish day and daily projects are covered for today and tomorrow", () => {
    // 2026-12-21 is Monday; Beyond Maps publish days are Tue (2026-12-22) and Fri (2026-12-25)
    const today = "2026-12-21";
    const mon = toDateMiddayUtcMs("2026-12-21");
    const tue = toDateMiddayUtcMs("2026-12-22");

    const items: ContentItem[] = [
      // Empire Oddities covered for Mon & Tue (2/day)
      makeItem({ id: "eo_1", projectSlug: "empire-oddities", status: "posted", publishedAt: mon }),
      makeItem({ id: "eo_2", projectSlug: "empire-oddities", status: "scheduled", scheduledFor: mon }),
      makeItem({ id: "eo_3", projectSlug: "empire-oddities", status: "scheduled", scheduledFor: tue }),
      makeItem({ id: "eo_4", projectSlug: "empire-oddities", status: "scheduled", scheduledFor: tue }),
      // Fashion Kingdom covered for Mon & Tue (2/day)
      makeItem({ id: "fk_1", projectSlug: "fashion-kingdom", status: "scheduled", scheduledFor: mon }),
      makeItem({ id: "fk_2", projectSlug: "fashion-kingdom", status: "scheduled", scheduledFor: mon }),
      makeItem({ id: "fk_3", projectSlug: "fashion-kingdom", status: "scheduled", scheduledFor: tue }),
      makeItem({ id: "fk_4", projectSlug: "fashion-kingdom", status: "scheduled", scheduledFor: tue }),
    ];

    const candidates = computeUrgentCreations({
      items,
      projectFrequencies: defaultFrequencies,
      projectNames,
      todayIso: today,
      horizonDays: 7,
    });

    expect(candidates[0]).toMatchObject({
      projectSlug: "beyond-maps",
      projectName: "Beyond Maps",
      period: "week",
      targetCount: 2,
      nextDueDate: "2026-12-22",
      daysUntilDue: 1,
      missingOnDueDate: 1,
      missingSlotsInHorizon: 2,
      scheduledForPeriod: 0,
      inFlightCount: 0,
      urgencyLevel: "critical",
      reason: "Weekly slot due tomorrow (0/2 this week)",
    });

    // Daily projects next need Wed (2026-12-23, daysUntilDue = 2, urgency = high)
    expect(candidates[1]).toMatchObject({
      projectSlug: "empire-oddities",
      nextDueDate: "2026-12-23",
      daysUntilDue: 2,
      missingOnDueDate: 2,
      urgencyLevel: "high",
      reason: "Needs 2 on 2026-12-23 (0/2 scheduled)",
    });
    expect(candidates[2]).toMatchObject({
      projectSlug: "fashion-kingdom",
      nextDueDate: "2026-12-23",
      daysUntilDue: 2,
      missingOnDueDate: 2,
      urgencyLevel: "high",
    });
  });

  it("surfaces daily project with 0/2 today as daysUntilDue 0 and critical", () => {
    const candidates = computeUrgentCreations({
      items: [],
      projectFrequencies: [
        { projectSlug: "empire-oddities", targetCount: 2, period: "day" },
      ],
      projectNames,
      todayIso: "2026-12-21",
      horizonDays: 5,
    });

    expect(candidates).toEqual([
      {
        projectSlug: "empire-oddities",
        projectName: "Empire Oddities",
        period: "day",
        targetCount: 2,
        nextDueDate: "2026-12-21",
        daysUntilDue: 0,
        missingSlotsInHorizon: 10,
        missingOnDueDate: 2,
        scheduledForPeriod: 0,
        inFlightCount: 0,
        urgencyLevel: "critical",
        reason: "Needs 2 today (0/2 scheduled)",
      },
    ]);
  });

  it("uses unscheduled ready/in-flight items to satisfy earliest missing slots and shift nextDueDate forward", () => {
    const candidates = computeUrgentCreations({
      items: [
        makeItem({
          id: "eo_ready_1",
          projectSlug: "empire-oddities",
          status: "ready",
          scheduledFor: null,
        }),
        makeItem({
          id: "eo_ready_2",
          projectSlug: "empire-oddities",
          status: "generating",
          scheduledFor: null,
        }),
        makeItem({
          id: "eo_ready_3",
          projectSlug: "empire-oddities",
          status: "idea",
          scheduledFor: null,
        }),
      ],
      projectFrequencies: [
        { projectSlug: "empire-oddities", targetCount: 2, period: "day" },
      ],
      projectNames,
      todayIso: "2026-12-21",
      horizonDays: 5,
    });

    // 3 unscheduled buffer items cover both slots of 2026-12-21 and 1 slot of 2026-12-22
    expect(candidates[0]).toMatchObject({
      projectSlug: "empire-oddities",
      nextDueDate: "2026-12-22",
      daysUntilDue: 1,
      missingOnDueDate: 1,
      missingSlotsInHorizon: 7, // 10 - 3
      scheduledForPeriod: 0,
      inFlightCount: 3,
      urgencyLevel: "critical",
      reason: "Needs 1 tomorrow (0/2 scheduled)",
    });
  });

  it("counts scheduled in-flight items and active create_video_idea jobs directly while ignoring duplicates and inactive jobs", () => {
    const today = "2026-12-21";
    const candidates = computeUrgentCreations({
      items: [
        makeItem({
          id: "eo_idea_scheduled",
          projectSlug: "empire-oddities",
          status: "idea",
          scheduledFor: toDateMiddayUtcMs(today),
        }),
        makeItem({
          id: "eo_archived",
          projectSlug: "empire-oddities",
          status: "archived",
          scheduledFor: toDateMiddayUtcMs(today),
        }),
      ],
      projectFrequencies: [
        { projectSlug: "empire-oddities", targetCount: 2, period: "day" },
      ],
      projectNames,
      queuedJobs: [
        // Linked to existing item -> must NOT double-count
        {
          projectSlug: "empire-oddities",
          kind: "create_video_idea",
          status: "queued",
          payload: { contentItemId: "eo_idea_scheduled", dueDate: today },
        },
        // Standalone active job with dueDate -> covers 2nd slot of today
        {
          projectSlug: "empire-oddities",
          kind: "create_video_idea",
          status: "running",
          payload: { dueDate: today },
        },
        // Inactive or different kind -> ignored
        {
          projectSlug: "empire-oddities",
          kind: "create_video_idea",
          status: "done",
          payload: { dueDate: "2026-12-22" },
        },
        {
          projectSlug: "empire-oddities",
          kind: "render_video",
          status: "queued",
          payload: { dueDate: "2026-12-22" },
        },
        // Unscheduled active job -> forms buffer of 1, covering 1st slot of 2026-12-22
        {
          projectSlug: "empire-oddities",
          kind: "create_video_idea",
          status: "queued",
          payload: {},
        },
      ],
      todayIso: today,
      horizonDays: 3,
    });

    expect(candidates[0]).toMatchObject({
      projectSlug: "empire-oddities",
      nextDueDate: "2026-12-22",
      daysUntilDue: 1,
      missingOnDueDate: 1,
      missingSlotsInHorizon: 3, // total 6 - 2 today - 1 buffer
      scheduledForPeriod: 0,
      inFlightCount: 1,
      urgencyLevel: "critical",
    });
  });

  it("clamps overdue weekly publish slots to today and handles exact/off-schedule weekly coverage", () => {
    // 2026-12-23 is Wednesday; Beyond Maps (2/week) slots are Tue (2026-12-22) and Fri (2026-12-25)
    const overdue = computeUrgentCreations({
      items: [],
      projectFrequencies: [
        { projectSlug: "beyond-maps", targetCount: 2, period: "week" },
      ],
      projectNames,
      todayIso: "2026-12-23",
      horizonDays: 5, // ends Sunday 2026-12-27
    });

    expect(overdue[0]).toMatchObject({
      nextDueDate: "2026-12-23",
      daysUntilDue: 0,
      missingOnDueDate: 1,
      missingSlotsInHorizon: 2,
      scheduledForPeriod: 0,
      urgencyLevel: "critical",
      reason: "Weekly slot due today (0/2 this week)",
    });

    // When 1 video was posted on Tue (2026-12-22), next due shifts to Fri (2026-12-25)
    const halfCovered = computeUrgentCreations({
      items: [
        makeItem({
          id: "bm_tue",
          projectSlug: "beyond-maps",
          status: "posted",
          publishedAt: toDateMiddayUtcMs("2026-12-22"),
        }),
      ],
      projectFrequencies: [
        { projectSlug: "beyond-maps", targetCount: 2, period: "week" },
      ],
      projectNames,
      todayIso: "2026-12-23",
      horizonDays: 5,
    });

    expect(halfCovered[0]).toMatchObject({
      nextDueDate: "2026-12-25",
      daysUntilDue: 2,
      missingOnDueDate: 1,
      missingSlotsInHorizon: 1,
      scheduledForPeriod: 1,
      urgencyLevel: "high",
      reason: "Weekly slot on 2026-12-25 (1/2 this week)",
    });
  });

  it("handles off-schedule weekly coverage and weekly offset schedules cleanly", () => {
    expect(getWeeklyPublishDayOffsets(1)).toEqual([3]);
    expect(getWeeklyPublishDayOffsets(2)).toEqual([1, 4]);
    expect(getWeeklyPublishDayOffsets(3)).toEqual([0, 2, 4]);
    expect(getWeeklyPublishDayOffsets(4)).toEqual([0, 2, 4, 6]);
    expect(getWeeklyPublishDayOffsets(7)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(getWeeklyPublishDayOffsets(10)).toHaveLength(10);

    // Off-schedule Mon post consumes the earliest weekly slot (Tue), leaving Fri
    const result = computeUrgentCreations({
      items: [
        makeItem({
          id: "bm_mon",
          projectSlug: "beyond-maps",
          status: "posted",
          publishedAt: toDateMiddayUtcMs("2026-12-21"),
        }),
      ],
      projectFrequencies: [
        { projectSlug: "beyond-maps", targetCount: 2, period: "week" },
        { projectSlug: "disabled-proj", targetCount: 0, period: "day" },
      ],
      projectNames,
      todayIso: "2026-12-21",
      horizonDays: 14,
    });

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      projectSlug: "beyond-maps",
      nextDueDate: "2026-12-25",
      daysUntilDue: 4,
      missingSlotsInHorizon: 3, // 1 left this week + 2 next week
      scheduledForPeriod: 1,
      urgencyLevel: "normal",
      reason: "Weekly slot on 2026-12-25 (1/2 this week)",
    });
  });
});

describe("Urgent Creations - API Route", () => {
  const originalEnv = {
    CLOUDFLARE_ACCOUNT_ID: process.env.CLOUDFLARE_ACCOUNT_ID,
    D1_DATABASE_ID: process.env.D1_DATABASE_ID,
    CLOUDFLARE_API_TOKEN: process.env.CLOUDFLARE_API_TOKEN,
  };
  let testDb: SqliteDbInstance;

  beforeEach(() => {
    testDb = createSqliteTestDb();
    setTestDb(testDb);
    setMockSession({
      user: {
        id: "user_angelo",
        name: "Angelo",
        email: "angelo@potencia.test",
      },
    });
    process.env.CLOUDFLARE_ACCOUNT_ID = "acc_test";
    process.env.D1_DATABASE_ID = "db_test";
    process.env.CLOUDFLARE_API_TOKEN = "tok_test";
  });

  afterEach(() => {
    testDb.db.close();
    setTestDb(null);
    setMockSession(null);
    for (const [key, val] of Object.entries(originalEnv)) {
      if (val === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = val;
      }
    }
  });

  it("enforces authentication (401) on GET and POST", async () => {
    setMockSession(null);

    const getRes = await getUrgent(
      nextReq("http://localhost:3000/api/content/urgent"),
    );
    expect(getRes.status).toBe(401);

    const postRes = await postUrgent(
      nextReq("http://localhost:3000/api/content/urgent", {
        method: "POST",
        body: JSON.stringify({
          projectSlug: "beyond-maps",
          dueDate: "2026-12-22",
        }),
      }),
    );
    expect(postRes.status).toBe(401);
  });

  it("validates GET query params and POST request body (400)", async () => {
    for (const qs of [
      "horizonDays=0",
      "horizonDays=61",
      "horizonDays=abc",
      "horizonDays=1.5",
      "today=2026-02-30",
      "today=invalid",
    ]) {
      const res = await getUrgent(
        nextReq(`http://localhost:3000/api/content/urgent?${qs}`),
      );
      expect(res.status, qs).toBe(400);
    }

    const badBodies: unknown[] = [
      {},
      { projectSlug: "   ", dueDate: "2026-12-22" },
      { projectSlug: "a".repeat(65), dueDate: "2026-12-22" },
      { projectSlug: "beyond-maps", dueDate: "2026-02-30" },
      { projectSlug: "beyond-maps", dueDate: "not-a-date" },
      { projectSlug: "beyond-maps", dueDate: "2026-12-22", title: 123 },
      {
        projectSlug: "beyond-maps",
        dueDate: "2026-12-22",
        title: "x".repeat(241),
      },
      { projectSlug: "beyond-maps", dueDate: "2026-12-22", notes: 42 },
      {
        projectSlug: "beyond-maps",
        dueDate: "2026-12-22",
        notes: "n".repeat(2001),
      },
    ];

    for (const body of badBodies) {
      const res = await postUrgent(
        nextReq("http://localhost:3000/api/content/urgent", {
          method: "POST",
          body: JSON.stringify(body),
        }),
      );
      expect(res.status, JSON.stringify(body)).toBe(400);
    }

    const badJsonRes = await postUrgent(
      nextReq("http://localhost:3000/api/content/urgent", {
        method: "POST",
        body: "{not-json",
      }),
    );
    expect(badJsonRes.status).toBe(400);
  });

  it("handles unconfigured storage (200 on GET, 503 on POST)", async () => {
    delete process.env.CLOUDFLARE_ACCOUNT_ID;

    const getRes = await getUrgent(
      nextReq("http://localhost:3000/api/content/urgent?today=2026-12-21"),
    );
    expect(getRes.status).toBe(200);
    const getJson = await getRes.json();
    expect(getJson.storageConfigured).toBe(false);
    expect(getJson.todayIso).toBe("2026-12-21");
    expect(getJson.candidates.length).toBeGreaterThan(0);

    const postRes = await postUrgent(
      nextReq("http://localhost:3000/api/content/urgent", {
        method: "POST",
        body: JSON.stringify({
          projectSlug: "empire-oddities",
          dueDate: "2026-12-21",
        }),
      }),
    );
    expect(postRes.status).toBe(503);
  });

  it("creates a content item and enqueues a studio create_video_idea job, and subsequent GET reflects the covered slot without double-counting", async () => {
    const today = "2026-12-21";

    // Seed posting frequency rules
    testDb.db
      .prepare(
        `INSERT OR REPLACE INTO content_project_frequencies (project_slug, target_count, period, updated_at)
         VALUES (?, ?, ?, ?)`,
      )
      .run("empire-oddities", 2, "day", 1000);
    testDb.db
      .prepare(
        `INSERT OR REPLACE INTO content_project_frequencies (project_slug, target_count, period, updated_at)
         VALUES (?, ?, ?, ?)`,
      )
      .run("beyond-maps", 2, "week", 1000);

    const beforeRes = await getUrgent(
      nextReq(
        `http://localhost:3000/api/content/urgent?projectSlug=empire-oddities&horizonDays=3&today=${today}`,
      ),
    );
    expect(beforeRes.status).toBe(200);
    const beforeJson = await beforeRes.json();
    expect(beforeJson.storageConfigured).toBe(true);
    expect(beforeJson.todayIso).toBe(today);
    expect(beforeJson.candidates).toHaveLength(1);
    expect(beforeJson.candidates[0]).toMatchObject({
      projectSlug: "empire-oddities",
      nextDueDate: today,
      daysUntilDue: 0,
      missingOnDueDate: 2,
      missingSlotsInHorizon: 6,
      scheduledForPeriod: 0,
    });

    // Push 1 urgent idea for today
    const postOneRes = await postUrgent(
      nextReq("http://localhost:3000/api/content/urgent", {
        method: "POST",
        body: JSON.stringify({
          projectSlug: "empire-oddities",
          dueDate: today,
          notes: "Focus on Roman concrete myth",
        }),
      }),
    );
    expect(postOneRes.status).toBe(201);
    const postOneJson = await postOneRes.json();

    expect(postOneJson.item).toMatchObject({
      projectSlug: "empire-oddities",
      mediaType: "video",
      status: "idea",
      generatorTool: "other",
      description: "Focus on Roman concrete myth",
      scheduledFor: toDateMiddayUtcMs(today),
    });
    expect(postOneJson.item.title).toContain(`(${today})`);

    expect(postOneJson.job).toMatchObject({
      queueName: "studio",
      kind: "create_video_idea",
      status: "queued",
      priority: "urgent",
      projectSlug: "empire-oddities",
      source: "vercel",
      title: postOneJson.item.title,
      payload: {
        contentItemId: postOneJson.item.id,
        projectSlug: "empire-oddities",
        dueDate: today,
        notes: "Focus on Roman concrete myth",
        requestedBy: "Angelo",
      },
    });

    // Subsequent GET counts the pushed idea once (1/2 scheduled today, 1 still missing)
    const afterOneRes = await getUrgent(
      nextReq(
        `http://localhost:3000/api/content/urgent?projectSlug=empire-oddities&horizonDays=3&today=${today}`,
      ),
    );
    expect(afterOneRes.status).toBe(200);
    const afterOneJson = await afterOneRes.json();
    expect(afterOneJson.candidates[0]).toMatchObject({
      projectSlug: "empire-oddities",
      nextDueDate: today,
      daysUntilDue: 0,
      missingOnDueDate: 1,
      missingSlotsInHorizon: 5,
      scheduledForPeriod: 1,
      reason: `Needs 1 today (1/2 scheduled)`,
    });

    // Push a 2nd idea for today -> today is now fully covered, advances to tomorrow
    const postTwoRes = await postUrgent(
      nextReq("http://localhost:3000/api/content/urgent", {
        method: "POST",
        body: JSON.stringify({
          projectSlug: "empire-oddities",
          dueDate: today,
          title: "Second Empire Oddities Short",
        }),
      }),
    );
    expect(postTwoRes.status).toBe(201);

    const afterTwoRes = await getUrgent(
      nextReq(
        `http://localhost:3000/api/content/urgent?projectSlug=empire-oddities&horizonDays=3&today=${today}`,
      ),
    );
    expect(afterTwoRes.status).toBe(200);
    const afterTwoJson = await afterTwoRes.json();
    expect(afterTwoJson.candidates[0]).toMatchObject({
      projectSlug: "empire-oddities",
      nextDueDate: "2026-12-22",
      daysUntilDue: 1,
      missingOnDueDate: 2,
      missingSlotsInHorizon: 4,
      scheduledForPeriod: 0,
    });

    // Far-out dueDate sets job priority to "high"
    const postFarRes = await postUrgent(
      nextReq("http://localhost:3000/api/content/urgent", {
        method: "POST",
        body: JSON.stringify({
          projectSlug: "beyond-maps",
          dueDate: "2099-01-15",
          title: "Future Map Story",
        }),
      }),
    );
    expect(postFarRes.status).toBe(201);
    const postFarJson = await postFarRes.json();
    expect(postFarJson.job.priority).toBe("high");
    expect(postFarJson.job.title).toBe("Future Map Story");
  });
});
