"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowRight, Settings2, Target } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  formatProgressLabel,
  parseLogAmount,
  unitLabel,
} from "@/lib/goals/format";
import type { HomeGoalRow, HomeGoalsSummary } from "@/lib/goals/types";
import type { HomeSection } from "@/lib/home/types";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

interface HomeGoalsCardProps {
  asOfDate: string;
  section: HomeSection<HomeGoalsSummary>;
}

async function readError(res: Response): Promise<string> {
  try {
    const json = (await res.json()) as { error?: string };
    if (json.error) return json.error;
  } catch {
    /* ignore */
  }
  return `Request failed (${res.status})`;
}

export function HomeGoalsCard({ asOfDate, section }: HomeGoalsCardProps) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [addTitle, setAddTitle] = useState("");
  const [addSlot, setAddSlot] = useState<"day" | "month">("day");
  const [addKind, setAddKind] = useState<"check" | "progress">("check");
  const [addTarget, setAddTarget] = useState("100");

  async function refresh() {
    router.refresh();
  }

  async function toggleCheck(row: HomeGoalRow) {
    setBusyId(row.goal.id);
    try {
      if (row.progress.complete) {
        const res = await fetch(`/api/goals/${row.goal.id}`, {
          credentials: "include",
        });
        if (!res.ok) throw new Error(await readError(res));
        const json = (await res.json()) as {
          logs: { id: string; kind: string }[];
        };
        const complete = json.logs.find((log) => log.kind === "complete");
        if (!complete) return;
        const del = await fetch(
          `/api/goals/${row.goal.id}/logs/${complete.id}`,
          { method: "DELETE", credentials: "include" },
        );
        if (!del.ok) throw new Error(await readError(del));
      } else {
        const res = await fetch(`/api/goals/${row.goal.id}/logs`, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ kind: "complete" }),
        });
        if (!res.ok) throw new Error(await readError(res));
      }
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update goal");
    } finally {
      setBusyId(null);
    }
  }

  async function logProgress(row: HomeGoalRow) {
    if (row.goal.tracking.kind !== "progress") return;
    const amountMinor = parseLogAmount(
      amounts[row.goal.id] ?? "",
      row.goal.tracking.measure,
    );
    if (amountMinor == null) {
      toast.error("Enter a positive amount");
      return;
    }
    setBusyId(row.goal.id);
    try {
      const res = await fetch(`/api/goals/${row.goal.id}/logs`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "progress", amountMinor }),
      });
      if (!res.ok) throw new Error(await readError(res));
      setAmounts((current) => ({ ...current, [row.goal.id]: "" }));
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not log progress");
    } finally {
      setBusyId(null);
    }
  }

  async function addGoal(event: React.FormEvent) {
    event.preventDefault();
    const title = addTitle.trim();
    if (!title) {
      toast.error("Title is required");
      return;
    }
    const period =
      addSlot === "day"
        ? { kind: "day" as const, date: asOfDate }
        : { kind: "month" as const, yearMonth: asOfDate.slice(0, 7) };
    const targetMinor = Number(addTarget);
    const tracking =
      addKind === "check"
        ? { kind: "check" as const }
        : Number.isInteger(targetMinor) && targetMinor > 0
          ? {
              kind: "progress" as const,
              measure: { kind: "money" as const, currency: "USD" as const },
              targetMinor,
            }
          : null;
    if (!tracking) {
      toast.error("Enter a positive target in cents");
      return;
    }
    setBusyId("add");
    try {
      const res = await fetch("/api/goals", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, period, tracking, parentId: null }),
      });
      if (!res.ok) throw new Error(await readError(res));
      setAddTitle("");
      toast.success("Goal added");
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not add goal");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Card data-testid="home-card-goals" className="border-border/70">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b border-border/60 pb-4">
        <div className="flex items-center gap-2.5">
          <Target className="h-4 w-4 text-orange-500" />
          <CardTitle className="text-base font-semibold">Goals</CardTitle>
        </div>
        <Button variant="ghost" size="sm" asChild className="gap-1 text-xs">
          <Link href="/goals">
            Manage goals
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </Button>
      </CardHeader>
      <CardContent className="pt-4">
        {section.status === "unconfigured" ? (
          <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
            <Settings2 className="h-4 w-4 shrink-0" />
            <span>Goals storage is not configured.</span>
          </div>
        ) : section.status === "error" ? (
          <div className="flex items-center gap-2 py-6 text-sm text-destructive">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{section.message}</span>
          </div>
        ) : (
          <div className="space-y-6">
            {section.data.daily.length > 0 ? (
              <GoalGroup
                testId="home-goals-today"
                heading="Today"
                rows={section.data.daily}
                busyId={busyId}
                amounts={amounts}
                onAmount={(id, value) =>
                  setAmounts((current) => ({ ...current, [id]: value }))
                }
                onToggle={toggleCheck}
                onLog={logProgress}
              />
            ) : null}
            {section.data.monthly.length > 0 ? (
              <GoalGroup
                testId="home-goals-month"
                heading="This month"
                rows={section.data.monthly}
                busyId={busyId}
                amounts={amounts}
                onAmount={(id, value) =>
                  setAmounts((current) => ({ ...current, [id]: value }))
                }
                onToggle={toggleCheck}
                onLog={logProgress}
              />
            ) : null}
            <AddHomeGoalForm
              asOfDate={asOfDate}
              busy={busyId === "add"}
              title={addTitle}
              slot={addSlot}
              kind={addKind}
              target={addTarget}
              empty={
                section.data.daily.length === 0 &&
                section.data.monthly.length === 0
              }
              onTitle={setAddTitle}
              onSlot={setAddSlot}
              onKind={setAddKind}
              onTarget={setAddTarget}
              onSubmit={addGoal}
            />
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function AddHomeGoalForm({
  asOfDate,
  busy,
  title,
  slot,
  kind,
  target,
  empty,
  onTitle,
  onSlot,
  onKind,
  onTarget,
  onSubmit,
}: {
  asOfDate: string;
  busy: boolean;
  title: string;
  slot: "day" | "month";
  kind: "check" | "progress";
  target: string;
  empty: boolean;
  onTitle: (value: string) => void;
  onSlot: (value: "day" | "month") => void;
  onKind: (value: "check" | "progress") => void;
  onTarget: (value: string) => void;
  onSubmit: (event: React.FormEvent) => void;
}) {
  return (
    <form
      className={cn(
        "space-y-4",
        !empty && "border-t border-border/60 pt-4",
      )}
      onSubmit={onSubmit}
    >
      <div className="space-y-1">
        <p className="text-sm font-medium text-foreground">
          {empty ? "No goals for today or this month" : "Add a goal"}
        </p>
        <p className="text-xs text-muted-foreground">
          Add a today or this-month goal. Link a parent on Manage goals.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="home-goal-title">Title</Label>
          <Input
            id="home-goal-title"
            value={title}
            onChange={(event) => onTitle(event.target.value)}
            placeholder="Ship the launch checklist"
          />
        </div>
        <div className="flex gap-2">
          <Button
            type="button"
            size="sm"
            variant={slot === "day" ? "secondary" : "outline"}
            onClick={() => onSlot("day")}
          >
            Today · {asOfDate}
          </Button>
          <Button
            type="button"
            size="sm"
            variant={slot === "month" ? "secondary" : "outline"}
            onClick={() => onSlot("month")}
          >
            This month · {asOfDate.slice(0, 7)}
          </Button>
        </div>
        <div className="flex gap-2">
          <Button
            type="button"
            size="sm"
            variant={kind === "check" ? "secondary" : "outline"}
            onClick={() => onKind("check")}
          >
            Check
          </Button>
          <Button
            type="button"
            size="sm"
            variant={kind === "progress" ? "secondary" : "outline"}
            onClick={() => onKind("progress")}
          >
            Progress
          </Button>
        </div>
        {kind === "progress" ? (
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="home-goal-target">Target (USD cents)</Label>
            <Input
              id="home-goal-target"
              value={target}
              onChange={(event) => onTarget(event.target.value)}
            />
          </div>
        ) : null}
      </div>
      <Button type="submit" size="sm" disabled={busy}>
        Add goal
      </Button>
    </form>
  );
}

function GoalGroup({
  testId,
  heading,
  rows,
  busyId,
  amounts,
  onAmount,
  onToggle,
  onLog,
}: {
  testId: string;
  heading: string;
  rows: HomeGoalRow[];
  busyId: string | null;
  amounts: Record<string, string>;
  onAmount: (id: string, value: string) => void;
  onToggle: (row: HomeGoalRow) => void;
  onLog: (row: HomeGoalRow) => void;
}) {
  return (
    <section data-testid={testId} className="space-y-3">
      <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {heading}
      </h2>
      <ul className="divide-y divide-border/60">
        {rows.map((row) => (
          <li key={row.goal.id} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center gap-2">
                  {row.goal.tracking.kind === "check" ? (
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-orange-500"
                      checked={row.progress.complete}
                      disabled={busyId === row.goal.id}
                      onChange={() => onToggle(row)}
                      aria-label={`Mark ${row.goal.title} complete`}
                    />
                  ) : null}
                  <p className="text-sm font-medium text-foreground">
                    {row.goal.title}
                  </p>
                </div>
                {row.goal.tracking.kind === "progress" ? (
                  <>
                    <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full rounded-full bg-orange-500"
                        style={{
                          width: `${Math.min(100, row.progress.ratio * 100)}%`,
                        }}
                      />
                    </div>
                    <p className="text-xs tabular-nums text-muted-foreground">
                      {formatProgressLabel(
                        row.goal.tracking,
                        row.progress.loggedMinor,
                        row.progress.targetMinor,
                      )}{" "}
                      · {unitLabel(row.goal.tracking)}
                    </p>
                  </>
                ) : null}
                {row.ancestors.length > 0 ? (
                  <div className="flex flex-wrap gap-1">
                    {row.ancestors.map((ancestor) => (
                      <Badge
                        key={ancestor.id}
                        variant="outline"
                        className="h-5 px-1.5 text-[11px] font-normal tabular-nums"
                      >
                        {ancestor.title}{" "}
                        {ancestor.progress.loggedMinor}/{ancestor.progress.targetMinor}
                      </Badge>
                    ))}
                  </div>
                ) : null}
              </div>
              {row.goal.tracking.kind === "progress" ? (
                <div className="flex items-center gap-1.5">
                  <Input
                    className="h-8 w-24"
                    value={amounts[row.goal.id] ?? ""}
                    onChange={(event) => onAmount(row.goal.id, event.target.value)}
                    placeholder={
                      row.goal.tracking.measure.kind === "money" ? "1.00" : "1"
                    }
                    aria-label={`Amount for ${row.goal.title}`}
                  />
                  <Button
                    type="button"
                    size="sm"
                    disabled={busyId === row.goal.id}
                    onClick={() => onLog(row)}
                  >
                    Log
                  </Button>
                </div>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
