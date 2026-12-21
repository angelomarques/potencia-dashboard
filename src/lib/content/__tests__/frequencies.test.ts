import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { splitSql } from "../../../../scripts/d1-migrate-lib.mjs";
import {
  DEFAULT_PROJECT_POSTING_FREQUENCIES,
  buildScheduleCalendar,
} from "../calendar";
import type { ContentItem } from "../types";
import {
  GET as getFrequencies,
  PUT as putFrequency,
} from "@/app/api/content/frequencies/route";
import { GET as getCalendar } from "@/app/api/content/calendar/route";

const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite");

type SqliteDbInstance = {
  db: InstanceType<typeof DatabaseSync>;
  query: <T = Record<string, unknown>>(
    sql: string,
    params?: unknown[],
  ) => Promise<{ results: T[]; meta?: Record<string, unknown> }>;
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

function makeItem(overrides: Partial<ContentItem> = {}): ContentItem {
  return {
    id: `ci_${Math.random().toString(36).slice(2, 8)}`,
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

function nextReq(url: string, init?: ConstructorParameters<typeof NextRequest>[1]) {
  return new NextRequest(url, init);
}

describe("Project Posting Frequencies - Calendar Domain", () => {
  it("computes daily frequency gaps for empire-oddities and fashion-kingdom", () => {
    const day1 = Date.UTC(2026, 8, 1, 10, 0, 0);
    const items: ContentItem[] = [
      makeItem({
        id: "eo_1",
        projectSlug: "empire-oddities",
        status: "scheduled",
        scheduledFor: day1,
      }),
      makeItem({
        id: "fk_1",
        projectSlug: "fashion-kingdom",
        status: "posted",
        publishedAt: day1,
      }),
      makeItem({
        id: "fk_2",
        projectSlug: "fashion-kingdom",
        status: "scheduled",
        scheduledFor: day1 + 3600_000,
      }),
      makeItem({
        id: "eo_draft_ignored",
        projectSlug: "empire-oddities",
        status: "ready",
        scheduledFor: day1,
      }),
    ];

    const calendar = buildScheduleCalendar({
      items,
      startDate: "2026-09-01",
      endDate: "2026-09-02",
      projectFrequencies: [
        { projectSlug: "empire-oddities", targetCount: 2, period: "day" },
        { projectSlug: "fashion-kingdom", targetCount: 2, period: "day" },
      ],
      projectNames: {
        "empire-oddities": "Empire Oddities",
        "fashion-kingdom": "Fashion Kingdom",
      },
    });

    expect(calendar.projectFrequencies).toHaveLength(2);
    expect(calendar.partialDays).toBe(1);
    expect(calendar.missingDays).toBe(1);
    expect(calendar.coveredDays).toBe(0);

    const [d1, d2] = calendar.days;
    expect(d1?.targetCount).toBe(4);
    expect(d1?.missingCount).toBe(1);
    expect(d1?.state).toBe("partial");
    expect(d1?.projectGaps).toEqual([
      {
        projectSlug: "empire-oddities",
        projectName: "Empire Oddities",
        period: "day",
        targetCount: 2,
        actualCount: 1,
        missingCount: 1,
        state: "partial",
      },
      {
        projectSlug: "fashion-kingdom",
        projectName: "Fashion Kingdom",
        period: "day",
        targetCount: 2,
        actualCount: 2,
        missingCount: 0,
        state: "covered",
      },
    ]);

    expect(d2?.targetCount).toBe(4);
    expect(d2?.missingCount).toBe(4);
    expect(d2?.state).toBe("missing");
    expect(d2?.projectGaps.every((g) => g.state === "missing")).toBe(true);
  });

  it("computes weekly frequency gaps across a Mon-Sun week spanning a month boundary", () => {
    // 2026-08-31 is Monday; 2026-09-06 is Sunday; 2026-09-07 is next Monday.
    const items: ContentItem[] = [
      makeItem({
        id: "bm_mon_aug",
        projectSlug: "beyond-maps",
        status: "posted",
        publishedAt: Date.UTC(2026, 7, 31, 14, 0, 0),
      }),
      makeItem({
        id: "bm_sun_sep",
        projectSlug: "beyond-maps",
        status: "scheduled",
        scheduledFor: Date.UTC(2026, 8, 6, 18, 0, 0),
      }),
    ];

    const calendar = buildScheduleCalendar({
      items,
      startDate: "2026-09-01",
      endDate: "2026-09-07",
      projectFrequencies: [
        { projectSlug: "beyond-maps", targetCount: 2, period: "week" },
      ],
      projectNames: { "beyond-maps": "Beyond Maps" },
    });

    // Sep 1..6 share the Mon 2026-08-31..Sun 2026-09-06 week (2 items => covered)
    for (let i = 0; i < 6; i++) {
      const day = calendar.days[i];
      expect(day?.state).toBe("covered");
      expect(day?.missingCount).toBe(0);
      expect(day?.projectGaps).toEqual([
        {
          projectSlug: "beyond-maps",
          projectName: "Beyond Maps",
          period: "week",
          targetCount: 2,
          actualCount: 2,
          missingCount: 0,
          state: "covered",
        },
      ]);
    }

    // Sep 7 starts the next ISO week (0 items => missing)
    const nextMonday = calendar.days[6];
    expect(nextMonday?.date).toBe("2026-09-07");
    expect(nextMonday?.state).toBe("missing");
    expect(nextMonday?.missingCount).toBe(2);
    expect(nextMonday?.projectGaps[0]?.actualCount).toBe(0);
    expect(calendar.coveredDays).toBe(6);
    expect(calendar.missingDays).toBe(1);
  });

  it("transitions mixed daily + weekly days from missing -> partial -> covered", () => {
    // 2026-09-01 (Tue), 2026-09-02 (Wed), 2026-09-03 (Thu) share Mon 2026-08-31 week
    const items: ContentItem[] = [
      // Partial day on Sep 2: 2 empire-oddities, 2 fashion-kingdom, 0 beyond-maps
      makeItem({
        id: "eo_d2_1",
        projectSlug: "empire-oddities",
        scheduledFor: Date.UTC(2026, 8, 2, 9, 0, 0),
      }),
      makeItem({
        id: "eo_d2_2",
        projectSlug: "empire-oddities",
        scheduledFor: Date.UTC(2026, 8, 2, 15, 0, 0),
      }),
      makeItem({
        id: "fk_d2_1",
        projectSlug: "fashion-kingdom",
        scheduledFor: Date.UTC(2026, 8, 2, 10, 0, 0),
      }),
      makeItem({
        id: "fk_d2_2",
        projectSlug: "fashion-kingdom",
        scheduledFor: Date.UTC(2026, 8, 2, 16, 0, 0),
      }),
    ];

    const missingCalendar = buildScheduleCalendar({
      items: [],
      startDate: "2026-09-01",
      endDate: "2026-09-03",
      projectFrequencies: DEFAULT_PROJECT_POSTING_FREQUENCIES,
    });
    expect(missingCalendar.days.every((d) => d.state === "missing")).toBe(true);
    expect(missingCalendar.days[0]?.targetCount).toBe(6);
    expect(missingCalendar.days[0]?.missingCount).toBe(6);

    const partialCalendar = buildScheduleCalendar({
      items,
      startDate: "2026-09-01",
      endDate: "2026-09-03",
      projectFrequencies: DEFAULT_PROJECT_POSTING_FREQUENCIES,
    });
    expect(partialCalendar.days[0]?.state).toBe("missing");
    expect(partialCalendar.days[1]?.state).toBe("partial");
    expect(partialCalendar.days[1]?.missingCount).toBe(2);
    expect(partialCalendar.days[2]?.state).toBe("missing");

    const coveredItems: ContentItem[] = [
      ...items,
      makeItem({
        id: "bm_w1_1",
        projectSlug: "beyond-maps",
        status: "posted",
        publishedAt: Date.UTC(2026, 8, 1, 12, 0, 0),
      }),
      makeItem({
        id: "bm_w1_2",
        projectSlug: "beyond-maps",
        status: "scheduled",
        scheduledFor: Date.UTC(2026, 8, 3, 12, 0, 0),
      }),
    ];

    const coveredCalendar = buildScheduleCalendar({
      items: coveredItems,
      startDate: "2026-09-01",
      endDate: "2026-09-03",
      projectFrequencies: DEFAULT_PROJECT_POSTING_FREQUENCIES,
    });
    // Sep 1 & 3 have beyond-maps covered for the week (actualCount=2), daily missing => partial
    expect(coveredCalendar.days[0]?.state).toBe("partial");
    expect(coveredCalendar.days[0]?.missingCount).toBe(4);
    expect(coveredCalendar.days[1]?.state).toBe("covered");
    expect(coveredCalendar.days[1]?.missingCount).toBe(0);
    expect(coveredCalendar.days[2]?.state).toBe("partial");
    expect(coveredCalendar.coveredDays).toBe(1);
    expect(coveredCalendar.partialDays).toBe(2);
    expect(coveredCalendar.missingDays).toBe(0);
  });

  it("falls back to dailyTarget and empty projectGaps when projectFrequencies is omitted or empty", () => {
    const items: ContentItem[] = [
      makeItem({
        id: "one",
        scheduledFor: Date.UTC(2026, 8, 1, 12, 0, 0),
      }),
    ];

    const omitted = buildScheduleCalendar({
      items,
      startDate: "2026-09-01",
      endDate: "2026-09-02",
      dailyTarget: 2,
    });
    expect(omitted.projectFrequencies).toEqual([]);
    expect(omitted.days[0]?.projectGaps).toEqual([]);
    expect(omitted.days[0]?.targetCount).toBe(2);
    expect(omitted.days[0]?.missingCount).toBe(1);
    expect(omitted.days[0]?.state).toBe("partial");
    expect(omitted.days[1]?.state).toBe("missing");

    const zeroFiltered = buildScheduleCalendar({
      items,
      startDate: "2026-09-01",
      endDate: "2026-09-02",
      dailyTarget: 1,
      projectFrequencies: [
        { projectSlug: "empire-oddities", targetCount: 0, period: "day" },
      ],
    });
    expect(zeroFiltered.projectFrequencies).toEqual([]);
    expect(zeroFiltered.days[0]?.projectGaps).toEqual([]);
    expect(zeroFiltered.days[0]?.state).toBe("covered");
    expect(zeroFiltered.days[1]?.state).toBe("missing");
  });
});

describe("Project Posting Frequencies - API Routes", () => {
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
    testDb.db.close();
    setTestDb(null);
    setMockSession(null);
  });

  it("requires authentication on GET and PUT /api/content/frequencies", async () => {
    setMockSession(null);

    const getRes = await getFrequencies();
    expect(getRes.status).toBe(401);

    const putRes = await putFrequency(
      nextReq("http://localhost:3000/api/content/frequencies", {
        method: "PUT",
        body: JSON.stringify({
          projectSlug: "empire-oddities",
          targetCount: 3,
          period: "day",
        }),
      }),
    );
    expect(putRes.status).toBe(401);
  });

  it("seeds default frequencies, updates via PUT, validates bounds, and deletes when targetCount is 0", async () => {
    const initialRes = await getFrequencies();
    expect(initialRes.status).toBe(200);
    const initialJson = await initialRes.json();
    expect(initialJson.storageConfigured).toBe(true);
    expect(Array.isArray(initialJson.projects)).toBe(true);
    expect(
      initialJson.frequencies.map(
        (f: { projectSlug: string; targetCount: number; period: string }) => ({
          projectSlug: f.projectSlug,
          targetCount: f.targetCount,
          period: f.period,
        }),
      ),
    ).toEqual([
      { projectSlug: "beyond-maps", targetCount: 2, period: "week" },
      { projectSlug: "empire-oddities", targetCount: 2, period: "day" },
      { projectSlug: "fashion-kingdom", targetCount: 2, period: "day" },
    ]);

    // Validation errors
    const badPeriodRes = await putFrequency(
      nextReq("http://localhost:3000/api/content/frequencies", {
        method: "PUT",
        body: JSON.stringify({
          projectSlug: "empire-oddities",
          targetCount: 2,
          period: "month",
        }),
      }),
    );
    expect(badPeriodRes.status).toBe(400);

    const badCountHighRes = await putFrequency(
      nextReq("http://localhost:3000/api/content/frequencies", {
        method: "PUT",
        body: JSON.stringify({
          projectSlug: "empire-oddities",
          targetCount: 22,
          period: "day",
        }),
      }),
    );
    expect(badCountHighRes.status).toBe(400);

    const badCountFloatRes = await putFrequency(
      nextReq("http://localhost:3000/api/content/frequencies", {
        method: "PUT",
        body: JSON.stringify({
          projectSlug: "empire-oddities",
          targetCount: 1.5,
          period: "day",
        }),
      }),
    );
    expect(badCountFloatRes.status).toBe(400);

    const emptySlugRes = await putFrequency(
      nextReq("http://localhost:3000/api/content/frequencies", {
        method: "PUT",
        body: JSON.stringify({
          projectSlug: "   ",
          targetCount: 1,
          period: "day",
        }),
      }),
    );
    expect(emptySlugRes.status).toBe(400);

    // Update existing frequency
    const updateRes = await putFrequency(
      nextReq("http://localhost:3000/api/content/frequencies", {
        method: "PUT",
        body: JSON.stringify({
          projectSlug: "empire-oddities",
          targetCount: 3,
          period: "day",
        }),
      }),
    );
    expect(updateRes.status).toBe(200);
    const updateJson = await updateRes.json();
    expect(updateJson.frequency).toMatchObject({
      projectSlug: "empire-oddities",
      targetCount: 3,
      period: "day",
    });
    expect(typeof updateJson.frequency.updatedAt).toBe("number");
    expect(
      updateJson.frequencies.find(
        (f: { projectSlug: string }) => f.projectSlug === "empire-oddities",
      )?.targetCount,
    ).toBe(3);

    // Calendar route returns frequencies and computes gaps
    const calRes = await getCalendar(
      nextReq(
        "http://localhost:3000/api/content/calendar?startDate=2026-09-01&endDate=2026-09-02",
      ),
    );
    expect(calRes.status).toBe(200);
    const calJson = await calRes.json();
    expect(calJson.storageConfigured).toBe(true);
    expect(calJson.frequencies).toHaveLength(3);
    expect(calJson.calendar.days[0].targetCount).toBe(7); // 3 + 2 + 2
    expect(calJson.calendar.days[0].projectGaps).toHaveLength(3);

    // targetCount = 0 deletes the rule
    const deleteRes = await putFrequency(
      nextReq("http://localhost:3000/api/content/frequencies", {
        method: "PUT",
        body: JSON.stringify({
          projectSlug: "beyond-maps",
          targetCount: 0,
          period: "week",
        }),
      }),
    );
    expect(deleteRes.status).toBe(200);
    const deleteJson = await deleteRes.json();
    expect(deleteJson.frequency).toBeNull();
    expect(
      deleteJson.frequencies.map((f: { projectSlug: string }) => f.projectSlug),
    ).toEqual(["empire-oddities", "fashion-kingdom"]);
  });

  it("returns default frequencies and 503 on PUT when storage is unconfigured", async () => {
    delete process.env.CLOUDFLARE_ACCOUNT_ID;

    const getRes = await getFrequencies();
    expect(getRes.status).toBe(200);
    const getJson = await getRes.json();
    expect(getJson.storageConfigured).toBe(false);
    expect(getJson.frequencies).toEqual([...DEFAULT_PROJECT_POSTING_FREQUENCIES]);

    const calRes = await getCalendar(
      nextReq(
        "http://localhost:3000/api/content/calendar?startDate=2026-09-01&endDate=2026-09-02",
      ),
    );
    expect(calRes.status).toBe(200);
    const calJson = await calRes.json();
    expect(calJson.storageConfigured).toBe(false);
    expect(calJson.frequencies).toEqual([...DEFAULT_PROJECT_POSTING_FREQUENCIES]);
    expect(calJson.calendar.days[0].targetCount).toBe(6);

    const putRes = await putFrequency(
      nextReq("http://localhost:3000/api/content/frequencies", {
        method: "PUT",
        body: JSON.stringify({
          projectSlug: "empire-oddities",
          targetCount: 1,
          period: "day",
        }),
      }),
    );
    expect(putRes.status).toBe(503);
  });
});
