export const TX_TYPES = [
  "income",
  "expense",
  "transfer",
  "opening_balance",
] as const;
export type TxType = (typeof TX_TYPES)[number];

export const PAYMENT_METHODS = [
  "credit_card",
  "debit",
  "pix",
  "ted",
  "boleto",
  "other",
] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const TX_STATUSES = ["pending", "completed"] as const;
export type TxStatus = (typeof TX_STATUSES)[number];

export const FINANCE_SCOPES = ["personal", "company"] as const;
export type FinanceScope = (typeof FINANCE_SCOPES)[number];

export const REVENUE_STREAMS = ["salary", "freelance", "investments"] as const;
export type RevenueStream = (typeof REVENUE_STREAMS)[number];

export const ENTRY_KINDS = ["transaction", "bill"] as const;
export type EntryKind = (typeof ENTRY_KINDS)[number];

export const RECURRENCES = ["none", "monthly", "yearly"] as const;
export type Recurrence = (typeof RECURRENCES)[number];

export const TRANSFER_DIRECTIONS = ["in", "out"] as const;
export type TransferDirection = (typeof TRANSFER_DIRECTIONS)[number];

export const GOAL_STATUSES = [
  "upcoming",
  "in_progress",
  "achieved",
  "behind",
] as const;
export type GoalStatus = (typeof GOAL_STATUSES)[number];

export const LINE_HEALTH = ["on_track", "over_budget"] as const;
export type LineHealth = (typeof LINE_HEALTH)[number];

export const TOTAL_HEALTH = ["on_track", "budget_exceeded"] as const;
export type TotalHealth = (typeof TOTAL_HEALTH)[number];

export type FinanceCategory = {
  id: string;
  name: string;
  sortOrder: number;
  createdAt: number;
  updatedAt: number;
};

export type FinanceInstitution = {
  id: string;
  name: string;
  roleNote: string;
  sortOrder: number;
  createdAt: number;
  updatedAt: number;
};

export type FinanceProjectSummary = {
  id: string;
  slug: string;
  name: string;
};

export type FinanceProjectIncome = {
  id: string;
  projectId: string;
  projectSlug: string;
  projectName: string;
  description: string;
  amountCents: number;
  startOn: string;
  endOn: string;
  monthCount: number;
  totalAmountCents: number;
  scope: FinanceScope;
  revenueStream: RevenueStream;
  institutionId: string | null;
  paymentMethod: PaymentMethod;
  notes: string | null;
  receivedCount: number;
  pendingCount: number;
  receivedCents: number;
  pendingCents: number;
  createdAt: number;
  updatedAt: number;
};

export type ProjectIncomeDraft = {
  projectId: string;
  description: string | null;
  amountCents: number;
  startOn: string;
  monthCount: number;
  scope: FinanceScope;
  revenueStream: RevenueStream;
  institutionId: string | null;
  paymentMethod: PaymentMethod;
  notes: string | null;
};

export type FinanceTransaction = {
  id: string;
  occurredOn: string;
  description: string;
  categoryId: string | null;
  type: TxType;
  amountCents: number;
  institutionId: string | null;
  paymentMethod: PaymentMethod;
  status: TxStatus;
  notes: string | null;
  installmentIndex: number | null;
  installmentCount: number | null;
  recurrence: Recurrence;
  recurrenceEndOn: string | null;
  owedBackCents: number;
  owedBackPending: boolean;
  scope: FinanceScope;
  revenueStream: RevenueStream | null;
  transferDirection: TransferDirection | null;
  entryKind: EntryKind;
  parentId: string | null;
  projectId: string | null;
  projectIncomeId: string | null;
  createdAt: number;
  updatedAt: number;
};

export type FinanceBudget = {
  id: string;
  categoryId: string;
  yearMonth: string;
  amountCents: number;
};

export type FinanceIncomeGoal = {
  id: string;
  year: number;
  month: number;
  stream: RevenueStream;
  amountCents: number;
};

