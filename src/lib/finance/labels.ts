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
  transaction: "Lançamento",
  bill: "Fatura / conta",
};

export const RECURRENCE_LABEL: Record<Recurrence, string> = {
  none: "Sem recorrência",
  monthly: "Mensal",
  yearly: "Anual",
};

export const TX_TYPE_LABEL: Record<TxType, string> = {
  income: "Receita",
  expense: "Despesa",
  transfer: "Transferência",
  opening_balance: "Saldo inicial",
};

export const PAYMENT_LABEL: Record<PaymentMethod, string> = {
  credit_card: "Cartão de crédito",
  debit: "Débito ou saldo",
  pix: "PIX",
  ted: "TED ou transferência",
  boleto: "Boleto",
  other: "Outro",
};

export const STATUS_LABEL: Record<TxStatus, string> = {
  pending: "Pendente",
  completed: "Pago",
};

export const SCOPE_LABEL: Record<FinanceScope | "all", string> = {
  all: "Tudo",
  personal: "Pessoal",
  company: "Empresa",
};

export const STREAM_LABEL: Record<RevenueStream, string> = {
  salary: "Salário",
  freelance: "Freelance e extras",
  investments: "Investimentos e dividendos",
};

export const HEALTH_LABEL: Record<LineHealth | TotalHealth, string> = {
  on_track: "No alvo",
  over_budget: "Acima do orçamento",
  budget_exceeded: "Orçamento estourado",
};

export const GOAL_LABEL: Record<GoalStatus, string> = {
  upcoming: "Agendado",
  in_progress: "Em andamento",
  achieved: "Atingida",
  behind: "Abaixo da meta",
};

export const MONTH_LABEL = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
];
