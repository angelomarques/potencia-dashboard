import { monthKey } from "./money";
import type {
  BillSummary,
  CategoryRow,
  FinanceBudget,
  FinanceCategory,
  FinanceIncomeGoal,
  FinanceInstitution,
  FinanceOverview,
  FinanceQuery,
  FinanceReport,
  FinanceScope,
  FinanceTransaction,
  GoalStatus,
  IncomeGoalReport,
  IncomeMonthRow,
  InstitutionActivityRow,
  LineHealth,
  PriorYearBalance,
  RevenueStream,
  ScopeBalanceMap,
  ScopeTotals,
  TotalHealth,
} from "./types";

export type FinanceReportInput = {
  categories: FinanceCategory[];
  institutions: FinanceInstitution[];
  transactions: FinanceTransaction[];
  budgets: FinanceBudget[];
  goals: FinanceIncomeGoal[];
  query: FinanceQuery;
  priorYearBalance?: PriorYearBalance;
};

function inPeriod(occurredOn: string, query: FinanceQuery): boolean {
  if (query.period.kind === "month") {
    return occurredOn.slice(0, 7) === query.period.yearMonth;
  }
  return occurredOn.slice(0, 4) === query.period.year;
}

function scopeOk(scope: FinanceScope, query: FinanceQuery): boolean {
  return query.scope === "all" || query.scope === scope;
}

function projectOk(projectId: string | null, query: FinanceQuery): boolean {
  return !query.projectId || projectId === query.projectId;
}

function reportYear(query: FinanceQuery): number {
  if (query.period.kind === "year") return Number(query.period.year);
  return Number(query.period.yearMonth.slice(0, 4));
}

function budgetMatches(yearMonth: string, query: FinanceQuery): boolean {
  if (query.period.kind === "month") return yearMonth === query.period.yearMonth;
  return yearMonth.startsWith(query.period.year);
}

function usedRatio(budget: number, actual: number): number {
  if (budget === 0) return 0;
  return actual / budget;
}

function lineHealth(budget: number, actual: number): LineHealth {
  if (actual > budget) return "over_budget";
  return "on_track";
}

function totalHealth(budget: number, actual: number): TotalHealth {
  if (actual > budget) return "budget_exceeded";
  return "on_track";
}

function achievedRatio(target: number, actual: number): number {
  if (target === 0) return actual === 0 ? 0 : 1;
  return actual / target;
}

function goalStatus(
  key: string,
  asOfMonth: string,
  target: number,
  actual: number,
): GoalStatus {
  if (key > asOfMonth) return "upcoming";
  if (key === asOfMonth) return "in_progress";
  if (target === 0 && actual === 0) return "upcoming";
  if (actual >= target) return "achieved";
  return "behind";
}

function annualStatus(
  year: number,
  asOf: string,
  target: number,
  actual: number,
): GoalStatus {
  const asOfYear = Number(asOf.slice(0, 4));
  if (year > asOfYear) return "upcoming";
  if (year === asOfYear) return "in_progress";
  if (target === 0 && actual === 0) return "upcoming";
  if (actual >= target) return "achieved";
  return "behind";
}

type CashEffect = { inflow: number; cashOut: number; pending: number };

function cashEffect(tx: FinanceTransaction): CashEffect {
  switch (tx.type) {
    case "income":
      if (tx.status === "completed") {
        return { inflow: tx.amountCents, cashOut: 0, pending: 0 };
      }
      return { inflow: 0, cashOut: 0, pending: 0 };
    case "opening_balance":
      if (tx.status === "completed") {
        return { inflow: tx.amountCents, cashOut: 0, pending: 0 };
      }
      return { inflow: 0, cashOut: 0, pending: 0 };
    case "expense":
      if (tx.status === "completed") {
        return { inflow: 0, cashOut: tx.amountCents, pending: 0 };
      }
      return { inflow: 0, cashOut: 0, pending: tx.amountCents };
    case "transfer":
      if (tx.status === "pending") {
        return { inflow: 0, cashOut: 0, pending: tx.amountCents };
      }
      if (tx.transferDirection === "in") {
        return { inflow: tx.amountCents, cashOut: 0, pending: 0 };
      }
      return { inflow: 0, cashOut: tx.amountCents, pending: 0 };
    default: {
      const unreachable: never = tx.type;
      return unreachable;
    }
  }
}

