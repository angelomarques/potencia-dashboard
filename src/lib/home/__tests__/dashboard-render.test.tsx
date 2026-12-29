import type React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...props
  }: {
    href: string;
    children: React.ReactNode;
    [key: string]: unknown;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

import { HomeDashboard } from "@/components/home/home-dashboard";
import type { HomeDashboardData } from "../types";

function makeReadyData(
  overrides: Partial<HomeDashboardData> = {},
): HomeDashboardData {
  return {
    asOfDate: "2026-12-13",
    monthLabel: "December 2026",
    tasksWindow: {
      dueFromMs: Date.UTC(2026, 11, 13, 3, 0, 0),
      dueToMs: Date.UTC(2026, 11, 14, 3, 0, 0),
    },
    finance: {
      status: "ready",
      data: {
        yearMonth: "2026-12",
        estimatedNetCents: 750_000,
        realizedNetCents: 1_000_000,
        incomeCents: 1_000_000,
        expenseCents: 250_000,
      },
    },
    leads: {
      status: "ready",
      data: {
        leadsApproachedThisWeek: 14,
        approachesThisWeek: 21,
        leadsApproachedToday: 4,
        replyRatePercent: 37.5,
        engagedLeads: 3,
        contactedLeads: 8,
        meetingsBooked: 2,
        wonLeads: 1,
        overdueFollowUps: 1,
      },
    },
    analytics: {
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
    },
    tasks: {
      status: "ready",
      data: {
        tasks: [
          {
            id: "card_1",
            title: "Ship December launch checklist",
            dueDate: Date.UTC(2026, 11, 13, 15, 0, 0),
            priority: "urgent",
            statusName: "In Progress",
            projectSlug: "lawa",
            projectName: "Lawa",
          },
          {
            id: "card_2",
            title: "Follow up enterprise leads",
            dueDate: Date.UTC(2026, 11, 13, 18, 0, 0),
            priority: "high",
            statusName: "To do",
            projectSlug: "potencia",
            projectName: "Potencia",
          },
        ],
      },
    },
    goals: {
      status: "ready",
      data: {
        daily: [
          {
            goal: {
              id: "goal_day",
              userId: "user_1",
              title: "Write the launch post",
              period: { kind: "day", date: "2026-12-13" },
              tracking: { kind: "check" },
              parentId: null,
              sortOrder: 0,
              createdAt: 1,
              updatedAt: 1,
            },
            progress: {
              loggedMinor: 1,
              targetMinor: 1,
              ratio: 1,
              complete: true,
              ownMinor: 1,
              fromChildrenMinor: 0,
            },
            ancestors: [],
          },
        ],
        monthly: [
          {
            goal: {
              id: "goal_month",
              userId: "user_1",
              title: "January $1",
              period: { kind: "month", yearMonth: "2026-12" },
              tracking: {
                kind: "progress",
                measure: { kind: "money", currency: "USD" },
                targetMinor: 100,
              },
              parentId: "goal_year",
              sortOrder: 0,
              createdAt: 1,
              updatedAt: 1,
            },
            progress: {
              loggedMinor: 100,
              targetMinor: 100,
              ratio: 1,
              complete: true,
              ownMinor: 100,
              fromChildrenMinor: 0,
            },
            ancestors: [
              {
                id: "goal_year",
                title: "2027 $100k",
                period: { kind: "year", year: 2027 },
                progress: {
                  loggedMinor: 100,
                  targetMinor: 10_000_000,
                  ratio: 0.00001,
                  complete: false,
                  ownMinor: 0,
                  fromChildrenMinor: 100,
                },
              },
            ],
          },
        ],
      },
    },
    ...overrides,
  };
}

describe("HomeDashboard rendering", () => {
  it("renders all five metrics and tasks with values and navigation links", () => {
    const html = renderToStaticMarkup(<HomeDashboard initial={makeReadyData()} />);

    expect(html).toContain("Home");
    expect(html).toContain("2026-12-13");
    expect(html).toContain("December 2026");

    // 1. Finance card
    expect(html).toContain('data-testid="home-card-finance"');
    expect(html).toContain('href="/financas"');
    expect(html).toContain("Estimated monthly net balance");
    expect(html).toContain("R$ 7.500,00");
    expect(html).toContain("text-emerald-600");
    expect(html).toContain("Realized R$ 10.000,00");
    expect(html).toContain("Income R$ 10.000,00 · Expenses R$ 2.500,00");

    // 2. Leads week card
    expect(html).toContain('data-testid="home-card-leads-week"');
    expect(html).toContain('href="/leads"');
    expect(html).toContain("Leads approached this week");
    expect(html).toContain(">14<");
    expect(html).toContain("21 touches · 4 today");

    // 3. Leads engagement card
    expect(html).toContain('data-testid="home-card-leads-engagement"');
    expect(html).toContain("Leads reply &amp; engagement");
    expect(html).toContain("37.5%");
    expect(html).toContain("3 of 8 contacted replied");
    expect(html).toContain("2 meetings · 1 won");

    // 4. Analytics views card
    expect(html).toContain('data-testid="home-card-analytics-views"');
    expect(html).toContain('href="/analytics"');
    expect(html).toContain("Total social media views");
    expect(html).toContain('title="16,600"');
    expect(html).toContain("16.6K");
    expect(html).toContain("Across 2 active profiles");
    expect(html).toContain("YT 12.4K");
    expect(html).toContain("IG 4.2K");

    // 5. Tasks for today card
    expect(html).toContain('data-testid="home-card-tasks-today"');
    expect(html).toContain("Tasks for today");
    expect(html).toContain("2 pending");
    expect(html).toContain('href="/projects"');
    expect(html).toContain("Ship December launch checklist");
    expect(html).toContain("Urgent");
    expect(html).toContain("In Progress");
    expect(html).toContain('href="/projects/lawa"');
    expect(html).toContain("Follow up enterprise leads");
    expect(html).toContain("High");
    expect(html).toContain("To do");
    expect(html).toContain('href="/projects/potencia"');

    expect(html).toContain('data-testid="home-card-goals"');
    expect(html).toContain('data-testid="home-goals-today"');
    expect(html).toContain('data-testid="home-goals-month"');
    expect(html).toContain("Write the launch post");
    expect(html).toContain("January $1");
    expect(html).toContain('checked=""');
    expect(html).toContain('href="/goals"');
  });

  it("renders negative monthly net balance in rose and empty tasks state", () => {
    const html = renderToStaticMarkup(
      <HomeDashboard
        initial={makeReadyData({
          finance: {
            status: "ready",
            data: {
              yearMonth: "2026-12",
              estimatedNetCents: -125_000,
              realizedNetCents: -50_000,
              incomeCents: 100_000,
              expenseCents: 225_000,
            },
          },
          tasks: { status: "ready", data: { tasks: [] } },
        })}
      />,
    );

    expect(html).toContain("-R$ 1.250,00");
    expect(html).toContain("text-rose-600");
    expect(html).toContain("0 pending");
    expect(html).toContain("No pending tasks due today");
    expect(html).toContain("Open Projects");
  });

  it("renders unconfigured and error states per section without breaking the page", () => {
    const html = renderToStaticMarkup(
      <HomeDashboard
        initial={makeReadyData({
          finance: { status: "unconfigured" },
          leads: { status: "error", message: "Leads D1 timeout" },
          analytics: { status: "unconfigured" },
          tasks: { status: "error", message: "Board query failed" },
        })}
      />,
    );

    expect(html).toContain("Finance storage is not configured.");
    expect(html).toContain("Analytics storage is not configured.");
    expect(html).toContain("Leads unavailable");
    expect(html).toContain("Engagement unavailable");
    expect(html).toContain("Leads D1 timeout");
    expect(html).toContain("Board query failed");
  });
});
