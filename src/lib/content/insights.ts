import {
  SOCIAL_PLATFORMS,
  type ContentInsight,
  type ContentItem,
  type GeneratorTool,
  type MediaType,
  type SocialPlatform,
} from "./types";

export interface InsightsTotals {
  snapshotCount: number;
  rawEntryCount: number;
  trackedItemsCount: number;
  views: number;
  likes: number;
  comments: number;
  shares: number;
  saves: number;
  watchTimeSeconds: number;
  followersGained: number;
  engagementRate: number;
}

export interface PlatformInsightBreakdown {
  platform: SocialPlatform;
  itemCount: number;
  views: number;
  likes: number;
  comments: number;
  shares: number;
  saves: number;
  watchTimeSeconds: number;
  followersGained: number;
  engagementRate: number;
}

export interface TopContentItemInsight {
  contentItemId: string;
  title: string;
  projectSlug: string | null;
  mediaType: MediaType | null;
  generatorTool: GeneratorTool | null;
  platforms: SocialPlatform[];
  views: number;
  likes: number;
  comments: number;
  shares: number;
  saves: number;
  watchTimeSeconds: number;
  followersGained: number;
  engagementRate: number;
  latestRecordedAt: number;
}

export interface InsightsSummary {
  totals: InsightsTotals;
  byPlatform: PlatformInsightBreakdown[];
  topItems: TopContentItemInsight[];
  latestSnapshots: ContentInsight[];
}

export function computeEngagementRatePercent(metrics: {
  views: number;
  likes: number;
  comments: number;
  shares: number;
  saves: number;
}): number {
  if (metrics.views <= 0) return 0;
  const interactions =
    metrics.likes + metrics.comments + metrics.shares + metrics.saves;
  return Math.round((interactions / metrics.views) * 10000) / 100;
}

function isNewerSnapshot(
  candidate: ContentInsight,
  current: ContentInsight,
): boolean {
  if (candidate.recordedAt !== current.recordedAt) {
    return candidate.recordedAt > current.recordedAt;
  }
  if (candidate.createdAt !== current.createdAt) {
    return candidate.createdAt > current.createdAt;
  }
  return candidate.id > current.id;
}

/**
 * Keeps only the most recent insight snapshot per (contentItemId, platform)
 * so cumulative metrics are never double-counted across multiple manual entries.
 */
export function dedupeLatestInsights(
  insights: ContentInsight[],
): ContentInsight[] {
  const latestByKey = new Map<string, ContentInsight>();

  for (const entry of insights) {
    const key = `${entry.contentItemId}::${entry.platform}`;
    const existing = latestByKey.get(key);
    if (!existing || isNewerSnapshot(entry, existing)) {
      latestByKey.set(key, entry);
    }
  }

  return Array.from(latestByKey.values()).sort(
    (a, b) => b.recordedAt - a.recordedAt || b.createdAt - a.createdAt,
  );
}

