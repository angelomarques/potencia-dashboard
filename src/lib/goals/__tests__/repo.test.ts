import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { splitSql } from "../../../../scripts/d1-migrate-lib.mjs";
import { GoalError } from "../types";
import { progressForGoal } from "../progress";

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
}));

import {
  createGoal,
  createGoalLog,
  deleteGoal,
  deleteGoalLog,
  listGoalsAndLogs,
  patchGoal,
} from "../repo";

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

const USD_YEAR = {
  title: "2027 $100k",
  period: { kind: "year" as const, year: 2027 },
  tracking: {
    kind: "progress" as const,
    measure: { kind: "money" as const, currency: "USD" as const },
    targetMinor: 10_000_000,
  },
  parentId: null,
};

const USD_JAN = {
  title: "January $1",
  period: { kind: "month" as const, yearMonth: "2027-01" },
  tracking: {
    kind: "progress" as const,
    measure: { kind: "money" as const, currency: "USD" as const },
    targetMinor: 100,
  },
};

describe("goals repo", () => {
  let testDb: SqliteDbInstance;

  beforeEach(() => {
    process.env.CLOUDFLARE_ACCOUNT_ID = "acct";
    process.env.D1_DATABASE_ID = "db";
    process.env.CLOUDFLARE_API_TOKEN = "token";
    testDb = createSqliteTestDb();
    setTestDb(testDb);
  });

  afterEach(() => {
    setTestDb(null);
    testDb.db.close();
  });

  it("rolls a January $1 USD log into January and 2027, and adds later logs", async () => {
    const year = await createGoal("user_1", USD_YEAR);
    const january = await createGoal("user_1", {
      ...USD_JAN,
      parentId: year.id,
    });
    await createGoalLog("user_1", january.id, {
      kind: "progress",
      amountMinor: 100,
    });
    let { goals, logs } = await listGoalsAndLogs("user_1");
    expect(progressForGoal(january, goals, logs).loggedMinor).toBe(100);
    expect(progressForGoal(year, goals, logs).loggedMinor).toBe(100);

    await createGoalLog("user_1", january.id, {
      kind: "progress",
      amountMinor: 50,
    });
    await createGoalLog("user_1", year.id, {
      kind: "progress",
      amountMinor: 200,
    });
    ({ goals, logs } = await listGoalsAndLogs("user_1"));
    expect(progressForGoal(january, goals, logs).loggedMinor).toBe(150);
    expect(progressForGoal(year, goals, logs).loggedMinor).toBe(350);
  });

  it("rejects an incompatible parent and a cycle", async () => {
    const year = await createGoal("user_1", USD_YEAR);
    await expect(
      createGoal("user_1", {
        title: "January BRL",
        period: { kind: "month", yearMonth: "2027-01" },
        tracking: {
          kind: "progress",
          measure: { kind: "money", currency: "BRL" },
          targetMinor: 100,
        },
        parentId: year.id,
      }),
    ).rejects.toBeInstanceOf(GoalError);

    const january = await createGoal("user_1", {
      ...USD_JAN,
      parentId: year.id,
    });
    await expect(
      patchGoal("user_1", year.id, { parentId: january.id }),
    ).rejects.toBeInstanceOf(GoalError);
  });

  it("does not insert a second complete log", async () => {
    const check = await createGoal("user_1", {
      title: "Ship it",
      period: { kind: "day", date: "2027-01-15" },
      tracking: { kind: "check" },
      parentId: null,
    });
    const first = await createGoalLog("user_1", check.id, { kind: "complete" });
    const second = await createGoalLog("user_1", check.id, { kind: "complete" });
    expect(second.created).toBe(false);
    expect(second.log.id).toBe(first.log.id);
    const { logs } = await listGoalsAndLogs("user_1");
    expect(logs.filter((log) => log.kind === "complete")).toHaveLength(1);
  });

  it("checks a count child +1 and unchecks -1", async () => {
    const month = await createGoal("user_1", {
      title: "People this month",
      period: { kind: "month", yearMonth: "2027-01" },
      tracking: {
        kind: "progress",
        measure: { kind: "count", noun: "people" },
        targetMinor: 10,
      },
      parentId: null,
    });
    const day = await createGoal("user_1", {
      title: "One person",
      period: { kind: "day", date: "2027-01-15" },
      tracking: { kind: "check" },
      parentId: month.id,
    });
    const created = await createGoalLog("user_1", day.id, { kind: "complete" });
    let { goals, logs } = await listGoalsAndLogs("user_1");
    expect(progressForGoal(month, goals, logs).loggedMinor).toBe(1);
    await deleteGoalLog("user_1", day.id, created.log.id);
    ({ goals, logs } = await listGoalsAndLogs("user_1"));
    expect(progressForGoal(month, goals, logs).loggedMinor).toBe(0);
  });

  it("refuses to delete a goal that still has children", async () => {
    const year = await createGoal("user_1", USD_YEAR);
    await createGoal("user_1", { ...USD_JAN, parentId: year.id });
    await expect(deleteGoal("user_1", year.id)).rejects.toMatchObject({
      status: 409,
    });
  });
});
