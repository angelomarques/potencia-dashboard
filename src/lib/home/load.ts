import "server-only";
import { parseAnalyticsQuery } from "@/lib/analytics/parse";
import { PLATFORM_META } from "@/lib/analytics/platforms";
import { loadAnalyticsScreen } from "@/lib/analytics/repo";
import { todayInSaoPaulo } from "@/lib/finance/money";
import { parseFinanceQuery } from "@/lib/finance/parse";
import { loadFinanceScreen } from "@/lib/finance/repo";
import { loadHomeGoals } from "@/lib/goals/repo";
import { listPendingDueTasks } from "@/lib/kanban/service";
import { computeLeadsReport } from "@/lib/leads/report";
import {
  leadsStorageConfigured,
  listAllOutreachLogs,
  listLeads,
} from "@/lib/leads/repo";
import type { HomeGoalsSummary } from "@/lib/goals/types";
import type {
  HomeAnalyticsSummary,
  HomeDashboardData,
  HomeFinanceSummary,
  HomeLeadsSummary,
  HomeSection,
  HomeTodayTasksSummary,
} from "./types";

const DAY_MS = 24 * 60 * 60 * 1000;

export interface HomeLoadDeps {
  loadFinanceScreen: typeof loadFinanceScreen;
  leadsStorageConfigured: typeof leadsStorageConfigured;
  listLeads: typeof listLeads;
  listAllOutreachLogs: typeof listAllOutreachLogs;
  loadAnalyticsScreen: typeof loadAnalyticsScreen;
  listPendingDueTasks: typeof listPendingDueTasks;
  loadHomeGoals: typeof loadHomeGoals;
}

const DEFAULT_HOME_DEPS: HomeLoadDeps = {
  loadFinanceScreen,
  leadsStorageConfigured,
  listLeads,
  listAllOutreachLogs,
  loadAnalyticsScreen,
  listPendingDueTasks,
  loadHomeGoals,
};

export function saoPauloDayBounds(nowMs: number): {
  dueFromMs: number;
  dueToMs: number;
} {
  const asOfDate = todayInSaoPaulo(new Date(nowMs));
  const [year, month, day] = asOfDate.split("-").map(Number);
  const dueFromMs = Date.UTC(year, month - 1, day, 3, 0, 0, 0);
  return { dueFromMs, dueToMs: dueFromMs + DAY_MS };
}

function formatMonthLabel(asOfDate: string): string {
  const [year, month] = asOfDate.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, 1)));
}

async function loadSection<T>(
  loader: () => Promise<HomeSection<T>>,
  fallbackMessage: string,
): Promise<HomeSection<T>> {
  try {
    return await loader();
  } catch (error: unknown) {
    const message =
      error instanceof Error && error.message ? error.message : fallbackMessage;
    return { status: "error", message };
  }
}

async function loadFinanceSection(
  userId: string,
  asOfDate: string,
  deps: HomeLoadDeps,
): Promise<HomeSection<HomeFinanceSummary>> {
  const screen = await deps.loadFinanceScreen(
    userId,
    parseFinanceQuery({ asOf: asOfDate }),
  );
  if (!screen.storageConfigured) {
    return { status: "unconfigured" };
  }
  const yearMonth =
    screen.report.query.period.kind === "month"
      ? screen.report.query.period.yearMonth
      : screen.report.query.period.year;
  return {
    status: "ready",
    data: {
      yearMonth,
      estimatedNetCents: screen.report.overview.netCents,
      realizedNetCents: screen.report.overview.realizedNetCents,
      incomeCents: screen.report.overview.incomeCents,
      expenseCents: screen.report.overview.expenseCents,
    },
  };
}

