import type {
  EntryKind,
  FinanceScope,
  GoalStatus,
  LineHealth,
  PaymentMethod,
  Recurrence,
  RevenueStream,
  TotalHealth,
  TxStatus,
  TxType,
} from "./types";

export const ENTRY_KIND_LABEL: Record<EntryKind, string> = {
  transaction: "Transaction",
  bill: "Bill / statement",
};

export const RECURRENCE_LABEL: Record<Recurrence, string> = {
  none: "None",
  monthly: "Monthly",
  yearly: "Yearly",
};

export const TX_TYPE_LABEL: Record<TxType, string> = {
  income: "Income",
  expense: "Expense",
  transfer: "Transfer",
  opening_balance: "Opening balance",
};

export const PAYMENT_LABEL: Record<PaymentMethod, string> = {
  credit_card: "Credit card",
  debit: "Debit or balance",
  pix: "PIX",
  ted: "TED or wire transfer",
  boleto: "Boleto",
  other: "Other",
};

export const STATUS_LABEL: Record<TxStatus, string> = {
  pending: "Pending",
  completed: "Paid",
};

export const SCOPE_LABEL: Record<FinanceScope | "all", string> = {
  all: "All",
  personal: "Personal",
  company: "Company",
};

export const STREAM_LABEL: Record<RevenueStream, string> = {
  salary: "Salary",
  freelance: "Freelance & extras",
  investments: "Investments & dividends",
};

export const HEALTH_LABEL: Record<LineHealth | TotalHealth, string> = {
  on_track: "On track",
  over_budget: "Over budget",
  budget_exceeded: "Budget exceeded",
};

export const GOAL_LABEL: Record<GoalStatus, string> = {
  upcoming: "Upcoming",
  in_progress: "In progress",
  achieved: "Achieved",
  behind: "Behind target",
};

export const MONTH_LABEL = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
