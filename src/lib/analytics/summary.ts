import {
  formatPercentDelta,
  getKpiOrder,
  KPI_META,
  PLATFORM_META,
} from "./platforms";
import {
  KPI_METRIC_KEYS,
  SOCIAL_PLATFORMS,
  type AccountSummaryRow,
  type AnalyticsKpiCard,
  type AnalyticsOverview,
  type AnalyticsQuery,
  type AnalyticsRange,
  type AnalyticsReport,
  type AnalyticsSeriesPoint,
  type AnalyticsWindow,
  type KpiMetricKey,
  type PlatformBreakdownRow,
  type SocialAccount,
  type SocialContentItem,
  type SocialDailySnapshot,
  type SocialPlatform,
  type TopContentRow,
} from "./types";

export type AnalyticsReportInput = {
  accounts: SocialAccount[];
  snapshots: SocialDailySnapshot[];
  contentItems: SocialContentItem[];
  query: AnalyticsQuery;
};

const RANGE_DAYS: Record<Exclude<AnalyticsRange, "all">, number> = {
  "7d": 7,
  "28d": 28,
  "90d": 90,
  "365d": 365,
};

type MetricTotals = {
  views: number;
  reach: number;
  impressions: number;
  followersDelta: number;
  likes: number;
  comments: number;
  shares: number;
  saves: number;
  engagement: number;
  clicks: number;
  watchTimeMinutes: number;
  messagesReceived: number;
  messagesSent: number;
  estimatedRevenueCents: number;
};

function createEmptyTotals(): MetricTotals {
  return {
    views: 0,
    reach: 0,
    impressions: 0,
    followersDelta: 0,
    likes: 0,
    comments: 0,
    shares: 0,
    saves: 0,
    engagement: 0,
    clicks: 0,
    watchTimeMinutes: 0,
    messagesReceived: 0,
    messagesSent: 0,
    estimatedRevenueCents: 0,
  };
}

function snapshotEngagement(snapshot: SocialDailySnapshot): number {
  return snapshot.likes + snapshot.comments + snapshot.shares + snapshot.saves;
}

function addSnapshotToTotals(target: MetricTotals, snapshot: SocialDailySnapshot): void {
  target.views += snapshot.views;
  target.reach += snapshot.reach;
  target.impressions += snapshot.impressions;
  target.followersDelta += snapshot.followersDelta;
  target.likes += snapshot.likes;
  target.comments += snapshot.comments;
  target.shares += snapshot.shares;
  target.saves += snapshot.saves;
  target.engagement += snapshotEngagement(snapshot);
  target.clicks += snapshot.clicks;
  target.watchTimeMinutes += snapshot.watchTimeMinutes;
  target.messagesReceived += snapshot.messagesReceived;
  target.messagesSent += snapshot.messagesSent;
  target.estimatedRevenueCents += snapshot.estimatedRevenueCents;
}

function parseUtcMs(isoDate: string): number {
  const [year, month, day] = isoDate.split("-").map(Number);
  return Date.UTC(year, month - 1, day);
}

function formatUtcIso(utcMs: number): string {
  return new Date(utcMs).toISOString().slice(0, 10);
}

function addDays(isoDate: string, deltaDays: number): string {
  const ms = parseUtcMs(isoDate) + deltaDays * 86_400_000;
  return formatUtcIso(ms);
}

function listDatesInclusive(startIso: string, endIso: string): string[] {
  const startMs = parseUtcMs(startIso);
  const endMs = parseUtcMs(endIso);
  if (endMs < startMs) return [];
  const dates: string[] = [];
  for (let ms = startMs; ms <= endMs; ms += 86_400_000) {
    dates.push(formatUtcIso(ms));
  }
  return dates;
}

function roundPct(numerator: number, denominator: number): number {
  if (denominator <= 0) return 0;
  return Math.round((numerator / denominator) * 10_000) / 100;
}

function computeDeltaPct(current: number, previous: number): number | null {
  if (previous === 0) {
    if (current === 0) return null;
    return current > 0 ? 100 : -100;
  }
  return Math.round(((current - previous) / Math.abs(previous)) * 1000) / 10;
}

function extractKpiMetric(totals: MetricTotals, key: KpiMetricKey): number {
  switch (key) {
    case "views":
      return totals.views;
    case "watchTimeMinutes":
      return totals.watchTimeMinutes;
    case "followersDelta":
      return totals.followersDelta;
    case "engagement":
      return totals.engagement;
    case "reach":
      return totals.reach;
    case "messagesReceived":
      return totals.messagesReceived;
    case "estimatedRevenueCents":
      return totals.estimatedRevenueCents;
    default: {
      const unreachable: never = key;
      throw new Error(`Unhandled KPI key: ${String(unreachable)}`);
    }
  }
}

