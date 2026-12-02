import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { splitSql } from "../../../../scripts/d1-migrate-lib.mjs";
import { authenticateFinanceMcpHeader } from "../mcp/auth";
import { createFinanceMcpServer } from "../mcp/server";
import { POST } from "@/app/api/finance/mcp/route";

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
    ...readMigration("migrations/0009_finance.sql"),
    ...readMigration("migrations/0010_finance_hierarchy.sql"),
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
  "create_category",
  "create_institution",
  "create_transaction",
  "delete_category",
  "delete_institution",
  "delete_transaction",
  "get_month_summary",
  "get_overview",
  "get_year_summary",
  "list_budgets",
  "list_categories",
  "list_income_goals",
  "list_institutions",
  "list_transactions",
  "mark_transaction_paid",
  "set_budget",
  "set_income_goal",
  "update_category",
  "update_institution",
  "update_transaction",
];

describe("finance MCP", () => {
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
    testDb = createSqliteTestDb();
    setTestDb(testDb);
    const server = createFinanceMcpServer({
      userId: "user_alice",
      email: "alice@potencia.test",
    });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    client = new Client({ name: "finance-test", version: "1.0.0" });
    await client.connect(clientTransport);
  });

  afterEach(async () => {
    await client.close();
    setTestDb(null);
    testDb.db.close();
  });

  it("lists the finance tools", async () => {
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual(TOOL_NAMES);
  });

  it("creates a ledger row and reads it back in the month summary", async () => {
    const categories = await call("list_categories");
    const institutions = await call("list_institutions");
    const categoryId = (categories.json?.categories as { id: string; name: string }[]).find(
      (row) => row.name === "Mercado",
    )?.id;
    const institutionId = (institutions.json?.institutions as { id: string; name: string }[]).find(
      (row) => row.name === "Nubank",
    )?.id;
    expect(categoryId).toBeTruthy();
    expect(institutionId).toBeTruthy();

    const created = await call("create_transaction", {
      occurredOn: "2026-03-02",
      description: "Feira de exemplo",
      categoryId,
      type: "expense",
      amountCents: 4590,
      institutionId,
      paymentMethod: "debit",
      status: "pending",
      scope: "personal",
    });
    expect(created.isError).toBe(false);
    const tx = (created.json?.transactions as { id: string; amountBrl: string }[])[0];
    expect(tx.amountBrl).toBe("R$ 45,90");

    const listed = await call("list_transactions", { month: "2026-03" });
    const rows = listed.json?.transactions as { id: string }[];
    expect(rows.map((row) => row.id)).toContain(tx.id);

    const summary = await call("get_month_summary", {
      month: "2026-03",
      asOf: "2026-03-15",
    });
    const overview = (summary.json?.report as { overview: { expenseCents: number; pendingExpenseCents: number; netCents: number } }).overview;
    expect(overview.expenseCents).toBe(4590);
    expect(overview.pendingExpenseCents).toBe(4590);
    expect(overview.netCents).toBe(-4590);

    const paid = await call("mark_transaction_paid", { id: tx.id });
    expect((paid.json?.transaction as { status: string }).status).toBe("completed");
    const again = await call("mark_transaction_paid", { id: tx.id });
    expect((again.json?.transaction as { status: string }).status).toBe("completed");

    const afterPay = await call("get_overview", { month: "2026-03", asOf: "2026-03-15" });
    const paidOverview = (afterPay.json?.report as { overview: { paidExpenseCents: number; pendingExpenseCents: number; expenseCents: number } }).overview;
    expect(paidOverview.paidExpenseCents).toBe(4590);
    expect(paidOverview.pendingExpenseCents).toBe(0);
    expect(paidOverview.expenseCents).toBe(4590);

    const bobServer = createFinanceMcpServer({
      userId: "user_bob",
      email: "bob@potencia.test",
    });
    const [bobClientTransport, bobServerTransport] = InMemoryTransport.createLinkedPair();
    await bobServer.connect(bobServerTransport);
    const bob = new Client({ name: "bob", version: "1.0.0" });
    await bob.connect(bobClientTransport);
    const bobList = await bob.callTool({
      name: "list_transactions",
      arguments: { month: "2026-03" },
    });
    const bobContent = bobList.content as { text?: string }[];
    const bobText = bobContent[0]?.text ?? "";
    expect(JSON.parse(bobText).transactions).toEqual([]);
    await bob.close();
  });

  it("supports consolidated bills, child items, yearly recurrence, and paid propagation", async () => {
    const categories = await call("list_categories");
    const institutions = await call("list_institutions");
    const catList = categories.json?.categories as { id: string; name: string }[];
    const instList = institutions.json?.institutions as { id: string; name: string }[];
    const companyCat = catList.find((row) => row.name === "Despesas Potencia")?.id;
    const loansCat = catList.find((row) => row.name === "Empréstimos e dívidas")?.id;
    const santanderId = instList.find((row) => row.name === "Banco Santander")?.id;
    expect(companyCat).toBeTruthy();
    expect(loansCat).toBeTruthy();
    expect(santanderId).toBeTruthy();

    const billRes = await call("create_transaction", {
      occurredOn: "2026-03-10",
      description: "Fatura Santander",
      type: "expense",
      entryKind: "bill",
      amountCents: 300_000,
      institutionId: santanderId,
      paymentMethod: "credit_card",
      status: "pending",
      scope: "personal",
    });
    expect(billRes.isError).toBe(false);
    const bill = (billRes.json?.transactions as { id: string; entryKind: string }[])[0];
    expect(bill.entryKind).toBe("bill");

    const nestedBill = await call("create_transaction", {
      occurredOn: "2026-03-10",
      description: "Subfatura inválida",
      type: "expense",
      entryKind: "bill",
      parentId: bill.id,
      amountCents: 1000,
      paymentMethod: "credit_card",
      status: "pending",
    });
    expect(nestedBill.isError).toBe(true);

    const zohoRes = await call("create_transaction", {
      occurredOn: "2026-02-27",
      description: "Zoho Mail anual",
      categoryId: companyCat,
      type: "expense",
      entryKind: "transaction",
      parentId: bill.id,
      amountCents: 100_000,
      institutionId: santanderId,
      paymentMethod: "credit_card",
      status: "completed",
      recurrence: "yearly",
      scope: "company",
    });
    expect(zohoRes.isError).toBe(false);
    const zoho = (zohoRes.json?.transactions as { id: string; status: string; recurrence: string }[])[0];
    expect(zoho.status).toBe("pending");
    expect(zoho.recurrence).toBe("yearly");

    const novaRes = await call("create_transaction", {
      occurredOn: "2026-03-01",
      description: "Nova Loan 1/3",
      categoryId: loansCat,
      type: "expense",
      parentId: bill.id,
      amountCents: 200_000,
      institutionId: santanderId,
      paymentMethod: "credit_card",
      status: "pending",
      installmentIndex: 1,
      installmentCount: 3,
      scope: "personal",
    });
    expect(novaRes.isError).toBe(false);
    const nova = (novaRes.json?.transactions as { id: string }[])[0];

    const febSummary = await call("get_month_summary", { month: "2026-02", asOf: "2026-03-15" });
    const febOverview = (febSummary.json?.report as { overview: { expenseCents: number } }).overview;
    expect(febOverview.expenseCents).toBe(0);

    const marchSummary = await call("get_month_summary", { month: "2026-03", asOf: "2026-03-15" });
    const marchReport = marchSummary.json?.report as {
      overview: { expenseCents: number; pendingExpenseCents: number; paidExpenseCents: number };
      scopeBreakdown: { personal: { expenseCents: number }; company: { expenseCents: number } };
      billSummaries: Record<string, { effectiveTotalCents: number; unitemizedCents: number; childCount: number }>;
    };
    expect(marchReport.overview.expenseCents).toBe(300_000);
    expect(marchReport.overview.pendingExpenseCents).toBe(300_000);
    expect(marchReport.scopeBreakdown.company.expenseCents).toBe(100_000);
    expect(marchReport.scopeBreakdown.personal.expenseCents).toBe(200_000);
    expect(marchReport.billSummaries[bill.id]).toEqual({
      billId: bill.id,
      childrenTotalCents: 300_000,
      effectiveTotalCents: 300_000,
      unitemizedCents: 0,
      childCount: 2,
    });

    const downgrade = await call("update_transaction", {
      id: bill.id,
      entryKind: "transaction",
      categoryId: loansCat,
    });
    expect(downgrade.isError).toBe(true);

    const payChild = await call("mark_transaction_paid", { id: zoho.id });
    expect(payChild.isError).toBe(true);

    const payBill = await call("mark_transaction_paid", { id: bill.id });
    expect(payBill.isError).toBe(false);
    expect((payBill.json?.transaction as { status: string }).status).toBe("completed");

    const listedAfterPay = await call("list_transactions", { month: "2026-03" });
    const rowsAfterPay = listedAfterPay.json?.transactions as { id: string; status: string }[];
    expect(rowsAfterPay.every((row) => row.status === "completed")).toBe(true);

    const overviewAfterPay = await call("get_overview", { month: "2026-03", asOf: "2026-03-15" });
    const paidOverview = (overviewAfterPay.json?.report as { overview: { paidExpenseCents: number; pendingExpenseCents: number } }).overview;
    expect(paidOverview.paidExpenseCents).toBe(300_000);
    expect(paidOverview.pendingExpenseCents).toBe(0);

    const reopenBill = await call("update_transaction", { id: bill.id, status: "pending" });
    expect(reopenBill.isError).toBe(false);
    const listedReopened = await call("list_transactions", { month: "2026-03" });
    const rowsReopened = listedReopened.json?.transactions as { status: string }[];
    expect(rowsReopened.every((row) => row.status === "pending")).toBe(true);

    const delBill = await call("delete_transaction", { id: bill.id });
    expect(delBill.isError).toBe(false);
    const marchAfterDelete = await call("list_transactions", { month: "2026-03" });
    const marchRemaining = marchAfterDelete.json?.transactions as { id: string; parentId: string | null }[];
    expect(marchRemaining.find((row) => row.id === nova.id)?.parentId).toBeNull();
    const febAfterDelete = await call("list_transactions", { month: "2026-02" });
    const febRemaining = febAfterDelete.json?.transactions as { id: string; parentId: string | null }[];
    expect(febRemaining.find((row) => row.id === zoho.id)?.parentId).toBeNull();
  });
});

