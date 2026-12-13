import { z } from "zod";
import { todayInSaoPaulo } from "@/lib/finance/money";
import {
  AnalyticsError,
  CONTENT_TYPES,
  DATE_RANGES,
  SOCIAL_PLATFORMS,
  type AnalyticsQuery,
  type AnalyticsRange,
  type SocialAccountDraft,
  type SocialContentItemDraft,
  type SocialDailySnapshotDraft,
  type SocialPlatform,
} from "./types";

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const PROJECT_SLUG_RE = /^[a-z0-9][a-z0-9-_]{0,63}$/;
const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f]/;
const MAX_HANDLE_LENGTH = 120;
const MAX_COUNT = 1_000_000_000_000;
const MAX_EXTRA_JSON_LENGTH = 32_768;

function zodMessage(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Invalid data";
}

function emptyToNull(value: string | null | undefined): string | null {
  if (value == null) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function parseIsoDate(value: unknown, label = "date"): string {
  if (typeof value !== "string") {
    throw new AnalyticsError(`Invalid ${label}: expected YYYY-MM-DD`, 400);
  }
  const trimmed = value.trim();
  const match = ISO_DATE_RE.exec(trimmed);
  if (!match) {
    throw new AnalyticsError(`Invalid ${label}: expected YYYY-MM-DD`, 400);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utc = new Date(Date.UTC(year, month - 1, day));
  if (
    utc.getUTCFullYear() !== year ||
    utc.getUTCMonth() !== month - 1 ||
    utc.getUTCDate() !== day
  ) {
    throw new AnalyticsError(`Invalid ${label}: calendar date does not exist`, 400);
  }
  return trimmed;
}

export function normalizeHandle(value: unknown): string {
  if (typeof value !== "string") {
    throw new AnalyticsError("Handle is required", 400);
  }
  if (CONTROL_CHARS_RE.test(value)) {
    throw new AnalyticsError("Handle contains invalid control characters", 400);
  }
  const normalized = value.trim().replace(/\s+/g, " ").toLowerCase();
  const withoutLeadingAt = normalized.replace(/^@+/, "");
  if (!withoutLeadingAt) {
    throw new AnalyticsError("Handle is required", 400);
  }
  if (normalized.length > MAX_HANDLE_LENGTH) {
    throw new AnalyticsError(
      `Handle must be ${MAX_HANDLE_LENGTH} characters or fewer`,
      400,
    );
  }
  return normalized;
}

export function parseProjectSlug(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") {
    throw new AnalyticsError("Invalid projectSlug", 400);
  }
  const normalized = value.trim().toLowerCase();
  if (!normalized) return null;
  if (!PROJECT_SLUG_RE.test(normalized)) {
    throw new AnalyticsError(
      "Invalid projectSlug: must be 1–64 lowercase letters, digits, hyphens, or underscores",
      400,
    );
  }
  return normalized;
}

function parseOptionalHttpUrl(
  value: unknown,
  label: string,
  maxLength: number,
): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") {
    throw new AnalyticsError(`Invalid ${label}`, 400);
  }
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length > maxLength) {
    throw new AnalyticsError(`${label} must be ${maxLength} characters or fewer`, 400);
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new AnalyticsError(`Invalid ${label}: must be a valid URL`, 400);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new AnalyticsError(`Invalid ${label}: must use http or https`, 400);
  }
  return parsed.toString();
}

function parseExtraMetrics(
  extraMetrics: unknown,
  extraMetricsJson: unknown,
): string | null {
  if (extraMetrics !== undefined && extraMetrics !== null) {
    if (typeof extraMetrics !== "object" || Array.isArray(extraMetrics)) {
      throw new AnalyticsError("extraMetrics must be a JSON object", 400);
    }
    const serialized = JSON.stringify(extraMetrics);
    if (serialized.length > MAX_EXTRA_JSON_LENGTH) {
      throw new AnalyticsError("extraMetrics exceeds maximum size", 400);
    }
    return serialized;
  }
  if (extraMetricsJson === undefined || extraMetricsJson === null) return null;
  if (typeof extraMetricsJson !== "string") {
    throw new AnalyticsError("extraMetricsJson must be a string", 400);
  }
  const trimmed = extraMetricsJson.trim();
  if (!trimmed) return null;
  if (trimmed.length > MAX_EXTRA_JSON_LENGTH) {
    throw new AnalyticsError("extraMetricsJson exceeds maximum size", 400);
  }
  try {
    JSON.parse(trimmed);
  } catch {
    throw new AnalyticsError("Invalid extraMetricsJson: must be valid JSON", 400);
  }
  return trimmed;
}

