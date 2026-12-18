export const SOCIAL_PLATFORMS = [
  "youtube",
  "tiktok",
  "instagram",
  "facebook",
  "whatsapp",
] as const;
export type SocialPlatform = (typeof SOCIAL_PLATFORMS)[number];

export const CONTENT_TYPES = [
  "video",
  "short",
  "reel",
  "post",
  "story",
  "broadcast",
  "status",
  "live",
  "other",
] as const;
export type ContentType = (typeof CONTENT_TYPES)[number];

export const DATE_RANGES = ["7d", "28d", "90d", "365d", "all"] as const;
export type AnalyticsRange = (typeof DATE_RANGES)[number];

export const ANALYTICS_CONTENT_PAGE_SIZE = 50;

export const ANALYTICS_CONTENT_SORT_KEYS = [
  "views",
  "likes",
  "comments",
  "shares",
  "watchTimeMinutes",
  "publishedOn",
] as const;
export type AnalyticsContentSortKey =
  (typeof ANALYTICS_CONTENT_SORT_KEYS)[number];

export const KPI_METRIC_KEYS = [
  "views",
  "watchTimeMinutes",
  "followersDelta",
  "engagement",
  "reach",
  "messagesReceived",
  "estimatedRevenueCents",
] as const;
export type KpiMetricKey = (typeof KPI_METRIC_KEYS)[number];

export class AnalyticsError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "AnalyticsError";
    this.status = status;
  }
}

export type PlatformMeta = {
  id: SocialPlatform;
  label: string;
  shortLabel: string;
  accentHex: string;
  badgeClass: string;
  dotClass: string;
  audienceLabel: "Subscribers" | "Followers" | "Contacts";
  defaultContentTypes: readonly ContentType[];
  kpiOrder: readonly [KpiMetricKey, KpiMetricKey, KpiMetricKey, KpiMetricKey];
};

export type SocialAccount = {
  id: string;
  projectSlug: string | null;
  platform: SocialPlatform;
  handle: string;
  displayName: string;
  profileUrl: string | null;
  avatarUrl: string | null;
  notes: string | null;
  isActive: boolean;
  createdAt: number;
  updatedAt: number;
};

export type SocialAccountDraft = {
  platform: SocialPlatform;
  handle: string;
  displayName: string;
  projectSlug?: string | null;
  profileUrl: string | null;
  avatarUrl: string | null;
  notes: string | null;
  isActive: boolean;
};

export type SocialDailySnapshot = {
  id: string;
  accountId: string;
  snapshotDate: string;
  views: number;
  reach: number;
  impressions: number;
  followersTotal: number;
  followersDelta: number;
  likes: number;
  comments: number;
  shares: number;
  saves: number;
  clicks: number;
  watchTimeMinutes: number;
  messagesReceived: number;
  messagesSent: number;
  estimatedRevenueCents: number;
  extraMetricsJson: string | null;
  sourceAgent: string | null;
  notes: string | null;
  recordedAt: number;
  createdAt: number;
  updatedAt: number;
};

export type SocialDailySnapshotDraft = {
  accountId: string;
  snapshotDate: string;
  views: number;
  reach: number;
  impressions: number;
  followersTotal: number;
  followersDelta: number;
  likes: number;
  comments: number;
  shares: number;
  saves: number;
  clicks: number;
  watchTimeMinutes: number;
  messagesReceived: number;
  messagesSent: number;
  estimatedRevenueCents: number;
  extraMetricsJson: string | null;
  sourceAgent: string | null;
  notes: string | null;
  recordedAt?: number;
};

export type SocialContentItem = {
  id: string;
  accountId: string;
  externalId: string;
  title: string;
  contentType: ContentType;
  publishedOn: string;
  url: string | null;
  thumbnailUrl: string | null;
  views: number;
  likes: number;
  comments: number;
  shares: number;
  saves: number;
  watchTimeMinutes: number;
  avgViewDurationSec: number;
  impressions: number;
  ctrBps: number;
  reach: number;
  clicks: number;
  followersGained: number;
  extraMetricsJson: string | null;
  lastSyncedAt: number;
  createdAt: number;
  updatedAt: number;
};

