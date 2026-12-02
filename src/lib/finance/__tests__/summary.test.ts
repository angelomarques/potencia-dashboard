import { describe, expect, it } from "vitest";
import { formatBrl, formatPercent, parseBrlToCents } from "../money";
import { parseTransactionDraft } from "../parse";
import { buildFinanceReport } from "../summary";
import {
  FinanceError,
  type FinanceBudget,
  type FinanceCategory,
  type FinanceIncomeGoal,
  type FinanceInstitution,
  type FinanceTransaction,
} from "../types";

function category(id: string, name: string, sortOrder: number): FinanceCategory {
  return { id, name, sortOrder, createdAt: 1, updatedAt: 1 };
}

function institution(id: string, name: string, sortOrder: number): FinanceInstitution {
  return { id, name, roleNote: `${name} exemplo`, sortOrder, createdAt: 1, updatedAt: 1 };
}

function tx(partial: Partial<FinanceTransaction> & Pick<FinanceTransaction, "id" | "type" | "amountCents">): FinanceTransaction {
  return {
    occurredOn: "2026-03-10",
    description: partial.id,
    categoryId: null,
    institutionId: null,
    paymentMethod: "pix",
    status: "completed",
    notes: null,
    installmentIndex: null,
    installmentCount: null,
    recurrence: "none",
    recurrenceEndOn: null,
    owedBackCents: 0,
    owedBackPending: false,
    scope: "personal",
    revenueStream: partial.type === "income" ? "salary" : null,
    transferDirection: partial.type === "transfer" ? "out" : null,
    entryKind: "transaction",
    parentId: null,
    createdAt: 1,
    updatedAt: 1,
    ...partial,
  };
}

const categories = [
  category("groceries", "Mercado", 0),
  category("housing", "Moradia", 1),
  category("potencia", "Despesas Potencia", 2),
  category("family", "Reembolsos familiares", 3),
  category("investments", "Investimentos e poupança", 4),
];

const institutions = [
  institution("nubank", "Nubank", 0),
  institution("bb", "Banco do Brasil", 1),
  institution("santander", "Santander", 2),
];

const transactions: FinanceTransaction[] = [
  tx({
    id: "open",
    type: "opening_balance",
    amountCents: 200_000,
    institutionId: "nubank",
    paymentMethod: "ted",
    revenueStream: null,
  }),
  tx({
    id: "salary",
    type: "income",
    amountCents: 500_000,
    institutionId: "nubank",
    revenueStream: "salary",
  }),
  tx({
    id: "market",
    type: "expense",
    amountCents: 150_000,
    categoryId: "groceries",
    institutionId: "nubank",
    paymentMethod: "debit",
  }),
  tx({
    id: "rent",
    type: "expense",
    amountCents: 200_000,
    categoryId: "housing",
    institutionId: "bb",
    paymentMethod: "credit_card",
    status: "pending",
  }),
  tx({
    id: "saas",
    type: "expense",
    amountCents: 10_000,
    categoryId: "potencia",
    institutionId: "santander",
    paymentMethod: "credit_card",
    status: "pending",
    scope: "company",
  }),
  tx({
    id: "family",
    type: "expense",
    amountCents: 50_000,
    categoryId: "family",
    institutionId: "nubank",
    paymentMethod: "debit",
    owedBackCents: 50_000,
    owedBackPending: true,
  }),
  tx({
    id: "land",
    type: "expense",
    amountCents: 30_000,
    categoryId: "investments",
    paymentMethod: "boleto",
    status: "pending",
    recurrence: "monthly",
    recurrenceEndOn: "2027-08-05",
  }),
];

const budgets: FinanceBudget[] = [
  { id: "b1", categoryId: "groceries", yearMonth: "2026-03", amountCents: 200_000 },
  { id: "b2", categoryId: "housing", yearMonth: "2026-03", amountCents: 200_000 },
];

const goals: FinanceIncomeGoal[] = [
  { id: "g1", year: 2026, month: 1, stream: "salary", amountCents: 100_000 },
  { id: "g2", year: 2026, month: 3, stream: "salary", amountCents: 400_000 },
];

const query = {
  period: { kind: "month" as const, yearMonth: "2026-03" },
  scope: "all" as const,
  asOf: "2026-03-15",
};

