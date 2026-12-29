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

const { getTestDb, setTestDb, getMockSession, setMockSession } = vi.hoisted(
  () => {
    let dbInstance: SqliteDbInstance | null = null;
    let sessionValue: { user: { id: string } } | null = null;
    return {
      getTestDb: () => dbInstance,
      setTestDb: (inst: SqliteDbInstance | null) => {
        dbInstance = inst;
      },
      getMockSession: () => sessionValue,
      setMockSession: (val: { user: { id: string } } | null) => {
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

import { GET, POST } from "@/app/api/goals/route";
import { DELETE as deleteGoal } from "@/app/api/goals/[id]/route";
import { POST as postLog } from "@/app/api/goals/[id]/logs/route";

function readMigration(rel: string): string[] {
  return splitSql(readFileSync(path.resolve(process.cwd(), rel), "utf8"));
}

function createSqliteTestDb(): SqliteDbInstance {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  for (const stmt of [
    ...readMigration("migrations/0001_init.sql"),
    ...readMigration("migrations/0019_goals.sql"),
  ]) {
    db.exec(stmt);
  }
  db.prepare(
    `INSERT INTO user (id, name, email, email_verified, image, created_at, updated_at)
     VALUES (?, ?, ?, 1, NULL, ?, ?)`,
  ).run("user_1", "Angelo", "angelo@potencia.test", 1, 1);

  const query = async <T = Record<string, unknown>>(
    sql: string,
    params: unknown[] = [],
  ) => {
    const st = db.prepare(sql);
    if (st.columns().length > 0) {
      return { results: st.all(...(params as never[])) as T[] };
    }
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

function nextReq(url: string, init?: ConstructorParameters<typeof NextRequest>[1]) {
  return new NextRequest(url, init);
}

describe("goals API", () => {
  let testDb: SqliteDbInstance;

  beforeEach(() => {
    process.env.CLOUDFLARE_ACCOUNT_ID = "acct";
    process.env.D1_DATABASE_ID = "db";
    process.env.CLOUDFLARE_API_TOKEN = "token";
    testDb = createSqliteTestDb();
    setTestDb(testDb);
    setMockSession({ user: { id: "user_1" } });
  });

  afterEach(() => {
    setTestDb(null);
    testDb.db.close();
  });

  it("rejects unauthenticated requests", async () => {
    setMockSession(null);
    const res = await GET(nextReq("http://localhost/api/goals"));
    expect(res.status).toBe(401);
  });

  it("returns storageConfigured false when D1 env is missing", async () => {
    delete process.env.D1_DATABASE_ID;
    const res = await GET(nextReq("http://localhost/api/goals"));
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({
      storageConfigured: false,
      goals: [],
    });
  });

  it("creates year and month goals, logs progress, and deletes a leaf", async () => {
    const yearRes = await POST(
      nextReq("http://localhost/api/goals", {
        method: "POST",
        body: JSON.stringify({
          title: "2027 $100k",
          period: { kind: "year", year: 2027 },
          tracking: {
            kind: "progress",
            measure: { kind: "money", currency: "USD" },
            targetMinor: 10_000_000,
          },
          parentId: null,
        }),
      }),
    );
    expect(yearRes.status).toBe(201);
    const yearJson = (await yearRes.json()) as { goal: { id: string } };

    const janRes = await POST(
      nextReq("http://localhost/api/goals", {
        method: "POST",
        body: JSON.stringify({
          title: "January $1",
          period: { kind: "month", yearMonth: "2027-01" },
          tracking: {
            kind: "progress",
            measure: { kind: "money", currency: "USD" },
            targetMinor: 100,
          },
          parentId: yearJson.goal.id,
        }),
      }),
    );
    expect(janRes.status).toBe(201);
    const janJson = (await janRes.json()) as { goal: { id: string } };

    const logRes = await postLog(
      nextReq(`http://localhost/api/goals/${janJson.goal.id}/logs`, {
        method: "POST",
        body: JSON.stringify({ kind: "progress", amountMinor: 100 }),
      }),
      { params: Promise.resolve({ id: janJson.goal.id }) },
    );
    expect(logRes.status).toBe(201);
    const logJson = (await logRes.json()) as {
      progress: { loggedMinor: number };
    };
    expect(logJson.progress.loggedMinor).toBe(100);

    const delParent = await deleteGoal(
      nextReq(`http://localhost/api/goals/${yearJson.goal.id}`),
      { params: Promise.resolve({ id: yearJson.goal.id }) },
    );
    expect(delParent.status).toBe(409);

    const delLeaf = await deleteGoal(
      nextReq(`http://localhost/api/goals/${janJson.goal.id}`),
      { params: Promise.resolve({ id: janJson.goal.id }) },
    );
    expect(delLeaf.status).toBe(204);
  });
});
