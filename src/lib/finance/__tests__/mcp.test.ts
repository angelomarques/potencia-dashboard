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
import { authenticateFinanceMcpHeader } from "../mcp/auth";
import { createFinanceMcpServer } from "../mcp/server";
import { markTransactionPaid } from "../repo";
import { FinanceError } from "../types";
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
    ...readMigration("migrations/0005_kanban_mcp_tokens.sql"),
    ...readMigration("migrations/0009_finance.sql"),
    ...readMigration("migrations/0011_finance_hierarchy.sql"),
    ...readMigration("migrations/0012_finance_project_incomes.sql"),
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
  "create_project_income",
  "create_transaction",
  "delete_category",
  "delete_institution",
  "delete_project_income",
  "delete_transaction",
  "get_month_summary",
  "get_overview",
  "get_year_summary",
  "list_budgets",
  "list_categories",
  "list_income_goals",
  "list_institutions",
  "list_project_incomes",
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
      (row) => row.name === "Groceries",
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
    const report = summary.json?.report as {
      overview: {
        expenseCents: number;
        pendingExpenseCents: number;
        netCents: number;
        realizedNetCents: number;
        overallBalanceCents: number;
        realizedOverallBalanceCents: number;
      };
      pendingBills: { id: string }[];
    };
    const overview = report.overview;
    expect(overview.expenseCents).toBe(4590);
    expect(overview.pendingExpenseCents).toBe(4590);
    expect(overview.netCents).toBe(-4590);
    expect(overview.realizedNetCents).toBe(0);
    expect(overview.overallBalanceCents).toBe(-4590);
    expect(overview.realizedOverallBalanceCents).toBe(0);
    expect(report.pendingBills.map((row) => row.id)).toEqual([tx.id]);

    const paid = await call("mark_transaction_paid", { id: tx.id });
    expect((paid.json?.transaction as { status: string }).status).toBe("completed");
    const again = await call("mark_transaction_paid", { id: tx.id });
    expect((again.json?.transaction as { status: string }).status).toBe("completed");

    const afterPay = await call("get_overview", { month: "2026-03", asOf: "2026-03-15" });
    const paidReport = afterPay.json?.report as {
      overview: {
        paidExpenseCents: number;
        pendingExpenseCents: number;
        expenseCents: number;
        realizedNetCents: number;
        realizedOverallBalanceCents: number;
      };
      pendingBills: { id: string }[];
    };
    const paidOverview = paidReport.overview;
    expect(paidOverview.paidExpenseCents).toBe(4590);
    expect(paidOverview.pendingExpenseCents).toBe(0);
    expect(paidOverview.expenseCents).toBe(4590);
    expect(paidOverview.realizedNetCents).toBe(-4590);
    expect(paidOverview.realizedOverallBalanceCents).toBe(-4590);
    expect(paidReport.pendingBills).toEqual([]);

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
    const companyCat = catList.find((row) => row.name === "Potencia expenses")?.id;
    const loansCat = catList.find((row) => row.name === "Loans & debt")?.id;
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
      pendingBills: { id: string; amountCents: number }[];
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
    expect(marchReport.pendingBills).toHaveLength(1);
    expect(marchReport.pendingBills[0].id).toBe(bill.id);
    expect(marchReport.pendingBills[0].amountCents).toBe(300_000);

    const downgrade = await call("update_transaction", {
      id: bill.id,
      entryKind: "transaction",
      categoryId: loansCat,
    });
    expect(downgrade.isError).toBe(true);

    const payChild = await call("mark_transaction_paid", { id: zoho.id });
    expect(payChild.isError).toBe(true);

    const payBill = await call("mark_transaction_paid", { id: bill.id, amountCents: 310_000 });
    expect(payBill.isError).toBe(false);
    expect((payBill.json?.transaction as { status: string; amountCents: number }).status).toBe("completed");
    expect((payBill.json?.transaction as { amountCents: number }).amountCents).toBe(310_000);

    const listedAfterPay = await call("list_transactions", { month: "2026-03" });
    const rowsAfterPay = listedAfterPay.json?.transactions as { id: string; status: string }[];
    expect(rowsAfterPay.every((row) => row.status === "completed")).toBe(true);

    const overviewAfterPay = await call("get_overview", { month: "2026-03", asOf: "2026-03-15" });
    const paidReport = overviewAfterPay.json?.report as {
      overview: { paidExpenseCents: number; pendingExpenseCents: number };
      pendingBills: { id: string }[];
    };
    expect(paidReport.overview.paidExpenseCents).toBe(310_000);
    expect(paidReport.overview.pendingExpenseCents).toBe(0);
    expect(paidReport.pendingBills).toEqual([]);

    const reopenBill = await call("update_transaction", { id: bill.id, status: "pending", amountCents: 300_000 });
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

  it("avoids double-counting prior-year consolidated bills and cross-year child dates", async () => {
    const categories = await call("list_categories");
    const catList = categories.json?.categories as { id: string; name: string }[];
    const companyCat = catList.find((row) => row.name === "Potencia expenses")?.id;
    expect(companyCat).toBeTruthy();

    const priorBillRes = await call("create_transaction", {
      occurredOn: "2025-12-28",
      description: "Dec 2025 bill",
      type: "expense",
      entryKind: "bill",
      amountCents: 100_000,
      paymentMethod: "credit_card",
      status: "completed",
      scope: "personal",
    });
    const priorBillId = (priorBillRes.json?.transactions as { id: string }[])[0].id;
    await call("create_transaction", {
      occurredOn: "2026-01-02",
      description: "Cross-year item on 2025 bill",
      categoryId: companyCat,
      type: "expense",
      parentId: priorBillId,
      amountCents: 40_000,
      paymentMethod: "credit_card",
      status: "completed",
      scope: "company",
    });

    const nextBillRes = await call("create_transaction", {
      occurredOn: "2026-01-10",
      description: "Jan 2026 bill",
      type: "expense",
      entryKind: "bill",
      amountCents: 50_000,
      paymentMethod: "credit_card",
      status: "pending",
      scope: "personal",
    });
    const nextBillId = (nextBillRes.json?.transactions as { id: string }[])[0].id;
    await call("create_transaction", {
      occurredOn: "2025-12-30",
      description: "Cross-year item on 2026 bill",
      categoryId: companyCat,
      type: "expense",
      parentId: nextBillId,
      amountCents: 20_000,
      paymentMethod: "credit_card",
      status: "pending",
      scope: "company",
    });

    const janAll = await call("get_month_summary", { month: "2026-01", asOf: "2026-01-15" });
    const janAllOv = (janAll.json?.report as { overview: Record<string, number> }).overview;
    expect(janAllOv.priorBalanceCents).toBe(-100_000);
    expect(janAllOv.expenseCents).toBe(50_000);
    expect(janAllOv.overallBalanceCents).toBe(-150_000);
    expect(janAllOv.realizedOverallBalanceCents).toBe(-100_000);

    const janCompany = await call("get_month_summary", {
      month: "2026-01",
      scope: "company",
      asOf: "2026-01-15",
    });
    const janCompanyOv = (janCompany.json?.report as { overview: Record<string, number> }).overview;
    expect(janCompanyOv.priorBalanceCents).toBe(-40_000);
    expect(janCompanyOv.expenseCents).toBe(20_000);
    expect(janCompanyOv.overallBalanceCents).toBe(-60_000);

    const janPersonal = await call("get_month_summary", {
      month: "2026-01",
      scope: "personal",
      asOf: "2026-01-15",
    });
    const janPersonalOv = (janPersonal.json?.report as { overview: Record<string, number> }).overview;
    expect(janPersonalOv.priorBalanceCents).toBe(-60_000);
    expect(janPersonalOv.expenseCents).toBe(30_000);
    expect(janPersonalOv.overallBalanceCents).toBe(-90_000);
  });

  it("computes multi-month and prior-year balances, pendingBills order, and adjusted payments", async () => {
    const categories = await call("list_categories");
    const categoryId = (categories.json?.categories as { id: string; name: string }[]).find(
      (row) => row.name === "Housing",
    )?.id;
    expect(categoryId).toBeTruthy();

    testDb.db
      .prepare(
        `INSERT INTO finance_transactions (
          id, user_id, occurred_on, description, category_id, type, amount_cents,
          institution_id, payment_method, status, scope, revenue_stream, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, 'pix', ?, ?, ?, 1, 1)`,
      )
      .run("bob_2025", "user_bob", "2025-12-01", "Bob only", null, "income", 999_000, "completed", "personal", "salary");

    await call("create_transaction", {
      occurredOn: "2025-11-01",
      description: "Saldo inicial 2025",
      type: "opening_balance",
      amountCents: 100_000,
      paymentMethod: "ted",
      status: "completed",
      scope: "personal",
    });
    await call("create_transaction", {
      occurredOn: "2025-12-10",
      description: "Receita dez",
      type: "income",
      amountCents: 50_000,
      paymentMethod: "pix",
      status: "completed",
      scope: "company",
      revenueStream: "freelance",
    });
    await call("create_transaction", {
      occurredOn: "2025-12-20",
      description: "Conta dez pendente",
      categoryId,
      type: "expense",
      amountCents: 20_000,
      paymentMethod: "boleto",
      status: "pending",
      scope: "personal",
    });

    await call("create_transaction", {
      occurredOn: "2026-02-05",
      description: "Salario fev",
      type: "income",
      amountCents: 200_000,
      paymentMethod: "pix",
      status: "completed",
      scope: "personal",
      revenueStream: "salary",
    });
    await call("create_transaction", {
      occurredOn: "2026-02-15",
      description: "Conta fev paga",
      categoryId,
      type: "expense",
      amountCents: 60_000,
      paymentMethod: "debit",
      status: "completed",
      scope: "personal",
    });
    await call("create_transaction", {
      occurredOn: "2026-02-20",
      description: "Transferencia fev",
      type: "transfer",
      amountCents: 30_000,
      paymentMethod: "ted",
      status: "completed",
      scope: "personal",
      transferDirection: "out",
    });

    await call("create_transaction", {
      occurredOn: "2026-03-01",
      description: "Saldo inicial mar",
      type: "opening_balance",
      amountCents: 15_000,
      paymentMethod: "ted",
      status: "completed",
      scope: "personal",
    });
    await call("create_transaction", {
      occurredOn: "2026-03-05",
      description: "Receita recebida mar",
      type: "income",
      amountCents: 300_000,
      paymentMethod: "pix",
      status: "completed",
      scope: "personal",
      revenueStream: "salary",
    });
    await call("create_transaction", {
      occurredOn: "2026-03-20",
      description: "Receita prevista mar",
      type: "income",
      amountCents: 50_000,
      paymentMethod: "pix",
      status: "pending",
      scope: "personal",
      revenueStream: "freelance",
    });
    await call("create_transaction", {
      occurredOn: "2026-03-08",
      description: "Mercado pago mar",
      categoryId,
      type: "expense",
      amountCents: 40_000,
      paymentMethod: "debit",
      status: "completed",
      scope: "personal",
    });
    const lateBill = await call("create_transaction", {
      occurredOn: "2026-03-25",
      description: "Luz prevista",
      categoryId,
      type: "expense",
      amountCents: 25_000,
      paymentMethod: "boleto",
      status: "pending",
      scope: "personal",
    });
    const earlyBill = await call("create_transaction", {
      occurredOn: "2026-03-05",
      description: "Internet prevista",
      categoryId,
      type: "expense",
      amountCents: 10_000,
      paymentMethod: "boleto",
      status: "pending",
      scope: "personal",
    });
    const earlyBillId = (earlyBill.json?.transactions as { id: string }[])[0].id;
    const lateBillId = (lateBill.json?.transactions as { id: string }[])[0].id;

    const marSummary = await call("get_month_summary", {
      month: "2026-03",
      asOf: "2026-03-15",
    });
    const marReport = marSummary.json?.report as {
      overview: {
        incomeCents: number;
        receivedIncomeCents: number;
        receivedIncomeBrl: string;
        netCents: number;
        netBrl: string;
        realizedNetCents: number;
        realizedNetBrl: string;
        priorBalanceCents: number;
        priorBalanceBrl: string;
        overallBalanceCents: number;
        overallBalanceBrl: string;
        realizedOverallBalanceCents: number;
        realizedOverallBalanceBrl: string;
      };
      pendingBills: { id: string }[];
    };
    expect(marReport.pendingBills.map((row) => row.id)).toEqual([earlyBillId, lateBillId]);
    expect(marReport.overview.receivedIncomeCents).toBe(300_000);
    expect(marReport.overview.receivedIncomeBrl).toBe("R$ 3.000,00");
    expect(marReport.overview.priorBalanceCents).toBe(270_000);
    expect(marReport.overview.priorBalanceBrl).toBe("R$ 2.700,00");
    expect(marReport.overview.netCents).toBe(275_000);
    expect(marReport.overview.netBrl).toBe("R$ 2.750,00");
    expect(marReport.overview.realizedNetCents).toBe(260_000);
    expect(marReport.overview.realizedNetBrl).toBe("R$ 2.600,00");
    expect(marReport.overview.overallBalanceCents).toBe(560_000);
    expect(marReport.overview.overallBalanceBrl).toBe("R$ 5.600,00");
    expect(marReport.overview.realizedOverallBalanceCents).toBe(565_000);
    expect(marReport.overview.realizedOverallBalanceBrl).toBe("R$ 5.650,00");

    const companyOverview = await call("get_overview", {
      month: "2026-03",
      scope: "company",
      asOf: "2026-03-15",
    });
    const companyOv = (companyOverview.json?.report as { overview: Record<string, number> }).overview;
    expect(companyOv.priorBalanceCents).toBe(50_000);
    expect(companyOv.overallBalanceCents).toBe(50_000);
    expect(companyOv.realizedOverallBalanceCents).toBe(50_000);

    const yearSummary = await call("get_year_summary", {
      year: "2026",
      asOf: "2026-03-15",
    });
    const yearOv = (yearSummary.json?.report as { overview: Record<string, number> }).overview;
    expect(yearOv.priorBalanceCents).toBe(130_000);
    expect(yearOv.netCents).toBe(415_000);
    expect(yearOv.realizedNetCents).toBe(400_000);
    expect(yearOv.overallBalanceCents).toBe(560_000);
    expect(yearOv.realizedOverallBalanceCents).toBe(565_000);

    const paidAdjusted = await call("mark_transaction_paid", {
      id: earlyBillId,
      amountCents: 8_500,
    });
    expect(paidAdjusted.isError).toBe(false);
    const paidTx = paidAdjusted.json?.transaction as { status: string; amountCents: number };
    expect(paidTx.status).toBe("completed");
    expect(paidTx.amountCents).toBe(8_500);

    const afterAdjust = await call("get_month_summary", {
      month: "2026-03",
      asOf: "2026-03-15",
    });
    const afterReport = afterAdjust.json?.report as {
      overview: Record<string, number>;
      pendingBills: { id: string }[];
    };
    expect(afterReport.pendingBills.map((row) => row.id)).toEqual([lateBillId]);
    expect(afterReport.overview.paidExpenseCents).toBe(48_500);
    expect(afterReport.overview.pendingExpenseCents).toBe(25_000);
    expect(afterReport.overview.netCents).toBe(276_500);
    expect(afterReport.overview.realizedNetCents).toBe(251_500);
    expect(afterReport.overview.overallBalanceCents).toBe(561_500);
    expect(afterReport.overview.realizedOverallBalanceCents).toBe(556_500);

    await expect(markTransactionPaid("user_alice", lateBillId, -1)).rejects.toThrow(FinanceError);
  });
});

