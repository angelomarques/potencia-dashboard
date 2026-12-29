"use client";

import React, { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Target, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  formatProgressLabel,
  parseLogAmount,
  periodLabel,
  unitLabel,
} from "@/lib/goals/format";
import { compareGoals } from "@/lib/goals/home";
import { periodYear } from "@/lib/goals/period";
import { canLinkParent, progressForGoal } from "@/lib/goals/progress";
import type {
  CreateGoalRequest,
  Goal,
  GoalLog,
  GoalPeriod,
  GoalTracking,
} from "@/lib/goals/types";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

interface GoalsPageProps {
  storageConfigured: boolean;
  initialGoals: Goal[];
  initialLogs: GoalLog[];
}

type TrackingDraft =
  | { kind: "check" }
  | { kind: "money"; currency: "USD" | "BRL"; target: string }
  | { kind: "count"; noun: string; target: string };

async function readError(res: Response): Promise<string> {
  try {
    const json = (await res.json()) as { error?: string };
    if (json.error) return json.error;
  } catch {
    /* ignore */
  }
  return `Request failed (${res.status})`;
}

function trackingFromDraft(draft: TrackingDraft): GoalTracking | null {
  if (draft.kind === "check") return { kind: "check" };
  const targetMinor = Number(draft.target);
  if (!Number.isInteger(targetMinor) || targetMinor <= 0) return null;
  if (draft.kind === "money") {
    return {
      kind: "progress",
      measure: { kind: "money", currency: draft.currency },
      targetMinor,
    };
  }
  const noun = draft.noun.trim();
  if (!noun) return null;
  return {
    kind: "progress",
    measure: { kind: "count", noun },
    targetMinor,
  };
}

function periodFromForm(
  kind: GoalPeriod["kind"],
  day: string,
  month: string,
  year: string,
): GoalPeriod | null {
  switch (kind) {
    case "day":
      return /^\d{4}-\d{2}-\d{2}$/.test(day) ? { kind: "day", date: day } : null;
    case "month":
      return /^\d{4}-(0[1-9]|1[0-2])$/.test(month)
        ? { kind: "month", yearMonth: month }
        : null;
    case "year": {
      const n = Number(year);
      return Number.isInteger(n) && n >= 2000 && n <= 2100
        ? { kind: "year", year: n }
        : null;
    }
    default: {
      const _never: never = kind;
      return _never;
    }
  }
}

