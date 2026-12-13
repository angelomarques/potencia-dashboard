import { describe, expect, it } from "vitest";
import {
  parseAccountDraft,
  parseAnalyticsQuery,
  parseContentItemDraft,
  parseIsoDate,
  parseProjectSlug,
  parseSnapshotDraft,
  normalizeHandle,
} from "../parse";
import {
  PLATFORM_META,
  formatCompactNumber,
  formatCtrBps,
  formatPercentDelta,
  formatUsdCents,
  formatWatchTime,
} from "../platforms";
import { buildAnalyticsReport } from "../summary";
import {
  AnalyticsError,
  type AnalyticsQuery,
  type SocialAccount,
  type SocialContentItem,
  type SocialDailySnapshot,
} from "../types";

function makeAccount(
  partial: Partial<SocialAccount> & Pick<SocialAccount, "id" | "platform">,
): SocialAccount {
  return {
    projectSlug: null,
    handle: `@${partial.id}`,
    displayName: partial.id,
    profileUrl: null,
    avatarUrl: null,
    notes: null,
    isActive: true,
    createdAt: 1,
    updatedAt: 1,
    ...partial,
  };
}

function makeSnapshot(
  partial: Partial<SocialDailySnapshot> &
    Pick<SocialDailySnapshot, "id" | "accountId" | "snapshotDate">,
): SocialDailySnapshot {
  return {
    views: 0,
    reach: 0,
    impressions: 0,
    followersTotal: 0,
    followersDelta: 0,
    likes: 0,
    comments: 0,
    shares: 0,
    saves: 0,
    clicks: 0,
    watchTimeMinutes: 0,
    messagesReceived: 0,
    messagesSent: 0,
    estimatedRevenueCents: 0,
    extraMetricsJson: null,
    sourceAgent: "test-agent",
    notes: null,
    recordedAt: 1000,
    createdAt: 1000,
    updatedAt: 1000,
    ...partial,
  };
}

function makeContent(
  partial: Partial<SocialContentItem> &
    Pick<SocialContentItem, "id" | "accountId" | "publishedOn">,
): SocialContentItem {
  return {
    externalId: `ext_${partial.id}`,
    title: partial.id,
    contentType: "video",
    url: null,
    thumbnailUrl: null,
    views: 0,
    likes: 0,
    comments: 0,
    shares: 0,
    saves: 0,
    watchTimeMinutes: 0,
    avgViewDurationSec: 0,
    impressions: 0,
    ctrBps: 0,
    reach: 0,
    clicks: 0,
    followersGained: 0,
    extraMetricsJson: null,
    lastSyncedAt: 1000,
    createdAt: 1000,
    updatedAt: 1000,
    ...partial,
  };
}

function baseQuery(overrides: Partial<AnalyticsQuery> = {}): AnalyticsQuery {
  return {
    platform: "all",
    accountId: null,
    projectSlug: null,
    range: "7d",
    asOf: "2026-03-28",
    ...overrides,
  };
}

describe("analytics platform formatters", () => {
  it("formats compact numbers, watch time, deltas, CTR, and USD cents", () => {
    expect(formatCompactNumber(0)).toBe("0");
    expect(formatCompactNumber(950)).toBe("950");
    expect(formatCompactNumber(1_200)).toBe("1.2K");
    expect(formatCompactNumber(999_999)).toBe("1M");
    expect(formatCompactNumber(-2_500_000)).toBe("-2.5M");

    expect(formatWatchTime(0)).toBe("0m");
    expect(formatWatchTime(45)).toBe("45m");
    expect(formatWatchTime(90)).toBe("1h 30m");
    expect(formatWatchTime(120)).toBe("2h");
    expect(formatWatchTime(60_000)).toBe("1Kh");

    expect(formatPercentDelta(null)).toBe("—");
    expect(formatPercentDelta(0)).toBe("0.0%");
    expect(formatPercentDelta(-0.01)).toBe("0.0%");
    expect(formatPercentDelta(12.34)).toBe("+12.3%");
    expect(formatPercentDelta(-4.5)).toBe("-4.5%");

    expect(formatCtrBps(0)).toBe("0.00%");
    expect(formatCtrBps(450)).toBe("4.50%");

    expect(formatUsdCents(0)).toBe("$0.00");
    expect(formatUsdCents(123_456)).toBe("$1,234.56");
    expect(formatUsdCents(-500)).toBe("-$5.00");
  });
});

