import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }),
}));

import { AnalyticsDashboard } from "@/components/analytics/analytics-dashboard";
import { buildAnalyticsReport } from "../summary";
import type {
  AnalyticsQuery,
  AnalyticsScreen,
  SocialAccount,
  SocialContentItem,
  SocialDailySnapshot,
} from "../types";

const ACCOUNTS: SocialAccount[] = [
  {
    id: "acc_yt",
    projectSlug: "lawa",
    platform: "youtube",
    handle: "@lawacorp",
    displayName: "Lawa Official",
    profileUrl: "https://youtube.com/@lawacorp",
    avatarUrl: null,
    notes: null,
    isActive: true,
    createdAt: 1,
    updatedAt: 1,
  },
  {
    id: "acc_tt",
    projectSlug: "potencia",
    platform: "tiktok",
    handle: "@potencia.tt",
    displayName: "Potencia TikTok",
    profileUrl: null,
    avatarUrl: null,
    notes: null,
    isActive: true,
    createdAt: 1,
    updatedAt: 1,
  },
  {
    id: "acc_wa",
    projectSlug: "lawa",
    platform: "whatsapp",
    handle: "+5511999990000",
    displayName: "Lawa Concierge",
    profileUrl: null,
    avatarUrl: null,
    notes: null,
    isActive: true,
    createdAt: 1,
    updatedAt: 1,
  },
];

const SNAPSHOTS: SocialDailySnapshot[] = [
  // Previous window
  {
    id: "snp_prev_yt",
    accountId: "acc_yt",
    snapshotDate: "2026-03-01",
    views: 8_000,
    reach: 6_500,
    impressions: 24_000,
    followersTotal: 11_800,
    followersDelta: 90,
    likes: 410,
    comments: 35,
    shares: 20,
    saves: 15,
    clicks: 140,
    watchTimeMinutes: 1_900,
    messagesReceived: 0,
    messagesSent: 0,
    estimatedRevenueCents: 3_200,
    extraMetricsJson: null,
    sourceAgent: "yt-sync-agent",
    notes: null,
    recordedAt: 1_772_400_000_000,
    createdAt: 1,
    updatedAt: 1,
  },
  // Current window
  {
    id: "snp_cur_yt_1",
    accountId: "acc_yt",
    snapshotDate: "2026-03-10",
    views: 14_500,
    reach: 11_200,
    impressions: 41_000,
    followersTotal: 12_400,
    followersDelta: 240,
    likes: 820,
    comments: 68,
    shares: 45,
    saves: 32,
    clicks: 290,
    watchTimeMinutes: 3_600,
    messagesReceived: 0,
    messagesSent: 0,
    estimatedRevenueCents: 6_400,
    extraMetricsJson: null,
    sourceAgent: "yt-sync-agent",
    notes: null,
    recordedAt: 1_773_100_000_000,
    createdAt: 1,
    updatedAt: 1,
  },
  {
    id: "snp_cur_tt_1",
    accountId: "acc_tt",
    snapshotDate: "2026-03-12",
    views: 22_000,
    reach: 18_500,
    impressions: 26_000,
    followersTotal: 8_900,
    followersDelta: 310,
    likes: 1_450,
    comments: 92,
    shares: 180,
    saves: 95,
    clicks: 110,
    watchTimeMinutes: 1_100,
    messagesReceived: 0,
    messagesSent: 0,
    estimatedRevenueCents: 0,
    extraMetricsJson: null,
    sourceAgent: "tiktok-sync-agent",
    notes: null,
    recordedAt: 1_773_300_000_000,
    createdAt: 1,
    updatedAt: 1,
  },
  {
    id: "snp_cur_wa_1",
    accountId: "acc_wa",
    snapshotDate: "2026-03-14",
    views: 0,
    reach: 1_200,
    impressions: 1_200,
    followersTotal: 2_350,
    followersDelta: 45,
    likes: 0,
    comments: 0,
    shares: 0,
    saves: 0,
    clicks: 145,
    watchTimeMinutes: 0,
    messagesReceived: 430,
    messagesSent: 610,
    estimatedRevenueCents: 0,
    extraMetricsJson: null,
    sourceAgent: "whatsapp-digest-agent",
    notes: null,
    recordedAt: 1_773_500_000_000,
    createdAt: 1,
    updatedAt: 1,
  },
];

const CONTENT: SocialContentItem[] = [
  {
    id: "cnt_1",
    accountId: "acc_yt",
    externalId: "yt_video_99",
    title: "How Lawa Automates Legal Ops",
    contentType: "video",
    publishedOn: "2026-03-09",
    url: "https://youtube.com/watch?v=99",
    thumbnailUrl: null,
    views: 12_800,
    likes: 740,
    comments: 54,
    shares: 38,
    saves: 29,
    watchTimeMinutes: 3_120,
    avgViewDurationSec: 265,
    impressions: 38_000,
    ctrBps: 740,
    reach: 10_900,
    clicks: 240,
    followersGained: 185,
    extraMetricsJson: null,
    lastSyncedAt: 1_773_500_000_000,
    createdAt: 1,
    updatedAt: 1,
  },
  {
    id: "cnt_2",
    accountId: "acc_tt",
    externalId: "tt_clip_12",
    title: "3 AI Workflows in 30 Seconds",
    contentType: "short",
    publishedOn: "2026-03-11",
    url: "https://tiktok.com/@potencia.tt/video/12",
    thumbnailUrl: null,
    views: 21_400,
    likes: 1_320,
    comments: 80,
    shares: 165,
    saves: 90,
    watchTimeMinutes: 980,
    avgViewDurationSec: 27,
    impressions: 24_000,
    ctrBps: 510,
    reach: 18_100,
    clicks: 95,
    followersGained: 290,
    extraMetricsJson: null,
    lastSyncedAt: 1_773_500_000_000,
    createdAt: 1,
    updatedAt: 1,
  },
];

