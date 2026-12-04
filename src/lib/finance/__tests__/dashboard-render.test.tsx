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
  overrides: Partial<Pick<FinanceScreen, "projects" | "projectIncomes">> = {},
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
    projects: overrides.projects ?? [],
    projectIncomes: overrides.projectIncomes ?? [],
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
        projectId: null,
        projectIncomeId: null,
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
        projectId: null,
        projectIncomeId: null,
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
        projectId: null,
        projectIncomeId: null,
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
        projectId: null,
        projectIncomeId: null,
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
        projectId: null,
        projectIncomeId: null,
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

  it("renders project filter, recurring project income schedule, and project badge on linked income", () => {
    const screen = makeScreen(
      { kind: "month", yearMonth: "2026-05" },
      [
        {
          id: "tx_proj_1",
          occurredOn: "2026-05-10",
          description: "Lawa retainer",
          categoryId: null,
          type: "income",
          amountCents: 500_000,
          institutionId: null,
          paymentMethod: "pix",
          status: "pending",
          notes: null,
          installmentIndex: 1,
          installmentCount: 6,
          recurrence: "monthly",
          recurrenceEndOn: "2026-10-10",
          owedBackCents: 0,
          owedBackPending: false,
          scope: "company",
          revenueStream: "freelance",
          transferDirection: null,
          entryKind: "transaction",
          parentId: null,
          projectId: "app_lawa",
          projectIncomeId: "pinc_1",
          createdAt: 1,
          updatedAt: 1,
        },
      ],
      {
        projects: [{ id: "app_lawa", slug: "lawa", name: "Lawa" }],
        projectIncomes: [
          {
            id: "pinc_1",
            projectId: "app_lawa",
            projectSlug: "lawa",
            projectName: "Lawa",
            description: "Lawa retainer",
            amountCents: 500_000,
            startOn: "2026-05-10",
            endOn: "2026-10-10",
            monthCount: 6,
            totalAmountCents: 3_000_000,
            scope: "company",
            revenueStream: "freelance",
            institutionId: null,
            paymentMethod: "pix",
            notes: null,
            receivedCount: 0,
            pendingCount: 6,
            receivedCents: 0,
            pendingCents: 3_000_000,
            createdAt: 1,
            updatedAt: 1,
          },
        ],
      },
    );

    const html = renderToStaticMarkup(<FinanceDashboard initial={screen} />);
    expect(html).toContain('data-testid="finance-project-filter"');
    expect(html).toContain('data-testid="finance-project-incomes"');
    expect(html).toContain('data-testid="finance-project-income-pinc_1"');
    expect(html).toContain('data-testid="finance-tx-project-tx_proj_1"');
    expect(html).toContain("Lawa retainer");
    expect(html).toContain("R$ 5.000,00/mo · 6 months");
    expect(html).toContain("0/6 received");
    expect(html).toContain("Mark received");
  });
});