const nonNegInt = (label: string) =>
  z
    .number({ error: `${label} must be a number` })
    .int(`${label} must be an integer`)
    .min(0, `${label} cannot be negative`)
    .max(MAX_COUNT, `${label} exceeds maximum`);

const signedInt = (label: string) =>
  z
    .number({ error: `${label} must be a number` })
    .int(`${label} must be an integer`)
    .min(-MAX_COUNT, `${label} is below minimum`)
    .max(MAX_COUNT, `${label} exceeds maximum`);

const accountDraftSchema = z.object({
  platform: z.enum(SOCIAL_PLATFORMS, { error: "Invalid platform" }),
  handle: z.unknown(),
  displayName: z
    .string({ error: "Display name is required" })
    .trim()
    .min(1, "Display name is required")
    .max(120, "Display name must be 120 characters or fewer"),
  projectSlug: z.unknown().optional(),
  profileUrl: z.unknown().optional(),
  avatarUrl: z.unknown().optional(),
  notes: z.string().trim().max(2000, "Notes must be 2000 characters or fewer").nullable().optional(),
  isActive: z.boolean().optional(),
});

const snapshotDraftSchema = z.object({
  accountId: z
    .string({ error: "accountId is required" })
    .trim()
    .min(1, "accountId is required")
    .max(120, "accountId is too long"),
  snapshotDate: z.unknown(),
  views: nonNegInt("views").optional(),
  reach: nonNegInt("reach").optional(),
  impressions: nonNegInt("impressions").optional(),
  followersTotal: nonNegInt("followersTotal").optional(),
  followersDelta: signedInt("followersDelta").optional(),
  likes: nonNegInt("likes").optional(),
  comments: nonNegInt("comments").optional(),
  shares: nonNegInt("shares").optional(),
  saves: nonNegInt("saves").optional(),
  clicks: nonNegInt("clicks").optional(),
  watchTimeMinutes: nonNegInt("watchTimeMinutes").optional(),
  messagesReceived: nonNegInt("messagesReceived").optional(),
  messagesSent: nonNegInt("messagesSent").optional(),
  estimatedRevenueCents: nonNegInt("estimatedRevenueCents").optional(),
  extraMetrics: z.unknown().optional(),
  extraMetricsJson: z.unknown().optional(),
  sourceAgent: z
    .string()
    .trim()
    .max(120, "sourceAgent must be 120 characters or fewer")
    .nullable()
    .optional(),
  notes: z
    .string()
    .trim()
    .max(2000, "Notes must be 2000 characters or fewer")
    .nullable()
    .optional(),
  recordedAt: z.number().int().positive("recordedAt must be a positive timestamp").optional(),
});

const contentItemDraftSchema = z.object({
  accountId: z
    .string({ error: "accountId is required" })
    .trim()
    .min(1, "accountId is required")
    .max(120, "accountId is too long"),
  externalId: z
    .string({ error: "externalId is required" })
    .trim()
    .min(1, "externalId is required")
    .max(200, "externalId must be 200 characters or fewer"),
  title: z
    .string({ error: "title is required" })
    .trim()
    .min(1, "title is required")
    .max(300, "title must be 300 characters or fewer"),
  contentType: z.enum(CONTENT_TYPES, { error: "Invalid contentType" }).optional(),
  publishedOn: z.unknown(),
  url: z.unknown().optional(),
  thumbnailUrl: z.unknown().optional(),
  views: nonNegInt("views").optional(),
  likes: nonNegInt("likes").optional(),
  comments: nonNegInt("comments").optional(),
  shares: nonNegInt("shares").optional(),
  saves: nonNegInt("saves").optional(),
  watchTimeMinutes: nonNegInt("watchTimeMinutes").optional(),
  avgViewDurationSec: nonNegInt("avgViewDurationSec").optional(),
  impressions: nonNegInt("impressions").optional(),
  ctrBps: nonNegInt("ctrBps").optional(),
  reach: nonNegInt("reach").optional(),
  clicks: nonNegInt("clicks").optional(),
  followersGained: signedInt("followersGained").optional(),
  extraMetrics: z.unknown().optional(),
  extraMetricsJson: z.unknown().optional(),
  lastSyncedAt: z
    .number()
    .int()
    .positive("lastSyncedAt must be a positive timestamp")
    .optional(),
});

