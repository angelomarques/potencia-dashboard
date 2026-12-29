import { describe, expect, it, vi } from "vitest";
import { buildAnalyticsReport } from "@/lib/analytics/summary";
import type {
  AnalyticsScreen,
  SocialAccount,
  SocialDailySnapshot,
} from "@/lib/analytics/types";
import { buildFinanceReport } from "@/lib/finance/summary";
import type { FinanceScreen, FinanceTransaction } from "@/lib/finance/types";
import type { PendingDueTask } from "@/lib/kanban/pending-due";
import type { LeadOutreachLog, LeadWithStats } from "@/lib/leads/types";
import { loadHomeDashboard, saoPauloDayBounds, type HomeLoadDeps } from "../load";

const NOW_MS = Date.UTC(2026, 11, 13, 15, 0, 0); // 2026-12-13 12:00 America/Sao_Paulo

function makeFinanceScreen(storageConfigured = true): FinanceScreen {
  const query = {
    period: { kind: "month" as const, yearMonth: "2026-12" },
    scope: "all" as const,
    asOf: "2026-12-13",
  };
  const transactions: FinanceTransaction[] = storageConfigured
    ? [
        {
          id: "inc_1",
          occurredOn: "2026-12-05",
          description: "Client retainer",
          categoryId: null,
          type: "income",
          amountCents: 1_000_000,
          institutionId: null,
          paymentMethod: "pix",
          status: "completed",
          notes: null,
          installmentIndex: null,
          installmentCount: null,
          recurrence: "none",
          recurrenceEndOn: null,
          owedBackCents: 0,
          owedBackPending: false,
          scope: "company",
          revenueStream: "freelance",
          transferDirection: null,
          entryKind: "transaction",
          parentId: null,
          projectId: null,
          projectIncomeId: null,
          createdAt: 1,
          updatedAt: 1,
        },
        {
          id: "exp_1",
          occurredOn: "2026-12-10",
          description: "Cloud infra",
          categoryId: null,
          type: "expense",
          amountCents: 250_000,
          institutionId: null,
          paymentMethod: "credit_card",
          status: "pending",
          notes: null,
          installmentIndex: null,
          installmentCount: null,
          recurrence: "none",
          recurrenceEndOn: null,
          owedBackCents: 0,
          owedBackPending: false,
          scope: "company",
          revenueStream: null,
          transferDirection: null,
          entryKind: "transaction",
          parentId: null,
          projectId: null,
          projectIncomeId: null,
          createdAt: 1,
          updatedAt: 1,
        },
      ]
    : [];
  return {
    storageConfigured,
    categories: [],
    institutions: [],
    projects: [],
    projectIncomes: [],
    budgets: [],
    goals: [],
    report: buildFinanceReport({
      categories: [],
      institutions: [],
      transactions,
      budgets: [],
      goals: [],
      query,
    }),
  };
}

function makeAnalyticsScreen(storageConfigured = true): AnalyticsScreen {
  const accounts: SocialAccount[] = storageConfigured
    ? [
        {
          id: "acc_yt",
          projectSlug: "lawa",
          platform: "youtube",
          handle: "@lawa",
          displayName: "Lawa YT",
          profileUrl: null,
          avatarUrl: null,
          notes: null,
          isActive: true,
          createdAt: 1,
          updatedAt: 1,
        },
        {
          id: "acc_ig",
          projectSlug: "lawa",
          platform: "instagram",
          handle: "@lawa.ig",
          displayName: "Lawa IG",
          profileUrl: null,
          avatarUrl: null,
          notes: null,
          isActive: true,
          createdAt: 1,
          updatedAt: 1,
        },
        {
          id: "acc_fb",
          projectSlug: "lawa",
          platform: "facebook",
          handle: "@lawa.fb",
          displayName: "Lawa FB",
          profileUrl: null,
          avatarUrl: null,
          notes: null,
          isActive: false,
          createdAt: 1,
          updatedAt: 1,
        },
      ]
    : [];

  const snapshots: SocialDailySnapshot[] = storageConfigured
    ? [
        {
          id: "snp_yt",
          accountId: "acc_yt",
          snapshotDate: "2026-12-12",
          views: 12_400,
          reach: 9_000,
          impressions: 20_000,
          followersTotal: 5_000,
          followersDelta: 40,
          likes: 400,
          comments: 30,
          shares: 10,
          saves: 5,
          clicks: 80,
          watchTimeMinutes: 1_200,
          messagesReceived: 0,
          messagesSent: 0,
          estimatedRevenueCents: 0,
          extraMetricsJson: null,
          sourceAgent: null,
          notes: null,
          recordedAt: NOW_MS - 86_400_000,
          createdAt: 1,
          updatedAt: 1,
        },
        {
          id: "snp_ig",
          accountId: "acc_ig",
          snapshotDate: "2026-12-13",
          views: 4_200,
          reach: 3_500,
          impressions: 6_000,
          followersTotal: 2_300,
          followersDelta: 15,
          likes: 200,
          comments: 12,
          shares: 8,
          saves: 14,
          clicks: 30,
          watchTimeMinutes: 0,
          messagesReceived: 0,
          messagesSent: 0,
          estimatedRevenueCents: 0,
          extraMetricsJson: null,
          sourceAgent: null,
          notes: null,
          recordedAt: NOW_MS - 1_000,
          createdAt: 1,
          updatedAt: 1,
        },
      ]
    : [];

  return {
    storageConfigured,
    accounts,
    projects: [],
    contentTotal: 0,
    contentHasMore: false,
    report: buildAnalyticsReport({
      accounts,
      snapshots,
      contentItems: [],
      query: {
        platform: "all",
        accountId: null,
        projectSlug: null,
        range: "all",
        asOf: "2026-12-13",
      },
    }),
  };
}