describe("analytics summary engine", () => {
  it("computes 7d, 28d, 90d, 365d, and all windows with accurate deltas", () => {
    const accounts = [makeAccount({ id: "yt1", platform: "youtube" })];
    const snapshots = [
      // Previous 7d window for asOf=2026-03-28: 2026-03-15 .. 2026-03-21
      makeSnapshot({
        id: "s_prev",
        accountId: "yt1",
        snapshotDate: "2026-03-16",
        views: 100,
        watchTimeMinutes: 200,
        followersDelta: 10,
        likes: 10,
        comments: 5,
        followersTotal: 1_000,
      }),
      // Current 7d window: 2026-03-22 .. 2026-03-28
      makeSnapshot({
        id: "s_curr",
        accountId: "yt1",
        snapshotDate: "2026-03-25",
        views: 150,
        watchTimeMinutes: 150,
        followersDelta: 20,
        likes: 20,
        comments: 5,
        shares: 5,
        followersTotal: 1_020,
      }),
      // Older snapshot inside 28d/90d/all
      makeSnapshot({
        id: "s_old",
        accountId: "yt1",
        snapshotDate: "2026-02-10",
        views: 500,
        followersTotal: 900,
      }),
    ];

    const r7 = buildAnalyticsReport({
      accounts,
      snapshots,
      contentItems: [],
      query: baseQuery({ range: "7d", asOf: "2026-03-28" }),
    });
    expect(r7.window).toEqual({
      startDate: "2026-03-22",
      endDate: "2026-03-28",
      prevStartDate: "2026-03-15",
      prevEndDate: "2026-03-21",
      days: 7,
    });
    expect(r7.series).toHaveLength(7);
    expect(r7.allKpis.views.value).toBe(150);
    expect(r7.allKpis.views.previousValue).toBe(100);
    expect(r7.allKpis.views.deltaPct).toBe(50);
    expect(r7.allKpis.views.formattedDelta).toBe("+50.0%");

    expect(r7.allKpis.watchTimeMinutes.value).toBe(150);
    expect(r7.allKpis.watchTimeMinutes.previousValue).toBe(200);
    expect(r7.allKpis.watchTimeMinutes.deltaPct).toBe(-25);

    expect(r7.allKpis.engagement.value).toBe(30); // 20+5+5
    expect(r7.allKpis.engagement.previousValue).toBe(15); // 10+5
    expect(r7.allKpis.engagement.deltaPct).toBe(100);

    // 0 -> 0 yields null deltaPct; 0 -> >0 yields 100
    expect(r7.allKpis.reach.value).toBe(0);
    expect(r7.allKpis.reach.previousValue).toBe(0);
    expect(r7.allKpis.reach.deltaPct).toBeNull();

    const r28 = buildAnalyticsReport({
      accounts,
      snapshots,
      contentItems: [],
      query: baseQuery({ range: "28d", asOf: "2026-03-28" }),
    });
    expect(r28.window.startDate).toBe("2026-03-01");
    expect(r28.window.prevStartDate).toBe("2026-02-01");
    expect(r28.window.prevEndDate).toBe("2026-02-28");
    expect(r28.series).toHaveLength(28);
    expect(r28.overview.views).toBe(250);
    expect(r28.allKpis.views.previousValue).toBe(500);
    expect(r28.allKpis.views.deltaPct).toBe(-50);

    const r90 = buildAnalyticsReport({
      accounts,
      snapshots,
      contentItems: [],
      query: baseQuery({ range: "90d", asOf: "2026-03-28" }),
    });
    expect(r90.window.days).toBe(90);
    expect(r90.series).toHaveLength(90);
    expect(r90.overview.views).toBe(750);

    const r365 = buildAnalyticsReport({
      accounts,
      snapshots,
      contentItems: [],
      query: baseQuery({ range: "365d", asOf: "2026-03-28" }),
    });
    expect(r365.window.days).toBe(365);
    expect(r365.series).toHaveLength(365);

    const rAll = buildAnalyticsReport({
      accounts,
      snapshots,
      contentItems: [],
      query: baseQuery({ range: "all", asOf: "2026-03-28" }),
    });
    expect(rAll.window.startDate).toBe("2026-02-10");
    expect(rAll.window.endDate).toBe("2026-03-28");
    expect(rAll.window.prevStartDate).toBeNull();
    expect(rAll.window.prevEndDate).toBeNull();
    expect(rAll.overview.views).toBe(750);
    expect(rAll.allKpis.views.previousValue).toBeNull();
    expect(rAll.allKpis.views.deltaPct).toBeNull();
    expect(rAll.series[0]?.prevValue).toBeNull();
    expect(rAll.series[0]?.prevDate).toBeNull();
  });

  it("zero-fills missing days in series, carries forward followersTotal, and aligns prevValue", () => {
    const accounts = [makeAccount({ id: "tt1", platform: "tiktok" })];
    const snapshots = [
      // Prev period: 2026-03-15 .. 2026-03-21
      makeSnapshot({
        id: "p1",
        accountId: "tt1",
        snapshotDate: "2026-03-16",
        views: 400,
        followersTotal: 500,
      }),
      // Current period: 2026-03-22 .. 2026-03-28
      makeSnapshot({
        id: "c1",
        accountId: "tt1",
        snapshotDate: "2026-03-23",
        views: 900,
        followersTotal: 550,
      }),
      makeSnapshot({
        id: "c2",
        accountId: "tt1",
        snapshotDate: "2026-03-26",
        views: 300,
        followersTotal: 580,
      }),
    ];

    const report = buildAnalyticsReport({
      accounts,
      snapshots,
      contentItems: [],
      query: baseQuery({ platform: "tiktok", range: "7d", asOf: "2026-03-28" }),
    });

    expect(report.series.map((p) => p.date)).toEqual([
      "2026-03-22",
      "2026-03-23",
      "2026-03-24",
      "2026-03-25",
      "2026-03-26",
      "2026-03-27",
      "2026-03-28",
    ]);

    // Day 0 (Mar 22): missing current, missing prev (Mar 15), prior followersTotal = 500
    expect(report.series[0]?.views).toBe(0);
    expect(report.series[0]?.prevDate).toBe("2026-03-15");
    expect(report.series[0]?.prevValue).toBe(0);
    expect(report.series[0]?.followersTotal).toBe(500);

    // Day 1 (Mar 23): current 900, prev (Mar 16) 400, followersTotal = 550
    expect(report.series[1]?.views).toBe(900);
    expect(report.series[1]?.prevDate).toBe("2026-03-16");
    expect(report.series[1]?.prevValue).toBe(400);
    expect(report.series[1]?.followersTotal).toBe(550);

    // Day 2 (Mar 24): flow metrics 0, gauge followersTotal carries forward 550
    expect(report.series[2]?.views).toBe(0);
    expect(report.series[2]?.engagement).toBe(0);
    expect(report.series[2]?.followersTotal).toBe(550);

    // Day 4 (Mar 26): updated to 580
    expect(report.series[4]?.views).toBe(300);
    expect(report.series[4]?.followersTotal).toBe(580);
  });

  it("aggregates followersTotal as latest gauge per active account rather than summing days", () => {
    const accounts = [
      makeAccount({ id: "yt1", platform: "youtube", isActive: true }),
      makeAccount({ id: "ig1", platform: "instagram", isActive: true }),
      makeAccount({ id: "fb_paused", platform: "facebook", isActive: false }),
    ];
    const snapshots = [
      // Multiple days on yt1 — must take latest (1200), NOT 1000+1100+1200!
      makeSnapshot({
        id: "y1",
        accountId: "yt1",
        snapshotDate: "2026-03-22",
        followersTotal: 1_000,
        views: 100,
      }),
      makeSnapshot({
        id: "y2",
        accountId: "yt1",
        snapshotDate: "2026-03-24",
        followersTotal: 1_100,
        views: 100,
      }),
      makeSnapshot({
        id: "y3",
        accountId: "yt1",
        snapshotDate: "2026-03-27",
        followersTotal: 1_200,
        views: 100,
      }),
      // Future snapshot after asOf must be ignored
      makeSnapshot({
        id: "y_future",
        accountId: "yt1",
        snapshotDate: "2026-03-30",
        followersTotal: 9_999,
        views: 9_999,
      }),
      // Latest snapshot for ig1 occurred before the 7d window — still counts for live gauge!
      makeSnapshot({
        id: "i1",
        accountId: "ig1",
        snapshotDate: "2026-02-15",
        followersTotal: 450,
        views: 50,
      }),
      // Inactive account must be excluded from active followersTotal gauge
      makeSnapshot({
        id: "f1",
        accountId: "fb_paused",
        snapshotDate: "2026-03-26",
        followersTotal: 5_000,
        views: 25,
      }),
    ];

    const report = buildAnalyticsReport({
      accounts,
      snapshots,
      contentItems: [],
      query: baseQuery({ range: "7d", asOf: "2026-03-28" }),
    });

    expect(report.overview.followersTotal).toBe(1_650); // 1200 + 450
    expect(report.overview.activeAccountsCount).toBe(2);
    expect(report.overview.totalAccountsCount).toBe(3);
    expect(report.overview.views).toBe(325); // 300 from yt1 + 25 from fb_paused inside 7d window
  });

  it("orders KPI cards using PLATFORM_META and drives WhatsApp primary series by messagesReceived", () => {
    const accounts = [
      makeAccount({ id: "yt1", platform: "youtube" }),
      makeAccount({ id: "tt1", platform: "tiktok" }),
      makeAccount({ id: "wa1", platform: "whatsapp" }),
    ];
    const snapshots = [
      makeSnapshot({
        id: "ys",
        accountId: "yt1",
        snapshotDate: "2026-03-28",
        views: 1_000,
        watchTimeMinutes: 420,
      }),
      makeSnapshot({
        id: "ts",
        accountId: "tt1",
        snapshotDate: "2026-03-28",
        views: 2_000,
        reach: 1_800,
      }),
      makeSnapshot({
        id: "ws",
        accountId: "wa1",
        snapshotDate: "2026-03-28",
        messagesReceived: 84,
        reach: 320,
        views: 10,
      }),
    ];

    const ytReport = buildAnalyticsReport({
      accounts,
      snapshots,
      contentItems: [],
      query: baseQuery({ platform: "youtube" }),
    });
    expect(ytReport.kpis.map((k) => k.key)).toEqual(PLATFORM_META.youtube.kpiOrder);
    expect(ytReport.kpis[1]?.formattedValue).toBe("7h");

    const ttReport = buildAnalyticsReport({
      accounts,
      snapshots,
      contentItems: [],
      query: baseQuery({ platform: "tiktok" }),
    });
    expect(ttReport.kpis.map((k) => k.key)).toEqual(PLATFORM_META.tiktok.kpiOrder);

    const waReport = buildAnalyticsReport({
      accounts,
      snapshots,
      contentItems: [],
      query: baseQuery({ platform: "whatsapp" }),
    });
    expect(waReport.kpis.map((k) => k.key)).toEqual(PLATFORM_META.whatsapp.kpiOrder);
    expect(waReport.series[waReport.series.length - 1]?.value).toBe(84);
  });

  it("filters by platform, accountId, and projectSlug across KPIs, series, breakdown, and topContent", () => {
    const accounts = [
      makeAccount({
        id: "lawa_yt",
        platform: "youtube",
        projectSlug: "lawa",
        handle: "@lawa_yt",
        displayName: "Lawa YouTube",
      }),
      makeAccount({
        id: "lawa_ig",
        platform: "instagram",
        projectSlug: "lawa",
        handle: "@lawa_ig",
        displayName: "Lawa IG",
      }),
      makeAccount({
        id: "studio_tt",
        platform: "tiktok",
        projectSlug: "studio",
        handle: "@studio_tt",
        displayName: "Studio TikTok",
      }),
      makeAccount({
        id: "general_wa",
        platform: "whatsapp",
        projectSlug: null,
        handle: "+5511999999999",
        displayName: "General WA",
      }),
    ];
    const snapshots = [
      makeSnapshot({
        id: "s1",
        accountId: "lawa_yt",
        snapshotDate: "2026-03-27",
        views: 1_000,
        reach: 800,
        followersTotal: 500,
        likes: 40,
        comments: 10,
      }),
      makeSnapshot({
        id: "s2",
        accountId: "lawa_ig",
        snapshotDate: "2026-03-27",
        views: 500,
        reach: 400,
        followersTotal: 300,
        likes: 20,
      }),
      makeSnapshot({
        id: "s3",
        accountId: "studio_tt",
        snapshotDate: "2026-03-27",
        views: 9_000,
        reach: 8_000,
        followersTotal: 2_000,
        likes: 300,
      }),
      makeSnapshot({
        id: "s4",
        accountId: "general_wa",
        snapshotDate: "2026-03-27",
        messagesReceived: 50,
        followersTotal: 100,
      }),
    ];
    const contentItems = [
      makeContent({
        id: "c_lawa_low",
        accountId: "lawa_ig",
        publishedOn: "2026-03-20",
        views: 300,
        likes: 30,
        saves: 15,
      }),
      makeContent({
        id: "c_lawa_high",
        accountId: "lawa_yt",
        publishedOn: "2026-03-25",
        views: 800,
        likes: 40,
        comments: 10,
        shares: 10,
      }),
      makeContent({
        id: "c_studio",
        accountId: "studio_tt",
        publishedOn: "2026-03-26",
        views: 5_000,
        likes: 500,
      }),
    ];

    const lawaReport = buildAnalyticsReport({
      accounts,
      snapshots,
      contentItems,
      query: baseQuery({ projectSlug: "lawa" }),
    });

    expect(lawaReport.overview.views).toBe(1_500);
    expect(lawaReport.overview.reach).toBe(1_200);
    expect(lawaReport.overview.followersTotal).toBe(800);
    expect(lawaReport.overview.engagement).toBe(70);
    expect(lawaReport.accountSummaries).toHaveLength(2);
    expect(lawaReport.accountSummaries.every((a) => a.projectSlug === "lawa")).toBe(true);

    const mar27 = lawaReport.series.find((p) => p.date === "2026-03-27");
    expect(mar27?.views).toBe(1_500);

    const ytBreakdown = lawaReport.platformBreakdown.find((p) => p.platform === "youtube");
    const ttBreakdown = lawaReport.platformBreakdown.find((p) => p.platform === "tiktok");
    expect(ytBreakdown?.views).toBe(1_000);
    expect(ytBreakdown?.viewsSharePct).toBeCloseTo(66.67, 2);
    expect(ttBreakdown?.views).toBe(0);
    expect(ttBreakdown?.accountCount).toBe(0);

    expect(lawaReport.topContent.map((c) => c.id)).toEqual(["c_lawa_high", "c_lawa_low"]);
    expect(lawaReport.topContent[0]?.projectSlug).toBe("lawa");
    expect(lawaReport.topContent[0]?.engagement).toBe(60);
    expect(lawaReport.topContent[0]?.engagementRatePct).toBe(7.5);
    expect(lawaReport.topContent[1]?.engagementRatePct).toBe(15);

    // Specific accountId filter narrows even further
    const accountReport = buildAnalyticsReport({
      accounts,
      snapshots,
      contentItems,
      query: baseQuery({ accountId: "lawa_ig" }),
    });
    expect(accountReport.overview.views).toBe(500);
    expect(accountReport.topContent.map((c) => c.id)).toEqual(["c_lawa_low"]);
  });
});