function makeScreen(
  overrides: Partial<AnalyticsQuery> = {},
  options: {
    storageConfigured?: boolean;
    empty?: boolean;
    contentTotal?: number;
    contentHasMore?: boolean;
  } = {},
): AnalyticsScreen {
  const query: AnalyticsQuery = {
    platform: "all",
    accountId: null,
    projectSlug: null,
    range: "7d",
    asOf: "2026-03-15",
    ...overrides,
  };
  const empty = options.empty ?? false;
  const report = buildAnalyticsReport({
    accounts: empty ? [] : ACCOUNTS,
    snapshots: empty ? [] : SNAPSHOTS,
    contentItems: empty ? [] : CONTENT,
    query,
  });
  return {
    storageConfigured: options.storageConfigured ?? true,
    accounts: empty ? [] : ACCOUNTS,
    projects: [
      { slug: "lawa", name: "Lawa" },
      { slug: "potencia", name: "Potencia" },
    ],
    report,
    contentTotal: options.contentTotal ?? report.topContent.length,
    contentHasMore: options.contentHasMore ?? false,
  };
}

describe("AnalyticsDashboard rendering", () => {
  it("renders multi-platform overview KPI cards, platform tabs, project filter, chart SVG, and top content", () => {
    const html = renderToStaticMarkup(<AnalyticsDashboard initial={makeScreen()} />);

    expect(html).toContain('data-testid="analytics-dashboard"');
    expect(html).toContain("Channel &amp; Social Analytics");
    expect(html.match(/data-testid="analytics-kpi-card"/g)).toHaveLength(4);
    expect(html).toContain("36.5K"); // 14,500 + 22,000 views
    expect(html).toContain("30.9K"); // 11,200 + 18,500 + 1,200 reach
    expect(html).toContain("+595"); // 240 + 310 + 45 net audience

    // Platform switcher tabs
    expect(html).toContain('data-testid="analytics-platform-tab-all"');
    expect(html).toContain('data-testid="analytics-platform-tab-youtube"');
    expect(html).toContain('data-testid="analytics-platform-tab-tiktok"');
    expect(html).toContain('data-testid="analytics-platform-tab-instagram"');
    expect(html).toContain('data-testid="analytics-platform-tab-facebook"');
    expect(html).toContain('data-testid="analytics-platform-tab-whatsapp"');

    // Project selector & options
    expect(html).toContain('data-testid="analytics-project-select"');
    expect(html).toContain("Lawa");
    expect(html).toContain("Potencia");

    // Chart SVG with curves (current + previous period comparison)
    expect(html).toContain('data-testid="analytics-chart"');
    expect(html).toContain("<svg");
    expect(html).toContain("Previous period");

    // Side rail & Top Content
    expect(html).toContain("Platform Breakdown");
    expect(html).toContain("whatsapp-digest-agent");
    expect(html).toContain("Top Content in This Period");
    expect(html).toContain("3 AI Workflows in 30 Seconds");
    expect(html).toContain("How Lawa Automates Legal Ops");
    expect(html).toContain("Content (2)");
  });

  it("displays total content count in the Content tab badge when paginated", () => {
    const html = renderToStaticMarkup(
      <AnalyticsDashboard
        initial={makeScreen({}, { contentTotal: 128, contentHasMore: true })}
      />,
    );
    expect(html).toContain("Content (128)");
  });

  it("renders platform-specific KPI ordering and engagement breakdown for YouTube and WhatsApp", () => {
    const ytHtml = renderToStaticMarkup(
      <AnalyticsDashboard initial={makeScreen({ platform: "youtube" })} />,
    );
    expect(ytHtml).toContain("Watch time");
    expect(ytHtml).toContain("60h");
    expect(ytHtml).toContain("Engagement Breakdown");
    expect(ytHtml).toContain("Subscribers");

    const waHtml = renderToStaticMarkup(
      <AnalyticsDashboard initial={makeScreen({ platform: "whatsapp" })} />,
    );
    expect(waHtml).toContain("Messages received");
    expect(waHtml).toContain("430");
    expect(waHtml).toContain("Contacts");
    expect(waHtml).toContain("Messages sent");
  });

  it("renders unconfigured storage banner and empty chart state cleanly", () => {
    const html = renderToStaticMarkup(
      <AnalyticsDashboard
        initial={makeScreen({}, { storageConfigured: false, empty: true })}
      />,
    );

    expect(html).toContain('data-testid="analytics-dashboard"');
    expect(html).toContain("Cloudflare D1 storage is not configured locally");
    expect(html).toContain('data-testid="analytics-chart"');
    expect(html).toContain("No views data in this window");
  });
});