function emptyScope(): ScopeTotals {
  return { incomeCents: 0, expenseCents: 0, netCents: 0 };
}

function scopeBalance(
  balance: ScopeBalanceMap | undefined,
  scope: FinanceQuery["scope"],
): number {
  if (!balance) return 0;
  if (scope === "personal") return balance.personal;
  if (scope === "company") return balance.company;
  return balance.personal + balance.company;
}

function balanceDelta(tx: FinanceTransaction, realizedOnly: boolean): number {
  if (realizedOnly && tx.status !== "completed") return 0;
  switch (tx.type) {
    case "income":
      return tx.amountCents;
    case "opening_balance":
      return tx.status === "completed" ? tx.amountCents : 0;
    case "expense":
      return -tx.amountCents;
    case "transfer":
      return 0;
    default: {
      const unreachable: never = tx.type;
      throw new Error(unreachable);
    }
  }
}

function categoryRow(
  categoryId: string | null,
  name: string,
  budgetCents: number,
  actualCents: number,
  expenseTotal: number,
  budgetTotal: number,
  health: LineHealth | TotalHealth,
): CategoryRow {
  return {
    categoryId,
    name,
    budgetCents,
    actualCents,
    varianceCents: budgetCents - actualCents,
    usedRatio: usedRatio(budgetCents, actualCents),
    health,
    shareOfExpenses: expenseTotal === 0 ? 0 : actualCents / expenseTotal,
    shareOfBudget: budgetTotal === 0 ? 0 : budgetCents / budgetTotal,
  };
}

function streamTarget(
  goals: FinanceIncomeGoal[],
  year: number,
  month: number,
  stream: RevenueStream,
): number {
  return goals
    .filter((goal) => goal.year === year && goal.month === month && goal.stream === stream)
    .reduce((sum, goal) => sum + goal.amountCents, 0);
}

function buildIncomeGoals(
  yearTxs: FinanceTransaction[],
  goals: FinanceIncomeGoal[],
  year: number,
  asOf: string,
): IncomeGoalReport {
  const asOfMonth = asOf.slice(0, 7);
  const months: IncomeMonthRow[] = [];
  for (let month = 1; month <= 12; month += 1) {
    const key = monthKey(year, month);
    const income = yearTxs.filter(
      (tx) => tx.type === "income" && tx.occurredOn.slice(0, 7) === key,
    );
    const salaryCents = streamTarget(goals, year, month, "salary");
    const freelanceCents = streamTarget(goals, year, month, "freelance");
    const investmentsCents = streamTarget(goals, year, month, "investments");
    const targetCents = salaryCents + freelanceCents + investmentsCents;
    const actualSalary = income
      .filter((tx) => tx.revenueStream === "salary")
      .reduce((sum, tx) => sum + tx.amountCents, 0);
    const actualFreelance = income
      .filter((tx) => tx.revenueStream === "freelance")
      .reduce((sum, tx) => sum + tx.amountCents, 0);
    const actualInvestments = income
      .filter((tx) => tx.revenueStream === "investments")
      .reduce((sum, tx) => sum + tx.amountCents, 0);
    const actualCents = actualSalary + actualFreelance + actualInvestments;
    months.push({
      year,
      month,
      salaryCents,
      freelanceCents,
      investmentsCents,
      targetCents,
      actualCents,
      gapCents: targetCents - actualCents,
      achievedRatio: achievedRatio(targetCents, actualCents),
      status: goalStatus(key, asOfMonth, targetCents, actualCents),
    });
  }
  const annualBase = months.reduce(
    (sum, row) => ({
      salaryCents: sum.salaryCents + row.salaryCents,
      freelanceCents: sum.freelanceCents + row.freelanceCents,
      investmentsCents: sum.investmentsCents + row.investmentsCents,
      targetCents: sum.targetCents + row.targetCents,
      actualCents: sum.actualCents + row.actualCents,
    }),
    {
      salaryCents: 0,
      freelanceCents: 0,
      investmentsCents: 0,
      targetCents: 0,
      actualCents: 0,
    },
  );
  const annual: IncomeMonthRow = {
    year,
    month: 0,
    ...annualBase,
    gapCents: annualBase.targetCents - annualBase.actualCents,
    achievedRatio: achievedRatio(annualBase.targetCents, annualBase.actualCents),
    status: annualStatus(year, asOf, annualBase.targetCents, annualBase.actualCents),
  };
  return { year, months, annual };
}