describe("analytics boundary parsers", () => {
  it("validates ISO calendar dates strictly", () => {
    expect(parseIsoDate("2024-02-29")).toBe("2024-02-29");
    expect(() => parseIsoDate("2025-02-29")).toThrow(AnalyticsError);
    expect(() => parseIsoDate("2026-02-30")).toThrow(AnalyticsError);
    expect(() => parseIsoDate("2026-13-01")).toThrow(AnalyticsError);
    expect(() => parseIsoDate("2026/03/01")).toThrow(AnalyticsError);
    expect(() => parseIsoDate(123)).toThrow(AnalyticsError);
  });

  it("normalizes handles and rejects invalid handles", () => {
    expect(normalizeHandle("  @PotenciaApps  ")).toBe("@potenciaapps");
    expect(normalizeHandle("+55 11  99999-9999")).toBe("+55 11 99999-9999");
    expect(() => normalizeHandle("")).toThrow(AnalyticsError);
    expect(() => normalizeHandle("   ")).toThrow(AnalyticsError);
    expect(() => normalizeHandle("@")).toThrow(AnalyticsError);
    expect(() => normalizeHandle("bad\nhandle")).toThrow(AnalyticsError);
    expect(() => normalizeHandle("a".repeat(121))).toThrow(AnalyticsError);
  });

  it("parses and validates projectSlug across query and account drafts", () => {
    expect(parseProjectSlug(undefined)).toBeNull();
    expect(parseProjectSlug(null)).toBeNull();
    expect(parseProjectSlug("   ")).toBeNull();
    expect(parseProjectSlug(" Lawa_App-1 ")).toBe("lawa_app-1");

    expect(() => parseProjectSlug("-bad")).toThrow(AnalyticsError);
    expect(() => parseProjectSlug("bad slug")).toThrow(AnalyticsError);
    expect(() => parseProjectSlug("a".repeat(65))).toThrow(AnalyticsError);

    const q = parseAnalyticsQuery({
      platform: "YOUTUBE",
      range: "90d",
      projectSlug: " Potencia-CRM ",
      asOf: "2026-03-28",
    });
    expect(q).toEqual({
      platform: "youtube",
      accountId: null,
      projectSlug: "potencia-crm",
      range: "90d",
      asOf: "2026-03-28",
    });

    expect(() => parseAnalyticsQuery({ platform: "myspace" })).toThrow(AnalyticsError);
    expect(() => parseAnalyticsQuery({ range: "14d" })).toThrow(AnalyticsError);
    expect(() => parseAnalyticsQuery({ projectSlug: "bad slug!" })).toThrow(AnalyticsError);
  });

  it("validates account, snapshot, and content item drafts", () => {
    const acc = parseAccountDraft({
      platform: "tiktok",
      handle: "  @Potencia_TT ",
      displayName: "Potencia TikTok",
      projectSlug: " Lawa ",
      profileUrl: "https://tiktok.com/@potencia_tt",
    });
    expect(acc).toEqual({
      platform: "tiktok",
      handle: "@potencia_tt",
      displayName: "Potencia TikTok",
      projectSlug: "lawa",
      profileUrl: "https://tiktok.com/@potencia_tt",
      avatarUrl: null,
      notes: null,
      isActive: true,
    });

    expect(() =>
      parseAccountDraft({
        platform: "tiktok",
        handle: "@potencia",
        displayName: "Bad URL",
        profileUrl: "javascript:alert(1)",
      }),
    ).toThrow(AnalyticsError);

    const snap = parseSnapshotDraft({
      accountId: "acc_1",
      snapshotDate: "2026-03-28",
      views: 500,
      followersDelta: -12,
      extraMetrics: { completionRate: 0.48 },
    });
    expect(snap.followersDelta).toBe(-12);
    expect(snap.extraMetricsJson).toBe('{"completionRate":0.48}');

    expect(() =>
      parseSnapshotDraft({
        accountId: "acc_1",
        snapshotDate: "2026-03-28",
        views: -1,
      }),
    ).toThrow(AnalyticsError);
    expect(() =>
      parseSnapshotDraft({
        accountId: "acc_1",
        snapshotDate: "2026-03-28",
        views: 12.5,
      }),
    ).toThrow(AnalyticsError);
    expect(() =>
      parseSnapshotDraft({
        accountId: "acc_1",
        snapshotDate: "2026-03-28",
        extraMetricsJson: "{not-json",
      }),
    ).toThrow(AnalyticsError);

    const content = parseContentItemDraft({
      accountId: "acc_1",
      externalId: "vid_123",
      title: "Launch Reel",
      contentType: "reel",
      publishedOn: "2026-03-20",
      views: 1200,
      followersGained: -2,
    });
    expect(content.contentType).toBe("reel");
    expect(content.followersGained).toBe(-2);

    expect(() =>
      parseContentItemDraft({
        accountId: "acc_1",
        externalId: "vid_123",
        title: "Bad",
        publishedOn: "2026-02-30",
      }),
    ).toThrow(AnalyticsError);
    expect(() =>
      parseContentItemDraft({
        accountId: "acc_1",
        externalId: "vid_123",
        title: "Bad",
        publishedOn: "2026-03-20",
        ctrBps: -10,
      }),
    ).toThrow(AnalyticsError);
  });
});