function buildKpiCard(
  key: KpiMetricKey,
  currentTotals: MetricTotals,
  prevTotals: MetricTotals | null,
): AnalyticsKpiCard {
  const meta = KPI_META[key];
  const value = extractKpiMetric(currentTotals, key);
  const previousValue = prevTotals ? extractKpiMetric(prevTotals, key) : null;
  const deltaPct = previousValue === null ? null : computeDeltaPct(value, previousValue);
  return {
    key,
    label: meta.label,
    value,
    formattedValue: meta.format(value),
    previousValue,
    deltaPct,
    formattedDelta: formatPercentDelta(deltaPct),
  };
}

function compareSnapshotsChrono(a: SocialDailySnapshot, b: SocialDailySnapshot): number {
  if (a.snapshotDate !== b.snapshotDate) {
    return a.snapshotDate < b.snapshotDate ? -1 : 1;
  }
  if (a.recordedAt !== b.recordedAt) return a.recordedAt - b.recordedAt;
  return a.updatedAt - b.updatedAt;
}

function resolveWindow(
  query: AnalyticsQuery,
  scopedSnapshots: SocialDailySnapshot[],
): AnalyticsWindow {
  const endDate = query.asOf;
  if (query.range === "all") {
    let earliest = endDate;
    for (const snap of scopedSnapshots) {
      if (snap.snapshotDate < earliest) earliest = snap.snapshotDate;
    }
    const days = Math.max(1, Math.round((parseUtcMs(endDate) - parseUtcMs(earliest)) / 86_400_000) + 1);
    return {
      startDate: earliest,
      endDate,
      prevStartDate: null,
      prevEndDate: null,
      days,
    };
  }
  const days = RANGE_DAYS[query.range];
  const startDate = addDays(endDate, -(days - 1));
  const prevEndDate = addDays(startDate, -1);
  const prevStartDate = addDays(prevEndDate, -(days - 1));
  return {
    startDate,
    endDate,
    prevStartDate,
    prevEndDate,
    days,
  };
}

function accountMatchesQuery(account: SocialAccount, query: AnalyticsQuery): boolean {
  if (query.platform !== "all" && account.platform !== query.platform) return false;
  if (query.projectSlug !== null && account.projectSlug !== query.projectSlug) return false;
  if (query.accountId !== null && account.id !== query.accountId) return false;
  return true;
}

export function enrichTopContentRow(
  item: SocialContentItem,
  account: Pick<SocialAccount, "platform" | "handle" | "displayName" | "projectSlug">,
): TopContentRow {
  const engagement = item.likes + item.comments + item.shares + item.saves;
  const denom = item.views > 0 ? item.views : item.reach;
  return {
    ...item,
    platform: account.platform,
    accountHandle: account.handle,
    accountDisplayName: account.displayName,
    projectSlug: account.projectSlug,
    engagement,
    engagementRatePct: roundPct(engagement, denom),
  };
}