type ResolvedEntries = {
  accountingLines: FinanceTransaction[];
  billSummariesById: Map<string, BillSummary>;
  billsById: Map<string, FinanceTransaction>;
  childrenByBillId: Map<string, FinanceTransaction[]>;
};

function resolveEffectiveEntries(transactions: FinanceTransaction[]): ResolvedEntries {
  const billsById = new Map<string, FinanceTransaction>();
  for (const tx of transactions) {
    if (tx.entryKind === "bill") billsById.set(tx.id, tx);
  }

  const childrenByBillId = new Map<string, FinanceTransaction[]>();
  const accountingLines: FinanceTransaction[] = [];

  for (const tx of transactions) {
    if (tx.entryKind === "bill") continue;
    const parent = tx.parentId ? billsById.get(tx.parentId) : undefined;
    if (parent) {
      const siblings = childrenByBillId.get(parent.id) ?? [];
      siblings.push(tx);
      childrenByBillId.set(parent.id, siblings);
      accountingLines.push({
        ...tx,
        status: parent.status,
        occurredOn: parent.occurredOn,
        institutionId: tx.institutionId ?? parent.institutionId,
      });
      continue;
    }
    accountingLines.push(tx);
  }

  const billSummariesById = new Map<string, BillSummary>();
  for (const bill of billsById.values()) {
    const children = childrenByBillId.get(bill.id) ?? [];
    const childrenTotalCents = children.reduce((sum, child) => sum + child.amountCents, 0);
    const unitemizedCents = Math.max(0, bill.amountCents - childrenTotalCents);
    const effectiveTotalCents = Math.max(bill.amountCents, childrenTotalCents);
    billSummariesById.set(bill.id, {
      billId: bill.id,
      childrenTotalCents,
      effectiveTotalCents,
      unitemizedCents,
      childCount: children.length,
    });
    if (unitemizedCents > 0) {
      accountingLines.push({
        ...bill,
        amountCents: unitemizedCents,
      });
    }
  }

  return { accountingLines, billSummariesById, billsById, childrenByBillId };
}

function effectiveOccurredOn(
  tx: FinanceTransaction,
  billsById: Map<string, FinanceTransaction>,
): string {
  const parent = tx.parentId ? billsById.get(tx.parentId) : undefined;
  return parent ? parent.occurredOn : tx.occurredOn;
}