export function summarizeInsights(
  insights: ContentInsight[],
  items: ContentItem[],
): InsightsSummary {
  const latestSnapshots = dedupeLatestInsights(insights);
  const itemsById = new Map(items.map((item) => [item.id, item]));

  let views = 0;
  let likes = 0;
  let comments = 0;
  let shares = 0;
  let saves = 0;
  let watchTimeSeconds = 0;
  let followersGained = 0;

  const platformBuckets = new Map<
    SocialPlatform,
    {
      itemIds: Set<string>;
      views: number;
      likes: number;
      comments: number;
      shares: number;
      saves: number;
      watchTimeSeconds: number;
      followersGained: number;
    }
  >();

  const itemBuckets = new Map<
    string,
    {
      platforms: Set<SocialPlatform>;
      views: number;
      likes: number;
      comments: number;
      shares: number;
      saves: number;
      watchTimeSeconds: number;
      followersGained: number;
      latestRecordedAt: number;
    }
  >();

  for (const snap of latestSnapshots) {
    views += snap.views;
    likes += snap.likes;
    comments += snap.comments;
    shares += snap.shares;
    saves += snap.saves;
    watchTimeSeconds += snap.watchTimeSeconds;
    followersGained += snap.followersGained;

    const pBucket = platformBuckets.get(snap.platform) ?? {
      itemIds: new Set<string>(),
      views: 0,
      likes: 0,
      comments: 0,
      shares: 0,
      saves: 0,
      watchTimeSeconds: 0,
      followersGained: 0,
    };
    pBucket.itemIds.add(snap.contentItemId);
    pBucket.views += snap.views;
    pBucket.likes += snap.likes;
    pBucket.comments += snap.comments;
    pBucket.shares += snap.shares;
    pBucket.saves += snap.saves;
    pBucket.watchTimeSeconds += snap.watchTimeSeconds;
    pBucket.followersGained += snap.followersGained;
    platformBuckets.set(snap.platform, pBucket);

    const iBucket = itemBuckets.get(snap.contentItemId) ?? {
      platforms: new Set<SocialPlatform>(),
      views: 0,
      likes: 0,
      comments: 0,
      shares: 0,
      saves: 0,
      watchTimeSeconds: 0,
      followersGained: 0,
      latestRecordedAt: 0,
    };
    iBucket.platforms.add(snap.platform);
    iBucket.views += snap.views;
    iBucket.likes += snap.likes;
    iBucket.comments += snap.comments;
    iBucket.shares += snap.shares;
    iBucket.saves += snap.saves;
    iBucket.watchTimeSeconds += snap.watchTimeSeconds;
    iBucket.followersGained += snap.followersGained;
    if (snap.recordedAt > iBucket.latestRecordedAt) {
      iBucket.latestRecordedAt = snap.recordedAt;
    }
    itemBuckets.set(snap.contentItemId, iBucket);
  }

  const byPlatform: PlatformInsightBreakdown[] = SOCIAL_PLATFORMS.map(
    (platform) => {
      const b = platformBuckets.get(platform);
      if (!b) return null;
      return {
        platform,
        itemCount: b.itemIds.size,
        views: b.views,
        likes: b.likes,
        comments: b.comments,
        shares: b.shares,
        saves: b.saves,
        watchTimeSeconds: b.watchTimeSeconds,
        followersGained: b.followersGained,
        engagementRate: computeEngagementRatePercent(b),
      };
    },
  )
    .filter((entry): entry is PlatformInsightBreakdown => entry !== null)
    .sort((a, b) => b.views - a.views || b.likes - a.likes);

  const topItems: TopContentItemInsight[] = Array.from(itemBuckets.entries())
    .map(([contentItemId, b]) => {
      const item = itemsById.get(contentItemId);
      return {
        contentItemId,
        title: item?.title ?? contentItemId,
        projectSlug: item?.projectSlug ?? null,
        mediaType: item?.mediaType ?? null,
        generatorTool: item?.generatorTool ?? null,
        platforms: Array.from(b.platforms),
        views: b.views,
        likes: b.likes,
        comments: b.comments,
        shares: b.shares,
        saves: b.saves,
        watchTimeSeconds: b.watchTimeSeconds,
        followersGained: b.followersGained,
        engagementRate: computeEngagementRatePercent(b),
        latestRecordedAt: b.latestRecordedAt,
      };
    })
    .sort(
      (a, b) =>
        b.views - a.views ||
        b.likes - a.likes ||
        b.latestRecordedAt - a.latestRecordedAt,
    );

  return {
    totals: {
      snapshotCount: latestSnapshots.length,
      rawEntryCount: insights.length,
      trackedItemsCount: itemBuckets.size,
      views,
      likes,
      comments,
      shares,
      saves,
      watchTimeSeconds,
      followersGained,
      engagementRate: computeEngagementRatePercent({
        views,
        likes,
        comments,
        shares,
        saves,
      }),
    },
    byPlatform,
    topItems,
    latestSnapshots,
  };
}