export function parseAnalyticsQuery(
  input: {
    platform?: string | null;
    accountId?: string | null;
    projectSlug?: string | null;
    range?: string | null;
    asOf?: string | null;
  } = {},
): AnalyticsQuery {
  const rawPlatform = input.platform?.trim().toLowerCase() ?? "";
  let platform: SocialPlatform | "all" = "all";
  if (rawPlatform && rawPlatform !== "all") {
    if (!(SOCIAL_PLATFORMS as readonly string[]).includes(rawPlatform)) {
      throw new AnalyticsError(`Invalid platform: ${rawPlatform}`, 400);
    }
    platform = rawPlatform as SocialPlatform;
  }

  const rawRange = input.range?.trim().toLowerCase() ?? "";
  let range: AnalyticsRange = "28d";
  if (rawRange) {
    if (!(DATE_RANGES as readonly string[]).includes(rawRange)) {
      throw new AnalyticsError(`Invalid range: ${rawRange}`, 400);
    }
    range = rawRange as AnalyticsRange;
  }

  const rawAsOf = input.asOf?.trim() ?? "";
  const asOf = rawAsOf ? parseIsoDate(rawAsOf, "asOf date") : todayInSaoPaulo();

  const accountId = emptyToNull(input.accountId);
  const projectSlug = parseProjectSlug(input.projectSlug);

  return {
    platform,
    accountId,
    projectSlug,
    range,
    asOf,
  };
}

export function parseAccountDraft(input: unknown): SocialAccountDraft {
  const parsed = accountDraftSchema.safeParse(input);
  if (!parsed.success) {
    throw new AnalyticsError(zodMessage(parsed.error), 400);
  }
  const data = parsed.data;
  return {
    platform: data.platform,
    handle: normalizeHandle(data.handle),
    displayName: data.displayName,
    projectSlug: parseProjectSlug(data.projectSlug),
    profileUrl: parseOptionalHttpUrl(data.profileUrl, "profileUrl", 500),
    avatarUrl: parseOptionalHttpUrl(data.avatarUrl, "avatarUrl", 500),
    notes: emptyToNull(data.notes),
    isActive: data.isActive ?? true,
  };
}

export function parseSnapshotDraft(input: unknown): SocialDailySnapshotDraft {
  const parsed = snapshotDraftSchema.safeParse(input);
  if (!parsed.success) {
    throw new AnalyticsError(zodMessage(parsed.error), 400);
  }
  const data = parsed.data;
  return {
    accountId: data.accountId,
    snapshotDate: parseIsoDate(data.snapshotDate, "snapshotDate"),
    views: data.views ?? 0,
    reach: data.reach ?? 0,
    impressions: data.impressions ?? 0,
    followersTotal: data.followersTotal ?? 0,
    followersDelta: data.followersDelta ?? 0,
    likes: data.likes ?? 0,
    comments: data.comments ?? 0,
    shares: data.shares ?? 0,
    saves: data.saves ?? 0,
    clicks: data.clicks ?? 0,
    watchTimeMinutes: data.watchTimeMinutes ?? 0,
    messagesReceived: data.messagesReceived ?? 0,
    messagesSent: data.messagesSent ?? 0,
    estimatedRevenueCents: data.estimatedRevenueCents ?? 0,
    extraMetricsJson: parseExtraMetrics(data.extraMetrics, data.extraMetricsJson),
    sourceAgent: emptyToNull(data.sourceAgent),
    notes: emptyToNull(data.notes),
    recordedAt: data.recordedAt,
  };
}

export function parseContentItemDraft(input: unknown): SocialContentItemDraft {
  const parsed = contentItemDraftSchema.safeParse(input);
  if (!parsed.success) {
    throw new AnalyticsError(zodMessage(parsed.error), 400);
  }
  const data = parsed.data;
  return {
    accountId: data.accountId,
    externalId: data.externalId,
    title: data.title,
    contentType: data.contentType ?? "post",
    publishedOn: parseIsoDate(data.publishedOn, "publishedOn"),
    url: parseOptionalHttpUrl(data.url, "url", 1000),
    thumbnailUrl: parseOptionalHttpUrl(data.thumbnailUrl, "thumbnailUrl", 1000),
    views: data.views ?? 0,
    likes: data.likes ?? 0,
    comments: data.comments ?? 0,
    shares: data.shares ?? 0,
    saves: data.saves ?? 0,
    watchTimeMinutes: data.watchTimeMinutes ?? 0,
    avgViewDurationSec: data.avgViewDurationSec ?? 0,
    impressions: data.impressions ?? 0,
    ctrBps: data.ctrBps ?? 0,
    reach: data.reach ?? 0,
    clicks: data.clicks ?? 0,
    followersGained: data.followersGained ?? 0,
    extraMetricsJson: parseExtraMetrics(data.extraMetrics, data.extraMetricsJson),
    lastSyncedAt: data.lastSyncedAt,
  };
}
