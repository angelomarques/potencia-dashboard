import type { SocialPlatform } from "@/lib/analytics/types";
import type { HomeGoalsSummary } from "@/lib/goals/types";
import type { PendingDueTask } from "@/lib/kanban/pending-due";

export type HomeSection<T> =
  | { status: "ready"; data: T }
  | { status: "unconfigured" }
  | { status: "error"; message: string };

export interface HomeFinanceSummary {
  yearMonth: string;
  estimatedNetCents: number;
  realizedNetCents: number;
  incomeCents: number;
  expenseCents: number;
}

export interface HomeLeadsSummary {
  leadsApproachedThisWeek: number;
  approachesThisWeek: number;
  leadsApproachedToday: number;
  replyRatePercent: number;
  engagedLeads: number;
  contactedLeads: number;
  meetingsBooked: number;
  wonLeads: number;
  overdueFollowUps: number;
}

export interface HomeAnalyticsPlatformBreakdown {
  platform: SocialPlatform;
  label: string;
  shortLabel: string;
  views: number;
  viewsSharePct: number;
}

export interface HomeAnalyticsSummary {
  totalViews: number;
  activeAccountsCount: number;
  totalAccountsCount: number;
  followersTotal: number;
  platformBreakdown: HomeAnalyticsPlatformBreakdown[];
}

export interface HomeTodayTasksSummary {
  tasks: PendingDueTask[];
}

export interface HomeDashboardData {
  asOfDate: string;
  monthLabel: string;
  tasksWindow: { dueFromMs: number; dueToMs: number };
  finance: HomeSection<HomeFinanceSummary>;
  leads: HomeSection<HomeLeadsSummary>;
  analytics: HomeSection<HomeAnalyticsSummary>;
  tasks: HomeSection<HomeTodayTasksSummary>;
  goals: HomeSection<HomeGoalsSummary>;
}