export type FinancePeriod =
  | { kind: "month"; yearMonth: string }
  | { kind: "year"; year: string };

export type FinanceQuery = {
  period: FinancePeriod;
  scope: FinanceScope | "all";
  asOf: string;
  projectId?: string | null;
};

export type TransactionDraft = {
  occurredOn: string;
  description: string;
  categoryId: string | null;
  type: TxType;
  amountCents: number;
  institutionId: string | null;
  paymentMethod: PaymentMethod;
  status: TxStatus;
  notes: string | null;
  installmentIndex: number | null;
  installmentCount: number | null;
  recurrence: Recurrence;
  recurrenceEndOn: string | null;
  owedBackCents: number;
  owedBackPending: boolean;
  scope: FinanceScope;
  revenueStream: RevenueStream | null;
  transferDirection: TransferDirection | null;
  entryKind: EntryKind;
  parentId: string | null;
  projectId: string | null;
  expandInstallments: boolean;
};

export type ScopeTotals = {
  incomeCents: number;
  expenseCents: number;
  netCents: number;
};

export type ScopeBalanceMap = {
  personal: number;
  company: number;
};

export type PriorYearBalance = {
  estimated: ScopeBalanceMap;
  realized: ScopeBalanceMap;
};

export type FinanceOverview = {
  incomeCents: number;
  receivedIncomeCents: number;
  pendingIncomeCents: number;
  expenseCents: number;
  paidExpenseCents: number;
  pendingExpenseCents: number;
  netCents: number;
  realizedNetCents: number;
  priorBalanceCents: number;
  overallBalanceCents: number;
  realizedOverallBalanceCents: number;
  savingsRate: number;
  budgetCents: number;
  budgetUsed: number;
  owedBackCents: number;
  openingBalanceCents: number;
};

export type CategoryRow = {
  categoryId: string | null;
  name: string;
  budgetCents: number;
  actualCents: number;
  varianceCents: number;
  usedRatio: number;
  health: LineHealth | TotalHealth;
  shareOfExpenses: number;
  shareOfBudget: number;
};

export type InstitutionActivityRow = {
  institutionId: string | null;
  name: string;
  roleNote: string;
  inflowCents: number;
  cashOutCents: number;
  pendingCents: number;
  netCents: number;
  activityShare: number;
};

export type IncomeMonthRow = {
  year: number;
  month: number;
  salaryCents: number;
  freelanceCents: number;
  investmentsCents: number;
  targetCents: number;
  actualCents: number;
  gapCents: number;
  achievedRatio: number;
  status: GoalStatus;
};

export type IncomeGoalReport = {
  year: number;
  months: IncomeMonthRow[];
  annual: IncomeMonthRow;
};

export type BillSummary = {
  billId: string;
  childrenTotalCents: number;
  effectiveTotalCents: number;
  unitemizedCents: number;
  childCount: number;
};

export type FinanceReport = {
  query: FinanceQuery;
  overview: FinanceOverview;
  scopeBreakdown: { personal: ScopeTotals; company: ScopeTotals };
  categoryRows: CategoryRow[];
  categoryTotal: CategoryRow;
  institutions: InstitutionActivityRow[];
  institutionTotal: InstitutionActivityRow & { unattributedCents: number };
  incomeGoals: IncomeGoalReport;
  billSummaries: Record<string, BillSummary>;
  pendingBills: FinanceTransaction[];
  ledger: FinanceTransaction[];
};

export type FinanceScreen = {
  storageConfigured: boolean;
  categories: FinanceCategory[];
  institutions: FinanceInstitution[];
  projects: FinanceProjectSummary[];
  projectIncomes: FinanceProjectIncome[];
  budgets: FinanceBudget[];
  goals: FinanceIncomeGoal[];
  report: FinanceReport;
};

export class FinanceError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "FinanceError";
    this.status = status;
  }
}
