"use client";

import React, { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Calendar,
  CheckCircle2,
  FolderKanban,
  Landmark,
  Loader2,
  MessageSquareReply,
  RefreshCw,
  Send,
  Settings2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatCompactNumber, PLATFORM_META } from "@/lib/analytics/platforms";
import { formatBrl } from "@/lib/finance/money";
import { HomeGoalsCard } from "@/components/goals/home-goals-card";
import type {
  HomeDashboardData,
  HomeSection,
  HomeTodayTasksSummary,
} from "@/lib/home/types";
import type { PendingDueTask } from "@/lib/kanban/pending-due";
import { cn } from "@/lib/utils";

interface HomeDashboardProps {
  initial: HomeDashboardData;
}

type TaskApiRow = {
  id: string;
  title: string;
  due_date: number;
  priority: string;
  status_name: string;
  project_slug: string;
  project_name: string;
};

const TASK_PRIORITY_STYLE: Record<
  string,
  { label: string; className: string }
> = {
  urgent: {
    label: "Urgent",
    className:
      "border-red-500/20 bg-red-500/10 text-red-600 dark:text-red-400 font-medium",
  },
  high: {
    label: "High",
    className:
      "border-amber-500/20 bg-amber-500/10 text-amber-600 dark:text-amber-400",
  },
  medium: {
    label: "Medium",
    className:
      "border-blue-500/20 bg-blue-500/10 text-blue-600 dark:text-blue-400",
  },
  low: {
    label: "Low",
    className:
      "border-slate-500/20 bg-slate-500/10 text-slate-600 dark:text-slate-400",
  },
};

function formatAsOfDate(isoDate: string): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return isoDate;
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

function mapApiTask(row: TaskApiRow): PendingDueTask {
  return {
    id: row.id,
    title: row.title,
    dueDate: row.due_date,
    priority: row.priority,
    statusName: row.status_name,
    projectSlug: row.project_slug,
    projectName: row.project_name,
  };
}

interface HomeKpiCardProps<T> {
  testId: string;
  href: string;
  title: string;
  icon: React.ReactNode;
  section: HomeSection<T>;
  unconfiguredMessage: string;
  errorLabel: string;
  renderReady: (data: T) => React.ReactNode;
}

function HomeKpiCard<T>({
  testId,
  href,
  title,
  icon,
  section,
  unconfiguredMessage,
  errorLabel,
  renderReady,
}: HomeKpiCardProps<T>) {
  return (
    <Link
      href={href}
      className="group block h-full rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Card
        data-testid={testId}
        className="flex h-full flex-col justify-between border-border/70 transition-colors group-hover:border-primary/40"
      >
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
          <CardTitle className="text-xs font-medium text-muted-foreground">
            {title}
          </CardTitle>
          <span className="text-muted-foreground/80 transition-colors group-hover:text-foreground">
            {icon}
          </span>
        </CardHeader>
        <CardContent className="flex flex-1 flex-col justify-between gap-2">
          {section.status === "ready" ? (
            renderReady(section.data)
          ) : section.status === "unconfigured" ? (
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 text-sm font-medium text-muted-foreground">
                <Settings2 className="h-3.5 w-3.5 shrink-0" />
                <span>Not configured</span>
              </div>
              <p className="text-xs text-muted-foreground">
                {unconfiguredMessage}
              </p>
            </div>
          ) : (
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 text-sm font-medium text-destructive">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                <span>{errorLabel}</span>
              </div>
              <p className="text-xs text-muted-foreground line-clamp-2">
                {section.message}
              </p>
            </div>
          )}
        </CardContent>
      </Card>
    </Link>
  );
}