describe("finance money format", () => {
  it("formats reais with a thousands dot and a decimal comma", () => {
    expect(formatBrl(123456)).toBe("R$ 1.234,56");
    expect(formatBrl(0)).toBe("R$ 0,00");
    expect(formatBrl(-100)).toBe("-R$ 1,00");
    expect(formatPercent(0.682)).toBe("68,2%");
    expect(formatPercent(0)).toBe("0,0%");
  });

  it("parses Brazilian currency into centavos", () => {
    expect(parseBrlToCents("1.234,56")).toBe(123456);
    expect(parseBrlToCents("R$ 12,3")).toBe(1230);
    expect(parseBrlToCents("10")).toBe(1000);
    expect(parseBrlToCents("-1")).toBeNull();
    expect(parseBrlToCents("1,234")).toBeNull();
  });
});

describe("finance report", () => {
  const report = buildFinanceReport({
    categories,
    institutions,
    transactions,
    budgets,
    goals,
    query,
  });

  it("reconciles overview totals with the ledger", () => {
    const income = transactions
      .filter((row) => row.type === "income")
      .reduce((sum, row) => sum + row.amountCents, 0);
    const expenses = transactions
      .filter((row) => row.type === "expense")
      .reduce((sum, row) => sum + row.amountCents, 0);
    expect(report.overview.incomeCents).toBe(income);
    expect(report.overview.incomeCents).toBe(500_000);
    expect(report.overview.expenseCents).toBe(expenses);
    expect(report.overview.expenseCents).toBe(440_000);
    expect(report.overview.paidExpenseCents).toBe(200_000);
    expect(report.overview.pendingExpenseCents).toBe(240_000);
    expect(report.overview.paidExpenseCents + report.overview.pendingExpenseCents).toBe(
      report.overview.expenseCents,
    );
    expect(report.overview.netCents).toBe(income - expenses);
    expect(report.overview.netCents).toBe(60_000);
    expect(report.overview.savingsRate).toBeCloseTo(0.12);
    expect(report.overview.budgetCents).toBe(400_000);
    expect(report.overview.budgetUsed).toBeCloseTo(1.1);
    expect(report.overview.owedBackCents).toBe(50_000);
    expect(report.overview.openingBalanceCents).toBe(200_000);
  });

  it("splits category actuals so they add up to expenses", () => {
    const actual = report.categoryRows.reduce((sum, row) => sum + row.actualCents, 0);
    expect(actual).toBe(report.overview.expenseCents);
    expect(report.categoryTotal.actualCents).toBe(report.overview.expenseCents);
    expect(report.categoryTotal.varianceCents).toBe(
      report.categoryTotal.budgetCents - report.categoryTotal.actualCents,
    );
    const market = report.categoryRows.find((row) => row.categoryId === "groceries");
    expect(market?.health).toBe("on_track");
    expect(market?.usedRatio).toBeCloseTo(0.75);
    expect(market?.varianceCents).toBe(50_000);
    const rent = report.categoryRows.find((row) => row.categoryId === "housing");
    expect(rent?.health).toBe("on_track");
    expect(rent?.varianceCents).toBe(0);
    const company = report.categoryRows.find((row) => row.categoryId === "potencia");
    expect(company?.health).toBe("over_budget");
    expect(company?.usedRatio).toBe(0);
    expect(report.categoryTotal.health).toBe("budget_exceeded");
  });

  it("keeps institution cash separate from pending card bills", () => {
    const nubank = report.institutions.find((row) => row.institutionId === "nubank");
    expect(nubank?.inflowCents).toBe(700_000);
    expect(nubank?.cashOutCents).toBe(200_000);
    expect(nubank?.pendingCents).toBe(0);
    expect(nubank?.netCents).toBe(500_000);
    const bb = report.institutions.find((row) => row.institutionId === "bb");
    expect(bb?.pendingCents).toBe(200_000);
    expect(bb?.netCents).toBe(0);
    const activity = report.institutions.reduce(
      (sum, row) => sum + row.cashOutCents + row.pendingCents,
      0,
    );
    expect(activity).toBe(410_000);
    expect(report.institutionTotal.unattributedCents).toBe(30_000);
    expect(activity + report.institutionTotal.unattributedCents).toBe(
      report.overview.paidExpenseCents + report.overview.pendingExpenseCents,
    );
    const shares = report.institutions.reduce((sum, row) => sum + row.activityShare, 0);
    expect(shares).toBeCloseTo(1);
  });

  it("tracks income goals against inflow and leaves an opening balance out", () => {
    const january = report.incomeGoals.months[0];
    const march = report.incomeGoals.months[2];
    const april = report.incomeGoals.months[3];
    expect(january.status).toBe("behind");
    expect(january.gapCents).toBe(100_000);
    expect(march.status).toBe("in_progress");
    expect(march.actualCents).toBe(500_000);
    expect(march.targetCents).toBe(400_000);
    expect(march.gapCents).toBe(-100_000);
    expect(march.achievedRatio).toBeCloseTo(1.25);
    expect(april.status).toBe("upcoming");
    expect(report.incomeGoals.annual.targetCents).toBe(500_000);
    expect(report.incomeGoals.annual.actualCents).toBe(500_000);
    expect(report.incomeGoals.annual.status).toBe("in_progress");
  });

  it("filters company rows without changing the stored ledger", () => {
    const company = buildFinanceReport({
      categories,
      institutions,
      transactions,
      budgets,
      goals,
      query: { ...query, scope: "company" },
    });
    expect(company.overview.incomeCents).toBe(0);
    expect(company.overview.expenseCents).toBe(10_000);
    expect(company.overview.netCents).toBe(-10_000);
    expect(company.overview.savingsRate).toBe(0);
    expect(company.ledger).toHaveLength(1);
    expect(company.scopeBreakdown.personal.expenseCents).toBe(430_000);
    expect(company.scopeBreakdown.company.expenseCents).toBe(10_000);
  });
});