function makeLeads(): LeadWithStats[] {
  return [
    {
      id: "lead_1",
      projectSlug: "lawa",
      name: "Ana Paula",
      role: "Partner",
      email: "ana@example.com",
      phone: null,
      company: "Paula Law",
      website: null,
      linkedinUrl: null,
      source: "LinkedIn",
      status: "replied",
      notes: null,
      message: null,
      lastContactedAt: NOW_MS - 30_000,
      nextFollowUpAt: NOW_MS - 5_000,
      createdBy: null,
      createdAt: NOW_MS - 100_000,
      updatedAt: NOW_MS - 30_000,
      outreachCount: 2,
      lastChannel: "email",
      lastOutcome: "replied",
      lastLogMessage: "Interested",
    },
    {
      id: "lead_2",
      projectSlug: "lawa",
      name: "Bruno Dias",
      role: "Founder",
      email: "bruno@example.com",
      phone: null,
      company: "Dias Tech",
      website: null,
      linkedinUrl: null,
      source: "Referral",
      status: "meeting_booked",
      notes: null,
      message: null,
      lastContactedAt: NOW_MS - 60_000,
      nextFollowUpAt: NOW_MS + 3_600_000,
      createdBy: null,
      createdAt: NOW_MS - 200_000,
      updatedAt: NOW_MS - 60_000,
      outreachCount: 1,
      lastChannel: "whatsapp",
      lastOutcome: "meeting_booked",
      lastLogMessage: "Booked call",
    },
  ];
}

function makeLogs(): LeadOutreachLog[] {
  return [
    {
      id: "log_1",
      leadId: "lead_1",
      channel: "email",
      direction: "outbound",
      outcome: "sent",
      subject: "Intro",
      message: "Hello",
      approachedAt: NOW_MS - 60_000,
      createdBy: null,
      createdAt: NOW_MS - 60_000,
    },
    {
      id: "log_2",
      leadId: "lead_1",
      channel: "email",
      direction: "outbound",
      outcome: "sent",
      subject: "Follow up",
      message: "Checking in",
      approachedAt: NOW_MS - 30_000,
      createdBy: null,
      createdAt: NOW_MS - 30_000,
    },
    {
      id: "log_3",
      leadId: "lead_2",
      channel: "whatsapp",
      direction: "outbound",
      outcome: "meeting_booked",
      subject: null,
      message: "Booked",
      approachedAt: NOW_MS - 45_000,
      createdBy: null,
      createdAt: NOW_MS - 45_000,
    },
  ];
}

function makeTasks(): PendingDueTask[] {
  return [
    {
      id: "card_1",
      title: "Review Lawa sprint scope",
      dueDate: NOW_MS + 3_600_000,
      priority: "high",
      statusName: "In Progress",
      projectSlug: "lawa",
      projectName: "Lawa",
    },
  ];
}

function makeReadyDeps(overrides: Partial<HomeLoadDeps> = {}): Partial<HomeLoadDeps> {
  return {
    loadFinanceScreen: vi.fn().mockResolvedValue(makeFinanceScreen(true)),
    leadsStorageConfigured: vi.fn().mockReturnValue(true),
    listLeads: vi.fn().mockResolvedValue(makeLeads()),
    listAllOutreachLogs: vi.fn().mockResolvedValue(makeLogs()),
    loadAnalyticsScreen: vi.fn().mockResolvedValue(makeAnalyticsScreen(true)),
    listPendingDueTasks: vi.fn().mockResolvedValue(makeTasks()),
    loadHomeGoals: vi.fn().mockResolvedValue({
      storageConfigured: true,
      summary: { daily: [], monthly: [] },
    }),
    ...overrides,
  };
}

