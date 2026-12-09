import {
  SOCIAL_PLATFORMS,
  type InsightSource,
  type SocialPlatform,
} from "./types";

export type ProviderConnectionStatus =
  | "manual_only"
  | "ready_for_oauth"
  | "connected";

export interface FetchPlatformMetricsInput {
  contentItemId: string;
  externalPostId: string;
  publishedUrl?: string | null;
}

export interface FetchedPlatformMetrics {
  platform: SocialPlatform;
  source: InsightSource;
  externalPostId: string;
  recordedAt: number;
  views: number;
  likes: number;
  comments: number;
  shares: number;
  saves: number;
  watchTimeSeconds: number;
  avgViewDurationSeconds?: number | null;
  ctrPercent?: number | null;
  followersGained: number;
  rawPayloadJson?: string | null;
}

export interface SocialInsightsProvider {
  readonly platform: SocialPlatform;
  readonly label: string;
  readonly source: Exclude<InsightSource, "manual">;
  readonly status: ProviderConnectionStatus;
  readonly requiredEnvVars: readonly string[];
  readonly notes: string;
  fetchMetrics(
    input: FetchPlatformMetricsInput,
  ): Promise<FetchedPlatformMetrics | null>;
}

function createManualOnlyProvider(config: {
  platform: SocialPlatform;
  label: string;
  source: Exclude<InsightSource, "manual">;
  requiredEnvVars: readonly string[];
  notes: string;
}): SocialInsightsProvider {
  return {
    ...config,
    status: "manual_only",
    async fetchMetrics() {
      return null;
    },
  };
}

export const SOCIAL_INSIGHTS_PROVIDERS: Record<
  SocialPlatform,
  SocialInsightsProvider
> = {
  youtube: createManualOnlyProvider({
    platform: "youtube",
    label: "YouTube",
    source: "youtube_api",
    requiredEnvVars: [
      "GOOGLE_CLIENT_ID",
      "GOOGLE_CLIENT_SECRET",
      "YOUTUBE_ANALYTICS_REFRESH_TOKEN",
    ],
    notes:
      "Future sync via YouTube Data API v3 (statistics) and YouTube Analytics API (watchTime, averageViewDuration, CTR).",
  }),
  instagram: createManualOnlyProvider({
    platform: "instagram",
    label: "Instagram",
    source: "instagram_api",
    requiredEnvVars: ["META_APP_ID", "META_APP_SECRET", "INSTAGRAM_ACCESS_TOKEN"],
    notes:
      "Future sync via Meta Instagram Graph API /{ig-media-id}/insights (plays, reach, likes, comments, shares, saved).",
  }),
  tiktok: createManualOnlyProvider({
    platform: "tiktok",
    label: "TikTok",
    source: "tiktok_api",
    requiredEnvVars: [
      "TIKTOK_CLIENT_KEY",
      "TIKTOK_CLIENT_SECRET",
      "TIKTOK_ACCESS_TOKEN",
    ],
    notes:
      "Future sync via TikTok Display / Creator API video.query (view_count, like_count, comment_count, share_count).",
  }),
  facebook: createManualOnlyProvider({
    platform: "facebook",
    label: "Facebook",
    source: "facebook_api",
    requiredEnvVars: ["META_APP_ID", "META_APP_SECRET", "FACEBOOK_PAGE_TOKEN"],
    notes:
      "Future sync via Meta Graph API /{video-id}/video_insights and post insights.",
  }),
  x: createManualOnlyProvider({
    platform: "x",
    label: "X",
    source: "x_api",
    requiredEnvVars: ["X_CLIENT_ID", "X_CLIENT_SECRET", "X_ACCESS_TOKEN"],
    notes:
      "Future sync via X API v2 GET /2/tweets/:id with non_public_metrics / organic_metrics.",
  }),
  linkedin: createManualOnlyProvider({
    platform: "linkedin",
    label: "LinkedIn",
    source: "linkedin_api",
    requiredEnvVars: [
      "LINKEDIN_CLIENT_ID",
      "LINKEDIN_CLIENT_SECRET",
      "LINKEDIN_ACCESS_TOKEN",
    ],
    notes:
      "Future sync via LinkedIn Community Management API organizationalEntityShareStatistics and videoAnalytics.",
  }),
};

export function listSocialInsightsProviders(): SocialInsightsProvider[] {
  return SOCIAL_PLATFORMS.map((platform) => SOCIAL_INSIGHTS_PROVIDERS[platform]);
}

export function getSocialInsightsProvider(
  platform: SocialPlatform,
): SocialInsightsProvider {
  return SOCIAL_INSIGHTS_PROVIDERS[platform];
}
