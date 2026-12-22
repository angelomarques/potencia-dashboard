export const CONTENT_STATUSES = [
  "idea",
  "generating",
  "in_review",
  "changes_requested",
  "ready",
  "scheduled",
  "scheduled_native",
  "posted",
  "archived",
] as const;

export type ContentStatus = (typeof CONTENT_STATUSES)[number];

export function isScheduledStatus(status: ContentStatus): boolean {
  return status === "scheduled" || status === "scheduled_native";
}

export const CONTENT_BOARD_COLUMNS = [
  "idea",
  "generating",
  "in_review",
  "changes_requested",
  "ready",
  "scheduled",
  "scheduled_native",
  "posted",
] as const satisfies readonly ContentStatus[];

export type ContentBoardColumn = (typeof CONTENT_BOARD_COLUMNS)[number];

export type ContentBadgeTone =
  | "neutral"
  | "info"
  | "warning"
  | "danger"
  | "success"
  | "accent"
  | "muted";

export const CONTENT_STATUS_META: Record<
  ContentStatus,
  {
    label: string;
    description: string;
    columnOrder: number;
    badgeTone: ContentBadgeTone;
    badgeClass: string;
    dotColor: string;
  }
> = {
  idea: {
    label: "Idea",
    description: "Concept or prompt queued for production",
    columnOrder: 0,
    badgeTone: "neutral",
    badgeClass:
      "border-slate-500/30 bg-slate-500/10 text-slate-700 dark:text-slate-300",
    dotColor: "#94a3b8",
  },
  generating: {
    label: "Generating",
    description: "AI render or 3D scene pass in progress",
    columnOrder: 1,
    badgeTone: "info",
    badgeClass:
      "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300",
    dotColor: "#0ea5e9",
  },
  in_review: {
    label: "In Review",
    description: "Awaiting human review and timestamped clip feedback",
    columnOrder: 2,
    badgeTone: "warning",
    badgeClass:
      "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
    dotColor: "#f59e0b",
  },
  changes_requested: {
    label: "Changes Requested",
    description: "Open clip fix requests assigned back to production",
    columnOrder: 3,
    badgeTone: "danger",
    badgeClass:
      "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300",
    dotColor: "#f43f5e",
  },
  ready: {
    label: "Ready",
    description: "Approved asset ready to schedule or publish",
    columnOrder: 4,
    badgeTone: "success",
    badgeClass:
      "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
    dotColor: "#10b981",
  },
  scheduled: {
    label: "Scheduled (Dashboard)",
    description: "Scheduled in Potência Dashboard for automated publishing",
    columnOrder: 5,
    badgeTone: "accent",
    badgeClass:
      "border-violet-500/30 bg-violet-500/10 text-violet-700 dark:text-violet-300",
    dotColor: "#8b5cf6",
  },
  scheduled_native: {
    label: "Scheduled (Native)",
    description:
      "Scheduled directly on the social platform (R2 media deleted)",
    columnOrder: 6,
    badgeTone: "info",
    badgeClass:
      "border-cyan-500/30 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300",
    dotColor: "#06b6d4",
  },
  posted: {
    label: "Posted",
    description: "Published live and tracking social insights",
    columnOrder: 7,
    badgeTone: "success",
    badgeClass:
      "border-teal-500/30 bg-teal-500/10 text-teal-700 dark:text-teal-300",
    dotColor: "#14b8a6",
  },
  archived: {
    label: "Archived",
    description: "Retired or superseded asset kept for reference",
    columnOrder: 8,
    badgeTone: "muted",
    badgeClass:
      "border-zinc-500/30 bg-zinc-500/10 text-zinc-700 dark:text-zinc-300",
    dotColor: "#71717a",
  },
};

export const MEDIA_TYPES = ["video", "image", "carousel"] as const;
export type MediaType = (typeof MEDIA_TYPES)[number];

export const MEDIA_TYPE_META: Record<MediaType, { label: string }> = {
  video: { label: "Video" },
  image: { label: "Image" },
  carousel: { label: "Carousel" },
};

export const GENERATOR_TOOLS = [
  "blender",
  "threejs",
  "veo",
  "runway",
  "sora",
  "midjourney",
  "hyperframes",
  "other",
] as const;

export type GeneratorTool = (typeof GENERATOR_TOOLS)[number];

export const GENERATOR_TOOL_META: Record<GeneratorTool, { label: string }> = {
  blender: { label: "Blender" },
  threejs: { label: "Three.js" },
  veo: { label: "Veo" },
  runway: { label: "Runway" },
  sora: { label: "Sora" },
  midjourney: { label: "Midjourney" },
  hyperframes: { label: "HyperFrames" },
  other: { label: "Other" },
};

