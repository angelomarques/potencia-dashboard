import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { splitSql } from "../../../../scripts/d1-migrate-lib.mjs";
import { parseFinanceQuery, parseProjectIncomeDraft, parseTransactionDraft } from "../parse";
import {
  createProjectIncome,
  createTransactions,
  deleteProjectIncome,
  listProjectIncomes,
  loadFinanceScreen,
  markTransactionPaid,
} from "../repo";
import { FinanceError } from "../types";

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
    for (const s of statements) {
      out.push(await inst.query(s.sql, s.params ?? []));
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
    ...readMigration("migrations/0009_finance.sql"),
    ...readMigration("migrations/0011_finance_hierarchy.sql"),
    ...readMigration("migrations/0012_finance_project_incomes.sql"),
  ]) {
    db.exec(stmt);
  }
  db.prepare(
    `INSERT INTO user (id, name, email, email_verified, image, created_at, updated_at)
     VALUES (?, ?, ?, 1, NULL, ?, ?)`,
  ).run("user_alice", "Alice", "alice@potencia.test", 1, 1);

  db.prepare(
    `INSERT INTO apps (id, slug, name, description, created_at)
     VALUES (?, ?, ?, ?, ?)`,
  ).run("app_acme", "acme", "Acme Studio", "Client retainer project", 2);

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

