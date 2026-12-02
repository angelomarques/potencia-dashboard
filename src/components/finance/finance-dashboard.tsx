"use client";

import { useMemo, useState } from "react";
import axios from "axios";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  ENTRY_KIND_LABEL,
  GOAL_LABEL,
  HEALTH_LABEL,
  MONTH_LABEL,
  PAYMENT_LABEL,
  RECURRENCE_LABEL,
  SCOPE_LABEL,
  STATUS_LABEL,
  STREAM_LABEL,
  TX_TYPE_LABEL,
} from "@/lib/finance/labels";
import { formatBrl, formatPercent, parseBrlToCents } from "@/lib/finance/money";
import {
  ENTRY_KINDS,
  RECURRENCES,
  type EntryKind,
  type FinanceScope,
  type FinanceScreen,
  type FinanceTransaction,
  type PaymentMethod,
  type Recurrence,
  type RevenueStream,
  type TxStatus,
  type TxType,
} from "@/lib/finance/types";

const METHODS = Object.keys(PAYMENT_LABEL) as PaymentMethod[];
const TYPES = Object.keys(TX_TYPE_LABEL) as TxType[];
const STATUSES = Object.keys(STATUS_LABEL) as TxStatus[];
const STREAMS = Object.keys(STREAM_LABEL) as RevenueStream[];

type FormState = {
  id: string | null;
  entryKind: EntryKind;
  parentId: string;
  occurredOn: string;
  description: string;
  amount: string;
  categoryId: string;
  type: TxType;
  institutionId: string;
  paymentMethod: PaymentMethod;
  status: TxStatus;
  notes: string;
  installmentIndex: string;
  installmentCount: string;
  recurrence: Recurrence;
  recurrenceEndOn: string;
  owedBack: string;
  owedBackPending: boolean;
  scope: FinanceScope;
  revenueStream: RevenueStream | "";
  transferDirection: "in" | "out" | "";
  expandInstallments: boolean;
};

function emptyForm(date: string): FormState {
  return {
    id: null,
    entryKind: "transaction",
    parentId: "",
    occurredOn: date,
    description: "",
    amount: "",
    categoryId: "",
    type: "expense",
    institutionId: "",
    paymentMethod: "pix",
    status: "pending",
    notes: "",
    installmentIndex: "",
    installmentCount: "",
    recurrence: "none",
    recurrenceEndOn: "",
    owedBack: "",
    owedBackPending: false,
    scope: "personal",
    revenueStream: "",
    transferDirection: "",
    expandInstallments: false,
  };
}

function formFrom(tx: FinanceTransaction): FormState {
  return {
    id: tx.id,
    entryKind: tx.entryKind,
    parentId: tx.parentId ?? "",
    occurredOn: tx.occurredOn,
    description: tx.description,
    amount: (tx.amountCents / 100).toFixed(2).replace(".", ","),
    categoryId: tx.categoryId ?? "",
    type: tx.type,
    institutionId: tx.institutionId ?? "",
    paymentMethod: tx.paymentMethod,
    status: tx.status,
    notes: tx.notes ?? "",
    installmentIndex: tx.installmentIndex == null ? "" : String(tx.installmentIndex),
    installmentCount: tx.installmentCount == null ? "" : String(tx.installmentCount),
    recurrence: tx.recurrence,
    recurrenceEndOn: tx.recurrenceEndOn ?? "",
    owedBack: tx.owedBackCents ? (tx.owedBackCents / 100).toFixed(2).replace(".", ",") : "",
    owedBackPending: tx.owedBackPending,
    scope: tx.scope,
    revenueStream: tx.revenueStream ?? "",
    transferDirection: tx.transferDirection ?? "",
    expandInstallments: false,
  };
}

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  const response = await axios.request<{ error?: string } & T>({
    method,
    url,
    data: body,
    withCredentials: true,
    validateStatus: () => true,
  });
  if (response.status >= 400) {
    throw new Error(response.data?.error || "Não foi possível salvar");
  }
  return response.data;
}