export function buildAnalyticsReport(input: AnalyticsReportInput): AnalyticsReport {
  const { query } = input;
  const scopedAccounts = input.accounts.filter((account) =>
    accountMatchesQuery(account, query),
  );
  const scopedAccountMap = new Map<string, SocialAccount>(
    scopedAccounts.map((account) => [account.id, account]),
  );

  const scopedSnapshots = input.snapshots
    .filter((snap) => scopedAccountMap.has(snap.accountId) && snap.snapshotDate <= query.asOf)
    .sort(compareSnapshotsChrono);

  const window = resolveWindow(query, scopedSnapshots);
  const hasPrevWindow = window.prevStartDate !== null && window.prevEndDate !== null;

  const snapshotsByAccount = new Map<string, SocialDailySnapshot[]>();
  const dailyBuckets = new Map<string, MetricTotals>();
  const currentTotals = createEmptyTotals();
  const prevTotals = hasPrevWindow ? createEmptyTotals() : null;
  const platformTotalsMap = new Map<SocialPlatform, MetricTotals>();
  const accountPeriodTotalsMap = new Map<string, MetricTotals>();

  for (const snap of scopedSnapshots) {
    const account = scopedAccountMap.get(snap.accountId)!;
    const accountList = snapshotsByAccount.get(snap.accountId) ?? [];
    accountList.push(snap);
    snapshotsByAccount.set(snap.accountId, accountList);

    let dayBucket = dailyBuckets.get(snap.snapshotDate);
    if (!dayBucket) {
      dayBucket = createEmptyTotals();
      dailyBuckets.set(snap.snapshotDate, dayBucket);
    }
    addSnapshotToTotals(dayBucket, snap);

    if (snap.snapshotDate >= window.startDate && snap.snapshotDate <= window.endDate) {
      addSnapshotToTotals(currentTotals, snap);

      let pTotals = platformTotalsMap.get(account.platform);
      if (!pTotals) {
        pTotals = createEmptyTotals();
        platformTotalsMap.set(account.platform, pTotals);
      }
      addSnapshotToTotals(pTotals, snap);

      let aTotals = accountPeriodTotalsMap.get(account.id);
      if (!aTotals) {
        aTotals = createEmptyTotals();
        accountPeriodTotalsMap.set(account.id, aTotals);
      }
      addSnapshotToTotals(aTotals, snap);
    } else if (
      prevTotals &&
      window.prevStartDate &&
      window.prevEndDate &&
      snap.snapshotDate >= window.prevStartDate &&
      snap.snapshotDate <= window.prevEndDate
    ) {
      addSnapshotToTotals(prevTotals, snap);
    }
  }

  // Latest snapshot per account up to query.asOf (used for gauge followersTotal & sync metadata).
  const latestByAccount = new Map<string, SocialDailySnapshot>();
  for (const [accountId, list] of snapshotsByAccount.entries()) {
    if (list.length > 0) {
      latestByAccount.set(accountId, list[list.length - 1]);
    }
  }

  let followersTotal = 0;
  let activeAccountsCount = 0;
  const activeAccountPointers: { list: SocialDailySnapshot[]; idx: number; latest: number }[] = [];

  for (const account of scopedAccounts) {
    if (!account.isActive) continue;
    activeAccountsCount += 1;
    const latest = latestByAccount.get(account.id);
    if (latest) {
      followersTotal += latest.followersTotal;
    }
    const list = snapshotsByAccount.get(account.id) ?? [];
    activeAccountPointers.push({ list, idx: 0, latest: 0 });
  }

  const kpiOrder = getKpiOrder(query.platform);
  const primaryMetricKey = kpiOrder[0];

  const activeDates = listDatesInclusive(window.startDate, window.endDate);
  const series: AnalyticsSeriesPoint[] = activeDates.map((date, dayIndex) => {
    // Advance each active account's sorted snapshot pointer so missing days carry forward gauge followersTotal.
    let dateFollowersTotal = 0;
    for (const ptr of activeAccountPointers) {
      while (ptr.idx < ptr.list.length && ptr.list[ptr.idx].snapshotDate <= date) {
        ptr.latest = ptr.list[ptr.idx].followersTotal;
        ptr.idx += 1;
      }
      dateFollowersTotal += ptr.latest;
    }

    const dayTotals = dailyBuckets.get(date) ?? createEmptyTotals();
    const prevDate = window.prevStartDate ? addDays(window.prevStartDate, dayIndex) : null;
    const prevDayTotals = prevDate ? dailyBuckets.get(prevDate) ?? createEmptyTotals() : null;

    const prevByMetric = {} as Record<KpiMetricKey, number | null>;
    for (const key of KPI_METRIC_KEYS) {
      prevByMetric[key] = prevDayTotals ? extractKpiMetric(prevDayTotals, key) : null;
    }

    return {
      date,
      prevDate,
      value: extractKpiMetric(dayTotals, primaryMetricKey),
      prevValue: prevByMetric[primaryMetricKey],
      prevByMetric,
      views: dayTotals.views,
      reach: dayTotals.reach,
      impressions: dayTotals.impressions,
      followersTotal: dateFollowersTotal,
      followersDelta: dayTotals.followersDelta,
      likes: dayTotals.likes,
      comments: dayTotals.comments,
      shares: dayTotals.shares,
      saves: dayTotals.saves,
      engagement: dayTotals.engagement,
      clicks: dayTotals.clicks,
      watchTimeMinutes: dayTotals.watchTimeMinutes,
      messagesReceived: dayTotals.messagesReceived,
      messagesSent: dayTotals.messagesSent,
      estimatedRevenueCents: dayTotals.estimatedRevenueCents,
    };
  });

  const allKpis = {} as Record<KpiMetricKey, AnalyticsKpiCard>;
  for (const key of KPI_METRIC_KEYS) {
    allKpis[key] = buildKpiCard(key, currentTotals, prevTotals);
  }
  const kpis = kpiOrder.map((key) => allKpis[key]);

  const overview: AnalyticsOverview = {
    views: currentTotals.views,
    reach: currentTotals.reach,
    impressions: currentTotals.impressions,
    followersTotal,
    followersDelta: currentTotals.followersDelta,
    likes: currentTotals.likes,
    comments: currentTotals.comments,
    shares: currentTotals.shares,
    saves: currentTotals.saves,
    engagement: currentTotals.engagement,
    engagementRatePct: roundPct(
      currentTotals.engagement,
      currentTotals.views > 0 ? currentTotals.views : currentTotals.reach,
    ),
    clicks: currentTotals.clicks,
    watchTimeMinutes: currentTotals.watchTimeMinutes,
    messagesReceived: currentTotals.messagesReceived,
    messagesSent: currentTotals.messagesSent,
    estimatedRevenueCents: currentTotals.estimatedRevenueCents,
    activeAccountsCount,
    totalAccountsCount: scopedAccounts.length,
  };

  const breakdownPlatforms: readonly SocialPlatform[] =
    query.platform === "all" ? SOCIAL_PLATFORMS : [query.platform];

  const platformBreakdown: PlatformBreakdownRow[] = breakdownPlatforms
    .map((platform) => {
      const matchingAccounts = scopedAccounts.filter((a) => a.platform === platform);
      const activeMatching = matchingAccounts.filter((a) => a.isActive);
      const platformFollowers = activeMatching.reduce(
        (sum, account) => sum + (latestByAccount.get(account.id)?.followersTotal ?? 0),
        0,
      );
      const pTotals = platformTotalsMap.get(platform) ?? createEmptyTotals();
      return {
        platform,
        label: PLATFORM_META[platform].label,
        accountCount: matchingAccounts.length,
        activeAccountCount: activeMatching.length,
        followersTotal: platformFollowers,
        followersDelta: pTotals.followersDelta,
        views: pTotals.views,
        reach: pTotals.reach,
        impressions: pTotals.impressions,
        engagement: pTotals.engagement,
        watchTimeMinutes: pTotals.watchTimeMinutes,
        messagesReceived: pTotals.messagesReceived,
        messagesSent: pTotals.messagesSent,
        estimatedRevenueCents: pTotals.estimatedRevenueCents,
        viewsSharePct: roundPct(pTotals.views, currentTotals.views),
        reachSharePct: roundPct(pTotals.reach, currentTotals.reach),
      };
    })
    .sort((a, b) => {
      if (b.views !== a.views) return b.views - a.views;
      if (b.followersTotal !== a.followersTotal) return b.followersTotal - a.followersTotal;
      return SOCIAL_PLATFORMS.indexOf(a.platform) - SOCIAL_PLATFORMS.indexOf(b.platform);
    });

  const accountSummaries: AccountSummaryRow[] = scopedAccounts
    .map((account) => {
      const latest = latestByAccount.get(account.id);
      const aTotals = accountPeriodTotalsMap.get(account.id) ?? createEmptyTotals();
      return {
        accountId: account.id,
        platform: account.platform,
        handle: account.handle,
        displayName: account.displayName,
        projectSlug: account.projectSlug,
        isActive: account.isActive,
        followersTotal: latest?.followersTotal ?? 0,
        followersDelta: aTotals.followersDelta,
        views: aTotals.views,
        reach: aTotals.reach,
        engagement: aTotals.engagement,
        watchTimeMinutes: aTotals.watchTimeMinutes,
        messagesReceived: aTotals.messagesReceived,
        estimatedRevenueCents: aTotals.estimatedRevenueCents,
        lastSnapshotDate: latest?.snapshotDate ?? null,
        lastRecordedAt: latest?.recordedAt ?? null,
        sourceAgent: latest?.sourceAgent ?? null,
      };
    })
    .sort((a, b) => {
      if (b.views !== a.views) return b.views - a.views;
      if (b.followersTotal !== a.followersTotal) return b.followersTotal - a.followersTotal;
      return a.displayName.localeCompare(b.displayName);
    });

  const topContent: TopContentRow[] = input.contentItems
    .filter((item) => scopedAccountMap.has(item.accountId) && item.publishedOn <= query.asOf)
    .map((item) => enrichTopContentRow(item, scopedAccountMap.get(item.accountId)!))
    .sort((a, b) => {
      if (b.views !== a.views) return b.views - a.views;
      if (b.engagement !== a.engagement) return b.engagement - a.engagement;
      return b.publishedOn.localeCompare(a.publishedOn);
    });

  return {
    query,
    window,
    overview,
    kpis,
    allKpis,
    series,
    platformBreakdown,
    accountSummaries,
    topContent,
  };
}
