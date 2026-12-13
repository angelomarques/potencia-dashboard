import type { KpiMetricKey, PlatformMeta, SocialPlatform } from "./types";

export const PLATFORM_META: Record<SocialPlatform, PlatformMeta> = {
  youtube: {
    id: "youtube",
    label: "YouTube",
    shortLabel: "YT",
    accentHex: "#EF4444",
    badgeClass: "border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300",
    dotClass: "bg-red-500",
    audienceLabel: "Subscribers",
    defaultContentTypes: ["video", "short", "live"],
    kpiOrder: ["views", "watchTimeMinutes", "followersDelta", "engagement"],
  },
  tiktok: {
    id: "tiktok",
    label: "TikTok",
    shortLabel: "TT",
    accentHex: "#06B6D4",
    badgeClass: "border-cyan-500/30 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300",
    dotClass: "bg-cyan-500",
    audienceLabel: "Followers",
    defaultContentTypes: ["video", "story", "live"],
    kpiOrder: ["views", "reach", "followersDelta", "engagement"],
  },
  instagram: {
    id: "instagram",
    label: "Instagram",
    shortLabel: "IG",
    accentHex: "#E1306C",
    badgeClass: "border-fuchsia-500/30 bg-fuchsia-500/10 text-fuchsia-700 dark:text-fuchsia-300",
    dotClass: "bg-fuchsia-500",
    audienceLabel: "Followers",
    defaultContentTypes: ["reel", "post", "story", "live"],
    kpiOrder: ["views", "reach", "followersDelta", "engagement"],
  },
  facebook: {
    id: "facebook",
    label: "Facebook",
    shortLabel: "FB",
    accentHex: "#1877F2",
    badgeClass: "border-blue-500/30 bg-blue-500/10 text-blue-700 dark:text-blue-300",
    dotClass: "bg-blue-500",
    audienceLabel: "Followers",
    defaultContentTypes: ["post", "reel", "video", "live"],
    kpiOrder: ["views", "reach", "followersDelta", "engagement"],
  },
  whatsapp: {
    id: "whatsapp",
    label: "WhatsApp",
    shortLabel: "WA",
    accentHex: "#25D366",
    badgeClass: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
    dotClass: "bg-emerald-500",
    audienceLabel: "Contacts",
    defaultContentTypes: ["broadcast", "status", "post"],
    kpiOrder: ["messagesReceived", "reach", "followersDelta", "engagement"],
  },
};

export const ALL_PLATFORMS_KPI_ORDER: readonly [
  KpiMetricKey,
  KpiMetricKey,
  KpiMetricKey,
  KpiMetricKey,
] = ["views", "reach", "followersDelta", "engagement"];

export function getKpiOrder(
  platform: SocialPlatform | "all",
): readonly [KpiMetricKey, KpiMetricKey, KpiMetricKey, KpiMetricKey] {
  if (platform === "all") return ALL_PLATFORMS_KPI_ORDER;
  return PLATFORM_META[platform].kpiOrder;
}

const COMPACT_TIERS: readonly { threshold: number; divisor: number; suffix: string }[] = [
  { threshold: 1_000_000_000, divisor: 1_000_000_000, suffix: "B" },
  { threshold: 1_000_000, divisor: 1_000_000, suffix: "M" },
  { threshold: 1_000, divisor: 1_000, suffix: "K" },
];

export function formatCompactNumber(value: number): string {
  if (!Number.isFinite(value)) return "0";
  const rounded = Math.round(value);
  if (rounded === 0) return "0";
  const sign = rounded < 0 ? "-" : "";
  const abs = Math.abs(rounded);
  if (abs < 1_000) return `${sign}${abs}`;

  for (let i = 0; i < COMPACT_TIERS.length; i += 1) {
    const tier = COMPACT_TIERS[i];
    if (abs >= tier.threshold) {
      const scaled = Number((abs / tier.divisor).toFixed(1));
      if (scaled >= 1_000 && i > 0) {
        const upper = COMPACT_TIERS[i - 1];
        const upperScaled = (abs / upper.divisor).toFixed(1).replace(/\.0$/, "");
        return `${sign}${upperScaled}${upper.suffix}`;
      }
      return `${sign}${String(scaled).replace(/\.0$/, "")}${tier.suffix}`;
    }
  }
  return `${sign}${abs}`;
}

export function formatWatchTime(minutes: number): string {
  if (!Number.isFinite(minutes)) return "0m";
  const rounded = Math.round(minutes);
  if (rounded === 0) return "0m";
  const sign = rounded < 0 ? "-" : "";
  const abs = Math.abs(rounded);
  if (abs < 60) return `${sign}${abs}m`;
  const hours = Math.floor(abs / 60);
  const remMinutes = abs % 60;
  if (hours >= 1_000) {
    return `${sign}${formatCompactNumber(hours)}h`;
  }
  if (remMinutes === 0) return `${sign}${hours}h`;
  return `${sign}${hours}h ${remMinutes}m`;
}

export function formatPercentDelta(deltaPct: number | null): string {
  if (deltaPct === null || !Number.isFinite(deltaPct)) return "—";
  const rounded = Math.round(deltaPct * 10) / 10;
  if (rounded === 0) return "0.0%";
  if (rounded > 0) return `+${rounded.toFixed(1)}%`;
  return `${rounded.toFixed(1)}%`;
}

export function formatCtrBps(ctrBps: number): string {
  if (!Number.isFinite(ctrBps) || ctrBps <= 0) return "0.00%";
  return `${(ctrBps / 100).toFixed(2)}%`;
}

export function formatUsdCents(cents: number): string {
  if (!Number.isFinite(cents)) return "$0.00";
  const truncated = Math.trunc(cents);
  const negative = truncated < 0;
  const abs = Math.abs(truncated);
  const dollars = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, "0");
  const grouped = String(dollars).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${negative ? "-" : ""}$${grouped}.${frac}`;
}

export function formatSignedCompactNumber(value: number): string {
  if (!Number.isFinite(value)) return "0";
  const rounded = Math.round(value);
  if (rounded > 0) return `+${formatCompactNumber(rounded)}`;
  return formatCompactNumber(rounded);
}

export const KPI_META: Record<
  KpiMetricKey,
  { key: KpiMetricKey; label: string; format: (value: number) => string }
> = {
  views: {
    key: "views",
    label: "Views",
    format: formatCompactNumber,
  },
  watchTimeMinutes: {
    key: "watchTimeMinutes",
    label: "Watch time",
    format: formatWatchTime,
  },
  followersDelta: {
    key: "followersDelta",
    label: "Net audience",
    format: formatSignedCompactNumber,
  },
  engagement: {
    key: "engagement",
    label: "Engagement",
    format: formatCompactNumber,
  },
  reach: {
    key: "reach",
    label: "Reach",
    format: formatCompactNumber,
  },
  messagesReceived: {
    key: "messagesReceived",
    label: "Messages received",
    format: formatCompactNumber,
  },
  estimatedRevenueCents: {
    key: "estimatedRevenueCents",
    label: "Est. revenue",
    format: formatUsdCents,
  },
};