function shiftMonth(yearMonth: string, delta: number): string {
  const [year, month] = yearMonth.split("-").map(Number);
  const cursor = new Date(Date.UTC(year, month - 1 + delta, 1));
  const y = cursor.getUTCFullYear();
  const m = String(cursor.getUTCMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

function formatDateBr(isoDate: string): string {
  return isoDate.split("-").reverse().join("/");
}

function scheduleLabel(tx: FinanceTransaction): string | null {
  if (tx.installmentIndex && tx.installmentCount) {
    return `${tx.installmentIndex}/${tx.installmentCount}`;
  }
  if (tx.recurrence === "monthly") {
    return tx.recurrenceEndOn ? `mensal até ${formatDateBr(tx.recurrenceEndOn)}` : "mensal";
  }
  if (tx.recurrence === "yearly") {
    return tx.recurrenceEndOn ? `anual até ${formatDateBr(tx.recurrenceEndOn)}` : "anual";
  }
  return null;
}

export function FinanceDashboard({ initial }: { initial: FinanceScreen }) {
  const router = useRouter();
  const [screen, setScreen] = useState(initial);
  const [form, setForm] = useState<FormState>(() =>
    emptyForm(initial.report.query.asOf),
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [budgets, setBudgets] = useState<Record<string, string>>(() => {
    const month =
      initial.report.query.period.kind === "month"
        ? initial.report.query.period.yearMonth
        : initial.report.query.asOf.slice(0, 7);
    const next: Record<string, string> = {};
    for (const category of initial.categories) {
      const found = initial.budgets.find(
        (budget) => budget.categoryId === category.id && budget.yearMonth === month,
      );
      next[category.id] = found ? (found.amountCents / 100).toFixed(2).replace(".", ",") : "";
    }
    return next;
  });
  const period = screen.report.query.period;
  const month =
    period.kind === "month" ? period.yearMonth : screen.report.query.asOf.slice(0, 7);
  const scope = screen.report.query.scope;
  const year = Number(month.slice(0, 4));
  const monthNumber = Number(month.slice(5, 7));
  const goalMonth = screen.report.incomeGoals.months[monthNumber - 1];
  const [goalAmounts, setGoalAmounts] = useState<Record<RevenueStream, string>>({
    salary: goalMonth ? (goalMonth.salaryCents / 100).toFixed(2).replace(".", ",") : "",
    freelance: goalMonth ? (goalMonth.freelanceCents / 100).toFixed(2).replace(".", ",") : "",
    investments: goalMonth
      ? (goalMonth.investmentsCents / 100).toFixed(2).replace(".", ",")
      : "",
  });

  const query = useMemo(() => {
    const params = new URLSearchParams();
    if (period.kind === "year") params.set("year", period.year);
    else params.set("month", period.yearMonth);
    if (scope !== "all") params.set("scope", scope);
    return params.toString();
  }, [period, scope]);

  async function reload() {
    const next = await call<FinanceScreen>("GET", `/api/finance/overview?${query}`);
    setScreen(next);
    router.refresh();
  }

  async function run(task: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await task();
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha");
    } finally {
      setBusy(false);
    }
  }

  function payloadFromForm() {
    const amountCents =
      form.entryKind === "bill" && !form.amount.trim()
        ? 0
        : parseBrlToCents(form.amount);
    if (amountCents == null) throw new Error("Informe um valor em reais, como 12,34");
    const owed = form.owedBack.trim() ? parseBrlToCents(form.owedBack) : 0;
    if (owed == null) throw new Error("Valor a receber inválido");
    const installmentIndex = form.installmentIndex.trim()
      ? Number(form.installmentIndex)
      : null;
    const installmentCount = form.installmentCount.trim()
      ? Number(form.installmentCount)
      : null;
    const effectiveType = form.entryKind === "bill" ? "expense" : form.type;
    return {
      occurredOn: form.occurredOn,
      description: form.description,
      categoryId: form.categoryId || null,
      type: effectiveType,
      amountCents,
      institutionId: form.institutionId || null,
      paymentMethod: form.paymentMethod,
      status: form.status,
      notes: form.notes || null,
      installmentIndex,
      installmentCount,
      recurrence: form.recurrence,
      recurrenceEndOn: form.recurrence === "none" ? null : form.recurrenceEndOn || null,
      owedBackCents: owed,
      owedBackPending: form.owedBackPending && owed > 0,
      scope: form.scope,
      revenueStream: effectiveType === "income" ? form.revenueStream || null : null,
      transferDirection: effectiveType === "transfer" ? form.transferDirection || null : null,
      entryKind: form.entryKind,
      parentId:
        form.entryKind === "transaction" && effectiveType === "expense"
          ? form.parentId || null
          : null,
      expandInstallments: form.entryKind === "bill" ? false : form.expandInstallments,
    };
  }

  const categoryNameById = useMemo(
    () => new Map(screen.categories.map((category) => [category.id, category.name])),
    [screen.categories],
  );
  const bills = useMemo(
    () => screen.report.ledger.filter((tx) => tx.entryKind === "bill"),
    [screen.report.ledger],
  );
  const { topLevelLedger, childrenByParentId } = useMemo(() => {
    const billIds = new Set(bills.map((bill) => bill.id));
    const grouped = new Map<string, FinanceTransaction[]>();
    const topLevel: FinanceTransaction[] = [];
    for (const tx of screen.report.ledger) {
      if (tx.entryKind === "transaction" && tx.parentId && billIds.has(tx.parentId)) {
        const list = grouped.get(tx.parentId) ?? [];
        list.push(tx);
        grouped.set(tx.parentId, list);
      } else {
        topLevel.push(tx);
      }
    }
    return { topLevelLedger: topLevel, childrenByParentId: grouped };
  }, [bills, screen.report.ledger]);

  const overview = screen.report.overview;

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 p-4 md:p-6" data-testid="finance-screen">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Finanças</h1>
          <p className="text-sm text-muted-foreground">
            Pessoal e empresa. Os totais saem do livro caixa, em reais.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" asChild>
            <a href={`/financas?month=${shiftMonth(month, -1)}&scope=${scope}`}>Mês anterior</a>
          </Button>
          <span className="text-sm font-medium" data-testid="finance-month">
            {MONTH_LABEL[monthNumber - 1]} {year}
          </span>
          <Button variant="outline" size="sm" asChild>
            <a href={`/financas?month=${shiftMonth(month, 1)}&scope=${scope}`}>Próximo mês</a>
          </Button>
          <Button variant="outline" size="sm" asChild>
            <a href={`/financas?year=${year}&scope=${scope}`}>Ano</a>
          </Button>
        </div>
      </header>

      <div className="flex gap-2" data-testid="finance-scope">
        {(["all", "personal", "company"] as const).map((value) => (
          <Button key={value} size="sm" variant={scope === value ? "default" : "outline"} asChild>
            <a href={`/financas?${period.kind === "year" ? `year=${period.year}` : `month=${month}`}&scope=${value}`}>
              {SCOPE_LABEL[value]}
            </a>
          </Button>
        ))}
      </div>

      {!screen.storageConfigured ? (
        <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm">
          O banco ainda não está configurado neste ambiente.
        </p>
      ) : null}
      {error ? (
        <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700" data-testid="finance-error">
          {error}
        </p>
      ) : null}

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5" data-testid="finance-overview">
        <Metric label="Receitas" value={formatBrl(overview.incomeCents)} testId="finance-income" />
        <Metric
          label="Despesas"
          value={formatBrl(overview.expenseCents)}
          detail={`Pagas ${formatBrl(overview.paidExpenseCents)} · Pendentes ${formatBrl(overview.pendingExpenseCents)}`}
          testId="finance-expenses"
        />
        <Metric label="Saldo" value={formatBrl(overview.netCents)} testId="finance-net" />
        <Metric label="Taxa de poupança" value={formatPercent(overview.savingsRate)} testId="finance-savings" />
        <Metric label="Orçamento usado" value={formatPercent(overview.budgetUsed)} testId="finance-budget-used" />
      </section>

      <p className="text-sm text-muted-foreground" data-testid="finance-owed">
        A receber de reembolsos: {formatBrl(overview.owedBackCents)}. Saldos iniciais no período:{" "}
        {formatBrl(overview.openingBalanceCents)}. Pessoal {formatBrl(screen.report.scopeBreakdown.personal.netCents)} · Empresa{" "}
        {formatBrl(screen.report.scopeBreakdown.company.netCents)}.
      </p>

      <section className="grid gap-4 lg:grid-cols-2">
        <article className="rounded-xl border bg-card p-4" data-testid="finance-categories">
          <h2 className="mb-3 font-semibold">Despesas por categoria</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-muted-foreground">
                <tr>
                  <th className="py-1 pr-2">Categoria</th>
                  <th className="py-1 pr-2">Orçado</th>
                  <th className="py-1 pr-2">Real</th>
                  <th className="py-1">Parte</th>
                </tr>
              </thead>
              <tbody>
                {screen.report.categoryRows.map((row) => (
                  <tr key={row.categoryId ?? "none"} className="border-t">
                    <td className="py-1.5 pr-2">{row.name}</td>
                    <td className="py-1.5 pr-2">{formatBrl(row.budgetCents)}</td>
                    <td className="py-1.5 pr-2">{formatBrl(row.actualCents)}</td>
                    <td className="py-1.5">{formatPercent(row.shareOfExpenses)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </article>
        <article className="rounded-xl border bg-card p-4" data-testid="finance-institutions">
          <h2 className="mb-3 font-semibold">Bancos e carteiras</h2>
          <ul className="flex flex-col gap-3">
            {screen.report.institutions.map((row) => (
              <li key={row.institutionId ?? row.name} className="border-t pt-2 first:border-0 first:pt-0">
                <div className="flex items-baseline justify-between gap-2">
                  <strong className="text-sm">{row.name}</strong>
                  <span className="text-sm">{formatBrl(row.netCents)}</span>
                </div>
                <p className="text-xs text-muted-foreground">{row.roleNote}</p>
                <p className="text-xs text-muted-foreground">
                  Entradas {formatBrl(row.inflowCents)} · Saídas {formatBrl(row.cashOutCents)} · Pendente{" "}
                  {formatBrl(row.pendingCents)} · {formatPercent(row.activityShare)}
                </p>
              </li>
            ))}
          </ul>
        </article>
      </section>

      <section className="rounded-xl border bg-card p-4" data-testid="finance-ledger">
        <h2 className="mb-3 font-semibold">Livro caixa</h2>
        <form
          className="mb-4 grid gap-2 md:grid-cols-4"
          data-testid="finance-form"
          onSubmit={(event) => {
            event.preventDefault();
            void run(async () => {
              const body = payloadFromForm();
              if (form.id) {
                await call("PATCH", `/api/finance/transactions/${form.id}`, body);
              } else {
                await call("POST", "/api/finance/transactions", body);
              }
              setForm(emptyForm(form.occurredOn));
            });
          }}
        >
          <label className="text-xs font-medium">
            Tipo de registro
            <select
              className="mt-1 w-full rounded-md border px-2 py-1.5 text-sm"
              value={form.entryKind}
              onChange={(event) => {
                const nextKind = event.target.value as EntryKind;
                setForm({
                  ...form,
                  entryKind: nextKind,
                  type: nextKind === "bill" ? "expense" : form.type,
                  parentId: nextKind === "bill" ? "" : form.parentId,
                  expandInstallments: nextKind === "bill" ? false : form.expandInstallments,
                });
              }}
            >
              {ENTRY_KINDS.map((kind) => (
                <option key={kind} value={kind}>{ENTRY_KIND_LABEL[kind]}</option>
              ))}
            </select>
          </label>
          <label className="text-xs font-medium">
            Data
            <input className="mt-1 w-full rounded-md border px-2 py-1.5 text-sm" type="date" value={form.occurredOn} onChange={(event) => setForm({ ...form, occurredOn: event.target.value })} required />
          </label>
          <label className="text-xs font-medium md:col-span-2">
            Descrição
            <input className="mt-1 w-full rounded-md border px-2 py-1.5 text-sm" value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} required />
          </label>
          <label className="text-xs font-medium">
            Valor
            <input
              className="mt-1 w-full rounded-md border px-2 py-1.5 text-sm"
              inputMode="decimal"
              placeholder={form.entryKind === "bill" ? "0,00 (ou soma dos itens)" : "0,00"}
              value={form.amount}
              onChange={(event) => setForm({ ...form, amount: event.target.value })}
              required={form.entryKind !== "bill"}
            />
          </label>
          <label className="text-xs font-medium">
            Tipo
            <select
              className="mt-1 w-full rounded-md border px-2 py-1.5 text-sm disabled:opacity-60"
              disabled={form.entryKind === "bill"}
              value={form.entryKind === "bill" ? "expense" : form.type}
              onChange={(event) => {
                const nextType = event.target.value as TxType;
                setForm({
                  ...form,
                  type: nextType,
                  parentId: nextType === "expense" ? form.parentId : "",
                });
              }}
            >
              {TYPES.map((type) => (
                <option key={type} value={type}>{TX_TYPE_LABEL[type]}</option>
              ))}
            </select>
          </label>
          {form.entryKind === "transaction" && form.type === "expense" ? (
            <label className="text-xs font-medium">
              Pertence à fatura
              <select
                className="mt-1 w-full rounded-md border px-2 py-1.5 text-sm"
                value={form.parentId}
                onChange={(event) => {
                  const nextParentId = event.target.value;
                  const parentBill = bills.find((bill) => bill.id === nextParentId);
                  setForm({
                    ...form,
                    parentId: nextParentId,
                    status: parentBill ? parentBill.status : form.status,
                  });
                }}
              >
                <option value="">Nenhuma (avulso)</option>
                {bills.map((bill) => (
                  <option key={bill.id} value={bill.id}>
                    {bill.description} ({formatDateBr(bill.occurredOn)})
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <label className="text-xs font-medium">
            Categoria
            <select className="mt-1 w-full rounded-md border px-2 py-1.5 text-sm" value={form.categoryId} onChange={(event) => setForm({ ...form, categoryId: event.target.value })}>
              <option value="">Sem categoria</option>
              {screen.categories.map((category) => (
                <option key={category.id} value={category.id}>{category.name}</option>
              ))}
            </select>
          </label>
          <label className="text-xs font-medium">
            Instituição
            <select className="mt-1 w-full rounded-md border px-2 py-1.5 text-sm" value={form.institutionId} onChange={(event) => setForm({ ...form, institutionId: event.target.value })}>
              <option value="">Nenhuma</option>
              {screen.institutions.map((institution) => (
                <option key={institution.id} value={institution.id}>{institution.name}</option>
              ))}
            </select>
          </label>
          <label className="text-xs font-medium">
            Pagamento
            <select className="mt-1 w-full rounded-md border px-2 py-1.5 text-sm" value={form.paymentMethod} onChange={(event) => setForm({ ...form, paymentMethod: event.target.value as PaymentMethod })}>
              {METHODS.map((method) => (
                <option key={method} value={method}>{PAYMENT_LABEL[method]}</option>
              ))}
            </select>
          </label>
          <label className="text-xs font-medium">
            Status
            <select
              className="mt-1 w-full rounded-md border px-2 py-1.5 text-sm disabled:opacity-60"
              disabled={form.entryKind === "transaction" && Boolean(form.parentId)}
              value={form.status}
              onChange={(event) => setForm({ ...form, status: event.target.value as TxStatus })}
            >
              {STATUSES.map((status) => (
                <option key={status} value={status}>{STATUS_LABEL[status]}</option>
              ))}
            </select>
          </label>
          <label className="text-xs font-medium">
            Escopo
            <select className="mt-1 w-full rounded-md border px-2 py-1.5 text-sm" value={form.scope} onChange={(event) => setForm({ ...form, scope: event.target.value as FinanceScope })}>
              <option value="personal">Pessoal</option>
              <option value="company">Empresa</option>
            </select>
          </label>
          {form.type === "income" ? (
            <label className="text-xs font-medium">
              Fonte
              <select className="mt-1 w-full rounded-md border px-2 py-1.5 text-sm" value={form.revenueStream} onChange={(event) => setForm({ ...form, revenueStream: event.target.value as RevenueStream })}>
                <option value="">Escolha</option>
                {STREAMS.map((stream) => (
                  <option key={stream} value={stream}>{STREAM_LABEL[stream]}</option>
                ))}
              </select>
            </label>
          ) : null}
          {form.type === "transfer" ? (
            <label className="text-xs font-medium">
              Direção
              <select className="mt-1 w-full rounded-md border px-2 py-1.5 text-sm" value={form.transferDirection} onChange={(event) => setForm({ ...form, transferDirection: event.target.value as "in" | "out" })}>
                <option value="">Escolha</option>
                <option value="in">Entrada</option>
                <option value="out">Saída</option>
              </select>
            </label>
          ) : null}
          <label className="text-xs font-medium">
            Parcela
            <input className="mt-1 w-full rounded-md border px-2 py-1.5 text-sm" placeholder="1" value={form.installmentIndex} onChange={(event) => setForm({ ...form, installmentIndex: event.target.value })} />
          </label>
          <label className="text-xs font-medium">
            Total de parcelas
            <input className="mt-1 w-full rounded-md border px-2 py-1.5 text-sm" placeholder="3" value={form.installmentCount} onChange={(event) => setForm({ ...form, installmentCount: event.target.value })} />
          </label>
          <label className="text-xs font-medium">
            Recorrência
            <select
              className="mt-1 w-full rounded-md border px-2 py-1.5 text-sm"
              value={form.recurrence}
              onChange={(event) => {
                const nextRecurrence = event.target.value as Recurrence;
                setForm({
                  ...form,
                  recurrence: nextRecurrence,
                  recurrenceEndOn: nextRecurrence === "none" ? "" : form.recurrenceEndOn,
                });
              }}
            >
              {RECURRENCES.map((recurrence) => (
                <option key={recurrence} value={recurrence}>
                  {RECURRENCE_LABEL[recurrence]}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-medium">
            Fim da recorrência
            <input
              className="mt-1 w-full rounded-md border px-2 py-1.5 text-sm"
              type="date"
              value={form.recurrenceEndOn}
              onChange={(event) => {
                const nextEnd = event.target.value;
                setForm({
                  ...form,
                  recurrence:
                    form.recurrence === "none" && nextEnd ? "monthly" : form.recurrence,
                  recurrenceEndOn: nextEnd,
                });
              }}
            />
          </label>
          <label className="text-xs font-medium">
            A receber
            <input className="mt-1 w-full rounded-md border px-2 py-1.5 text-sm" placeholder="0,00" value={form.owedBack} onChange={(event) => setForm({ ...form, owedBack: event.target.value })} />
          </label>
          <label className="flex items-center gap-2 text-xs font-medium md:col-span-2">
            <input type="checkbox" checked={form.owedBackPending} onChange={(event) => setForm({ ...form, owedBackPending: event.target.checked })} />
            Reembolso ainda pendente
          </label>
          {form.entryKind === "transaction" ? (
            <label className="flex items-center gap-2 text-xs font-medium md:col-span-2">
              <input type="checkbox" checked={form.expandInstallments} onChange={(event) => setForm({ ...form, expandInstallments: event.target.checked })} />
              Gerar parcelas mensais
            </label>
          ) : null}
          <label className="text-xs font-medium md:col-span-4">
            Notas
            <input className="mt-1 w-full rounded-md border px-2 py-1.5 text-sm" value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} />
          </label>
          <div className="flex gap-2 md:col-span-4">
            <Button type="submit" disabled={busy} data-testid="finance-save">
              {form.id ? "Salvar lançamento" : "Adicionar lançamento"}
            </Button>
            {form.id ? (
              <Button type="button" variant="outline" onClick={() => setForm(emptyForm(form.occurredOn))}>
                Cancelar
              </Button>
            ) : null}
          </div>
        </form>
        <ul className="flex flex-col gap-2" data-testid="finance-transactions">
          {topLevelLedger.map((tx) => {
            if (tx.entryKind === "bill") {
              const summary = screen.report.billSummaries[tx.id];
              const children = childrenByParentId.get(tx.id) ?? [];
              const effectiveTotal = summary ? summary.effectiveTotalCents : tx.amountCents;
              const childCount = summary ? summary.childCount : children.length;
              const hasBreakdown = Boolean(summary && summary.unitemizedCents > 0 && children.length > 0);
              return (
                <li key={tx.id} className="rounded-lg border p-3 text-sm" data-testid={`finance-tx-${tx.id}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-medium">
                        <span className="mr-1.5 rounded bg-muted px-1.5 py-0.5 text-xs font-medium">
                          Fatura
                        </span>
                        {tx.description}{" "}
                        <span className="font-normal text-muted-foreground">
                          {formatDateBr(tx.occurredOn)} · {STATUS_LABEL[tx.status]} · {childCount}{" "}
                          {childCount === 1 ? "item" : "itens"}
                          {hasBreakdown && summary
                            ? ` · ${formatBrl(summary.childrenTotalCents)} detalhados · ${formatBrl(summary.unitemizedCents)} não detalhados`
                            : ""}
                          {tx.owedBackPending ? ` · a receber ${formatBrl(tx.owedBackCents)}` : ""}
                        </span>
                      </p>
                      {tx.notes ? <p className="text-xs text-muted-foreground">{tx.notes}</p> : null}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{formatBrl(-effectiveTotal)}</span>
                      {tx.status === "pending" ? (
                        <Button size="sm" variant="outline" disabled={busy} onClick={() => void run(() => call("POST", `/api/finance/transactions/${tx.id}/pay`, {}))}>
                          Marcar pago
                        </Button>
                      ) : null}
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          setForm({
                            ...emptyForm(tx.occurredOn),
                            entryKind: "transaction",
                            type: "expense",
                            parentId: tx.id,
                            institutionId: tx.institutionId ?? "",
                            paymentMethod: tx.paymentMethod,
                            status: tx.status,
                          })
                        }
                      >
                        + Adicionar item
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => setForm(formFrom(tx))}>Editar</Button>
                      <Button size="sm" variant="outline" disabled={busy} onClick={() => void run(() => call("DELETE", `/api/finance/transactions/${tx.id}`))}>
                        Excluir
                      </Button>
                    </div>
                  </div>
                  {children.length > 0 ? (
                    <ul className="mt-2 flex flex-col gap-2 border-l-2 pl-3">
                      {children.map((child) => {
                        const childSchedule = scheduleLabel(child);
                        const categoryName = child.categoryId
                          ? categoryNameById.get(child.categoryId)
                          : null;
                        return (
                          <li key={child.id} className="flex flex-wrap items-center justify-between gap-2 text-sm" data-testid={`finance-tx-${child.id}`}>
                            <div>
                              <p className="font-medium">
                                {child.description}{" "}
                                <span className="ml-1 rounded bg-muted px-1.5 py-0.5 text-xs font-normal">
                                  {SCOPE_LABEL[child.scope]}
                                </span>
                                <span className="font-normal text-muted-foreground">
                                  {categoryName ? ` · ${categoryName}` : ""}
                                  {childSchedule ? ` · ${childSchedule}` : ""}
                                  {child.owedBackPending
                                    ? ` · a receber ${formatBrl(child.owedBackCents)}`
                                    : ""}
                                </span>
                              </p>
                              {child.notes ? (
                                <p className="text-xs text-muted-foreground">{child.notes}</p>
                              ) : null}
                            </div>
                            <div className="flex items-center gap-2">
                              <span>{formatBrl(-child.amountCents)}</span>
                              <Button size="sm" variant="outline" onClick={() => setForm(formFrom(child))}>
                                Editar
                              </Button>
                              <Button size="sm" variant="outline" disabled={busy} onClick={() => void run(() => call("DELETE", `/api/finance/transactions/${child.id}`))}>
                                Excluir
                              </Button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  ) : null}
                </li>
              );
            }

            const schedule = scheduleLabel(tx);
            return (
              <li key={tx.id} className="flex flex-wrap items-center justify-between gap-2 border-t pt-2 text-sm" data-testid={`finance-tx-${tx.id}`}>
                <div>
                  <p className="font-medium">
                    {tx.description}{" "}
                    <span className="font-normal text-muted-foreground">
                      {formatDateBr(tx.occurredOn)} · {TX_TYPE_LABEL[tx.type]} · {STATUS_LABEL[tx.status]}
                      {schedule ? ` · ${schedule}` : ""}
                      {tx.owedBackPending ? ` · a receber ${formatBrl(tx.owedBackCents)}` : ""}
                    </span>
                  </p>
                  {tx.notes ? <p className="text-xs text-muted-foreground">{tx.notes}</p> : null}
                </div>
                <div className="flex items-center gap-2">
                  <span>{formatBrl(tx.type === "expense" ? -tx.amountCents : tx.amountCents)}</span>
                  {tx.status === "pending" ? (
                    <Button size="sm" variant="outline" disabled={busy} onClick={() => void run(() => call("POST", `/api/finance/transactions/${tx.id}/pay`, {}))}>
                      Marcar pago
                    </Button>
                  ) : null}
                  <Button size="sm" variant="outline" onClick={() => setForm(formFrom(tx))}>Editar</Button>
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => void run(() => call("DELETE", `/api/finance/transactions/${tx.id}`))}>
                    Excluir
                  </Button>
                </div>
              </li>
            );
          })}
          {topLevelLedger.length === 0 ? (
            <li className="text-sm text-muted-foreground">Nenhum lançamento neste período.</li>
          ) : null}
        </ul>
      </section>

      <section className="rounded-xl border bg-card p-4" data-testid="finance-budget">
        <h2 className="mb-3 font-semibold">Orçado e realizado</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-muted-foreground">
              <tr>
                <th className="py-1 pr-2">Categoria</th>
                <th className="py-1 pr-2">Orçado no mês</th>
                <th className="py-1 pr-2">Real</th>
                <th className="py-1 pr-2">Variação</th>
                <th className="py-1 pr-2">Uso</th>
                <th className="py-1">Situação</th>
              </tr>
            </thead>
            <tbody>
              {screen.report.categoryRows.map((row) => (
                <tr key={`budget-${row.categoryId ?? "none"}`} className="border-t">
                  <td className="py-1.5 pr-2">{row.name}</td>
                  <td className="py-1.5 pr-2">
                    {row.categoryId ? (
                      <input
                        className="w-28 rounded-md border px-2 py-1"
                        value={budgets[row.categoryId] ?? ""}
                        onChange={(event) =>
                          setBudgets({ ...budgets, [row.categoryId as string]: event.target.value })
                        }
                      />
                    ) : (
                      formatBrl(row.budgetCents)
                    )}
                  </td>
                  <td className="py-1.5 pr-2">{formatBrl(row.actualCents)}</td>
                  <td className="py-1.5 pr-2">{formatBrl(row.varianceCents)}</td>
                  <td className="py-1.5 pr-2">{formatPercent(row.usedRatio)}</td>
                  <td className="py-1.5">{HEALTH_LABEL[row.health]}</td>
                </tr>
              ))}
              <tr className="border-t font-medium">
                <td className="py-1.5 pr-2">Total</td>
                <td className="py-1.5 pr-2">{formatBrl(screen.report.categoryTotal.budgetCents)}</td>
                <td className="py-1.5 pr-2">{formatBrl(screen.report.categoryTotal.actualCents)}</td>
                <td className="py-1.5 pr-2">{formatBrl(screen.report.categoryTotal.varianceCents)}</td>
                <td className="py-1.5 pr-2">{formatPercent(screen.report.categoryTotal.usedRatio)}</td>
                <td className="py-1.5">{HEALTH_LABEL[screen.report.categoryTotal.health]}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <Button
          className="mt-3"
          size="sm"
          disabled={busy || period.kind !== "month"}
          onClick={() =>
            void run(async () => {
              const items = screen.categories.map((category) => {
                const raw = budgets[category.id]?.trim() ?? "";
                const amountCents = raw ? parseBrlToCents(raw) : 0;
                if (amountCents == null) throw new Error(`Orçamento inválido em ${category.name}`);
                return { categoryId: category.id, amountCents };
              });
              await call("PUT", "/api/finance/budgets", { yearMonth: month, items });
            })
          }
        >
          Salvar orçamento do mês
        </Button>
      </section>

      <section className="rounded-xl border bg-card p-4" data-testid="finance-goals">
        <h2 className="mb-3 font-semibold">Metas de receita {year}</h2>
        <div className="mb-3 grid gap-2 md:grid-cols-3">
          {STREAMS.map((stream) => (
            <label key={stream} className="text-xs font-medium">
              {STREAM_LABEL[stream]} em {MONTH_LABEL[monthNumber - 1]}
              <input
                className="mt-1 w-full rounded-md border px-2 py-1.5 text-sm"
                value={goalAmounts[stream]}
                onChange={(event) => setGoalAmounts({ ...goalAmounts, [stream]: event.target.value })}
              />
            </label>
          ))}
        </div>
        <Button
          size="sm"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              const kept = screen.goals.filter((goal) => goal.month !== monthNumber);
              const items = [
                ...kept.map((goal) => ({
                  month: goal.month,
                  stream: goal.stream,
                  amountCents: goal.amountCents,
                })),
                ...STREAMS.map((stream) => {
                  const raw = goalAmounts[stream].trim();
                  const amountCents = raw ? parseBrlToCents(raw) : 0;
                  if (amountCents == null) throw new Error("Meta inválida");
                  return { month: monthNumber, stream, amountCents };
                }),
              ];
              await call("PUT", "/api/finance/income-goals", { year, items });
            })
          }
        >
          Salvar metas do mês
        </Button>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-muted-foreground">
              <tr>
                <th className="py-1 pr-2">Mês</th>
                <th className="py-1 pr-2">Meta</th>
                <th className="py-1 pr-2">Realizado</th>
                <th className="py-1 pr-2">Folga</th>
                <th className="py-1 pr-2">Atingido</th>
                <th className="py-1">Situação</th>
              </tr>
            </thead>
            <tbody>
              {screen.report.incomeGoals.months.map((row) => (
                <tr key={row.month} className="border-t">
                  <td className="py-1.5 pr-2">{MONTH_LABEL[row.month - 1]}</td>
                  <td className="py-1.5 pr-2">{formatBrl(row.targetCents)}</td>
                  <td className="py-1.5 pr-2">{formatBrl(row.actualCents)}</td>
                  <td className="py-1.5 pr-2">{formatBrl(row.gapCents)}</td>
                  <td className="py-1.5 pr-2">{formatPercent(row.achievedRatio)}</td>
                  <td className="py-1.5">{GOAL_LABEL[row.status]}</td>
                </tr>
              ))}
              <tr className="border-t font-medium">
                <td className="py-1.5 pr-2">Ano</td>
                <td className="py-1.5 pr-2">{formatBrl(screen.report.incomeGoals.annual.targetCents)}</td>
                <td className="py-1.5 pr-2">{formatBrl(screen.report.incomeGoals.annual.actualCents)}</td>
                <td className="py-1.5 pr-2">{formatBrl(screen.report.incomeGoals.annual.gapCents)}</td>
                <td className="py-1.5 pr-2">{formatPercent(screen.report.incomeGoals.annual.achievedRatio)}</td>
                <td className="py-1.5">{GOAL_LABEL[screen.report.incomeGoals.annual.status]}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className="grid gap-4 md:grid-cols-2" data-testid="finance-directories">
        <Directory
          title="Categorias"
          rows={screen.categories.map((category) => ({ id: category.id, name: category.name, note: "" }))}
          withNote={false}
          busy={busy}
          onCreate={(name) => run(() => call("POST", "/api/finance/categories", { name }))}
          onRename={(id, name) => run(() => call("PATCH", `/api/finance/categories/${id}`, { name }))}
          onDelete={(id) => run(() => call("DELETE", `/api/finance/categories/${id}`))}
        />
        <Directory
          title="Instituições"
          rows={screen.institutions.map((institution) => ({
            id: institution.id,
            name: institution.name,
            note: institution.roleNote,
          }))}
          withNote
          busy={busy}
          onCreate={(name, note) =>
            run(() => call("POST", "/api/finance/institutions", { name, roleNote: note ?? "" }))
          }
          onRename={(id, name, note) =>
            run(() => call("PATCH", `/api/finance/institutions/${id}`, { name, roleNote: note ?? "" }))
          }
          onDelete={(id) => run(() => call("DELETE", `/api/finance/institutions/${id}`))}
        />
      </section>
    </div>
  );
}

function Metric({
  label,
  value,
  detail,
  testId,
}: {
  label: string;
  value: string;
  detail?: string;
  testId: string;
}) {
  return (
    <article className="rounded-xl border bg-card p-3" data-testid={testId}>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-lg font-semibold">{value}</p>
      {detail ? <p className="text-xs text-muted-foreground">{detail}</p> : null}
    </article>
  );
}

function Directory({
  title,
  rows,
  withNote,
  busy,
  onCreate,
  onRename,
  onDelete,
}: {
  title: string;
  rows: { id: string; name: string; note: string }[];
  withNote: boolean;
  busy: boolean;
  onCreate: (name: string, note?: string) => void;
  onRename: (id: string, name: string, note?: string) => void;
  onDelete: (id: string) => void;
}) {
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  return (
    <article className="rounded-xl border bg-card p-4">
      <h2 className="mb-3 font-semibold">{title}</h2>
      <ul className="mb-3 flex flex-col gap-2">
        {rows.map((row) => (
          <DirectoryRow key={row.id} row={row} withNote={withNote} busy={busy} onRename={onRename} onDelete={onDelete} />
        ))}
      </ul>
      <form
        className="flex flex-col gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          onCreate(name, note);
          setName("");
          setNote("");
        }}
      >
        <input className="rounded-md border px-2 py-1.5 text-sm" placeholder="Nome" value={name} onChange={(event) => setName(event.target.value)} required />
        {withNote ? (
          <input className="rounded-md border px-2 py-1.5 text-sm" placeholder="Função desta conta" value={note} onChange={(event) => setNote(event.target.value)} />
        ) : null}
        <Button type="submit" size="sm" variant="outline" disabled={busy}>
          Adicionar
        </Button>
      </form>
    </article>
  );
}

function DirectoryRow({
  row,
  withNote,
  busy,
  onRename,
  onDelete,
}: {
  row: { id: string; name: string; note: string };
  withNote: boolean;
  busy: boolean;
  onRename: (id: string, name: string, note?: string) => void;
  onDelete: (id: string) => void;
}) {
  const [name, setName] = useState(row.name);
  const [note, setNote] = useState(row.note);
  return (
    <li className="flex flex-col gap-1 border-t pt-2 text-sm first:border-0 first:pt-0">
      <input className="rounded-md border px-2 py-1" value={name} onChange={(event) => setName(event.target.value)} />
      {withNote ? (
        <input className="rounded-md border px-2 py-1 text-xs" value={note} onChange={(event) => setNote(event.target.value)} />
      ) : null}
      <div className="flex gap-2">
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => onRename(row.id, name, note)}>
          Renomear
        </Button>
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => onDelete(row.id)}>
          Excluir
        </Button>
      </div>
    </li>
  );
}