export function HomeDashboard({ initial }: HomeDashboardProps) {
  const router = useRouter();
  const [isRefreshing, startRefreshTransition] = useTransition();
  const [localTasks, setLocalTasks] =
    useState<HomeSection<HomeTodayTasksSummary> | null>(null);
  const [isSyncingLocalTasks, setIsSyncingLocalTasks] = useState(false);

  const tasksSection = localTasks ?? initial.tasks;

  useEffect(() => {
    if (initial.tasks.status !== "ready") {
      return;
    }

    const now = new Date();
    const dueFromMs = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
    ).getTime();
    const dueToMs = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() + 1,
    ).getTime();

    if (
      dueFromMs === initial.tasksWindow.dueFromMs &&
      dueToMs === initial.tasksWindow.dueToMs
    ) {
      return;
    }

    const controller = new AbortController();
    let active = true;

    async function syncBrowserLocalDayTasks() {
      setIsSyncingLocalTasks(true);
      try {
        const res = await fetch(
          `/api/tasks?pending=1&dueFrom=${dueFromMs}&dueTo=${dueToMs}`,
          { credentials: "include", signal: controller.signal },
        );
        if (!res.ok) {
          throw new Error(`Could not load tasks (${res.status})`);
        }
        const json = (await res.json()) as { tasks?: TaskApiRow[] };
        if (!active) return;
        const tasks = Array.isArray(json.tasks)
          ? json.tasks.map(mapApiTask)
          : [];
        setLocalTasks({ status: "ready", data: { tasks } });
      } catch (error: unknown) {
        if (!active || controller.signal.aborted) return;
        const message =
          error instanceof Error ? error.message : "Failed to load today's tasks";
        setLocalTasks({ status: "error", message });
      } finally {
        if (active) {
          setIsSyncingLocalTasks(false);
        }
      }
    }

    void syncBrowserLocalDayTasks();

    return () => {
      active = false;
      controller.abort();
    };
  }, [initial.tasks, initial.tasksWindow.dueFromMs, initial.tasksWindow.dueToMs]);

  const handleRefresh = () => {
    startRefreshTransition(() => {
      router.refresh();
    });
  };

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-6 py-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            Home
          </h1>
          <p className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
            <Calendar className="h-3.5 w-3.5" />
            <time dateTime={initial.asOfDate}>
              {formatAsOfDate(initial.asOfDate)}
            </time>
            <span>·</span>
            <span>{initial.monthLabel}</span>
          </p>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={handleRefresh}
          disabled={isRefreshing}
          className="gap-1.5"
        >
          <RefreshCw
            className={cn("h-3.5 w-3.5", isRefreshing && "animate-spin")}
          />
          Refresh
        </Button>
      </div>

      <HomeGoalsCard asOfDate={initial.asOfDate} section={initial.goals} />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <HomeKpiCard
          testId="home-card-finance"
          href="/financas"
          title="Estimated monthly net balance"
          icon={<Landmark className="h-4 w-4 text-emerald-700" />}
          section={initial.finance}
          unconfiguredMessage="Finance storage is not configured."
          errorLabel="Finance unavailable"
          renderReady={(data) => (
            <>
              <div
                className={cn(
                  "text-2xl font-bold tracking-tight tabular-nums",
                  data.estimatedNetCents >= 0
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-rose-600 dark:text-rose-400",
                )}
              >
                {formatBrl(data.estimatedNetCents)}
              </div>
              <div className="space-y-0.5 text-xs text-muted-foreground">
                <p>Realized {formatBrl(data.realizedNetCents)}</p>
                <p>
                  Income {formatBrl(data.incomeCents)} · Expenses{" "}
                  {formatBrl(data.expenseCents)}
                </p>
              </div>
            </>
          )}
        />

        <HomeKpiCard
          testId="home-card-leads-week"
          href="/leads"
          title="Leads approached this week"
          icon={<Send className="h-4 w-4 text-emerald-500" />}
          section={initial.leads}
          unconfiguredMessage="Leads storage is not configured."
          errorLabel="Leads unavailable"
          renderReady={(data) => (
            <>
              <div className="text-2xl font-bold tracking-tight tabular-nums text-foreground">
                {data.leadsApproachedThisWeek}
              </div>
              <div className="space-y-0.5 text-xs text-muted-foreground">
                <p>
                  {data.approachesThisWeek} touches ·{" "}
                  {data.leadsApproachedToday} today
                </p>
                <p>Week-to-date · Mon to today</p>
              </div>
            </>
          )}
        />

        <HomeKpiCard
          testId="home-card-leads-engagement"
          href="/leads"
          title="Leads reply & engagement"
          icon={<MessageSquareReply className="h-4 w-4 text-emerald-500" />}
          section={initial.leads}
          unconfiguredMessage="Leads storage is not configured."
          errorLabel="Engagement unavailable"
          renderReady={(data) => (
            <>
              <div className="text-2xl font-bold tracking-tight tabular-nums text-foreground">
                {data.replyRatePercent}%
              </div>
              <div className="space-y-0.5 text-xs text-muted-foreground">
                <p>
                  {data.engagedLeads} of {data.contactedLeads} contacted replied
                </p>
                <p>
                  {data.meetingsBooked} meetings · {data.wonLeads} won
                </p>
              </div>
            </>
          )}
        />

        <HomeKpiCard
          testId="home-card-analytics-views"
          href="/analytics"
          title="Total social media views"
          icon={<BarChart3 className="h-4 w-4 text-violet-500" />}
          section={initial.analytics}
          unconfiguredMessage="Analytics storage is not configured."
          errorLabel="Analytics unavailable"
          renderReady={(data) => (
            <>
              <div
                className="text-2xl font-bold tracking-tight tabular-nums text-foreground"
                title={data.totalViews.toLocaleString("en-US")}
              >
                {formatCompactNumber(data.totalViews)}
              </div>
              <div className="space-y-1.5 text-xs text-muted-foreground">
                <p>Across {data.activeAccountsCount} active profiles</p>
                {data.platformBreakdown.length > 0 ? (
                  <div className="flex flex-wrap gap-1">
                    {data.platformBreakdown.map((row) => (
                      <Badge
                        key={row.platform}
                        variant="outline"
                        className={cn(
                          "px-1.5 py-0 text-[10px] font-medium tabular-nums",
                          PLATFORM_META[row.platform].badgeClass,
                        )}
                      >
                        {row.shortLabel} {formatCompactNumber(row.views)}
                      </Badge>
                    ))}
                  </div>
                ) : null}
              </div>
            </>
          )}
        />
      </div>

      <Card data-testid="home-card-tasks-today" className="border-border/70">
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b border-border/60 pb-4">
          <div className="flex items-center gap-2.5">
            <FolderKanban className="h-4 w-4 text-amber-500" />
            <CardTitle className="text-base font-semibold">
              Tasks for today
            </CardTitle>
            {tasksSection.status === "ready" ? (
              <Badge variant="secondary" className="tabular-nums">
                {tasksSection.data.tasks.length} pending
              </Badge>
            ) : null}
            {isSyncingLocalTasks ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />
            ) : null}
          </div>

          <Button variant="ghost" size="sm" asChild className="gap-1 text-xs">
            <Link href="/projects">
              View projects
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </Button>
        </CardHeader>

        <CardContent className="pt-4">
          {tasksSection.status === "unconfigured" ? (
            <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
              <Settings2 className="h-4 w-4 shrink-0" />
              <span>Projects storage is not configured.</span>
            </div>
          ) : tasksSection.status === "error" ? (
            <div className="flex items-center gap-2 py-6 text-sm text-destructive">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{tasksSection.message}</span>
            </div>
          ) : tasksSection.data.tasks.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-border/80 px-6 py-10 text-center">
              <CheckCircle2 className="h-6 w-6 text-emerald-500" />
              <div className="space-y-1">
                <p className="text-sm font-medium text-foreground">
                  No pending tasks due today
                </p>
                <p className="text-xs text-muted-foreground">
                  Cards with due dates today across your project boards will
                  appear here.
                </p>
              </div>
              <Button variant="outline" size="sm" asChild>
                <Link href="/projects">Open Projects</Link>
              </Button>
            </div>
          ) : (
            <ul className="divide-y divide-border/60">
              {tasksSection.data.tasks.map((task) => {
                const priorityInfo =
                  TASK_PRIORITY_STYLE[task.priority.toLowerCase()] ??
                  TASK_PRIORITY_STYLE.medium;
                return (
                  <li
                    key={task.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="text-sm font-medium text-foreground">
                        {task.title}
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge
                          variant="outline"
                          className={cn(
                            "h-5 px-1.5 py-0 text-[11px]",
                            priorityInfo.className,
                          )}
                        >
                          {priorityInfo.label}
                        </Badge>
                        <Badge
                          variant="secondary"
                          className="h-5 px-1.5 py-0 text-[11px] font-normal"
                        >
                          {task.statusName}
                        </Badge>
                      </div>
                    </div>

                    <Link
                      href={`/projects/${task.projectSlug}`}
                      className="inline-flex items-center gap-1 rounded-md border border-border/70 bg-muted/40 px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:border-primary/40 hover:bg-muted"
                    >
                      {task.projectName}
                      <ArrowRight className="h-3 w-3 text-muted-foreground" />
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