describe("finance MCP auth", () => {
  let testDb: SqliteDbInstance;

  beforeEach(() => {
    process.env.CLOUDFLARE_ACCOUNT_ID = "acct";
    process.env.D1_DATABASE_ID = "db";
    process.env.CLOUDFLARE_API_TOKEN = "token";
    clearMemoryRateLimits();
    testDb = createSqliteTestDb();
    setTestDb(testDb);
  });

  afterEach(() => {
    setTestDb(null);
    testDb.db.close();
  });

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

  it("authenticates personal kbn_ tokens on the route and returns 401 when missing, invalid, or revoked", async () => {
    const missing = await POST(
      new Request("http://localhost/api/finance/mcp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      }),
    );
    expect(missing.status).toBe(401);
    expect(missing.headers.get("WWW-Authenticate")).toBe(
      'Bearer realm="finance-mcp"',
    );
    const missingBody = (await missing.json()) as { error: { message: string } };
    expect(missingBody.error.message).toBe("missing_authorization");

    const unknown = await POST(
      new Request("http://localhost/api/finance/mcp", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${"x".repeat(32)}`,
        },
        body: "{}",
      }),
    );
    expect(unknown.status).toBe(401);
    const unknownBody = (await unknown.json()) as { error: { message: string } };
    expect(unknownBody.error.message).toBe("unauthorized");

    const created = await createUserMcpToken("user_alice", "Finance Agent");
    const okRes = await POST(
      new Request("http://localhost/api/finance/mcp", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          authorization: `Bearer ${created.token}`,
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/list",
          params: {},
        }),
      }),
    );
    expect(okRes.status).toBe(200);
    const okJson = (await okRes.json()) as {
      result?: { tools?: { name: string }[] };
    };
    expect(okJson.result?.tools?.map((t) => t.name).sort()).toEqual(TOOL_NAMES);

    await revokeUserMcpToken("user_alice", created.record.id);
    const revokedRes = await POST(
      new Request("http://localhost/api/finance/mcp", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          authorization: `Bearer ${created.token}`,
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 2,
          method: "tools/list",
          params: {},
        }),
      }),
    );
    expect(revokedRes.status).toBe(401);
  });
});
