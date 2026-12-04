"use client";

import React, { useCallback, useState } from "react";
import Link from "next/link";
import { CalendarClock, DollarSign, ExternalLink, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { PAYMENT_LABEL, SCOPE_LABEL, STREAM_LABEL } from "@/lib/finance/labels";
import { addMonths, formatBrl, parseBrlToCents, todayInSaoPaulo } from "@/lib/finance/money";
import type {
  FinanceInstitution,
  FinanceProjectIncome,
  FinanceScope,
  PaymentMethod,
  RevenueStream,
} from "@/lib/finance/types";
import type { DashboardProject } from "@/lib/projects/registry";

const METHODS = Object.keys(PAYMENT_LABEL) as PaymentMethod[];
const STREAMS = Object.keys(STREAM_LABEL) as RevenueStream[];

function formatDateBr(isoDate: string): string {
  return isoDate.split("-").reverse().join("/");
}

interface ProjectFinanceDialogProps {
  project: DashboardProject;
}

export function ProjectFinanceDialog({ project }: ProjectFinanceDialogProps) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [schedules, setSchedules] = useState<FinanceProjectIncome[]>([]);
  const [institutions, setInstitutions] = useState<FinanceInstitution[]>([]);

  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [startOn, setStartOn] = useState(() => todayInSaoPaulo());
  const [monthCount, setMonthCount] = useState("6");
  const [scope, setScope] = useState<FinanceScope>("company");
  const [revenueStream, setRevenueStream] = useState<RevenueStream>("freelance");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("pix");
  const [institutionId, setInstitutionId] = useState("");
  const [notes, setNotes] = useState("");

  const loadSchedules = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/finance/project-incomes?project=${encodeURIComponent(project.slug)}`,
        { credentials: "include" },
      );
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        projectIncomes?: FinanceProjectIncome[];
        institutions?: FinanceInstitution[];
      };
      if (!res.ok) {
        throw new Error(data.error || "Could not load project finance schedules");
      }
      setSchedules(data.projectIncomes ?? []);
      setInstitutions(data.institutions ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load project finance schedules");
    } finally {
      setLoading(false);
    }
  }, [project.slug]);

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (nextOpen) {
      void loadSchedules();
    }
  };

  const parsedAmountCents = amount.trim() ? parseBrlToCents(amount) : null;
  const parsedMonths = Number.parseInt(monthCount, 10);
  const previewValid =
    parsedAmountCents != null &&
    parsedAmountCents > 0 &&
    Number.isInteger(parsedMonths) &&
    parsedMonths >= 1 &&
    parsedMonths <= 120 &&
    /^\d{4}-\d{2}-\d{2}$/.test(startOn);
  const previewEndOn = previewValid ? addMonths(startOn, parsedMonths - 1) : null;

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const amountCents = parseBrlToCents(amount);
    if (amountCents == null || amountCents <= 0) {
      setError("Enter a monthly amount greater than zero, e.g. 5000,00");
      return;
    }
    const months = Number.parseInt(monthCount, 10);
    if (!Number.isInteger(months) || months < 1 || months > 120) {
      setError("Enter a number of months between 1 and 120");
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/finance/project-incomes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          projectId: project.appId,
          description: description.trim() || null,
          amountCents,
          startOn,
          monthCount: months,
          scope,
          revenueStream,
          paymentMethod,
          institutionId: institutionId || null,
          notes: notes.trim() || null,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        transactions?: { id: string }[];
      };
      if (!res.ok) {
        throw new Error(data.error || "Could not schedule project income");
      }
      const createdCount = data.transactions?.length ?? months;
      toast.success(
        `Scheduled ${createdCount} monthly income ${createdCount === 1 ? "entry" : "entries"} for ${project.name}`,
      );
      setDescription("");
      setAmount("");
      setNotes("");
      await loadSchedules();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not schedule project income";
      setError(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(scheduleId: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/finance/project-incomes/${scheduleId}`, {
        method: "DELETE",
        credentials: "include",
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        deletedPendingCount?: number;
      };
      if (!res.ok) {
        throw new Error(data.error || "Could not delete project income schedule");
      }
      toast.success(
        `Schedule removed (${data.deletedPendingCount ?? 0} pending monthly entries cancelled)`,
      );
      await loadSchedules();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not delete schedule";
      setError(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  }

  const totalScheduledCents = schedules.reduce((sum, s) => sum + s.totalAmountCents, 0);
  const totalReceivedCents = schedules.reduce((sum, s) => sum + s.receivedCents, 0);

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className="h-8 gap-1.5 text-xs shrink-0"
          data-testid="project-finance-button"
        >
          <DollarSign className="h-3.5 w-3.5 text-emerald-500" />
          <span>Project Finance</span>
        </Button>
      </DialogTrigger>

      <DialogContent
        className="max-h-[90vh] overflow-y-auto sm:max-w-[580px]"
        data-testid="project-finance-dialog"
      >
        <DialogHeader>
          <div className="flex items-start justify-between gap-3 pr-6">
            <div>
              <DialogTitle className="flex items-center gap-2 text-base">
                <CalendarClock className="h-4 w-4 text-primary" />
                Project Finance — {project.name}
              </DialogTitle>
              <DialogDescription className="mt-1 text-xs">
                Schedule recurring monthly income from this project. Each month is added automatically to your Finances ledger.
              </DialogDescription>
            </div>
            <Button variant="outline" size="sm" asChild className="h-7 gap-1 text-xs shrink-0">
              <Link href={`/financas?project=${encodeURIComponent(project.slug)}`}>
                <span>Open Finance</span>
                <ExternalLink className="h-3 w-3" />
              </Link>
            </Button>
          </div>
        </DialogHeader>

        {error ? (
          <p
            className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
            role="alert"
            data-testid="project-finance-error"
          >
            {error}
          </p>
        ) : null}

        <div className="space-y-4">
          <div className="rounded-lg border bg-muted/20 p-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Active recurring income ({schedules.length})
              </h3>
              {schedules.length > 0 ? (
                <span className="text-xs text-muted-foreground">
                  Received {formatBrl(totalReceivedCents)} of {formatBrl(totalScheduledCents)}
                </span>
              ) : null}
            </div>

            {loading ? (
              <div className="flex items-center gap-2 py-4 text-xs text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Loading schedules...
              </div>
            ) : schedules.length === 0 ? (
              <p className="py-2 text-xs text-muted-foreground" data-testid="project-finance-empty">
                No recurring income schedules linked to {project.name} yet.
              </p>
            ) : (
              <ul className="flex flex-col gap-2" data-testid="project-finance-list">
                {schedules.map((item) => (
                  <li
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-background p-2.5 text-xs"
                    data-testid={`project-income-item-${item.id}`}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-foreground">{item.description}</p>
                      <p className="text-[11px] text-muted-foreground">
                        {formatBrl(item.amountCents)}/mo · {item.monthCount}{" "}
                        {item.monthCount === 1 ? "month" : "months"} ({formatDateBr(item.startOn)} →{" "}
                        {formatDateBr(item.endOn)}) · {SCOPE_LABEL[item.scope]} ·{" "}
                        {STREAM_LABEL[item.revenueStream]}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        Total {formatBrl(item.totalAmountCents)} · {item.receivedCount}/
                        {item.monthCount} received
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 gap-1 px-2 text-xs text-destructive hover:text-destructive"
                      disabled={busy}
                      data-testid={`project-income-delete-${item.id}`}
                      onClick={() => void handleDelete(item.id)}
                    >
                      <Trash2 className="h-3 w-3" />
                      Remove
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <form
            onSubmit={handleSubmit}
            className="space-y-3 rounded-lg border p-3"
            data-testid="project-income-form"
          >
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Add recurring monthly income
            </h3>

            <div className="grid gap-2.5 sm:grid-cols-2">
              <label className="text-xs font-medium sm:col-span-2">
                Description <span className="font-normal text-muted-foreground">(optional)</span>
                <input
                  className="mt-1 w-full rounded-md border bg-background px-2.5 py-1.5 text-sm"
                  placeholder={`${project.name} — Monthly income`}
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  disabled={busy}
                  data-testid="project-income-description"
                />
              </label>

              <label className="text-xs font-medium">
                Monthly amount (R$)
                <input
                  className="mt-1 w-full rounded-md border bg-background px-2.5 py-1.5 text-sm"
                  inputMode="decimal"
                  placeholder="5000,00"
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                  required
                  disabled={busy}
                  data-testid="project-income-amount"
                />
              </label>

              <label className="text-xs font-medium">
                Number of months
                <input
                  className="mt-1 w-full rounded-md border bg-background px-2.5 py-1.5 text-sm"
                  type="number"
                  min={1}
                  max={120}
                  value={monthCount}
                  onChange={(event) => setMonthCount(event.target.value)}
                  required
                  disabled={busy}
                  data-testid="project-income-months"
                />
              </label>

              <label className="text-xs font-medium">
                First payment date
                <input
                  className="mt-1 w-full rounded-md border bg-background px-2.5 py-1.5 text-sm"
                  type="date"
                  value={startOn}
                  onChange={(event) => setStartOn(event.target.value)}
                  required
                  disabled={busy}
                  data-testid="project-income-start"
                />
              </label>

              <label className="text-xs font-medium">
                Scope
                <select
                  className="mt-1 w-full rounded-md border bg-background px-2.5 py-1.5 text-sm"
                  value={scope}
                  onChange={(event) => setScope(event.target.value as FinanceScope)}
                  disabled={busy}
                  data-testid="project-income-scope"
                >
                  <option value="company">Company</option>
                  <option value="personal">Personal</option>
                </select>
              </label>

              <label className="text-xs font-medium">
                Revenue source
                <select
                  className="mt-1 w-full rounded-md border bg-background px-2.5 py-1.5 text-sm"
                  value={revenueStream}
                  onChange={(event) => setRevenueStream(event.target.value as RevenueStream)}
                  disabled={busy}
                  data-testid="project-income-stream"
                >
                  {STREAMS.map((stream) => (
                    <option key={stream} value={stream}>
                      {STREAM_LABEL[stream]}
                    </option>
                  ))}
                </select>
              </label>

              <label className="text-xs font-medium">
                Payment method
                <select
                  className="mt-1 w-full rounded-md border bg-background px-2.5 py-1.5 text-sm"
                  value={paymentMethod}
                  onChange={(event) => setPaymentMethod(event.target.value as PaymentMethod)}
                  disabled={busy}
                >
                  {METHODS.map((method) => (
                    <option key={method} value={method}>
                      {PAYMENT_LABEL[method]}
                    </option>
                  ))}
                </select>
              </label>

              <label className="text-xs font-medium sm:col-span-2">
                Institution <span className="font-normal text-muted-foreground">(optional)</span>
                <select
                  className="mt-1 w-full rounded-md border bg-background px-2.5 py-1.5 text-sm"
                  value={institutionId}
                  onChange={(event) => setInstitutionId(event.target.value)}
                  disabled={busy}
                >
                  <option value="">None</option>
                  {institutions.map((ins) => (
                    <option key={ins.id} value={ins.id}>
                      {ins.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="text-xs font-medium sm:col-span-2">
                Notes <span className="font-normal text-muted-foreground">(optional)</span>
                <input
                  className="mt-1 w-full rounded-md border bg-background px-2.5 py-1.5 text-sm"
                  placeholder="Contract terms, retainer details..."
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  disabled={busy}
                />
              </label>
            </div>

            {previewValid && previewEndOn && parsedAmountCents != null ? (
              <p
                className="rounded-md bg-muted/50 px-2.5 py-2 text-xs text-muted-foreground"
                data-testid="project-income-preview"
              >
                Will automatically add <strong>{parsedMonths}</strong> monthly pending income{" "}
                {parsedMonths === 1 ? "entry" : "entries"} of{" "}
                <strong>{formatBrl(parsedAmountCents)}</strong> (total{" "}
                <strong>{formatBrl(parsedAmountCents * parsedMonths)}</strong>) from{" "}
                {formatDateBr(startOn)} to {formatDateBr(previewEndOn)}.
              </p>
            ) : null}

            <div className="flex justify-end">
              <Button
                type="submit"
                size="sm"
                disabled={busy}
                className="gap-1.5 text-xs"
                data-testid="project-income-submit"
              >
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                Schedule recurring income
              </Button>
            </div>
          </form>
        </div>
      </DialogContent>
    </Dialog>
  );
}