export type SocialContentItemDraft = {
  accountId: string;
  externalId: string;
  title: string;
  contentType: ContentType;
  publishedOn: string;
  url: string | null;
  thumbnailUrl: string | null;
  views: number;
  likes: number;
  comments: number;
  shares: number;
  saves: number;
  watchTimeMinutes: number;
  avgViewDurationSec: number;
  impressions: number;
  ctrBps: number;
  reach: number;
  clicks: number;
  followersGained: number;
  extraMetricsJson: string | null;
  lastSyncedAt?: number;
};

export type AnalyticsQuery = {
  platform: SocialPlatform | "all";
  accountId: string | null;
  projectSlug: string | null;
  range: AnalyticsRange;
  asOf: string;
};

export type AnalyticsProjectOption = {
  slug: string;
  name: string;
};

export type AnalyticsWindow = {
  startDate: string;
  endDate: string;
  prevStartDate: string | null;
  prevEndDate: string | null;
  days: number;
};

export type AnalyticsKpiCard = {
  key: KpiMetricKey;
  label: string;
  value: number;
  formattedValue: string;
  previousValue: number | null;
  deltaPct: number | null;
  formattedDelta: string;
};

export type AnalyticsSeriesPoint = {
  date: string;
  prevDate: string | null;
  value: number;
  prevValue: number | null;
  prevByMetric: Record<KpiMetricKey, number | null>;
  views: number;
  reach: number;
  impressions: number;
  followersTotal: number;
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

export type PlatformBreakdownRow = {
  platform: SocialPlatform;
  label: string;
  accountCount: number;
  activeAccountCount: number;
  followersTotal: number;
  followersDelta: number;
  views: number;
  reach: number;
  impressions: number;
  engagement: number;
  watchTimeMinutes: number;
  messagesReceived: number;
  messagesSent: number;
  estimatedRevenueCents: number;
  viewsSharePct: number;
  reachSharePct: number;
};

export type AccountSummaryRow = {
  accountId: string;
  platform: SocialPlatform;
  handle: string;
  displayName: string;
  projectSlug: string | null;
  isActive: boolean;
  followersTotal: number;
  followersDelta: number;
  views: number;
  reach: number;
  engagement: number;
  watchTimeMinutes: number;
  messagesReceived: number;
  estimatedRevenueCents: number;
  lastSnapshotDate: string | null;
  lastRecordedAt: number | null;
  sourceAgent: string | null;
};

export type TopContentRow = SocialContentItem & {
  platform: SocialPlatform;
  accountHandle: string;
  accountDisplayName: string;
  projectSlug: string | null;
  engagement: number;
  engagementRatePct: number;
};

export type AnalyticsOverview = {
  views: number;
  reach: number;
  impressions: number;
  followersTotal: number;
  followersDelta: number;
  likes: number;
  comments: number;
  shares: number;
  saves: number;
  engagement: number;
  engagementRatePct: number;
  clicks: number;
  watchTimeMinutes: number;
  messagesReceived: number;
  messagesSent: number;
  estimatedRevenueCents: number;
  activeAccountsCount: number;
  totalAccountsCount: number;
};

export type AnalyticsReport = {
  query: AnalyticsQuery;
  window: AnalyticsWindow;
  overview: AnalyticsOverview;
  kpis: AnalyticsKpiCard[];
  allKpis: Record<KpiMetricKey, AnalyticsKpiCard>;
  series: AnalyticsSeriesPoint[];
  platformBreakdown: PlatformBreakdownRow[];
  accountSummaries: AccountSummaryRow[];
  topContent: TopContentRow[];
};

export type AnalyticsScreen = {
  storageConfigured: boolean;
  accounts: SocialAccount[];
  projects: AnalyticsProjectOption[];
  report: AnalyticsReport;
  contentTotal: number;
  contentHasMore: boolean;
};