describe("saoPauloDayBounds", () => {
  it("computes a 24-hour window matching America/Sao_Paulo calendar day boundaries", () => {
    // 2026-12-14 02:30:00Z is still 2026-12-13 23:30:00 in America/Sao_Paulo (UTC-3)
    const lateSaoPauloNight = Date.UTC(2026, 11, 14, 2, 30, 0);
    const bounds = saoPauloDayBounds(lateSaoPauloNight);

    expect(bounds.dueFromMs).toBe(Date.UTC(2026, 11, 13, 3, 0, 0));
    expect(bounds.dueToMs).toBe(Date.UTC(2026, 11, 14, 3, 0, 0));
    expect(bounds.dueToMs - bounds.dueFromMs).toBe(24 * 60 * 60 * 1000);
  });

  it("advances to the next day at 03:00:00Z (00:00:00 BRT)", () => {
    const midnightBrt = Date.UTC(2026, 11, 14, 3, 0, 0);
    const bounds = saoPauloDayBounds(midnightBrt);

    expect(bounds.dueFromMs).toBe(Date.UTC(2026, 11, 14, 3, 0, 0));
    expect(bounds.dueToMs).toBe(Date.UTC(2026, 11, 15, 3, 0, 0));
  });
});

describe("loadHomeDashboard", () => {
  it("aggregates finance, leads, analytics, and today's tasks in parallel", async () => {
    const data = await loadHomeDashboard("user_1", NOW_MS, makeReadyDeps());

    expect(data.asOfDate).toBe("2026-12-13");
    expect(data.monthLabel).toBe("December 2026");
    expect(data.tasksWindow).toEqual({
      dueFromMs: Date.UTC(2026, 11, 13, 3, 0, 0),
      dueToMs: Date.UTC(2026, 11, 14, 3, 0, 0),
    });

    expect(data.finance).toEqual({
      status: "ready",
      data: {
        yearMonth: "2026-12",
        estimatedNetCents: 750_000,
        realizedNetCents: 1_000_000,
        incomeCents: 1_000_000,
        expenseCents: 250_000,
      },
    });

    expect(data.leads).toEqual({
      status: "ready",
      data: {
        leadsApproachedThisWeek: 2,
        approachesThisWeek: 3,
        leadsApproachedToday: 2,
        replyRatePercent: 100,
        engagedLeads: 2,
        contactedLeads: 2,
        meetingsBooked: 1,
        wonLeads: 0,
        overdueFollowUps: 1,
      },
    });

    expect(data.analytics).toEqual({
      status: "ready",
      data: {
        totalViews: 16_600,
        activeAccountsCount: 2,
        totalAccountsCount: 3,
        followersTotal: 7_300,
        platformBreakdown: [
          {
            platform: "youtube",
            label: "YouTube",
            shortLabel: "YT",
            views: 12_400,
            viewsSharePct: 74.7,
          },
          {
            platform: "instagram",
            label: "Instagram",
            shortLabel: "IG",
            views: 4_200,
            viewsSharePct: 25.3,
          },
        ],
      },
    });

    expect(data.tasks).toEqual({
      status: "ready",
      data: {
        tasks: makeTasks(),
      },
    });

    expect(data.goals).toEqual({
      status: "ready",
      data: { daily: [], monthly: [] },
    });
  });

  it("isolates failures so one failing domain does not break the others", async () => {
    const data = await loadHomeDashboard(
      "user_1",
      NOW_MS,
      makeReadyDeps({
        loadFinanceScreen: vi.fn().mockRejectedValue(new Error("D1 finance timeout")),
        listPendingDueTasks: vi.fn().mockRejectedValue(new Error("Kanban board failed")),
      }),
    );

    expect(data.finance).toEqual({
      status: "error",
      message: "D1 finance timeout",
    });
    expect(data.tasks).toEqual({
      status: "error",
      message: "Kanban board failed",
    });
    expect(data.leads.status).toBe("ready");
    expect(data.analytics.status).toBe("ready");
  });

  it("reports unconfigured storage states cleanly for finance, leads, and analytics", async () => {
    const data = await loadHomeDashboard(
      "user_1",
      NOW_MS,
      makeReadyDeps({
        loadFinanceScreen: vi.fn().mockResolvedValue(makeFinanceScreen(false)),
        leadsStorageConfigured: vi.fn().mockReturnValue(false),
        loadAnalyticsScreen: vi.fn().mockResolvedValue(makeAnalyticsScreen(false)),
        listPendingDueTasks: vi.fn().mockResolvedValue([]),
        loadHomeGoals: vi.fn().mockResolvedValue({
          storageConfigured: false,
          summary: { daily: [], monthly: [] },
        }),
      }),
    );

    expect(data.finance).toEqual({ status: "unconfigured" });
    expect(data.leads).toEqual({ status: "unconfigured" });
    expect(data.analytics).toEqual({ status: "unconfigured" });
    expect(data.tasks).toEqual({ status: "ready", data: { tasks: [] } });
    expect(data.goals).toEqual({ status: "unconfigured" });
  });
});