async function loadLeadsSection(
  nowMs: number,
  deps: HomeLoadDeps,
): Promise<HomeSection<HomeLeadsSummary>> {
  if (!deps.leadsStorageConfigured()) {
    return { status: "unconfigured" };
  }
  const [leads, logs] = await Promise.all([
    deps.listLeads(),
    deps.listAllOutreachLogs(),
  ]);
  const report = computeLeadsReport(leads, logs, nowMs);
  return {
    status: "ready",
    data: {
      leadsApproachedThisWeek: report.leadsApproachedThisWeek,
      approachesThisWeek: report.approachesThisWeek,
      leadsApproachedToday: report.leadsApproachedToday,
      replyRatePercent: report.replyRatePercent,
      engagedLeads: report.engagedLeads,
      contactedLeads: report.contactedLeads,
      meetingsBooked: report.meetingsBooked,
      wonLeads: report.wonLeads,
      overdueFollowUps: report.overdueFollowUps,
    },
  };
}

async function loadAnalyticsSection(
  userId: string,
  asOfDate: string,
  deps: HomeLoadDeps,
): Promise<HomeSection<HomeAnalyticsSummary>> {
  const screen = await deps.loadAnalyticsScreen(
    userId,
    parseAnalyticsQuery({ range: "all", asOf: asOfDate }),
  );
  if (!screen.storageConfigured) {
    return { status: "unconfigured" };
  }
  const { overview, platformBreakdown } = screen.report;
  return {
    status: "ready",
    data: {
      totalViews: overview.views,
      activeAccountsCount: overview.activeAccountsCount,
      totalAccountsCount: overview.totalAccountsCount,
      followersTotal: overview.followersTotal,
      platformBreakdown: platformBreakdown
        .filter((row) => row.views > 0)
        .map((row) => ({
          platform: row.platform,
          label: row.label,
          shortLabel: PLATFORM_META[row.platform].shortLabel,
          views: row.views,
          viewsSharePct: row.viewsSharePct,
        })),
    },
  };
}

async function loadTasksSection(
  tasksWindow: { dueFromMs: number; dueToMs: number },
  deps: HomeLoadDeps,
): Promise<HomeSection<HomeTodayTasksSummary>> {
  const tasks = await deps.listPendingDueTasks(tasksWindow);
  return {
    status: "ready",
    data: { tasks },
  };
}

async function loadGoalsSection(
  userId: string,
  asOfDate: string,
  deps: HomeLoadDeps,
): Promise<HomeSection<HomeGoalsSummary>> {
  const loaded = await deps.loadHomeGoals(userId, asOfDate);
  if (!loaded.storageConfigured) {
    return { status: "unconfigured" };
  }
  return { status: "ready", data: loaded.summary };
}

export async function loadHomeDashboard(
  userId: string,
  nowMs: number = Date.now(),
  deps: Partial<HomeLoadDeps> = {},
): Promise<HomeDashboardData> {
  const resolved: HomeLoadDeps = { ...DEFAULT_HOME_DEPS, ...deps };
  const asOfDate = todayInSaoPaulo(new Date(nowMs));
  const monthLabel = formatMonthLabel(asOfDate);
  const tasksWindow = saoPauloDayBounds(nowMs);

  const [finance, leads, analytics, tasks, goals] = await Promise.all([
    loadSection(
      () => loadFinanceSection(userId, asOfDate, resolved),
      "Failed to load finance summary",
    ),
    loadSection(
      () => loadLeadsSection(nowMs, resolved),
      "Failed to load leads summary",
    ),
    loadSection(
      () => loadAnalyticsSection(userId, asOfDate, resolved),
      "Failed to load analytics summary",
    ),
    loadSection(
      () => loadTasksSection(tasksWindow, resolved),
      "Failed to load today's tasks",
    ),
    loadSection(
      () => loadGoalsSection(userId, asOfDate, resolved),
      "Failed to load goals",
    ),
  ]);

  return {
    asOfDate,
    monthLabel,
    tasksWindow,
    finance,
    leads,
    analytics,
    tasks,
    goals,
  };
}