export const SOCIAL_PLATFORMS = [
  "youtube",
  "instagram",
  "tiktok",
  "facebook",
  "x",
  "linkedin",
] as const;

export type SocialPlatform = (typeof SOCIAL_PLATFORMS)[number];

export const SOCIAL_PLATFORM_META: Record<
  SocialPlatform,
  { label: string; badgeClass: string }
> = {
  youtube: {
    label: "YouTube",
    badgeClass:
      "border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300",
  },
  instagram: {
    label: "Instagram",
    badgeClass:
      "border-pink-500/30 bg-pink-500/10 text-pink-700 dark:text-pink-300",
  },
  tiktok: {
    label: "TikTok",
    badgeClass:
      "border-cyan-500/30 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300",
  },
  facebook: {
    label: "Facebook",
    badgeClass:
      "border-blue-500/30 bg-blue-500/10 text-blue-700 dark:text-blue-300",
  },
  x: {
    label: "X",
    badgeClass:
      "border-zinc-500/30 bg-zinc-500/10 text-zinc-700 dark:text-zinc-300",
  },
  linkedin: {
    label: "LinkedIn",
    badgeClass:
      "border-indigo-500/30 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300",
  },
};

export const INSIGHT_SOURCES = [
  "manual",
  "youtube_api",
  "instagram_api",
  "tiktok_api",
  "facebook_api",
  "x_api",
  "linkedin_api",
] as const;

export type InsightSource = (typeof INSIGHT_SOURCES)[number];

export const REVIEW_AUTHOR_TYPES = ["human", "agent"] as const;
export type ReviewAuthorType = (typeof REVIEW_AUTHOR_TYPES)[number];

export const REVIEW_MESSAGE_KINDS = [
  "comment",
  "change_request",
  "agent_update",
  "approval",
] as const;

export type ReviewMessageKind = (typeof REVIEW_MESSAGE_KINDS)[number];

export const REVIEW_MESSAGE_KIND_META: Record<
  ReviewMessageKind,
  { label: string; badgeClass: string }
