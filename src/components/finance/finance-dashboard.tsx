"use client";

import type React from "react";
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
import { addMonths, formatBrl, formatPercent, parseBrlToCents } from "@/lib/finance/money";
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
  projectId: string;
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

function centsToInput(cents: number): string {
  return (cents / 100).toFixed(2).replace(".", ",");
}

function emptyForm(date: string, defaultProjectId = ""): FormState {
  return {
    id: null,
    entryKind: "transaction",
    parentId: "",
    projectId: defaultProjectId,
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
    projectId: tx.projectId ?? "",
    occurredOn: tx.occurredOn,
    description: tx.description,
    amount: centsToInput(tx.amountCents),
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
    owedBack: tx.owedBackCents ? centsToInput(tx.owedBackCents) : "",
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
    throw new Error(response.data?.error || "Could not save");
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
    return tx.recurrenceEndOn ? `monthly until ${formatDateBr(tx.recurrenceEndOn)}` : "monthly";
  }
  if (tx.recurrence === "yearly") {
    return tx.recurrenceEndOn ? `yearly until ${formatDateBr(tx.recurrenceEndOn)}` : "yearly";
  }
  return null;
}

type BillCardSurface = "pending" | "ledger";

type BillChildrenReveal =
  | { state: "hidden" }
  | { state: "shown"; children: FinanceTransaction[] };

function billRevealKey(surface: BillCardSurface, billId: string): `${BillCardSurface}:${string}` {
  return `${surface}:${billId}`;
}

function billChildrenReveal(
  openBillIds: ReadonlySet<string>,
  key: `${BillCardSurface}:${string}`,
  children: FinanceTransaction[],
): BillChildrenReveal {
  if (!openBillIds.has(key)) {
    return { state: "hidden" };
  }
  return { state: "shown", children };
}

function nextOpenBillIds(prev: ReadonlySet<string>, key: string): ReadonlySet<string> {
  const next = new Set(prev);
  if (next.has(key)) {
    next.delete(key);
  } else {
    next.add(key);
  }
  return next;
}

type BillChildrenSectionProps = {
  billId: string;
  reveal: BillChildrenReveal;
  categoryNameById: Map<string, string>;
  busy: boolean;
  onEdit: (child: FinanceTransaction) => void;
  onDelete: (childId: string) => void;
};

function BillChildrenSection({
  billId,
  reveal,
  categoryNameById,
  busy,
  onEdit,
  onDelete,
}: BillChildrenSectionProps) {
  switch (reveal.state) {
    case "hidden":
      return null;
    case "shown":
      break;
    default: {
      const _exhaustive: never = reveal;
      return _exhaustive;
    }
  }
  const { children } = reveal;
  return (
    <ul
      className="mt-2 flex flex-col gap-2 border-l-2 pl-3"
      data-testid={`finance-bill-children-${billId}`}
    >
      {children.length === 0 ? (
        <li className="text-sm text-muted-foreground">No child transactions on this bill.</li>
      ) : (
        children.map((child) => {
          const childSchedule = scheduleLabel(child);
          const categoryName = child.categoryId ? categoryNameById.get(child.categoryId) : null;
          const recurrenceNote =
            childSchedule == null && child.recurrence !== "none"
              ? RECURRENCE_LABEL[child.recurrence]
              : null;
          const meta = [
            formatDateBr(child.occurredOn),
            categoryName,
            childSchedule ?? recurrenceNote,
            SCOPE_LABEL[child.scope],
          ]
            .filter(Boolean)
            .join(" · ");
          return (
            <li
              key={child.id}
              className="flex flex-wrap items-center justify-between gap-2 text-sm"
              data-testid={`finance-bill-child-${child.id}`}
            >
              <div>
                <p className="font-medium">{child.description}</p>
                <p className="text-xs text-muted-foreground">{meta}</p>
                {child.notes ? <p className="text-xs text-muted-foreground">{child.notes}</p> : null}
              </div>
              <div className="flex items-center gap-2">
                <span className="font-medium">{formatBrl(-child.amountCents)}</span>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={(event) => {
                    event.stopPropagation();
                    onEdit(child);
                  }}
                >
                  Edit
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={(event) => {
                    event.stopPropagation();
                    onDelete(child.id);
                  }}
                >
                  Delete
                </Button>
              </div>
            </li>
          );
        })
      )}
    </ul>
  );
}