describe("bill hierarchy and yearly recurrence", () => {
  it("handles a consolidated bill with zero children", () => {
    const bbBill = tx({
      id: "bill_bb",
      entryKind: "bill",
      type: "expense",
      amountCents: 250_000,
      categoryId: null,
      institutionId: "bb",
      paymentMethod: "credit_card",
      status: "pending",
      description: "Fatura Banco do Brasil",
    });
    const report = buildFinanceReport({
      categories,
      institutions,
      transactions: [bbBill],
      budgets: [],
      goals: [],
      query,
    });
    expect(report.overview.expenseCents).toBe(250_000);
    expect(report.overview.pendingExpenseCents).toBe(250_000);
    expect(report.billSummaries.bill_bb).toEqual({
      billId: "bill_bb",
      childrenTotalCents: 0,
      effectiveTotalCents: 250_000,
      unitemizedCents: 250_000,
      childCount: 0,
    });
    const uncategorized = report.categoryRows.find((r) => r.categoryId === null);
    expect(uncategorized?.actualCents).toBe(250_000);
    const bb = report.institutions.find((r) => r.institutionId === "bb");
    expect(bb?.pendingCents).toBe(250_000);
  });

  it("avoids double-counting a bill with mixed-scope children and supports scope filtering", () => {
    const santanderBill = tx({
      id: "bill_santander",
      entryKind: "bill",
      type: "expense",
      amountCents: 300_000,
      categoryId: null,
      institutionId: "santander",
      paymentMethod: "credit_card",
      status: "pending",
      scope: "personal",
      occurredOn: "2026-03-10",
    });
    const zoho = tx({
      id: "zoho_yearly",
      type: "expense",
      amountCents: 100_000,
      categoryId: "potencia",
      institutionId: null,
      paymentMethod: "credit_card",
      status: "pending",
      scope: "company",
      recurrence: "yearly",
      parentId: "bill_santander",
      occurredOn: "2026-02-26",
    });
    const novaLoan = tx({
      id: "nova_1",
      type: "expense",
      amountCents: 200_000,
      categoryId: "housing",
      institutionId: "santander",
      paymentMethod: "credit_card",
      status: "pending",
      scope: "personal",
      installmentIndex: 1,
      installmentCount: 3,
      parentId: "bill_santander",
      occurredOn: "2026-03-01",
    });

    const all = buildFinanceReport({
      categories,
      institutions,
      transactions: [santanderBill, zoho, novaLoan],
      budgets: [],
      goals: [],
      query,
    });
    expect(all.overview.expenseCents).toBe(300_000);
    expect(all.scopeBreakdown.company.expenseCents).toBe(100_000);
    expect(all.scopeBreakdown.personal.expenseCents).toBe(200_000);
    expect(all.billSummaries.bill_santander).toEqual({
      billId: "bill_santander",
      childrenTotalCents: 300_000,
      effectiveTotalCents: 300_000,
      unitemizedCents: 0,
      childCount: 2,
    });
    expect(all.categoryRows.find((r) => r.categoryId === null)).toBeUndefined();
    expect(all.categoryRows.find((r) => r.categoryId === "potencia")?.actualCents).toBe(100_000);
    expect(all.categoryRows.find((r) => r.categoryId === "housing")?.actualCents).toBe(200_000);
    expect(all.institutions.find((r) => r.institutionId === "santander")?.pendingCents).toBe(
      300_000,
    );

    const companyOnly = buildFinanceReport({
      categories,
      institutions,
      transactions: [santanderBill, zoho, novaLoan],
      budgets: [],
      goals: [],
      query: { ...query, scope: "company" },
    });
    expect(companyOnly.overview.expenseCents).toBe(100_000);
    expect(companyOnly.ledger.map((r) => r.id).sort()).toEqual(["bill_santander", "zoho_yearly"]);
    expect(companyOnly.billSummaries.bill_santander.unitemizedCents).toBe(0);

    const february = buildFinanceReport({
      categories,
      institutions,
      transactions: [santanderBill, zoho, novaLoan],
      budgets: [],
      goals: [],
      query: { period: { kind: "month", yearMonth: "2026-02" }, scope: "all", asOf: "2026-02-28" },
    });
    expect(february.overview.expenseCents).toBe(0);
    expect(february.ledger).toHaveLength(0);
  });

  it("attributes only the unitemized remainder of a partially itemized bill", () => {
    const bill = tx({
      id: "bill_partial",
      entryKind: "bill",
      type: "expense",
      amountCents: 450_000,
      categoryId: null,
      institutionId: "santander",
      paymentMethod: "credit_card",
      status: "completed",
      scope: "personal",
    });
    const zoho = tx({
      id: "zoho_child",
      type: "expense",
      amountCents: 100_000,
      categoryId: "potencia",
      institutionId: "santander",
      paymentMethod: "credit_card",
      status: "pending",
      scope: "company",
      parentId: "bill_partial",
    });

    const all = buildFinanceReport({
      categories,
      institutions,
      transactions: [bill, zoho],
      budgets: [],
      goals: [],
      query,
    });
    expect(all.overview.expenseCents).toBe(450_000);
    expect(all.overview.paidExpenseCents).toBe(450_000);
    expect(all.overview.pendingExpenseCents).toBe(0);
    expect(all.scopeBreakdown.company.expenseCents).toBe(100_000);
    expect(all.scopeBreakdown.personal.expenseCents).toBe(350_000);
    expect(all.billSummaries.bill_partial).toEqual({
      billId: "bill_partial",
      childrenTotalCents: 100_000,
      effectiveTotalCents: 450_000,
      unitemizedCents: 350_000,
      childCount: 1,
    });

    const companyOnly = buildFinanceReport({
      categories,
      institutions,
      transactions: [bill, zoho],
      budgets: [],
      goals: [],
      query: { ...query, scope: "company" },
    });
    expect(companyOnly.overview.expenseCents).toBe(100_000);
    expect(companyOnly.billSummaries.bill_partial.unitemizedCents).toBe(350_000);
  });

  it("validates bill hierarchy and yearly recurrence in parseTransactionDraft", () => {
    const validBill = parseTransactionDraft({
      occurredOn: "2026-03-10",
      description: "Fatura Santander",
      type: "expense",
      entryKind: "bill",
      amountCents: 0,
      paymentMethod: "credit_card",
      status: "pending",
    });
    expect(validBill.entryKind).toBe("bill");
    expect(validBill.categoryId).toBeNull();
    expect(validBill.parentId).toBeNull();

    const validYearly = parseTransactionDraft({
      occurredOn: "2026-03-10",
      description: "Zoho Mail",
      categoryId: "potencia",
      type: "expense",
      amountCents: 100_000,
      paymentMethod: "credit_card",
      status: "pending",
      recurrence: "yearly",
      parentId: "bill_santander",
    });
    expect(validYearly.recurrence).toBe("yearly");
    expect(validYearly.parentId).toBe("bill_santander");

    expect(() =>
      parseTransactionDraft({
        occurredOn: "2026-03-10",
        description: "Receita fatura",
        type: "income",
        revenueStream: "salary",
        entryKind: "bill",
        amountCents: 1000,
        paymentMethod: "pix",
        status: "completed",
      }),
    ).toThrow(FinanceError);

    expect(() =>
      parseTransactionDraft({
        occurredOn: "2026-03-10",
        description: "Subfatura",
        type: "expense",
        entryKind: "bill",
        parentId: "bill_1",
        amountCents: 1000,
        paymentMethod: "credit_card",
        status: "pending",
      }),
    ).toThrow(FinanceError);

    expect(() =>
      parseTransactionDraft({
        occurredOn: "2026-03-10",
        description: "Sem categoria",
        type: "expense",
        entryKind: "transaction",
        amountCents: 1000,
        paymentMethod: "pix",
        status: "pending",
      }),
    ).toThrow(FinanceError);
  });
});