describe("finance MCP auth", () => {
  it("rejects a missing or wrong bearer and an unknown owner", async () => {
    const lookup = async (email: string) => (email === "alice@potencia.test" ? "user_alice" : null);
    const missing = await authenticateFinanceMcpHeader(null, "x".repeat(24), "alice@potencia.test", lookup);
    expect(missing).toEqual({ ok: false, status: 401, code: "missing_authorization" });
    const wrong = await authenticateFinanceMcpHeader(
      "Bearer nope-nope-nope-nope-nope",
      "y".repeat(24),
      "alice@potencia.test",
      lookup,
    );
    expect(wrong).toEqual({ ok: false, status: 401, code: "unauthorized" });
    const unknown = await authenticateFinanceMcpHeader(
      `Bearer ${"z".repeat(24)}`,
      "z".repeat(24),
      "missing@potencia.test",
      lookup,
    );
    expect(unknown).toEqual({ ok: false, status: 403, code: "owner_not_found" });
    const ok = await authenticateFinanceMcpHeader(
      `Bearer ${"z".repeat(24)}`,
      "z".repeat(24),
      "alice@potencia.test",
      lookup,
    );
    expect(ok).toEqual({
      ok: true,
      actor: { userId: "user_alice", email: "alice@potencia.test" },
    });
    const unconfigured = await authenticateFinanceMcpHeader("Bearer abc", undefined, undefined, lookup);
    expect(unconfigured).toEqual({ ok: false, status: 503, code: "finance_mcp_not_configured" });
  });

  it("returns 503 from the route when the token is not configured", async () => {
    const response = await POST(
      new Request("http://localhost/api/finance/mcp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      }),
    );
    expect(response.status).toBe(503);
    const body = (await response.json()) as { error: { message: string } };
    expect(body.error.message).toBe("finance_mcp_not_configured");
  });
});