describe("project recurring income & project-finance relationship", () => {
  const prevEnv = {
    CLOUDFLARE_ACCOUNT_ID: process.env.CLOUDFLARE_ACCOUNT_ID,
    D1_DATABASE_ID: process.env.D1_DATABASE_ID,
    CLOUDFLARE_API_TOKEN: process.env.CLOUDFLARE_API_TOKEN,
  };

  beforeEach(() => {
    process.env.CLOUDFLARE_ACCOUNT_ID = "acc_test";
    process.env.D1_DATABASE_ID = "db_test";
    process.env.CLOUDFLARE_API_TOKEN = "tok_test";
    setTestDb(createSqliteTestDb());
  });

  afterEach(() => {
    setTestDb(null);
    process.env.CLOUDFLARE_ACCOUNT_ID = prevEnv.CLOUDFLARE_ACCOUNT_ID;
    process.env.D1_DATABASE_ID = prevEnv.D1_DATABASE_ID;
    process.env.CLOUDFLARE_API_TOKEN = prevEnv.CLOUDFLARE_API_TOKEN;
  });

  it("generates monthly pending income across the scheduled months and surfaces them automatically in each month", async () => {
    const draft = parseProjectIncomeDraft({
      projectId: "acme",
      description: "Acme monthly retainer",
      amountCents: 500_000,
      startOn: "2026-05-10",
      monthCount: 4,
      scope: "company",
      revenueStream: "freelance",
      paymentMethod: "pix",
    });

    const { schedule, transactions } = await createProjectIncome("user_alice", draft);

    expect(schedule.projectId).toBe("app_acme");
    expect(schedule.projectSlug).toBe("acme");
    expect(schedule.projectName).toBe("Acme Studio");
    expect(schedule.startOn).toBe("2026-05-10");
    expect(schedule.endOn).toBe("2026-08-10");
    expect(schedule.totalAmountCents).toBe(2_000_000);
    expect(schedule.receivedCount).toBe(0);
    expect(schedule.pendingCount).toBe(4);

    expect(transactions).toHaveLength(4);
    expect(transactions.map((t) => t.occurredOn)).toEqual([
      "2026-05-10",
      "2026-06-10",
      "2026-07-10",
      "2026-08-10",
    ]);
    expect(transactions.every((t) => t.projectId === "app_acme")).toBe(true);
    expect(transactions.every((t) => t.projectIncomeId === schedule.id)).toBe(true);
    expect(transactions.every((t) => t.status === "pending" && t.type === "income")).toBe(true);

    // Month before schedule has 0 income
    const april = await loadFinanceScreen(
      "user_alice",
      parseFinanceQuery({ month: "2026-04", asOf: "2026-04-15" }),
    );
    expect(april.report.overview.incomeCents).toBe(0);
    expect(april.report.ledger).toHaveLength(0);

    // Each scheduled month automatically includes the R$ 5.000,00 expected income
    for (const [idx, month] of ["2026-05", "2026-06", "2026-07", "2026-08"].entries()) {
      const screen = await loadFinanceScreen(
        "user_alice",
        parseFinanceQuery({ month, asOf: `${month}-15` }),
      );
      expect(screen.report.overview.incomeCents).toBe(500_000);
      expect(screen.report.overview.pendingIncomeCents).toBe(500_000);
      expect(screen.report.ledger).toHaveLength(1);
      expect(screen.report.ledger[0]?.installmentIndex).toBe(idx + 1);
      expect(screen.report.ledger[0]?.installmentCount).toBe(4);
      expect(screen.report.ledger[0]?.projectId).toBe("app_acme");
    }

    // Month after schedule has 0 income
    const september = await loadFinanceScreen(
      "user_alice",
      parseFinanceQuery({ month: "2026-09", asOf: "2026-09-15" }),
    );
    expect(september.report.overview.incomeCents).toBe(0);
    expect(september.report.ledger).toHaveLength(0);
  });

  it("tracks received progress and preserves received months when deleting a schedule", async () => {
    const { schedule, transactions } = await createProjectIncome(
      "user_alice",
      parseProjectIncomeDraft({
        projectId: "app_acme",
        amountCents: 300_000,
        startOn: "2026-06-05",
        monthCount: 3,
      }),
    );

    // Mark the first month as received
    await markTransactionPaid("user_alice", transactions[0]!.id);

    const schedules = await listProjectIncomes("user_alice", "acme");
    expect(schedules).toHaveLength(1);
    expect(schedules[0]?.receivedCount).toBe(1);
    expect(schedules[0]?.pendingCount).toBe(2);
    expect(schedules[0]?.receivedCents).toBe(300_000);
    expect(schedules[0]?.pendingCents).toBe(600_000);

    // Deleting the schedule cancels the 2 remaining pending months but keeps the received one
    const deleted = await deleteProjectIncome("user_alice", schedule.id);
    expect(deleted.deletedPendingCount).toBe(2);

    expect(await listProjectIncomes("user_alice", "acme")).toHaveLength(0);

    const june = await loadFinanceScreen(
      "user_alice",
      parseFinanceQuery({ month: "2026-06", project: "acme", asOf: "2026-06-15" }),
    );
    expect(june.report.ledger).toHaveLength(1);
    expect(june.report.ledger[0]?.status).toBe("completed");
    expect(june.report.ledger[0]?.projectId).toBe("app_acme");
    expect(june.report.ledger[0]?.projectIncomeId).toBeNull();

    const july = await loadFinanceScreen(
      "user_alice",
      parseFinanceQuery({ month: "2026-07", project: "acme", asOf: "2026-07-15" }),
    );
    expect(july.report.ledger).toHaveLength(0);
  });

  it("spans across year boundaries and carries forward prior-year project balance", async () => {
    await createProjectIncome(
      "user_alice",
      parseProjectIncomeDraft({
        projectId: "app_acme",
        amountCents: 400_000,
        startOn: "2026-11-15",
        monthCount: 4,
      }),
    );

    const jan2027 = await loadFinanceScreen(
      "user_alice",
      parseFinanceQuery({ month: "2027-01", project: "acme", asOf: "2027-01-15" }),
    );
    expect(jan2027.report.overview.incomeCents).toBe(400_000);
    // Nov + Dec 2026 (2 * 400_000) carried forward into 2027 prior balance
    expect(jan2027.report.overview.priorBalanceCents).toBe(800_000);
    expect(jan2027.report.overview.overallBalanceCents).toBe(1_200_000);
  });

  it("links manual transactions to a project and filters finance reports by project", async () => {
    await createTransactions(
      "user_alice",
      parseTransactionDraft({
        occurredOn: "2026-05-02",
        description: "Acme one-off bonus",
        type: "income",
        amountCents: 150_000,
        paymentMethod: "pix",
        status: "completed",
        scope: "company",
        revenueStream: "freelance",
        projectId: "acme",
      }),
    );
    await createTransactions(
      "user_alice",
      parseTransactionDraft({
        occurredOn: "2026-05-03",
        description: "Unrelated salary",
        type: "income",
        amountCents: 900_000,
        paymentMethod: "ted",
        status: "completed",
        scope: "personal",
        revenueStream: "salary",
      }),
    );

    const filtered = await loadFinanceScreen(
      "user_alice",
      parseFinanceQuery({ month: "2026-05", project: "acme", asOf: "2026-05-15" }),
    );
    expect(filtered.report.overview.incomeCents).toBe(150_000);
    expect(filtered.report.ledger).toHaveLength(1);
    expect(filtered.report.ledger[0]?.projectId).toBe("app_acme");

    await expect(
      createTransactions(
        "user_alice",
        parseTransactionDraft({
          occurredOn: "2026-05-04",
          description: "Bad project",
          type: "income",
          amountCents: 100,
          paymentMethod: "pix",
          status: "completed",
          revenueStream: "freelance",
          projectId: "does_not_exist",
        }),
      ),
    ).rejects.toThrow(FinanceError);
  });
});