export function buildFinanceReport(input: FinanceReportInput): FinanceReport {
  const { query } = input;
  const year = reportYear(query);
  const { accountingLines, billSummariesById, billsById, childrenByBillId } =
    resolveEffectiveEntries(input.transactions);
  const yearTxs = accountingLines.filter(
    (tx) =>
      tx.occurredOn.startsWith(String(year)) &&
      scopeOk(tx.scope, query) &&
      projectOk(tx.projectId, query),
  );
  const periodTxs = accountingLines.filter(
    (tx) =>
      inPeriod(tx.occurredOn, query) &&
      scopeOk(tx.scope, query) &&
      projectOk(tx.projectId, query),
  );
  const periodAllScopes = accountingLines.filter(
    (tx) => inPeriod(tx.occurredOn, query) && projectOk(tx.projectId, query),
  );

  const overview: FinanceOverview = {
    incomeCents: 0,
    receivedIncomeCents: 0,
    pendingIncomeCents: 0,
    expenseCents: 0,
    paidExpenseCents: 0,
    pendingExpenseCents: 0,
    netCents: 0,
    realizedNetCents: 0,
    priorBalanceCents: 0,
    overallBalanceCents: 0,
    realizedOverallBalanceCents: 0,
    savingsRate: 0,
    budgetCents: 0,
    budgetUsed: 0,
    owedBackCents: 0,
    openingBalanceCents: 0,
  };

  const actualByCategory = new Map<string, number>();
  for (const tx of periodTxs) {
    if (tx.owedBackPending) overview.owedBackCents += tx.owedBackCents;
    switch (tx.type) {
      case "income":
        overview.incomeCents += tx.amountCents;
        if (tx.status === "pending") overview.pendingIncomeCents += tx.amountCents;
        else overview.receivedIncomeCents += tx.amountCents;
        break;
      case "expense":
        overview.expenseCents += tx.amountCents;
        if (tx.status === "completed") overview.paidExpenseCents += tx.amountCents;
        else overview.pendingExpenseCents += tx.amountCents;
        if (tx.categoryId) {
          actualByCategory.set(
            tx.categoryId,
            (actualByCategory.get(tx.categoryId) ?? 0) + tx.amountCents,
          );
        }
        break;
      case "opening_balance":
        if (tx.status === "completed") overview.openingBalanceCents += tx.amountCents;
        break;
      case "transfer":
        break;
      default: {
        const unreachable: never = tx.type;
        throw new Error(unreachable);
      }
    }
  }
  let priorBalanceCents = scopeBalance(input.priorYearBalance?.estimated, query.scope);
  let realizedPriorBalanceCents = scopeBalance(input.priorYearBalance?.realized, query.scope);
  if (query.period.kind === "month") {
    const targetMonth = query.period.yearMonth;
    for (const tx of yearTxs) {
      if (tx.occurredOn.slice(0, 7) < targetMonth) {
        priorBalanceCents += balanceDelta(tx, false);
        realizedPriorBalanceCents += balanceDelta(tx, true);
      }
    }
  }
  overview.netCents = overview.incomeCents - overview.expenseCents;
  overview.realizedNetCents = overview.receivedIncomeCents - overview.paidExpenseCents;
  overview.priorBalanceCents = priorBalanceCents;
  overview.overallBalanceCents =
    priorBalanceCents + overview.openingBalanceCents + overview.netCents;
  overview.realizedOverallBalanceCents =
    realizedPriorBalanceCents + overview.openingBalanceCents + overview.realizedNetCents;
  overview.savingsRate =
    overview.incomeCents === 0 ? 0 : overview.netCents / overview.incomeCents;

  const budgetByCategory = new Map<string, number>();
  for (const budget of input.budgets) {
    if (!budgetMatches(budget.yearMonth, query)) continue;
    overview.budgetCents += budget.amountCents;
    budgetByCategory.set(
      budget.categoryId,
      (budgetByCategory.get(budget.categoryId) ?? 0) + budget.amountCents,
    );
  }
  overview.budgetUsed = usedRatio(overview.budgetCents, overview.expenseCents);

  const categories = [...input.categories].sort(
    (a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, "pt-BR"),
  );
  const categoryRows = categories.map((category) => {
    const budgetCents = budgetByCategory.get(category.id) ?? 0;
    const actualCents = actualByCategory.get(category.id) ?? 0;
    return categoryRow(
      category.id,
      category.name,
      budgetCents,
      actualCents,
      overview.expenseCents,
      overview.budgetCents,
      lineHealth(budgetCents, actualCents),
    );
  });
  const uncategorized = periodTxs
    .filter((tx) => tx.type === "expense" && !tx.categoryId)
    .reduce((sum, tx) => sum + tx.amountCents, 0);
  if (uncategorized > 0) {
    categoryRows.push(
      categoryRow(
        null,
        "Uncategorized",
        0,
        uncategorized,
        overview.expenseCents,
        overview.budgetCents,
        lineHealth(0, uncategorized),
      ),
    );
  }
  const categoryTotal = categoryRow(
    null,
    "Total",
    overview.budgetCents,
    overview.expenseCents,
    overview.expenseCents,
    overview.budgetCents,
    totalHealth(overview.budgetCents, overview.expenseCents),
  );

  const institutions = [...input.institutions].sort(
    (a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, "pt-BR"),
  );
  const effects = new Map<string, CashEffect>();
  let unattributedCents = 0;
  for (const tx of periodTxs) {
    const effect = cashEffect(tx);
    const activity = effect.cashOut + effect.pending;
    if (!tx.institutionId) {
      unattributedCents += activity;
      continue;
    }
    const current = effects.get(tx.institutionId) ?? { inflow: 0, cashOut: 0, pending: 0 };
    current.inflow += effect.inflow;
    current.cashOut += effect.cashOut;
    current.pending += effect.pending;
    effects.set(tx.institutionId, current);
  }
  const attributedActivity = [...effects.values()].reduce(
    (sum, effect) => sum + effect.cashOut + effect.pending,
    0,
  );
  const institutionRows: InstitutionActivityRow[] = institutions.map((institution) => {
    const effect = effects.get(institution.id) ?? { inflow: 0, cashOut: 0, pending: 0 };
    const activity = effect.cashOut + effect.pending;
    return {
      institutionId: institution.id,
      name: institution.name,
      roleNote: institution.roleNote,
      inflowCents: effect.inflow,
      cashOutCents: effect.cashOut,
      pendingCents: effect.pending,
      netCents: effect.inflow - effect.cashOut,
      activityShare: attributedActivity === 0 ? 0 : activity / attributedActivity,
    };
  });
  const institutionTotal = {
    institutionId: null,
    name: "Total",
    roleNote: "",
    inflowCents: institutionRows.reduce((sum, row) => sum + row.inflowCents, 0),
    cashOutCents: institutionRows.reduce((sum, row) => sum + row.cashOutCents, 0),
    pendingCents: institutionRows.reduce((sum, row) => sum + row.pendingCents, 0),
    netCents: institutionRows.reduce((sum, row) => sum + row.netCents, 0),
    activityShare: attributedActivity === 0 ? 0 : 1,
    unattributedCents,
  };

  const scopeBreakdown = {
    personal: emptyScope(),
    company: emptyScope(),
  };
  for (const tx of periodAllScopes) {
    const bucket = scopeBreakdown[tx.scope];
    if (tx.type === "income") bucket.incomeCents += tx.amountCents;
    if (tx.type === "expense") bucket.expenseCents += tx.amountCents;
  }
  scopeBreakdown.personal.netCents =
    scopeBreakdown.personal.incomeCents - scopeBreakdown.personal.expenseCents;
  scopeBreakdown.company.netCents =
    scopeBreakdown.company.incomeCents - scopeBreakdown.company.expenseCents;

  const ledger = input.transactions
    .filter((tx) => {
      if (tx.entryKind === "bill") {
        const billMatches =
          inPeriod(tx.occurredOn, query) &&
          scopeOk(tx.scope, query) &&
          projectOk(tx.projectId, query);
        const childMatches = (childrenByBillId.get(tx.id) ?? []).some(
          (child) =>
            inPeriod(tx.occurredOn, query) &&
            scopeOk(child.scope, query) &&
            projectOk(child.projectId, query),
        );
        return billMatches || childMatches;
      }
      return (
        inPeriod(effectiveOccurredOn(tx, billsById), query) &&
        scopeOk(tx.scope, query) &&
        projectOk(tx.projectId, query)
      );
    })
    .sort((a, b) => {
      const dateA = effectiveOccurredOn(a, billsById);
      const dateB = effectiveOccurredOn(b, billsById);
      if (dateA !== dateB) return dateA < dateB ? 1 : -1;
      return b.createdAt - a.createdAt;
    });

  const billSummaries: Record<string, BillSummary> = {};
  for (const tx of ledger) {
    if (tx.entryKind !== "bill") continue;
    const summary = billSummariesById.get(tx.id);
    if (summary) billSummaries[tx.id] = summary;
  }

  const pendingBills = input.transactions
    .filter((tx) => {
      if (tx.type !== "expense" || tx.status !== "pending") return false;
      if (tx.entryKind === "bill") {
        const summary = billSummariesById.get(tx.id);
        const ownPortionMatches =
          inPeriod(tx.occurredOn, query) &&
          scopeOk(tx.scope, query) &&
          projectOk(tx.projectId, query) &&
          (!summary || summary.childCount === 0 || summary.unitemizedCents > 0);
        const childMatches = (childrenByBillId.get(tx.id) ?? []).some(
          (child) =>
            inPeriod(tx.occurredOn, query) &&
            scopeOk(child.scope, query) &&
            projectOk(child.projectId, query),
        );
        return ownPortionMatches || childMatches;
      }
      if (tx.parentId && billsById.has(tx.parentId)) return false;
      return (
        inPeriod(tx.occurredOn, query) &&
        scopeOk(tx.scope, query) &&
        projectOk(tx.projectId, query)
      );
    })
    .map((tx) => {
      if (tx.entryKind !== "bill") return tx;
      const summary = billSummariesById.get(tx.id);
      return summary ? { ...tx, amountCents: summary.effectiveTotalCents } : tx;
    })
    .sort((a, b) => {
      if (a.occurredOn !== b.occurredOn) return a.occurredOn < b.occurredOn ? -1 : 1;
      return a.createdAt - b.createdAt;
    });

  return {
    query,
    overview,
    scopeBreakdown,
    categoryRows,
    categoryTotal,
    institutions: institutionRows,
    institutionTotal,
    incomeGoals: buildIncomeGoals(yearTxs, input.goals, year, query.asOf),
    billSummaries,
    pendingBills,
    ledger,
  };
}
