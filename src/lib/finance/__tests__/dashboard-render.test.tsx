import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

import { FinanceDashboard } from "@/components/finance/finance-dashboard";
import { buildFinanceReport } from "../summary";
import type { FinanceScreen, FinanceTransaction } from "../types";

function makeScreen(
  period: FinanceScreen["report"]["query"]["period"],
  transactions: FinanceTransaction[],
): FinanceScreen {
  const categories = [
    { id: "cat_housing", name: "Moradia", sortOrder: 0, createdAt: 1, updatedAt: 1 },
  ];
  const institutions = [
    { id: "ins_bb", name: "Banco do Brasil", roleNote: "Conta", sortOrder: 0, createdAt: 1, updatedAt: 1 },
  ];
  return {
    storageConfigured: true,
    categories,
    institutions,
    budgets: [],
    goals: [],
    report: buildFinanceReport({
      categories,
      institutions,
      transactions,
      budgets: [],
      goals: [],
      query: { period, scope: "all", asOf: "2026-03-15" },
      priorYearBalance: {
        estimated: { personal: 100_000, company: 0 },
        realized: { personal: 100_000, company: 0 },
      },
    }),
  };
}

describe("FinanceDashboard rendering", () => {
  it("renders estimated vs realized cards and pending bills in month view", () => {
    const screen = makeScreen({ kind: "month", yearMonth: "2026-03" }, [
      {
        id: "open_1",
        occurredOn: "2026-03-01",
        description: "Saldo inicial",
        categoryId: null,
        type: "opening_balance",
        amountCents: 50_000,
        institutionId: null,
        paymentMethod: "ted",
        status: "completed",
        notes: null,
        installmentIndex: null,
        installmentCount: null,
        recurrence: "none",
        recurrenceEndOn: null,
        owedBackCents: 0,
        owedBackPending: false,
        scope: "personal",
        revenueStream: null,
        transferDirection: null,
        entryKind: "transaction",
        parentId: null,
        createdAt: 1,
        updatedAt: 1,
      },
      {
        id: "inc_1",
        occurredOn: "2026-03-05",
        description: "Salário",
        categoryId: null,
        type: "income",
        amountCents: 400_000,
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
        revenueStream: "salary",
        transferDirection: null,
        entryKind: "transaction",
        parentId: null,
        createdAt: 1,
        updatedAt: 1,
      },
      {
        id: "bill_1",
        occurredOn: "2026-03-12",
        description: "Aluguel",
        categoryId: "cat_housing",
        type: "expense",
        amountCents: 120_000,
        institutionId: "ins_bb",
        paymentMethod: "boleto",
        status: "pending",
        notes: null,
        installmentIndex: 2,
        installmentCount: 12,
        recurrence: "monthly",
        recurrenceEndOn: null,
        owedBackCents: 0,
        owedBackPending: false,
        scope: "personal",
        revenueStream: null,
        transferDirection: null,
        entryKind: "transaction",
        parentId: null,
        createdAt: 1,
        updatedAt: 1,
      },
    ]);

    const html = renderToStaticMarkup(<FinanceDashboard initial={screen} />);
    expect(html).toContain("Received R$ 4.000,00 · Expected R$ 0,00");
    expect(html).toContain("Estimated monthly net balance");
    expect(html).toContain("Realized R$ 4.000,00 · Monthly estimate (income minus expenses)");
    expect(html).toContain("Estimated overall balance");
    expect(html).toContain("Realized to date R$ 5.500,00 · Prior months R$ 1.000,00 · Opening R$ 500,00");
    expect(html).toContain('data-testid="finance-pending-bills"');
    expect(html).toContain('data-testid="finance-pending-bill-bill_1"');
    expect(html).toContain("1 bill · Total R$ 1.200,00");
    expect(html).toContain("12/03/2026 · Moradia · Banco do Brasil · Boleto · 2/12");
    expect(html).toContain("Mark paid");
  });

  it("renders year labels and empty pending bills state", () => {
    const screen = makeScreen({ kind: "year", year: "2026" }, []);
    const html = renderToStaticMarkup(<FinanceDashboard initial={screen} />);
    expect(html).toContain("Estimated annual net balance");
    expect(html).toContain("Annual estimate (income minus expenses)");
    expect(html).toContain("0 bills · Total R$ 0,00");
    expect(html).toContain("No pending bills this year.");
  });

  it("renders consolidated bills with nested items in English without duplicating pay controls", () => {
    const screen = makeScreen({ kind: "month", yearMonth: "2026-03" }, [
      {
        id: "bill_santander",
        occurredOn: "2026-03-10",
        description: "Santander bill",
        categoryId: null,
        type: "expense",
        amountCents: 300_000,
        institutionId: "ins_bb",
        paymentMethod: "credit_card",
        status: "pending",
        notes: null,
        installmentIndex: null,
        installmentCount: null,
        recurrence: "none",
        recurrenceEndOn: null,
        owedBackCents: 0,
        owedBackPending: false,
        scope: "personal",
        revenueStream: null,
        transferDirection: null,
        entryKind: "bill",
        parentId: null,
        createdAt: 1,
        updatedAt: 1,
      },
      {
        id: "zoho_child",
        occurredOn: "2026-02-27",
        description: "Zoho Mail",
        categoryId: "cat_housing",
        type: "expense",
        amountCents: 100_000,
        institutionId: null,
        paymentMethod: "credit_card",
        status: "pending",
        notes: null,
        installmentIndex: null,
        installmentCount: null,
        recurrence: "yearly",
        recurrenceEndOn: null,
        owedBackCents: 0,
        owedBackPending: false,
        scope: "company",
        revenueStream: null,
        transferDirection: null,
        entryKind: "transaction",
        parentId: "bill_santander",
        createdAt: 2,
        updatedAt: 2,
      },
    ]);

    const html = renderToStaticMarkup(<FinanceDashboard initial={screen} />);
    expect(html).toContain("1 bill · Total R$ 3.000,00");
    expect(html).toContain('data-testid="finance-pending-bill-bill_santander"');
    expect(html).not.toContain('data-testid="finance-pending-bill-zoho_child"');
    expect(html).toContain("10/03/2026 · Pending · 1 item · R$ 1.000,00 itemized · R$ 2.000,00 unitemized");
    expect(html).not.toContain("Zoho Mail");
    expect(html).not.toContain('data-testid="finance-bill-child-zoho_child"');
    expect(html).toContain('data-testid="finance-bill-toggle-bill_santander"');
    expect(html).toContain("+ Add item");
    expect(html).toContain("Entry kind");
    expect(html).toContain("Parent bill");
    expect(html).toContain("Recurrence");
    expect(html.match(/Mark paid/g)).toHaveLength(2);
  });
});
