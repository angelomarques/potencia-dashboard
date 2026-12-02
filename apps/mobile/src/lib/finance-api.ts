import axios from "axios";
import { API_BASE_URL } from "./api";

export type FinanceTransaction = {
  id: string;
  occurredOn: string;
  description: string;
  type: "income" | "expense" | "transfer" | "opening_balance";
  amountCents: number;
  status: "pending" | "completed";
  notes: string | null;
  installmentIndex: number | null;
  installmentCount: number | null;
  owedBackPending: boolean;
  owedBackCents: number;
  categoryId: string | null;
  institutionId: string | null;
  paymentMethod: string;
  scope: "personal" | "company";
  revenueStream: "salary" | "freelance" | "investments" | null;
  transferDirection: "in" | "out" | null;
  recurrence: "none" | "monthly" | "yearly";
  recurrenceEndOn: string | null;
  entryKind?: "transaction" | "bill";
  parentId?: string | null;
};

export type FinanceScreen = {
  storageConfigured: boolean;
  categories: { id: string; name: string }[];
  institutions: { id: string; name: string; roleNote: string }[];
  budgets: { categoryId: string; yearMonth: string; amountCents: number }[];
  goals: { month: number; stream: string; amountCents: number }[];
  report: {
    query: {
      period: { kind: "month"; yearMonth: string } | { kind: "year"; year: string };
      scope: "all" | "personal" | "company";
      asOf: string;
    };
    overview: {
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
      openingBalanceCents: number;
      savingsRate: number;
      budgetUsed: number;
      owedBackCents: number;
    };
    scopeBreakdown: {
      personal: { netCents: number };
      company: { netCents: number };
    };
    categoryRows: {
      categoryId: string | null;
      name: string;
      budgetCents: number;
      actualCents: number;
      varianceCents: number;
      usedRatio: number;
      health: "on_track" | "over_budget" | "budget_exceeded";
      shareOfExpenses: number;
    }[];
    categoryTotal: { health: "on_track" | "budget_exceeded"; actualCents: number };
    institutions: {
      institutionId: string | null;
      name: string;
      roleNote: string;
      inflowCents: number;
      cashOutCents: number;
      pendingCents: number;
      netCents: number;
      activityShare: number;
    }[];
    incomeGoals: {
      months: {
        month: number;
        targetCents: number;
        actualCents: number;
        gapCents: number;
        achievedRatio: number;
        status: "upcoming" | "in_progress" | "achieved" | "behind";
      }[];
      annual: { targetCents: number; actualCents: number; status: string };
    };
    billSummaries?: Record<
      string,
      {
        billId: string;
        childrenTotalCents: number;
        effectiveTotalCents: number;
        unitemizedCents: number;
        childCount: number;
      }
    >;
    pendingBills: FinanceTransaction[];
    ledger: FinanceTransaction[];
  };
};

export type FinanceResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: number; error: string };

async function request<T>(
  cookieHeader: string,
  method: string,
  path: string,
  body?: unknown,
): Promise<FinanceResult<T>> {
  try {
    const response = await axios.request<T & { error?: string }>({
      baseURL: API_BASE_URL,
      url: path,
      method,
      data: body,
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        Origin: API_BASE_URL,
        ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      },
      withCredentials: true,
      validateStatus: () => true,
    });
    if (response.status >= 400) {
      return {
        ok: false,
        status: response.status,
        error: response.data?.error || `Request failed (${response.status})`,
      };
    }
    return { ok: true, data: response.data };
  } catch (error: unknown) {
    return {
      ok: false,
      status: 0,
      error: error instanceof Error ? error.message : `Unable to connect to ${API_BASE_URL}`,
    };
  }
}

export function fetchFinance(cookieHeader: string, month: string, scope: string) {
  const params = new URLSearchParams({ month, scope });
  return request<FinanceScreen>(cookieHeader, "GET", `/api/finance/overview?${params}`);
}

export function createFinanceTransaction(cookieHeader: string, body: Record<string, unknown>) {
  return request<{ transactions: { id: string }[] }>(
    cookieHeader,
    "POST",
    "/api/finance/transactions",
    body,
  );
}

export function updateFinanceTransaction(
  cookieHeader: string,
  id: string,
  body: Record<string, unknown>,
) {
  return request<{ transaction: { id: string } }>(
    cookieHeader,
    "PATCH",
    `/api/finance/transactions/${id}`,
    body,
  );
}

export function deleteFinanceTransaction(cookieHeader: string, id: string) {
  return request<{ ok: boolean }>(cookieHeader, "DELETE", `/api/finance/transactions/${id}`);
}

export function payFinanceTransaction(
  cookieHeader: string,
  id: string,
  amountCents?: number,
) {
  return request<{ transaction: { id: string } }>(
    cookieHeader,
    "POST",
    `/api/finance/transactions/${id}/pay`,
    amountCents != null ? { amountCents } : {},
  );
}

export function formatBrl(cents: number): string {
  const negative = cents < 0;
  const abs = Math.abs(Math.trunc(cents));
  const reais = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, "0");
  const grouped = String(reais).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${negative ? "-" : ""}R$ ${grouped},${frac}`;
}

export function formatPercent(ratio: number): string {
  const value = ratio * 100;
  const negative = value < 0;
  const abs = Math.abs(value);
  const [whole, frac] = abs.toFixed(1).split(".");
  return `${negative ? "-" : ""}${whole},${frac}%`;
}

export function parseBrlToCents(raw: string): number | null {
  const trimmed = raw.trim().replace(/\s/g, "").replace(/^R\$/i, "");
  if (!trimmed || trimmed.startsWith("-")) return null;
  let normalized = trimmed;
  if (trimmed.includes(",") && trimmed.includes(".")) {
    normalized = trimmed.replace(/\./g, "").replace(",", ".");
  } else if (trimmed.includes(",")) {
    normalized = trimmed.replace(",", ".");
  }
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null;
  const [reais, frac = ""] = normalized.split(".");
  const cents = Number(reais) * 100 + Number(frac.padEnd(2, "0"));
  if (!Number.isSafeInteger(cents)) return null;
  return cents;
}

export function currentMonth(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
  }).format(now);
}