export function GoalsPage({
  storageConfigured,
  initialGoals,
  initialLogs,
}: GoalsPageProps) {
  const router = useRouter();
  const [goals, setGoals] = useState(initialGoals);
  const [logs, setLogs] = useState(initialLogs);
  const [busy, setBusy] = useState(false);
  const [title, setTitle] = useState("");
  const [periodKind, setPeriodKind] = useState<GoalPeriod["kind"]>("year");
  const [day, setDay] = useState("");
  const [month, setMonth] = useState("");
  const [year, setYear] = useState("2027");
  const [trackingDraft, setTrackingDraft] = useState<TrackingDraft>({
    kind: "money",
    currency: "USD",
    target: "10000000",
  });
  const [parentId, setParentId] = useState<string>("none");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [logAmount, setLogAmount] = useState("");

  const years = useMemo(() => {
    const set = new Set(goals.map((goal) => periodYear(goal.period)));
    return [...set].sort((a, b) => b - a);
  }, [goals]);

  async function refresh() {
    const res = await fetch("/api/goals", { credentials: "include" });
    if (!res.ok) throw new Error(await readError(res));
    const json = (await res.json()) as { goals: Goal[]; logs: GoalLog[] };
    setGoals(json.goals);
    setLogs(json.logs);
    router.refresh();
  }

  async function onCreate(event: React.FormEvent) {
    event.preventDefault();
    const period = periodFromForm(periodKind, day, month, year);
    const tracking = trackingFromDraft(trackingDraft);
    if (!period || !tracking) {
      toast.error("Fill period and tracking before saving");
      return;
    }
    const body: CreateGoalRequest = {
      title: title.trim(),
      period,
      tracking,
      parentId: parentId === "none" ? null : parentId,
    };
    setBusy(true);
    try {
      const res = await fetch("/api/goals", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error(await readError(res));
      setTitle("");
      toast.success("Goal created");
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not create goal");
    } finally {
      setBusy(false);
    }
  }

  async function onParentChange(goal: Goal, nextParentId: string) {
    setBusy(true);
    try {
      const res = await fetch(`/api/goals/${goal.id}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          parentId: nextParentId === "none" ? null : nextParentId,
        }),
      });
      if (!res.ok) throw new Error(await readError(res));
      toast.success("Parent updated");
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update parent");
    } finally {
      setBusy(false);
    }
  }

  async function onSave(goal: Goal, nextTitle: string, nextTarget: string) {
    const titleValue = nextTitle.trim();
    if (!titleValue) {
      toast.error("Title is required");
      return;
    }
    const body: { title: string; targetMinor?: number } = { title: titleValue };
    if (goal.tracking.kind === "progress") {
      const targetMinor = Number(nextTarget);
      if (!Number.isInteger(targetMinor) || targetMinor <= 0) {
        toast.error("Target must be a positive integer");
        return;
      }
      body.targetMinor = targetMinor;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/goals/${goal.id}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error(await readError(res));
      toast.success("Goal updated");
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update goal");
    } finally {
      setBusy(false);
    }
  }

  async function onDelete(goal: Goal) {
    setBusy(true);
    try {
      const res = await fetch(`/api/goals/${goal.id}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!res.ok) throw new Error(await readError(res));
      toast.success("Goal deleted");
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not delete goal");
    } finally {
      setBusy(false);
    }
  }

  async function onLog(goal: Goal) {
    if (goal.tracking.kind !== "progress") return;
    const amountMinor = parseLogAmount(logAmount, goal.tracking.measure);
    if (amountMinor == null) {
      toast.error("Enter a positive amount");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/goals/${goal.id}/logs`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "progress", amountMinor }),
      });
      if (!res.ok) throw new Error(await readError(res));
      setLogAmount("");
      toast.success("Progress logged");
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not log progress");
    } finally {
      setBusy(false);
    }
  }

  const draftPeriod = periodFromForm(periodKind, day, month, year);
  const draftTracking = trackingFromDraft(trackingDraft);
  const parentChoices =
    draftPeriod && draftTracking
      ? goals.filter((parent) =>
          canLinkParent(
            { id: "__draft__", period: draftPeriod, tracking: draftTracking },
            parent,
            goals,
          ),
        )
      : [];

  if (!storageConfigured) {
    return (
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-6 py-6">
        <h1 className="text-2xl font-bold tracking-tight">Goals</h1>
        <p className="text-sm text-muted-foreground">
          Goals storage is not configured.
        </p>
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-6 py-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
          <Target className="h-5 w-5 text-orange-500" />
          Goals
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Year, month, and day goals. Child logs roll up to compatible parents.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">New goal</CardTitle>
        </CardHeader>
        <CardContent>
          <form className="grid gap-4 sm:grid-cols-2" onSubmit={onCreate}>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="goal-title">Title</Label>
              <Input
                id="goal-title"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="2027 $100k"
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label>Period</Label>
              <Select
                value={periodKind}
                onValueChange={(value) =>
                  setPeriodKind(value as GoalPeriod["kind"])
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="year">Year</SelectItem>
                  <SelectItem value="month">Month</SelectItem>
                  <SelectItem value="day">Day</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {periodKind === "year" ? (
              <div className="space-y-1.5">
                <Label htmlFor="goal-year">Year</Label>
                <Input
                  id="goal-year"
                  value={year}
                  onChange={(event) => setYear(event.target.value)}
                />
              </div>
            ) : null}
            {periodKind === "month" ? (
              <div className="space-y-1.5">
                <Label htmlFor="goal-month">Month</Label>
                <Input
                  id="goal-month"
                  type="month"
                  value={month}
                  onChange={(event) => setMonth(event.target.value)}
                />
              </div>
            ) : null}
            {periodKind === "day" ? (
              <div className="space-y-1.5">
                <Label htmlFor="goal-day">Date</Label>
                <Input
                  id="goal-day"
                  type="date"
                  value={day}
                  onChange={(event) => setDay(event.target.value)}
                />
              </div>
            ) : null}
            <div className="space-y-1.5">
              <Label>Tracking</Label>
              <Select
                value={
                  trackingDraft.kind === "money"
                    ? `money-${trackingDraft.currency}`
                    : trackingDraft.kind
                }
                onValueChange={(value) => {
                  if (value === "check") setTrackingDraft({ kind: "check" });
                  else if (value === "count") {
                    setTrackingDraft({ kind: "count", noun: "people", target: "10" });
                  } else if (value === "money-USD") {
                    setTrackingDraft({
                      kind: "money",
                      currency: "USD",
                      target: "10000000",
                    });
                  } else {
                    setTrackingDraft({
                      kind: "money",
                      currency: "BRL",
                      target: "10000000",
                    });
                  }
                }}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="check">Check</SelectItem>
                  <SelectItem value="money-USD">Money USD (cents)</SelectItem>
                  <SelectItem value="money-BRL">Money BRL (centavos)</SelectItem>
                  <SelectItem value="count">Count</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {trackingDraft.kind === "money" ? (
              <div className="space-y-1.5">
                <Label htmlFor="goal-target">Target (minor units)</Label>
                <Input
                  id="goal-target"
                  value={trackingDraft.target}
                  onChange={(event) =>
                    setTrackingDraft({ ...trackingDraft, target: event.target.value })
                  }
                />
              </div>
            ) : null}
            {trackingDraft.kind === "count" ? (
              <>
                <div className="space-y-1.5">
                  <Label htmlFor="goal-noun">Noun</Label>
                  <Input
                    id="goal-noun"
                    value={trackingDraft.noun}
                    onChange={(event) =>
                      setTrackingDraft({ ...trackingDraft, noun: event.target.value })
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="goal-count-target">Target</Label>
                  <Input
                    id="goal-count-target"
                    value={trackingDraft.target}
                    onChange={(event) =>
                      setTrackingDraft({ ...trackingDraft, target: event.target.value })
                    }
                  />
                </div>
              </>
            ) : null}
            <div className="space-y-1.5 sm:col-span-2">
              <Label>Parent</Label>
              <Select value={parentId} onValueChange={setParentId}>
                <SelectTrigger>
                  <SelectValue placeholder="No parent" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">No parent</SelectItem>
                  {parentChoices.map((parent) => (
                    <SelectItem key={parent.id} value={parent.id}>
                      {parent.title} · {periodLabel(parent.period)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="sm:col-span-2">
              <Button type="submit" disabled={busy}>
                Create goal
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {years.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No goals yet. Create a year goal, then a January child to track on Home.
        </p>
      ) : (
        years.map((yearValue) => (
          <YearGroup
            key={yearValue}
            year={yearValue}
            goals={goals}
            logs={logs}
            busy={busy}
            expandedId={expandedId}
            logAmount={logAmount}
            onExpand={setExpandedId}
            onLogAmount={setLogAmount}
            onParentChange={onParentChange}
            onSave={onSave}
            onDelete={onDelete}
            onLog={onLog}
          />
        ))
      )}
    </div>
  );
}

function YearGroup({
  year,
  goals,
  logs,
  busy,
  expandedId,
  logAmount,
  onExpand,
  onLogAmount,
  onParentChange,
  onSave,
  onDelete,
  onLog,
}: {
  year: number;
  goals: Goal[];
  logs: GoalLog[];
  busy: boolean;
  expandedId: string | null;
  logAmount: string;
  onExpand: (id: string | null) => void;
  onLogAmount: (value: string) => void;
  onParentChange: (goal: Goal, parentId: string) => void;
  onSave: (goal: Goal, title: string, target: string) => void;
  onDelete: (goal: Goal) => void;
  onLog: (goal: Goal) => void;
}) {
  const scoped = goals
    .filter((goal) => periodYear(goal.period) === year)
    .sort(compareGoals);
  const ids = new Set(scoped.map((goal) => goal.id));
  const roots = scoped.filter(
    (goal) => goal.parentId == null || !ids.has(goal.parentId),
  );

  return (
    <section className="space-y-3">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
        {year}
      </h2>
      <ul className="space-y-2">
        {roots.map((goal) => (
          <GoalNode
            key={goal.id}
            goal={goal}
            depth={0}
            scoped={scoped}
            allGoals={goals}
            logs={logs}
            busy={busy}
            expandedId={expandedId}
            logAmount={logAmount}
            onExpand={onExpand}
            onLogAmount={onLogAmount}
            onParentChange={onParentChange}
            onSave={onSave}
            onDelete={onDelete}
            onLog={onLog}
          />
        ))}
      </ul>
    </section>
  );
}

function GoalNode({
  goal,
  depth,
  scoped,
  allGoals,
  logs,
  busy,
  expandedId,
  logAmount,
  onExpand,
  onLogAmount,
  onParentChange,
  onSave,
  onDelete,
  onLog,
}: {
  goal: Goal;
  depth: number;
  scoped: Goal[];
  allGoals: Goal[];
  logs: GoalLog[];
  busy: boolean;
  expandedId: string | null;
  logAmount: string;
  onExpand: (id: string | null) => void;
  onLogAmount: (value: string) => void;
  onParentChange: (goal: Goal, parentId: string) => void;
  onSave: (goal: Goal, title: string, target: string) => void;
  onDelete: (goal: Goal) => void;
  onLog: (goal: Goal) => void;
}) {
  const [editTitle, setEditTitle] = useState(goal.title);
  const [editTarget, setEditTarget] = useState(
    goal.tracking.kind === "progress" ? String(goal.tracking.targetMinor) : "",
  );
  const children = scoped
    .filter((child) => child.parentId === goal.id)
    .sort(compareGoals);
  const progress = progressForGoal(goal, allGoals, logs);
  const ownLogs = logs.filter((log) => log.goalId === goal.id);
  const parents = allGoals.filter((parent) => canLinkParent(goal, parent, allGoals));
  const fill = Math.min(100, progress.ratio * 100);
  const expanded = expandedId === goal.id;

  return (
    <li>
      <div
        className={cn(
          "rounded-lg border border-border/70 bg-card p-3",
          depth > 0 && "ml-4 sm:ml-8",
        )}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <button
            type="button"
            className="min-w-0 flex-1 text-left"
            onClick={() => onExpand(expanded ? null : goal.id)}
          >
            <p className="text-sm font-medium text-foreground">{goal.title}</p>
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              <Badge variant="secondary" className="h-5 px-1.5 text-[11px]">
                {periodLabel(goal.period)}
              </Badge>
              <Badge variant="outline" className="h-5 px-1.5 text-[11px]">
                {unitLabel(goal.tracking)}
              </Badge>
              <span className="text-xs tabular-nums text-muted-foreground">
                {formatProgressLabel(
                  goal.tracking,
                  progress.loggedMinor,
                  progress.targetMinor,
                )}
              </span>
            </div>
            {goal.tracking.kind === "progress" ? (
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-orange-500"
                  style={{ width: `${fill}%` }}
                />
              </div>
            ) : null}
          </button>
          <div className="flex items-center gap-2">
            <Select
              value={goal.parentId ?? "none"}
              onValueChange={(value) => onParentChange(goal, value)}
              disabled={busy}
            >
              <SelectTrigger className="h-8 w-[160px] text-xs">
                <SelectValue placeholder="Parent" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">No parent</SelectItem>
                {parents.map((parent) => (
                  <SelectItem key={parent.id} value={parent.id}>
                    {parent.title}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              disabled={busy || children.length > 0}
              onClick={() => onDelete(goal)}
              aria-label={`Delete ${goal.title}`}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        </div>

        {expanded ? (
          <div className="mt-3 space-y-3 border-t border-border/60 pt-3">
            <div className="flex flex-wrap items-end gap-2">
              <div className="space-y-1">
                <Label className="text-xs">Title</Label>
                <Input
                  className="h-8 w-56"
                  value={editTitle}
                  onChange={(event) => setEditTitle(event.target.value)}
                />
              </div>
              {goal.tracking.kind === "progress" ? (
                <div className="space-y-1">
                  <Label className="text-xs">Target (minor units)</Label>
                  <Input
                    className="h-8 w-32"
                    value={editTarget}
                    onChange={(event) => setEditTarget(event.target.value)}
                  />
                </div>
              ) : null}
              <Button
                type="button"
                size="sm"
                disabled={busy}
                onClick={() => onSave(goal, editTitle, editTarget)}
              >
                Save
              </Button>
            </div>
            {goal.tracking.kind === "progress" ? (
              <div className="flex flex-wrap items-end gap-2">
                <div className="space-y-1">
                  <Label className="text-xs">Log progress</Label>
                  <Input
                    className="h-8 w-32"
                    value={logAmount}
                    onChange={(event) => onLogAmount(event.target.value)}
                    placeholder={
                      goal.tracking.measure.kind === "money" ? "1.00" : "1"
                    }
                  />
                </div>
                <Button
                  type="button"
                  size="sm"
                  disabled={busy}
                  onClick={() => onLog(goal)}
                >
                  Log
                </Button>
              </div>
            ) : null}
            <ul className="space-y-1 text-xs text-muted-foreground">
              {ownLogs.length === 0 ? (
                <li>No logs yet.</li>
              ) : (
                ownLogs.map((log) => (
                  <li key={log.id} className="tabular-nums">
                    {log.loggedOn} · {log.kind} · {log.amountMinor}
                    {log.note ? ` · ${log.note}` : ""}
                  </li>
                ))
              )}
            </ul>
          </div>
        ) : null}
      </div>
      {children.length > 0 ? (
        <ul className="mt-2 space-y-2">
          {children.map((child) => (
            <GoalNode
              key={child.id}
              goal={child}
              depth={depth + 1}
              scoped={scoped}
              allGoals={allGoals}
              logs={logs}
              busy={busy}
              expandedId={expandedId}
              logAmount={logAmount}
              onExpand={onExpand}
              onLogAmount={onLogAmount}
              onParentChange={onParentChange}
              onSave={onSave}
              onDelete={onDelete}
              onLog={onLog}
            />
          ))}
        </ul>
      ) : null}
    </li>
  );
}
