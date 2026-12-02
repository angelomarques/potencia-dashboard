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
        createdAt: 1,
        updatedAt: 1,
      },
    ]);

    const html = renderToStaticMarkup(<FinanceDashboard initial={screen} />);
    expect(html).toContain("Recebidas R$ 4.000,00 · Previstas R$ 0,00");
    expect(html).toContain("Saldo líquido estimado do mês");
    expect(html).toContain("Realizado R$ 4.000,00 · Estimativa do mês (receitas menos despesas)");
    expect(html).toContain("Saldo geral estimado");
    expect(html).toContain("Atual realizado R$ 5.500,00 · Meses anteriores R$ 1.000,00 · Inicial R$ 500,00");
    expect(html).toContain('data-testid="finance-pending-bills"');
    expect(html).toContain('data-testid="finance-pending-bill-bill_1"');
    expect(html).toContain("1 conta · Total R$ 1.200,00");
    expect(html).toContain("12/03/2026 · Moradia · Banco do Brasil · Boleto · 2/12");
    expect(html).toContain("Marcar pago");
  });

  it("renders year labels and empty pending bills state", () => {
    const screen = makeScreen({ kind: "year", year: "2026" }, []);
    const html = renderToStaticMarkup(<FinanceDashboard initial={screen} />);
    expect(html).toContain("Saldo líquido estimado do ano");
    expect(html).toContain("Estimativa do ano (receitas menos despesas)");
    expect(html).toContain("0 contas · Total R$ 0,00");
    expect(html).toContain("Nenhuma conta pendente neste ano.");
  });
});