export function FinanceDashboard({ initial }: { initial: FinanceScreen }) {
  const router = useRouter();
  const [screen, setScreen] = useState(initial);
  const activeProjectId = screen.report.query.projectId ?? null;
  const [form, setForm] = useState<FormState>(() =>
    emptyForm(initial.report.query.asOf, initial.report.query.projectId ?? ""),
  );
  const [scheduleForm, setScheduleForm] = useState(() => ({
    projectId: initial.report.query.projectId ?? initial.projects[0]?.id ?? "",
    description: "",
    amount: "",
    startOn: initial.report.query.asOf,
    monthCount: "6",
    scope: "company" as FinanceScope,
    revenueStream: "freelance" as RevenueStream,
    paymentMethod: "pix" as PaymentMethod,
    institutionId: "",
    notes: "",
  }));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [payingBillId, setPayingBillId] = useState<string | null>(null);
  const [payingAmount, setPayingAmount] = useState("");
  const [openBillIds, setOpenBillIds] = useState<ReadonlySet<string>>(() => new Set());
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
      next[category.id] = found ? centsToInput(found.amountCents) : "";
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
    salary: goalMonth ? centsToInput(goalMonth.salaryCents) : "",
    freelance: goalMonth ? centsToInput(goalMonth.freelanceCents) : "",
    investments: goalMonth ? centsToInput(goalMonth.investmentsCents) : "",
  });

  const categoryNameById = useMemo(
    () => new Map(screen.categories.map((category) => [category.id, category.name])),
    [screen.categories],
  );
  const institutionNameById = useMemo(
    () => new Map(screen.institutions.map((institution) => [institution.id, institution.name])),
    [screen.institutions],
  );
  const projectById = useMemo(
    () => new Map(screen.projects.map((project) => [project.id, project])),
    [screen.projects],
  );
  const activeProject = activeProjectId ? projectById.get(activeProjectId) ?? null : null;
  const activeProjectParam = activeProject?.slug ?? activeProjectId;

  const query = useMemo(() => {
    const params = new URLSearchParams();
    if (period.kind === "year") params.set("year", period.year);
    else params.set("month", period.yearMonth);
    if (scope !== "all") params.set("scope", scope);
    if (activeProjectParam) params.set("project", activeProjectParam);
    return params.toString();
  }, [period, scope, activeProjectParam]);

  function buildFilterHref(overrides: {
    month?: string;
    year?: string;
    scope?: FinanceScope | "all";
    project?: string | null;
  }): string {
    const params = new URLSearchParams();
    if (overrides.year) {
      params.set("year", overrides.year);
    } else if (overrides.month) {
      params.set("month", overrides.month);
    } else if (period.kind === "year") {
      params.set("year", period.year);
    } else {
      params.set("month", month);
    }
    const nextScope = overrides.scope ?? scope;
    params.set("scope", nextScope);
    const nextProject =
      overrides.project !== undefined ? overrides.project : activeProjectParam;
    if (nextProject) params.set("project", nextProject);
    return `/financas?${params.toString()}`;
  }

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
      setError(err instanceof Error ? err.message : "Request failed");
    } finally {
      setBusy(false);
    }
  }

  function payloadFromForm() {
    const amountCents =
      form.entryKind === "bill" && !form.amount.trim()
        ? 0
        : parseBrlToCents(form.amount);
    if (amountCents == null) throw new Error("Enter an amount in BRL, e.g. 12,34");
    const owed = form.owedBack.trim() ? parseBrlToCents(form.owedBack) : 0;
    if (owed == null) throw new Error("Invalid reimbursement amount");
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
      projectId: form.projectId || null,
      expandInstallments: form.entryKind === "bill" ? false : form.expandInstallments,
    };
  }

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
  const pendingBills = screen.report.pendingBills;
  const periodLabel = period.kind === "year" ? "year" : "month";
  const periodAdjective = period.kind === "year" ? "annual" : "monthly";
  const periodAdjectiveTitle = period.kind === "year" ? "Annual" : "Monthly";

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 p-4 md:p-6" data-testid="finance-screen">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Finance</h1>
          <p className="text-sm text-muted-foreground">
            Personal and company. Totals come from the ledger, in BRL.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" asChild>
            <a href={buildFilterHref({ month: shiftMonth(month, -1) })}>Previous month</a>
          </Button>
          <span className="text-sm font-medium" data-testid="finance-month">
            {MONTH_LABEL[monthNumber - 1]} {year}
          </span>
          <Button variant="outline" size="sm" asChild>
            <a href={buildFilterHref({ month: shiftMonth(month, 1) })}>Next month</a>
          </Button>
          <Button variant="outline" size="sm" asChild>
            <a href={buildFilterHref({ year: String(year) })}>Year</a>
          </Button>
        </div>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2" data-testid="finance-scope">
          {(["all", "personal", "company"] as const).map((value) => (
            <Button key={value} size="sm" variant={scope === value ? "default" : "outline"} asChild>
              <a href={buildFilterHref({ scope: value })}>
                {SCOPE_LABEL[value]}
              </a>
            </Button>
          ))}
        </div>

        {screen.projects.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5" data-testid="finance-project-filter">
            <span className="text-xs text-muted-foreground">Project:</span>
            <Button
              size="sm"
              variant={!activeProjectId ? "default" : "outline"}
              asChild
            >
              <a href={buildFilterHref({ project: null })}>All projects</a>
            </Button>
            {screen.projects.map((project) => (
              <Button
                key={project.id}
                size="sm"
                variant={activeProjectId === project.id ? "default" : "outline"}
                asChild
              >
                <a href={buildFilterHref({ project: project.slug })}>{project.name}</a>
              </Button>
            ))}
          </div>
        ) : null}
      </div>

      {!screen.storageConfigured ? (
        <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm">
          The database is not configured in this environment yet.
        </p>
      ) : null}
      {error ? (
        <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700" data-testid="finance-error">
          {error}
        </p>
      ) : null}

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" data-testid="finance-overview">
        <Metric
          label="Income"
          value={formatBrl(overview.incomeCents)}
          detail={`Received ${formatBrl(overview.receivedIncomeCents)} · Expected ${formatBrl(overview.pendingIncomeCents)}`}
          testId="finance-income"
        />
        <Metric
          label="Expenses"
          value={formatBrl(overview.expenseCents)}
          detail={`Paid ${formatBrl(overview.paidExpenseCents)} · Pending ${formatBrl(overview.pendingExpenseCents)}`}
          testId="finance-expenses"
        />
        <Metric
          label={`Estimated ${periodAdjective} net balance`}
          value={formatBrl(overview.netCents)}
          detail={`Realized ${formatBrl(overview.realizedNetCents)} · ${periodAdjectiveTitle} estimate (income minus expenses)`}
          testId="finance-net"
        />
        <Metric
          label="Estimated overall balance"
          value={formatBrl(overview.overallBalanceCents)}
          detail={`Realized to date ${formatBrl(overview.realizedOverallBalanceCents)} · Prior months ${formatBrl(overview.priorBalanceCents)}${overview.openingBalanceCents > 0 ? ` · Opening ${formatBrl(overview.openingBalanceCents)}` : ""}`}
          testId="finance-overall-balance"
        />
        <Metric label="Savings rate" value={formatPercent(overview.savingsRate)} testId="finance-savings" />
        <Metric label="Budget used" value={formatPercent(overview.budgetUsed)} testId="finance-budget-used" />
      </section>

      <p className="text-sm text-muted-foreground" data-testid="finance-owed">
        Owed back in reimbursements: {formatBrl(overview.owedBackCents)}. Opening balances in period:{" "}
        {formatBrl(overview.openingBalanceCents)}. Personal {formatBrl(screen.report.scopeBreakdown.personal.netCents)} · Company{" "}
        {formatBrl(screen.report.scopeBreakdown.company.netCents)}.
      </p>

      <section className="rounded-xl border bg-card p-4" data-testid="finance-pending-bills">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-semibold">Pending bills</h2>
          <p className="text-sm text-muted-foreground">
            {pendingBills.length} {pendingBills.length === 1 ? "bill" : "bills"} · Total{" "}
            {formatBrl(overview.pendingExpenseCents)}
          </p>
        </div>
        {pendingBills.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No pending bills this {periodLabel}.
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {pendingBills.map((tx) => {
              const categoryName = tx.categoryId ? categoryNameById.get(tx.categoryId) : undefined;
              const institutionName = tx.institutionId
                ? institutionNameById.get(tx.institutionId)
                : undefined;
              const summary =
                tx.entryKind === "bill" ? screen.report.billSummaries[tx.id] : undefined;
              const itemCountLabel = summary
                ? `${summary.childCount} ${summary.childCount === 1 ? "item" : "items"}`
                : null;
              const schedule = scheduleLabel(tx);
              const meta = [
                formatDateBr(tx.occurredOn),
                categoryName,
                institutionName,
                PAYMENT_LABEL[tx.paymentMethod],
                itemCountLabel,
                schedule,
              ]
                .filter(Boolean)
                .join(" · ");
              const isPaying = payingBillId === tx.id;
              const isBill = tx.entryKind === "bill";
              const pendingKey = billRevealKey("pending", tx.id);
              const billChildren = isBill ? (childrenByParentId.get(tx.id) ?? []) : [];
              const pendingReveal = isBill
                ? billChildrenReveal(openBillIds, pendingKey, billChildren)
                : ({ state: "hidden" } as const);
              const titleBlock = (
                <>
                  <p className="font-medium text-left">
                    {isBill ? (
                      <span className="mr-1.5 rounded bg-muted px-1.5 py-0.5 text-xs font-medium">
                        Bill
                      </span>
                    ) : null}
                    {tx.description}
                  </p>
                  <p className="text-xs text-muted-foreground text-left">{meta}</p>
                </>
              );
              return (
                <li
                  key={tx.id}
                  className="flex flex-col gap-2 border-t pt-2 text-sm first:border-0 first:pt-0"
                  data-testid={`finance-pending-bill-${tx.id}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {isBill ? (
                      <button
                        type="button"
                        className="min-w-0 flex-1 cursor-pointer rounded-md text-left hover:bg-muted/50"
                        data-testid={`finance-bill-toggle-${tx.id}`}
                        aria-expanded={pendingReveal.state === "shown"}
                        onClick={() => setOpenBillIds((prev) => nextOpenBillIds(prev, pendingKey))}
                      >
                        {titleBlock}
                      </button>
                    ) : (
                      <div className="min-w-0 flex-1">{titleBlock}</div>
                    )}
                    {isPaying ? (
                      <form
                        className="flex flex-wrap items-center gap-2"
                        onSubmit={(event) => {
                          event.preventDefault();
                          event.stopPropagation();
                          void run(async () => {
                            const actualCents = parseBrlToCents(payingAmount);
                            if (actualCents == null) {
                              throw new Error("Enter an amount in BRL, e.g. 12,34");
                            }
                            await call("POST", `/api/finance/transactions/${tx.id}/pay`, {
                              amountCents: actualCents,
                            });
                            setPayingBillId(null);
                            setPayingAmount("");
                          });
                        }}
                        onClick={(event) => event.stopPropagation()}
                      >
                        <input
                          className="w-28 rounded-md border px-2 py-1 text-sm"
                          inputMode="decimal"
                          placeholder="0,00"
                          aria-label="Amount paid"
                          data-testid={`finance-pay-amount-${tx.id}`}
                          value={payingAmount}
                          onChange={(event) => setPayingAmount(event.target.value)}
                        />
                        <Button
                          type="submit"
                          size="sm"
                          disabled={busy}
                          data-testid={`finance-pay-confirm-${tx.id}`}
                        >
                          Confirm
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={(event) => {
                            event.stopPropagation();
                            setPayingBillId(null);
                            setPayingAmount("");
                          }}
                        >
                          Cancel
                        </Button>
                      </form>
                    ) : (
                      <div
                        className="flex items-center gap-2"
                        onClick={(event) => event.stopPropagation()}
                      >
                        <span className="font-medium">{formatBrl(tx.amountCents)}</span>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={(event) => {
                            event.stopPropagation();
                            setPayingBillId(tx.id);
                            setPayingAmount(centsToInput(tx.amountCents));
                          }}
                        >
                          Mark paid
                        </Button>
                      </div>
                    )}
                  </div>
                  {isBill ? (
                    <BillChildrenSection
                      billId={tx.id}
                      reveal={pendingReveal}
                      categoryNameById={categoryNameById}
                      busy={busy}
                      onEdit={(child) => setForm(formFrom(child))}
                      onDelete={(childId) => void run(() => call("DELETE", `/api/finance/transactions/${childId}`))}
                    />
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <article className="rounded-xl border bg-card p-4" data-testid="finance-categories">
          <h2 className="mb-3 font-semibold">Expenses by category</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-muted-foreground">
                <tr>
                  <th className="py-1 pr-2">Category</th>
                  <th className="py-1 pr-2">Budget</th>
                  <th className="py-1 pr-2">Actual</th>
                  <th className="py-1">Share</th>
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
          <h2 className="mb-3 font-semibold">Banks &amp; wallets</h2>
          <ul className="flex flex-col gap-3">
            {screen.report.institutions.map((row) => (
              <li key={row.institutionId ?? row.name} className="border-t pt-2 first:border-0 first:pt-0">
                <div className="flex items-baseline justify-between gap-2">
                  <strong className="text-sm">{row.name}</strong>
                  <span className="text-sm">{formatBrl(row.netCents)}</span>
                </div>
                <p className="text-xs text-muted-foreground">{row.roleNote}</p>
                <p className="text-xs text-muted-foreground">
                  Inflows {formatBrl(row.inflowCents)} · Outflows {formatBrl(row.cashOutCents)} · Pending{" "}
                  {formatBrl(row.pendingCents)} · {formatPercent(row.activityShare)}
                </p>
              </li>
            ))}
          </ul>
        </article>
      </section>

      <section className="rounded-xl border bg-card p-4" data-testid="finance-project-incomes">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="font-semibold">Project recurring income</h2>
            <p className="text-xs text-muted-foreground">
              Link a project to recurring monthly income for a fixed number of months. Each month appears automatically in your ledger.
            </p>
          </div>
          <p className="text-xs text-muted-foreground">
            {screen.projectIncomes.length}{" "}
            {screen.projectIncomes.length === 1 ? "schedule" : "schedules"}
          </p>
        </div>

        {screen.projects.length > 0 ? (
          <form
            className="mb-4 grid gap-2 md:grid-cols-4"
            data-testid="finance-project-income-form"
            onSubmit={(event) => {
              event.preventDefault();
              void run(async () => {
                const amountCents = parseBrlToCents(scheduleForm.amount);
                if (amountCents == null || amountCents <= 0) {
                  throw new Error("Enter a monthly amount in BRL greater than zero, e.g. 5000,00");
                }
                const monthCount = Number.parseInt(scheduleForm.monthCount, 10);
                if (!Number.isInteger(monthCount) || monthCount < 1 || monthCount > 120) {
                  throw new Error("Enter a number of months between 1 and 120");
                }
                if (!scheduleForm.projectId) {
                  throw new Error("Select a project");
                }
                await call("POST", "/api/finance/project-incomes", {
                  projectId: scheduleForm.projectId,
                  description: scheduleForm.description.trim() || null,
                  amountCents,
                  startOn: scheduleForm.startOn,
                  monthCount,
                  scope: scheduleForm.scope,
                  revenueStream: scheduleForm.revenueStream,
                  paymentMethod: scheduleForm.paymentMethod,
                  institutionId: scheduleForm.institutionId || null,
                  notes: scheduleForm.notes.trim() || null,
                });
                setScheduleForm((prev) => ({
                  ...prev,
                  description: "",
                  amount: "",
                  notes: "",
                }));
              });
            }}
          >
            <label className="text-xs font-medium">
              Project
              <select
                className="mt-1 w-full rounded-md border px-2 py-1.5 text-sm"
                value={scheduleForm.projectId}
                onChange={(event) =>
                  setScheduleForm({ ...scheduleForm, projectId: event.target.value })
                }
                required
                data-testid="finance-project-income-project"
              >
                <option value="">Select project</option>
                {screen.projects.map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs font-medium">
              Monthly amount (R$)
              <input
                className="mt-1 w-full rounded-md border px-2 py-1.5 text-sm"
                inputMode="decimal"
                placeholder="5000,00"
                value={scheduleForm.amount}
                onChange={(event) =>
                  setScheduleForm({ ...scheduleForm, amount: event.target.value })
                }
                required
                data-testid="finance-project-income-amount"
              />
            </label>
            <label className="text-xs font-medium">
              First payment date
              <input
                className="mt-1 w-full rounded-md border px-2 py-1.5 text-sm"
                type="date"
                value={scheduleForm.startOn}
                onChange={(event) =>
                  setScheduleForm({ ...scheduleForm, startOn: event.target.value })
                }
                required
                data-testid="finance-project-income-start"
              />
            </label>
            <label className="text-xs font-medium">
              Duration (months)
              <input
                className="mt-1 w-full rounded-md border px-2 py-1.5 text-sm"
                type="number"
                min={1}
                max={120}
                value={scheduleForm.monthCount}
                onChange={(event) =>
                  setScheduleForm({ ...scheduleForm, monthCount: event.target.value })
                }
                required
                data-testid="finance-project-income-months"
              />
            </label>
            <label className="text-xs font-medium md:col-span-2">
              Description (optional)
              <input
                className="mt-1 w-full rounded-md border px-2 py-1.5 text-sm"
                placeholder="Defaults to Project — Monthly income"
                value={scheduleForm.description}
                onChange={(event) =>
                  setScheduleForm({ ...scheduleForm, description: event.target.value })
                }
                data-testid="finance-project-income-description"
              />
            </label>
            <label className="text-xs font-medium">
              Scope
              <select
                className="mt-1 w-full rounded-md border px-2 py-1.5 text-sm"
                value={scheduleForm.scope}
                onChange={(event) =>
                  setScheduleForm({
                    ...scheduleForm,
                    scope: event.target.value as FinanceScope,
                  })
                }
              >
                <option value="company">Company</option>
                <option value="personal">Personal</option>
              </select>
            </label>
            <label className="text-xs font-medium">
              Source
              <select
                className="mt-1 w-full rounded-md border px-2 py-1.5 text-sm"
                value={scheduleForm.revenueStream}
                onChange={(event) =>
                  setScheduleForm({
                    ...scheduleForm,
                    revenueStream: event.target.value as RevenueStream,
                  })
                }
              >
                {STREAMS.map((stream) => (
                  <option key={stream} value={stream}>
                    {STREAM_LABEL[stream]}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs font-medium">
              Payment
              <select
                className="mt-1 w-full rounded-md border px-2 py-1.5 text-sm"
                value={scheduleForm.paymentMethod}
                onChange={(event) =>
                  setScheduleForm({
                    ...scheduleForm,
                    paymentMethod: event.target.value as PaymentMethod,
                  })
                }
              >
                {METHODS.map((method) => (
                  <option key={method} value={method}>
                    {PAYMENT_LABEL[method]}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs font-medium">
              Institution
              <select
                className="mt-1 w-full rounded-md border px-2 py-1.5 text-sm"
                value={scheduleForm.institutionId}
                onChange={(event) =>
                  setScheduleForm({ ...scheduleForm, institutionId: event.target.value })
                }
              >
                <option value="">None</option>
                {screen.institutions.map((institution) => (
                  <option key={institution.id} value={institution.id}>
                    {institution.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs font-medium md:col-span-2">
              Notes
              <input
                className="mt-1 w-full rounded-md border px-2 py-1.5 text-sm"
                placeholder="Optional contract or retainer notes"
                value={scheduleForm.notes}
                onChange={(event) =>
                  setScheduleForm({ ...scheduleForm, notes: event.target.value })
                }
              />
            </label>
            {(() => {
              const previewCents = scheduleForm.amount.trim()
                ? parseBrlToCents(scheduleForm.amount)
                : null;
              const previewMonths = Number.parseInt(scheduleForm.monthCount, 10);
              if (
                previewCents != null &&
                previewCents > 0 &&
                Number.isInteger(previewMonths) &&
                previewMonths >= 1 &&
                previewMonths <= 120 &&
                /^\d{4}-\d{2}-\d{2}$/.test(scheduleForm.startOn)
              ) {
                const endOn = addMonths(scheduleForm.startOn, previewMonths - 1);
                return (
                  <p className="text-xs text-muted-foreground md:col-span-4">
                    Will generate {previewMonths} monthly pending income{" "}
                    {previewMonths === 1 ? "entry" : "entries"} of {formatBrl(previewCents)} (total{" "}
                    {formatBrl(previewCents * previewMonths)}) from{" "}
                    {formatDateBr(scheduleForm.startOn)} to {formatDateBr(endOn)}.
                  </p>
                );
              }
              return null;
            })()}
            <div className="md:col-span-4">
              <Button
                type="submit"
                size="sm"
                disabled={busy}
                data-testid="finance-project-income-submit"
              >
                Schedule project income
              </Button>
            </div>
          </form>
        ) : null}

        {screen.projectIncomes.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No recurring project income schedules yet.
          </p>
        ) : (
          <ul className="flex flex-col gap-2" data-testid="finance-project-income-list">
            {screen.projectIncomes.map((schedule) => (
              <li
                key={schedule.id}
                className="flex flex-wrap items-center justify-between gap-2 border-t pt-2 text-sm first:border-0 first:pt-0"
                data-testid={`finance-project-income-${schedule.id}`}
              >
                <div>
                  <p className="font-medium">
                    <a
                      href={`/projects/${schedule.projectSlug}`}
                      className="mr-1.5 rounded bg-primary/10 px-1.5 py-0.5 text-xs font-medium text-primary hover:underline"
                    >
                      {schedule.projectName}
                    </a>
                    {schedule.description}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {formatBrl(schedule.amountCents)}/mo · {schedule.monthCount}{" "}
                    {schedule.monthCount === 1 ? "month" : "months"} ({formatDateBr(schedule.startOn)}{" "}
                    → {formatDateBr(schedule.endOn)}) · {SCOPE_LABEL[schedule.scope]} ·{" "}
                    {STREAM_LABEL[schedule.revenueStream]} · {schedule.receivedCount}/
                    {schedule.monthCount} received
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-medium">{formatBrl(schedule.totalAmountCents)}</span>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    data-testid={`finance-project-income-delete-${schedule.id}`}
                    onClick={() =>
                      void run(() =>
                        call("DELETE", `/api/finance/project-incomes/${schedule.id}`),
                      )
                    }
                  >
                    Remove
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-xl border bg-card p-4" data-testid="finance-ledger">
        <h2 className="mb-3 font-semibold">Ledger</h2>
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
              setForm(emptyForm(form.occurredOn, activeProjectId ?? ""));
            });
          }}
        >
          <label className="text-xs font-medium">
            Entry kind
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
            Date
            <input className="mt-1 w-full rounded-md border px-2 py-1.5 text-sm" type="date" value={form.occurredOn} onChange={(event) => setForm({ ...form, occurredOn: event.target.value })} required />
          </label>
          <label className="text-xs font-medium md:col-span-2">
            Description
            <input className="mt-1 w-full rounded-md border px-2 py-1.5 text-sm" value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} required />
          </label>
          <label className="text-xs font-medium">
            Amount (R$)
            <input
              className="mt-1 w-full rounded-md border px-2 py-1.5 text-sm"
              inputMode="decimal"
              placeholder={form.entryKind === "bill" ? "0,00 (or sum of items)" : "0,00"}
              value={form.amount}
              onChange={(event) => setForm({ ...form, amount: event.target.value })}
              required={form.entryKind !== "bill"}
            />
          </label>
          <label className="text-xs font-medium">
            Type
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
              Parent bill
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
                <option value="">None (standalone)</option>
                {bills.map((bill) => (
                  <option key={bill.id} value={bill.id}>
                    {bill.description} ({formatDateBr(bill.occurredOn)})
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <label className="text-xs font-medium">
            Category
            <select className="mt-1 w-full rounded-md border px-2 py-1.5 text-sm" value={form.categoryId} onChange={(event) => setForm({ ...form, categoryId: event.target.value })}>
              <option value="">Uncategorized</option>
              {screen.categories.map((category) => (
                <option key={category.id} value={category.id}>{category.name}</option>
              ))}
            </select>
          </label>
          <label className="text-xs font-medium">
            Institution
            <select className="mt-1 w-full rounded-md border px-2 py-1.5 text-sm" value={form.institutionId} onChange={(event) => setForm({ ...form, institutionId: event.target.value })}>
              <option value="">None</option>
              {screen.institutions.map((institution) => (
                <option key={institution.id} value={institution.id}>{institution.name}</option>
              ))}
            </select>
          </label>
          <label className="text-xs font-medium">
            Payment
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
            Scope
            <select className="mt-1 w-full rounded-md border px-2 py-1.5 text-sm" value={form.scope} onChange={(event) => setForm({ ...form, scope: event.target.value as FinanceScope })}>
              <option value="personal">Personal</option>
              <option value="company">Company</option>
            </select>
          </label>
          {screen.projects.length > 0 ? (
            <label className="text-xs font-medium">
              Project
              <select
                className="mt-1 w-full rounded-md border px-2 py-1.5 text-sm"
                value={form.projectId}
                onChange={(event) => setForm({ ...form, projectId: event.target.value })}
                data-testid="finance-form-project"
              >
                <option value="">None</option>
                {screen.projects.map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {form.type === "income" ? (
            <label className="text-xs font-medium">
              Source
              <select className="mt-1 w-full rounded-md border px-2 py-1.5 text-sm" value={form.revenueStream} onChange={(event) => setForm({ ...form, revenueStream: event.target.value as RevenueStream })}>
                <option value="">Select</option>
                {STREAMS.map((stream) => (
                  <option key={stream} value={stream}>{STREAM_LABEL[stream]}</option>
                ))}
              </select>
            </label>
          ) : null}
          {form.type === "transfer" ? (
            <label className="text-xs font-medium">
              Direction
              <select className="mt-1 w-full rounded-md border px-2 py-1.5 text-sm" value={form.transferDirection} onChange={(event) => setForm({ ...form, transferDirection: event.target.value as "in" | "out" })}>
                <option value="">Select</option>
                <option value="in">In</option>
                <option value="out">Out</option>
              </select>
            </label>
          ) : null}
          <label className="text-xs font-medium">
            Installment
            <input className="mt-1 w-full rounded-md border px-2 py-1.5 text-sm" placeholder="1" value={form.installmentIndex} onChange={(event) => setForm({ ...form, installmentIndex: event.target.value })} />
          </label>
          <label className="text-xs font-medium">
            Total installments
            <input className="mt-1 w-full rounded-md border px-2 py-1.5 text-sm" placeholder="3" value={form.installmentCount} onChange={(event) => setForm({ ...form, installmentCount: event.target.value })} />
          </label>
          <label className="text-xs font-medium">
            Recurrence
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
            Recurrence end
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
            Owed back (R$)
            <input className="mt-1 w-full rounded-md border px-2 py-1.5 text-sm" placeholder="0,00" value={form.owedBack} onChange={(event) => setForm({ ...form, owedBack: event.target.value })} />
          </label>
          <label className="flex items-center gap-2 text-xs font-medium md:col-span-2">
            <input type="checkbox" checked={form.owedBackPending} onChange={(event) => setForm({ ...form, owedBackPending: event.target.checked })} />
            Reimbursement still pending
          </label>
          {form.entryKind === "transaction" ? (
            <label className="flex items-center gap-2 text-xs font-medium md:col-span-2">
              <input type="checkbox" checked={form.expandInstallments} onChange={(event) => setForm({ ...form, expandInstallments: event.target.checked })} />
              Generate monthly installments
            </label>
          ) : null}
          <label className="text-xs font-medium md:col-span-4">
            Notes
            <input className="mt-1 w-full rounded-md border px-2 py-1.5 text-sm" value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} />
          </label>
          <div className="flex gap-2 md:col-span-4">
            <Button type="submit" disabled={busy} data-testid="finance-save">
              {form.id ? "Save transaction" : "Add transaction"}
            </Button>
            {form.id ? (
              <Button type="button" variant="outline" onClick={() => setForm(emptyForm(form.occurredOn))}>
                Cancel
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
              const ledgerKey = billRevealKey("ledger", tx.id);
              const ledgerReveal = billChildrenReveal(openBillIds, ledgerKey, children);
              return (
                <li key={tx.id} className="rounded-lg border p-3 text-sm" data-testid={`finance-tx-${tx.id}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      className="min-w-0 flex-1 cursor-pointer rounded-md text-left hover:bg-muted/50"
                      data-testid={`finance-bill-toggle-${tx.id}`}
                      aria-expanded={ledgerReveal.state === "shown"}
                      onClick={() => setOpenBillIds((prev) => nextOpenBillIds(prev, ledgerKey))}
                    >
                      <p className="font-medium">
                        <span className="mr-1.5 rounded bg-muted px-1.5 py-0.5 text-xs font-medium">
                          Bill
                        </span>
                        {tx.description}{" "}
                        <span className="font-normal text-muted-foreground">
                          {formatDateBr(tx.occurredOn)} · {STATUS_LABEL[tx.status]} · {childCount}{" "}
                          {childCount === 1 ? "item" : "items"}
                          {hasBreakdown && summary
                            ? ` · ${formatBrl(summary.childrenTotalCents)} itemized · ${formatBrl(summary.unitemizedCents)} unitemized`
                            : ""}
                          {tx.owedBackPending ? ` · owed back ${formatBrl(tx.owedBackCents)}` : ""}
                        </span>
                      </p>
                      {tx.notes ? <p className="text-xs text-muted-foreground">{tx.notes}</p> : null}
                    </button>
                    <div
                      className="flex flex-wrap items-center gap-2"
                      onClick={(event) => event.stopPropagation()}
                    >
                      <span className="font-medium">{formatBrl(-effectiveTotal)}</span>
                      {tx.status === "pending" ? (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={(event) => {
                            event.stopPropagation();
                            void run(() => call("POST", `/api/finance/transactions/${tx.id}/pay`, {}));
                          }}
                        >
                          Mark paid
                        </Button>
                      ) : null}
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={(event) => {
                          event.stopPropagation();
                          setForm({
                            ...emptyForm(tx.occurredOn),
                            entryKind: "transaction",
                            type: "expense",
                            parentId: tx.id,
                            institutionId: tx.institutionId ?? "",
                            paymentMethod: tx.paymentMethod,
                            status: tx.status,
                            scope: tx.scope,
                          });
                        }}
                      >
                        + Add item
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={(event) => {
                          event.stopPropagation();
                          setForm(formFrom(tx));
                        }}
                      >
                        Edit
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={(event) => {
                          event.stopPropagation();
                          void run(() => call("DELETE", `/api/finance/transactions/${tx.id}`));
                        }}
                      >
                        Delete
                      </Button>
                    </div>
                  </div>
                  <BillChildrenSection
                    billId={tx.id}
                    reveal={ledgerReveal}
                    categoryNameById={categoryNameById}
                    busy={busy}
                    onEdit={(child) => setForm(formFrom(child))}
                    onDelete={(childId) =>
                      void run(() => call("DELETE", `/api/finance/transactions/${childId}`))
                    }
                  />
                </li>
              );
            }

            const schedule = scheduleLabel(tx);
            const linkedProject = tx.projectId ? projectById.get(tx.projectId) : undefined;
            return (
              <li key={tx.id} className="flex flex-wrap items-center justify-between gap-2 border-t pt-2 text-sm" data-testid={`finance-tx-${tx.id}`}>
                <div>
                  <p className="font-medium">
                    {linkedProject ? (
                      <a
                        href={`/projects/${linkedProject.slug}`}
                        className="mr-1.5 rounded bg-primary/10 px-1.5 py-0.5 text-xs font-medium text-primary hover:underline"
                        data-testid={`finance-tx-project-${tx.id}`}
                      >
                        {linkedProject.name}
                      </a>
                    ) : null}
                    {tx.description}{" "}
                    <span className="font-normal text-muted-foreground">
                      {formatDateBr(tx.occurredOn)} · {TX_TYPE_LABEL[tx.type]} · {STATUS_LABEL[tx.status]}
                      {schedule ? ` · ${schedule}` : ""}
                      {tx.owedBackPending ? ` · owed back ${formatBrl(tx.owedBackCents)}` : ""}
                    </span>
                  </p>
                  {tx.notes ? <p className="text-xs text-muted-foreground">{tx.notes}</p> : null}
                </div>
                <div className="flex items-center gap-2">
                  <span>{formatBrl(tx.type === "expense" ? -tx.amountCents : tx.amountCents)}</span>
                  {tx.status === "pending" ? (
                    <Button size="sm" variant="outline" disabled={busy} onClick={() => void run(() => call("POST", `/api/finance/transactions/${tx.id}/pay`, {}))}>
                      {tx.type === "income" ? "Mark received" : "Mark paid"}
                    </Button>
                  ) : null}
                  <Button size="sm" variant="outline" onClick={() => setForm(formFrom(tx))}>Edit</Button>
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => void run(() => call("DELETE", `/api/finance/transactions/${tx.id}`))}>
                    Delete
                  </Button>
                </div>
              </li>
            );
          })}
          {topLevelLedger.length === 0 ? (
            <li className="text-sm text-muted-foreground">No transactions in this period.</li>
          ) : null}
        </ul>
      </section>

      <section className="rounded-xl border bg-card p-4" data-testid="finance-budget">
        <h2 className="mb-3 font-semibold">Budget vs. actual</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-muted-foreground">
              <tr>
                <th className="py-1 pr-2">Category</th>
                <th className="py-1 pr-2">Monthly budget</th>
                <th className="py-1 pr-2">Actual</th>
                <th className="py-1 pr-2">Variance</th>
                <th className="py-1 pr-2">Used</th>
                <th className="py-1">Status</th>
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
                if (amountCents == null) throw new Error(`Invalid budget for ${category.name}`);
                return { categoryId: category.id, amountCents };
              });
              await call("PUT", "/api/finance/budgets", { yearMonth: month, items });
            })
          }
        >
          Save monthly budget
        </Button>
      </section>

      <section className="rounded-xl border bg-card p-4" data-testid="finance-goals">
        <h2 className="mb-3 font-semibold">Income goals {year}</h2>
        <div className="mb-3 grid gap-2 md:grid-cols-3">
          {STREAMS.map((stream) => (
            <label key={stream} className="text-xs font-medium">
              {STREAM_LABEL[stream]} in {MONTH_LABEL[monthNumber - 1]}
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
                  if (amountCents == null) throw new Error("Invalid goal");
                  return { month: monthNumber, stream, amountCents };
                }),
              ];
              await call("PUT", "/api/finance/income-goals", { year, items });
            })
          }
        >
          Save monthly goals
        </Button>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-muted-foreground">
              <tr>
                <th className="py-1 pr-2">Month</th>
                <th className="py-1 pr-2">Target</th>
                <th className="py-1 pr-2">Actual</th>
                <th className="py-1 pr-2">Gap</th>
                <th className="py-1 pr-2">Achieved</th>
                <th className="py-1">Status</th>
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
                <td className="py-1.5 pr-2">Year</td>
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
          title="Categories"
          rows={screen.categories.map((category) => ({ id: category.id, name: category.name, note: "" }))}
          withNote={false}
          busy={busy}
          onCreate={(name) => run(() => call("POST", "/api/finance/categories", { name }))}
          onRename={(id, name) => run(() => call("PATCH", `/api/finance/categories/${id}`, { name }))}
          onDelete={(id) => run(() => call("DELETE", `/api/finance/categories/${id}`))}
        />
        <Directory
          title="Institutions"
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
        <input className="rounded-md border px-2 py-1.5 text-sm" placeholder="Name" value={name} onChange={(event) => setName(event.target.value)} required />
        {withNote ? (
          <input className="rounded-md border px-2 py-1.5 text-sm" placeholder="Role of this account" value={note} onChange={(event) => setNote(event.target.value)} />
        ) : null}
        <Button type="submit" size="sm" variant="outline" disabled={busy}>
          Add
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
          Rename
        </Button>
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => onDelete(row.id)}>
          Delete
        </Button>
      </div>
    </li>
  );
}