> = {
  comment: {
    label: "Comment",
    badgeClass:
      "border-slate-500/30 bg-slate-500/10 text-slate-700 dark:text-slate-300",
  },
  change_request: {
    label: "Change Request",
    badgeClass:
      "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300",
  },
  agent_update: {
    label: "Agent Update",
    badgeClass:
      "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300",
  },
  approval: {
    label: "Approval",
    badgeClass:
      "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  },
};

export const REVIEW_MESSAGE_STATUSES = ["open", "resolved"] as const;
export type ReviewMessageStatus = (typeof REVIEW_MESSAGE_STATUSES)[number];

export const ATTACHMENT_KINDS = ["file", "text"] as const;
export type AttachmentKind = (typeof ATTACHMENT_KINDS)[number];

export const ATTACHMENT_ROLES = [
  "reference",
  "prompt",
  "script",
  "audio",
  "model_3d",
  "image",
  "video",
  "other",
] as const;
export type AttachmentRole = (typeof ATTACHMENT_ROLES)[number];

export const FORMAT_ORIENTATIONS = ["16:9", "9:16", "1:1"] as const;
export type FormatOrientation = (typeof FORMAT_ORIENTATIONS)[number];

export const FORMAT_OUTPUT_CATEGORIES = [
  "shorts",
  "series",
  "docs",
  "brand",
] as const;
export type FormatOutputCategory = (typeof FORMAT_OUTPUT_CATEGORIES)[number];

export const FORMAT_SCENE_ARCHITECTURES = [
  "modular_chapters",
  "single_hyperframes",
  "ffmpeg_batch",
  "unknown",
] as const;
export type FormatSceneArchitecture =
  (typeof FORMAT_SCENE_ARCHITECTURES)[number];

export const SKILL_SCOPES = ["local", "global"] as const;
export type SkillScope = (typeof SKILL_SCOPES)[number];

export const ATTACHMENT_ROLE_META: Record<
  AttachmentRole,
  { label: string; badgeClass: string }
> = {
  reference: {
    label: "Reference",
    badgeClass:
      "border-slate-500/30 bg-slate-500/10 text-slate-700 dark:text-slate-300",
  },
  prompt: {
    label: "Prompt",
    badgeClass:
      "border-violet-500/30 bg-violet-500/10 text-violet-700 dark:text-violet-300",
  },
  script: {
    label: "Script",
    badgeClass:
      "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  },
  audio: {
    label: "Audio",
    badgeClass:
      "border-cyan-500/30 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300",
  },
  model_3d: {
    label: "3D Model",
    badgeClass:
      "border-indigo-500/30 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300",
  },
  image: {
    label: "Image",
    badgeClass:
      "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  },
  video: {
    label: "Video",
    badgeClass:
      "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300",
  },
  other: {
    label: "Other",
    badgeClass:
      "border-zinc-500/30 bg-zinc-500/10 text-zinc-700 dark:text-zinc-300",
  },
};

function isOneOf<const T extends readonly string[]>(
  allowed: T,
  val: unknown,
): val is T[number] {
  return typeof val === "string" && allowed.includes(val);
}

export function isValidContentStatus(val: unknown): val is ContentStatus {
  return isOneOf(CONTENT_STATUSES, val);
}

export function isValidMediaType(val: unknown): val is MediaType {
  return isOneOf(MEDIA_TYPES, val);
}

export function isValidGeneratorTool(val: unknown): val is GeneratorTool {
  return isOneOf(GENERATOR_TOOLS, val);
}

export function isValidSocialPlatform(val: unknown): val is SocialPlatform {
  return isOneOf(SOCIAL_PLATFORMS, val);
}

export function isValidReviewAuthorType(val: unknown): val is ReviewAuthorType {
  return isOneOf(REVIEW_AUTHOR_TYPES, val);
}

export function isValidReviewMessageKind(
  val: unknown,
): val is ReviewMessageKind {
  return isOneOf(REVIEW_MESSAGE_KINDS, val);
}

export function isValidReviewMessageStatus(
  val: unknown,
): val is ReviewMessageStatus {
  return isOneOf(REVIEW_MESSAGE_STATUSES, val);
}

export function isValidInsightSource(val: unknown): val is InsightSource {
  return isOneOf(INSIGHT_SOURCES, val);
}

export function isValidAttachmentKind(val: unknown): val is AttachmentKind {
  return isOneOf(ATTACHMENT_KINDS, val);
}

export function isValidAttachmentRole(val: unknown): val is AttachmentRole {
  return isOneOf(ATTACHMENT_ROLES, val);
}

export function isValidFormatOrientation(
  val: unknown,
): val is FormatOrientation {
  return isOneOf(FORMAT_ORIENTATIONS, val);
}

export function isValidFormatOutputCategory(
  val: unknown,
): val is FormatOutputCategory {
  return isOneOf(FORMAT_OUTPUT_CATEGORIES, val);
}

export function isValidFormatSceneArchitecture(
  val: unknown,
): val is FormatSceneArchitecture {
  return isOneOf(FORMAT_SCENE_ARCHITECTURES, val);
}

export function isValidSkillScope(val: unknown): val is SkillScope {
  return isOneOf(SKILL_SCOPES, val);
}

function normalizeValidSeconds(val: number | null | undefined): number | null {
  if (typeof val !== "number" || !Number.isFinite(val) || val < 0) {
    return null;
  }
  return val;
}

export function formatSecondsClock(seconds: number): string {
  const rounded = Math.round(seconds * 100) / 100;
  const whole = Math.floor(rounded);
  const centis = Math.round((rounded - whole) * 100);
  const hours = Math.floor(whole / 3600);
  const mins = Math.floor((whole % 3600) / 60);
  const secs = whole % 60;

  const fracSuffix =
    centis > 0 ? `.${String(centis).padStart(2, "0").replace(/0+$/, "")}` : "";
  const secStr = `${String(secs).padStart(2, "0")}${fracSuffix}`;

  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, "0")}:${secStr}`;
  }
  return `${mins}:${secStr}`;
}

export function formatClipRange(
  startSec: number | null | undefined,
  endSec: number | null | undefined,
): string | null {
  const start = normalizeValidSeconds(startSec);
  const end = normalizeValidSeconds(endSec);

  if (start == null && end == null) return null;
  if (start == null && end != null) return formatSecondsClock(end);
  if (start != null && (end == null || end <= start)) {
    return formatSecondsClock(start);
  }
  return `${formatSecondsClock(start!)} - ${formatSecondsClock(end!)}`;
}

export function parseTimestampSeconds(
  input: string | number | null | undefined,
): number | null {
  if (typeof input === "number") {
    return Number.isFinite(input) && input >= 0 ? input : null;
  }
  if (typeof input !== "string") return null;

  const trimmed = input.trim();
  if (!trimmed) return null;

  if (/^\d+(?:\.\d+)?s?$/i.test(trimmed)) {
    const parsed = Number(trimmed.replace(/s$/i, ""));
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
  }

  const parts = trimmed.split(":");
  if (parts.length !== 2 && parts.length !== 3) return null;

  if (parts.length === 2) {
    const [mRaw, sRaw] = parts;
    if (!/^\d+$/.test(mRaw) || !/^\d+(?:\.\d+)?$/.test(sRaw)) return null;
    const mins = Number(mRaw);
    const secs = Number(sRaw);
    if (!Number.isFinite(mins) || !Number.isFinite(secs) || secs >= 60) {
      return null;
    }
    return mins * 60 + secs;
  }

  const [hRaw, mRaw, sRaw] = parts;
  if (
    !/^\d+$/.test(hRaw) ||
    !/^\d+$/.test(mRaw) ||
    !/^\d+(?:\.\d+)?$/.test(sRaw)
  ) {
    return null;
  }
  const hours = Number(hRaw);
  const mins = Number(mRaw);
  const secs = Number(sRaw);
  if (
    !Number.isFinite(hours) ||
    !Number.isFinite(mins) ||
    !Number.isFinite(secs) ||
    mins >= 60 ||
    secs >= 60
  ) {
    return null;
  }
  return hours * 3600 + mins * 60 + secs;
}

export interface ContentItem {
  id: string;
  projectSlug: string;
  title: string;
  description: string | null;
  mediaType: MediaType;
  status: ContentStatus;
  generatorTool: GeneratorTool;
  mediaUrl: string | null;
  r2Key: string | null;
  thumbnailUrl: string | null;
  durationSeconds: number | null;
  targetPlatforms: SocialPlatform[];
  caption: string | null;
  tags: string[];
  scheduledFor: number | null;
  publishedAt: number | null;
  publishedUrl: string | null;
  externalPostIds: Partial<Record<SocialPlatform, string>>;
  sourcePrompt: string | null;
  formatSlug: string | null;
  createdBy: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface ContentItemWithStats extends ContentItem {
  openFixCount: number;
  messageCount: number;
  attachmentCount: number;
  latestViews: number;
  latestLikes: number;
  latestEngagementRate: number;
}

export interface ContentReviewMessage {
  id: string;
  contentItemId: string;
  authorType: ReviewAuthorType;
  authorName: string;
  kind: ReviewMessageKind;
  body: string;
  clipStartSec: number | null;
  clipEndSec: number | null;
  clipLabel: string | null;
  status: ReviewMessageStatus;
  resolvedAt: number | null;
  resolvedBy: string | null;
  createdBy: string | null;
  createdAt: number;
}

export interface ContentInsight {
  id: string;
  contentItemId: string;
  platform: SocialPlatform;
  source: InsightSource;
  externalPostId: string | null;
  recordedAt: number;
  views: number;
  likes: number;
  comments: number;
  shares: number;
  saves: number;
  watchTimeSeconds: number;
  avgViewDurationSeconds: number | null;
  ctrPercent: number | null;
  followersGained: number;
  notes: string | null;
  rawPayloadJson: string | null;
  createdBy: string | null;
  createdAt: number;
}

export interface PendingFixItem extends ContentReviewMessage {
  itemTitle: string;
  projectSlug: string;
  mediaUrl: string | null;
  generatorTool: GeneratorTool;
  itemStatus: ContentStatus;
}

export interface CreateContentItemInput {
  projectSlug: string;
  title: string;
  description?: string | null;
  mediaType?: MediaType;
  status?: ContentStatus;
  generatorTool?: GeneratorTool;
  mediaUrl?: string | null;
  r2Key?: string | null;
  thumbnailUrl?: string | null;
  durationSeconds?: number | null;
  targetPlatforms?: SocialPlatform[];
  caption?: string | null;
  tags?: string[];
  scheduledFor?: number | null;
  publishedAt?: number | null;
  publishedUrl?: string | null;
  externalPostIds?: Partial<Record<SocialPlatform, string>>;
  sourcePrompt?: string | null;
  formatSlug?: string | null;
}

export interface UpdateContentItemInput {
  projectSlug?: string;
  title?: string;
  description?: string | null;
  mediaType?: MediaType;
  status?: ContentStatus;
  generatorTool?: GeneratorTool;
  mediaUrl?: string | null;
  r2Key?: string | null;
  thumbnailUrl?: string | null;
  durationSeconds?: number | null;
  targetPlatforms?: SocialPlatform[];
  caption?: string | null;
  tags?: string[];
  scheduledFor?: number | null;
  publishedAt?: number | null;
  publishedUrl?: string | null;
  externalPostIds?: Partial<Record<SocialPlatform, string>>;
  sourcePrompt?: string | null;
  formatSlug?: string | null;
}

export interface CreateReviewMessageInput {
  contentItemId: string;
  authorType?: ReviewAuthorType;
  authorName: string;
  kind?: ReviewMessageKind;
  body: string;
  clipStartSec?: number | null;
  clipEndSec?: number | null;
  clipLabel?: string | null;
  autoTransitionStatus?: boolean;
}

export interface ContentAttachment {
  id: string;
  contentItemId: string;
  kind: AttachmentKind;
  role: AttachmentRole;
  title: string;
  notes: string | null;
  textContent: string | null;
  fileUrl: string | null;
  r2Key: string | null;
  fileName: string | null;
  contentType: string | null;
  sizeBytes: number | null;
  createdBy: string | null;
  createdAt: number;
}

export interface CreateContentAttachmentInput {
  contentItemId: string;
  kind: AttachmentKind;
  role?: AttachmentRole;
  title: string;
  notes?: string | null;
  textContent?: string | null;
  fileUrl?: string | null;
  r2Key?: string | null;
  fileName?: string | null;
  contentType?: string | null;
  sizeBytes?: number | null;
}

export interface CreateInsightInput {
  contentItemId: string;
  platform: SocialPlatform;
  source?: InsightSource;
  externalPostId?: string | null;
  recordedAt?: number;
  views?: number;
  likes?: number;
  comments?: number;
  shares?: number;
  saves?: number;
  watchTimeSeconds?: number;
  avgViewDurationSeconds?: number | null;
  ctrPercent?: number | null;
  followersGained?: number;
  notes?: string | null;
  rawPayloadJson?: string | null;
}

export interface ContentFormat {
  id: string;
  slug: string;
  name: string;
  orientations: FormatOrientation[];
  defaultOrientation: FormatOrientation;
  lengthRange: string;
  engine: string;
  skills: string[];
  outputCategory: FormatOutputCategory;
  supportedNiches: string[];
  sceneArchitecture: FormatSceneArchitecture;
  pacingMinSec: number;
  pacingMaxSec: number;
  animationNotes: string;
  scriptTemplate: string;
  isActive: boolean;
  createdBy: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface ContentSkill {
  id: string;
  slug: string;
  name: string;
  description: string;
  scope: SkillScope;
  sourcePath: string | null;
  instructionsMarkdown: string;
  tags: string[];
  isActive: boolean;
  createdBy: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface ContentEntityLookup {
  id?: string;
  slug?: string;
}

export interface UpsertContentFormatInput {
  id?: string;
  slug: string;
  name: string;
  orientations?: FormatOrientation[];
  defaultOrientation?: FormatOrientation;
  lengthRange?: string;
  engine: string;
  skills?: string[];
  outputCategory?: FormatOutputCategory;
  supportedNiches?: string[];
  sceneArchitecture?: FormatSceneArchitecture;
  pacingMinSec?: number;
  pacingMaxSec?: number;
  animationNotes?: string;
  scriptTemplate?: string;
  isActive?: boolean;
}

export interface UpdateContentFormatInput {
  slug?: string;
  name?: string;
  orientations?: FormatOrientation[];
  defaultOrientation?: FormatOrientation;
  lengthRange?: string;
  engine?: string;
  skills?: string[];
  outputCategory?: FormatOutputCategory;
  supportedNiches?: string[];
  sceneArchitecture?: FormatSceneArchitecture;
  pacingMinSec?: number;
  pacingMaxSec?: number;
  animationNotes?: string;
  scriptTemplate?: string;
  isActive?: boolean;
}

export interface ListContentFormatsFilters {
  outputCategory?: FormatOutputCategory;
  orientation?: FormatOrientation;
  niche?: string;
  includeInactive?: boolean;
  search?: string;
}

export interface UpsertContentSkillInput {
  id?: string;
  slug: string;
  name: string;
  description?: string;
  scope?: SkillScope;
  sourcePath?: string | null;
  instructionsMarkdown?: string;
  tags?: string[];
  isActive?: boolean;
}

export interface UpdateContentSkillInput {
  slug?: string;
  name?: string;
  description?: string;
  scope?: SkillScope;
  sourcePath?: string | null;
  instructionsMarkdown?: string;
  tags?: string[];
  isActive?: boolean;
}

export interface ListContentSkillsFilters {
  scope?: SkillScope;
  includeInactive?: boolean;
  includeInstructions?: boolean;
  search?: string;
}
