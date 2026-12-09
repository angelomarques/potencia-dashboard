import { getMonthRange } from "./calendar";
import {
  isValidContentStatus,
  isValidGeneratorTool,
  isValidInsightSource,
  isValidMediaType,
  isValidReviewAuthorType,
  isValidReviewMessageKind,
  isValidSocialPlatform,
  parseTimestampSeconds,
  type CreateContentItemInput,
  type CreateInsightInput,
  type SocialPlatform,
  type UpdateContentItemInput,
} from "./types";

export const CONTENT_MEDIA_PREFIX = "potencia-dashboard/content/";
export const MAX_CONTENT_UPLOAD_BYTES = 100 * 1024 * 1024;
export const MAX_CALENDAR_RANGE_DAYS = 366;

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

const EXTENSION_MEDIA_MIME: Record<string, string> = {
  ".mp4": "video/mp4",
  ".m4v": "video/mp4",
  ".mov": "video/quicktime",
  ".webm": "video/webm",
  ".mkv": "video/x-matroska",
  ".avi": "video/x-msvideo",
  ".ogv": "video/ogg",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".avif": "image/avif",
};

export class ContentValidationError extends Error {
  readonly status: 400 | 413;

  constructor(message: string, status: 400 | 413 = 400) {
    super(message);
    this.name = "ContentValidationError";
    this.status = status;
  }
}

export async function parseJsonObject(
  request: Request,
): Promise<Record<string, unknown>> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    throw new ContentValidationError("Invalid JSON request body");
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new ContentValidationError("Request body must be a JSON object");
  }
  return raw as Record<string, unknown>;
}

export function parseRequiredString(
  val: unknown,
  fieldName: string,
  maxLength = 500,
): string {
  if (typeof val !== "string") {
    throw new ContentValidationError(`${fieldName} is required`);
  }
  const trimmed = val.trim();
  if (!trimmed) {
    throw new ContentValidationError(`${fieldName} is required`);
  }
  if (trimmed.length > maxLength) {
    throw new ContentValidationError(
      `${fieldName} must be ${maxLength} characters or fewer`,
    );
  }
  return trimmed;
}

export function parseOptionalString(
  val: unknown,
  fieldName: string,
  maxLength = 10000,
): string | null | undefined {
  if (val === undefined) return undefined;
  if (val === null) return null;
  if (typeof val !== "string") {
    throw new ContentValidationError(`${fieldName} must be a string or null`);
  }
  const trimmed = val.trim();
  if (!trimmed) return null;
  if (trimmed.length > maxLength) {
    throw new ContentValidationError(
      `${fieldName} must be ${maxLength} characters or fewer`,
    );
  }
  return trimmed;
}

export function parseTimestampMs(
  val: unknown,
  fieldName: string,
): number | null | undefined {
  if (val === undefined) return undefined;
  if (val === null) return null;
  if (typeof val === "number") {
    if (!Number.isFinite(val) || Number.isNaN(val)) {
      throw new ContentValidationError(
        `${fieldName} must be a finite epoch timestamp in ms`,
      );
    }
    return Math.trunc(val);
  }
  if (typeof val === "string") {
    const trimmed = val.trim();
    if (!trimmed) return null;
    if (/^-?\d+$/.test(trimmed)) {
      const parsed = Number(trimmed);
      if (!Number.isFinite(parsed)) {
        throw new ContentValidationError(
          `${fieldName} must be a finite epoch timestamp in ms`,
        );
      }
      return Math.trunc(parsed);
    }
    const parsedMs = Date.parse(trimmed);
    if (Number.isNaN(parsedMs)) {
      throw new ContentValidationError(
        `Invalid ISO 8601 timestamp for ${fieldName}: "${val}"`,
      );
    }
    return Math.trunc(parsedMs);
  }
  throw new ContentValidationError(
    `${fieldName} must be an epoch timestamp (ms) or ISO 8601 date string`,
  );
}

export function parseNonNegativeNumber(
  val: unknown,
  fieldName: string,
): number | null | undefined {
  if (val === undefined) return undefined;
  if (val === null) return null;
  if (typeof val !== "number" || !Number.isFinite(val) || val < 0) {
    throw new ContentValidationError(
      `${fieldName} must be a non-negative finite number`,
    );
  }
  return val;
}

export function parseFiniteInteger(
  val: unknown,
  fieldName: string,
  opts?: { nonNegative?: boolean },
): number | undefined {
  if (val === undefined) return undefined;
  if (typeof val !== "number" || !Number.isFinite(val)) {
    throw new ContentValidationError(`${fieldName} must be a finite number`);
  }
  if (opts?.nonNegative && val < 0) {
    throw new ContentValidationError(
      `${fieldName} must be a non-negative finite number`,
    );
  }
  return Math.trunc(val);
}

export function parseClipSeconds(
  val: unknown,
  fieldName: string,
): number | null | undefined {
  if (val === undefined) return undefined;
  if (val === null) return null;
  if (typeof val === "number") {
    if (!Number.isFinite(val) || val < 0) {
      throw new ContentValidationError(
        `${fieldName} must be a non-negative finite number of seconds`,
      );
    }
    return val;
  }
  if (typeof val === "string") {
    const trimmed = val.trim();
    if (!trimmed) return null;
    const parsed = parseTimestampSeconds(trimmed);
    if (parsed === null) {
      throw new ContentValidationError(
        `${fieldName} must be a non-negative number of seconds or mm:ss timestamp`,
      );
    }
    return parsed;
  }
  throw new ContentValidationError(
    `${fieldName} must be a non-negative number of seconds or timestamp string`,
  );
}

export function validateContentUrl(
  val: unknown,
  fieldName: string,
  opts: { allowRelativePath?: boolean } = {},
): string | null | undefined {
  if (val === undefined) return undefined;
  if (val === null) return null;
  if (typeof val !== "string") {
    throw new ContentValidationError(`${fieldName} must be a URL string`);
  }
  const trimmed = val.trim();
  if (!trimmed) return null;
  if (trimmed.length > 2048) {
    throw new ContentValidationError(
      `${fieldName} must be 2048 characters or fewer`,
    );
  }
  if (/[\u0000-\u001f\u007f\s]/.test(trimmed)) {
    throw new ContentValidationError(`${fieldName} contains invalid whitespace or control characters`);
  }

  if (opts.allowRelativePath && trimmed.startsWith("/")) {
    if (trimmed.startsWith("//")) {
      throw new ContentValidationError(
        `${fieldName} must not be a protocol-relative URL`,
      );
    }
    try {
      new URL(trimmed, "http://localhost");
      return trimmed;
    } catch {
      throw new ContentValidationError(`Invalid URL path for ${fieldName}`);
    }
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new ContentValidationError(`Invalid URL for ${fieldName}`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new ContentValidationError(
      `${fieldName} must use http:// or https://`,
    );
  }
  return trimmed;
}

export function validateR2KeyInput(
  val: unknown,
  fieldName = "r2Key",
): string | null | undefined {
  if (val === undefined) return undefined;
  if (val === null) return null;
  if (typeof val !== "string") {
    throw new ContentValidationError(`${fieldName} must be a string or null`);
  }
  const trimmed = val.trim();
  if (!trimmed) return null;
  if (
    trimmed.length > 512 ||
    trimmed.startsWith("/") ||
    trimmed.includes("\\") ||
    trimmed.includes("..") ||
    /[\u0000-\u001f\u007f]/.test(trimmed)
  ) {
    throw new ContentValidationError(`Invalid ${fieldName}: unsafe key path`);
  }
  return trimmed;
}

export function validateMediaR2Key(rawKey: string | null | undefined): string {
  const key = rawKey?.trim() ?? "";
  if (
    !key ||
    !key.startsWith(CONTENT_MEDIA_PREFIX) ||
    key.length <= CONTENT_MEDIA_PREFIX.length ||
    key.includes("..") ||
    key.includes("\\") ||
    /[\u0000-\u001f\u007f]/.test(key)
  ) {
    throw new ContentValidationError(
      `Invalid media key: must start with "${CONTENT_MEDIA_PREFIX}" and must not contain ".."`,
    );
  }
  return key;
}

export function sanitizeContentProjectSlug(raw: string): string {
  const safe = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "_")
    .replace(/^[_.-]+|[_.-]+$/g, "")
    .slice(0, 64);
  if (!safe || safe === "." || safe === "..") {
    throw new ContentValidationError("Invalid projectSlug");
  }
  return safe;
}

export function sanitizeContentFilename(raw: string): string {
  const base = raw.trim().split(/[/\\]/).pop() ?? "";
  const safe = base
    .replace(/[^a-zA-Z0-9._-]+/g, "_")
    .replace(/\.{2,}/g, ".")
    .replace(/^[_.-]+/, "")
    .slice(0, 120);
  return safe || "upload";
}

export function buildContentR2Key(
  projectSlug: string,
  filename: string,
): string {
  const safeProjectSlug = sanitizeContentProjectSlug(projectSlug);
  const safeFilename = sanitizeContentFilename(filename);
  return `${CONTENT_MEDIA_PREFIX}${safeProjectSlug}/${crypto.randomUUID()}_${safeFilename}`;
}

export function resolveAndValidateMediaContentType(
  rawType: string | undefined,
  filename: string,
): string {
  const normalized = (rawType ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
  if (normalized) {
    if (!normalized.startsWith("video/") && !normalized.startsWith("image/")) {
      throw new ContentValidationError(
        `Unsupported media content type "${rawType}". Only video/* and image/* are allowed`,
      );
    }
    return normalized;
  }

  const idx = filename.lastIndexOf(".");
  const ext = idx > 0 ? filename.slice(idx).toLowerCase() : "";
  const inferred = EXTENSION_MEDIA_MIME[ext];
  if (inferred) {
    return inferred;
  }
  throw new ContentValidationError(
    "Unsupported or missing media content type. Only video/* and image/* are allowed",
  );
}

function parseTargetPlatforms(val: unknown): SocialPlatform[] | undefined {
  if (val === undefined) return undefined;
  if (!Array.isArray(val)) {
    throw new ContentValidationError(
      "targetPlatforms must be an array of social platforms",
    );
  }
  const seen = new Set<SocialPlatform>();
  for (const entry of val) {
    if (!isValidSocialPlatform(entry)) {
      throw new ContentValidationError(
        `Invalid social platform '${String(entry)}' in targetPlatforms`,
      );
    }
    seen.add(entry);
  }
  return Array.from(seen);
}

function parseTags(val: unknown): string[] | undefined {
  if (val === undefined) return undefined;
  if (!Array.isArray(val)) {
    throw new ContentValidationError("tags must be an array of strings");
  }
  const seen = new Set<string>();
  for (const entry of val) {
    if (typeof entry !== "string") {
      throw new ContentValidationError("tags entries must be strings");
    }
    const trimmed = entry.trim();
    if (trimmed) seen.add(trimmed);
  }
  return Array.from(seen);
}

function parseExternalPostIds(
  val: unknown,
): Partial<Record<SocialPlatform, string>> | undefined {
  if (val === undefined) return undefined;
  if (!val || typeof val !== "object" || Array.isArray(val)) {
    throw new ContentValidationError(
      "externalPostIds must be an object keyed by social platform",
    );
  }
  const out: Partial<Record<SocialPlatform, string>> = {};
  for (const [key, rawId] of Object.entries(val)) {
    if (!isValidSocialPlatform(key)) {
      throw new ContentValidationError(
        `Invalid social platform '${key}' in externalPostIds`,
      );
    }
    if (rawId === null || rawId === undefined) continue;
    if (typeof rawId !== "string") {
      throw new ContentValidationError(
        `externalPostIds.${key} must be a string`,
      );
    }
    const trimmed = rawId.trim();
    if (trimmed) out[key] = trimmed;
  }
  return out;
}

function parseOptionalFields(
  body: Record<string, unknown>,
): UpdateContentItemInput {
  const out: UpdateContentItemInput = {};

  if (body.description !== undefined) {
    out.description = parseOptionalString(body.description, "description");
  }
  if (body.mediaType !== undefined) {
    if (!isValidMediaType(body.mediaType)) {
      throw new ContentValidationError(
        `Invalid mediaType '${String(body.mediaType)}'`,
      );
    }
    out.mediaType = body.mediaType;
  }
  if (body.status !== undefined) {
    if (!isValidContentStatus(body.status)) {
      throw new ContentValidationError(
        `Invalid status '${String(body.status)}'`,
      );
    }
    out.status = body.status;
  }
  if (body.generatorTool !== undefined) {
    if (!isValidGeneratorTool(body.generatorTool)) {
      throw new ContentValidationError(
        `Invalid generatorTool '${String(body.generatorTool)}'`,
      );
    }
    out.generatorTool = body.generatorTool;
  }
  if (body.mediaUrl !== undefined) {
    out.mediaUrl = validateContentUrl(body.mediaUrl, "mediaUrl", {
      allowRelativePath: true,
    });
  }
  if (body.r2Key !== undefined) {
    out.r2Key = validateR2KeyInput(body.r2Key, "r2Key");
  }
  if (body.thumbnailUrl !== undefined) {
    out.thumbnailUrl = validateContentUrl(body.thumbnailUrl, "thumbnailUrl", {
      allowRelativePath: true,
    });
  }
  if (body.durationSeconds !== undefined) {
    out.durationSeconds = parseNonNegativeNumber(
      body.durationSeconds,
      "durationSeconds",
    );
  }
  if (body.targetPlatforms !== undefined) {
    out.targetPlatforms = parseTargetPlatforms(body.targetPlatforms);
  }
  if (body.caption !== undefined) {
    out.caption = parseOptionalString(body.caption, "caption");
  }
  if (body.tags !== undefined) {
    out.tags = parseTags(body.tags);
  }
  if (body.scheduledFor !== undefined) {
    out.scheduledFor = parseTimestampMs(body.scheduledFor, "scheduledFor");
  }
  if (body.publishedAt !== undefined) {
    out.publishedAt = parseTimestampMs(body.publishedAt, "publishedAt");
  }
  if (body.publishedUrl !== undefined) {
    out.publishedUrl = validateContentUrl(body.publishedUrl, "publishedUrl");
  }
  if (body.externalPostIds !== undefined) {
    out.externalPostIds = parseExternalPostIds(body.externalPostIds);
  }
  if (body.sourcePrompt !== undefined) {
    out.sourcePrompt = parseOptionalString(body.sourcePrompt, "sourcePrompt");
  }

  return out;
}

export function validateCreateContentBody(
  body: Record<string, unknown>,
): CreateContentItemInput {
  const projectSlug = parseRequiredString(body.projectSlug, "projectSlug", 64);
  const title = parseRequiredString(body.title, "title", 300);
  const optional = parseOptionalFields(body);
  return {
    ...optional,
    projectSlug,
    title,
  };
}

export function validateUpdateContentBody(
  body: Record<string, unknown>,
): UpdateContentItemInput {
  const optional = parseOptionalFields(body);
  if (body.projectSlug !== undefined) {
    optional.projectSlug = parseRequiredString(
      body.projectSlug,
      "projectSlug",
      64,
    );
  }
  if (body.title !== undefined) {
    optional.title = parseRequiredString(body.title, "title", 300);
  }
  return optional;
}

export function validateCreateReviewMessageBody(
  body: Record<string, unknown>,
  fallbackAuthorName: string,
) {
  const messageBody = parseRequiredString(body.body, "body", 10000);

  let authorType: "human" | "agent" = "human";
  if (body.authorType !== undefined) {
    if (!isValidReviewAuthorType(body.authorType)) {
      throw new ContentValidationError(
        `Invalid authorType '${String(body.authorType)}'`,
      );
    }
    authorType = body.authorType;
  }

  let kind: "comment" | "change_request" | "agent_update" | "approval" =
    "comment";
  if (body.kind !== undefined) {
    if (!isValidReviewMessageKind(body.kind)) {
      throw new ContentValidationError(
        `Invalid review message kind '${String(body.kind)}'`,
      );
    }
    kind = body.kind;
  }

  let authorName = fallbackAuthorName.trim() || "User";
  if (body.authorName !== undefined) {
    if (typeof body.authorName !== "string") {
      throw new ContentValidationError("authorName must be a string");
    }
    if (body.authorName.trim()) {
      authorName = body.authorName.trim().slice(0, 120);
    }
  }

  const clipStartSec = parseClipSeconds(body.clipStartSec, "clipStartSec");
  const clipEndSec = parseClipSeconds(body.clipEndSec, "clipEndSec");
  if (
    clipStartSec != null &&
    clipEndSec != null &&
    clipEndSec < clipStartSec
  ) {
    throw new ContentValidationError(
      "clipEndSec cannot be less than clipStartSec",
    );
  }

  const clipLabel = parseOptionalString(body.clipLabel, "clipLabel", 200);

  const rawAuto =
    body.autoTransition !== undefined
      ? body.autoTransition
      : body.autoTransitionStatus;
  let autoTransitionStatus = true;
  if (rawAuto !== undefined) {
    if (typeof rawAuto !== "boolean") {
      throw new ContentValidationError("autoTransition must be a boolean");
    }
    autoTransitionStatus = rawAuto;
  }

  return {
    authorType,
    authorName,
    kind,
    body: messageBody,
    clipStartSec,
    clipEndSec,
    clipLabel,
    autoTransitionStatus,
  };
}

export function validateCreateInsightBody(
  contentItemId: string,
  body: Record<string, unknown>,
): CreateInsightInput {
  if (!isValidSocialPlatform(body.platform)) {
    throw new ContentValidationError(
      `Invalid or missing platform '${String(body.platform)}'`,
    );
  }

  let source: CreateInsightInput["source"] = "manual";
  if (body.source !== undefined) {
    if (!isValidInsightSource(body.source)) {
      throw new ContentValidationError(
        `Invalid insight source '${String(body.source)}'`,
      );
    }
    source = body.source;
  }

  const recordedAt = parseTimestampMs(body.recordedAt, "recordedAt");

  return {
    contentItemId,
    platform: body.platform,
    source,
    externalPostId: parseOptionalString(
      body.externalPostId,
      "externalPostId",
      256,
    ),
    recordedAt: recordedAt ?? undefined,
    views: parseFiniteInteger(body.views, "views", { nonNegative: true }),
    likes: parseFiniteInteger(body.likes, "likes", { nonNegative: true }),
    comments: parseFiniteInteger(body.comments, "comments", {
      nonNegative: true,
    }),
    shares: parseFiniteInteger(body.shares, "shares", { nonNegative: true }),
    saves: parseFiniteInteger(body.saves, "saves", { nonNegative: true }),
    watchTimeSeconds: parseFiniteInteger(
      body.watchTimeSeconds,
      "watchTimeSeconds",
      { nonNegative: true },
    ),
    avgViewDurationSeconds: parseNonNegativeNumber(
      body.avgViewDurationSeconds,
      "avgViewDurationSeconds",
    ),
    ctrPercent: parseNonNegativeNumber(body.ctrPercent, "ctrPercent"),
    followersGained: parseFiniteInteger(
      body.followersGained,
      "followersGained",
    ),
    notes: parseOptionalString(body.notes, "notes", 2000),
    rawPayloadJson: parseOptionalString(
      body.rawPayloadJson,
      "rawPayloadJson",
      20000,
    ),
  };
}

function parseStrictIsoDateUtcMs(dateStr: string, fieldName: string): number {
  const match = ISO_DATE_RE.exec(dateStr.trim());
  if (!match) {
    throw new ContentValidationError(
      `Invalid ${fieldName} '${dateStr}'. Expected YYYY-MM-DD`,
    );
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utcMs = Date.UTC(year, month - 1, day);
  const parsed = new Date(utcMs);
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    throw new ContentValidationError(`Invalid calendar ${fieldName} '${dateStr}'`);
  }
  return utcMs;
}

export function validateCalendarQuery(input: {
  startDate?: string | null;
  endDate?: string | null;
  dailyTarget?: string | number | null;
}): { startDate: string; endDate: string; dailyTarget: number } {
  const now = new Date();
  const defaults = getMonthRange(now.getUTCFullYear(), now.getUTCMonth() + 1);

  const startDate = input.startDate?.trim() || defaults.startDate;
  const endDate = input.endDate?.trim() || defaults.endDate;

  const startMs = parseStrictIsoDateUtcMs(startDate, "startDate");
  const endMs = parseStrictIsoDateUtcMs(endDate, "endDate");
  if (endMs < startMs) {
    throw new ContentValidationError("endDate must not be before startDate");
  }
  const dayCount = Math.floor((endMs - startMs) / (24 * 60 * 60 * 1000)) + 1;
  if (dayCount > MAX_CALENDAR_RANGE_DAYS) {
    throw new ContentValidationError(
      `Calendar range cannot exceed ${MAX_CALENDAR_RANGE_DAYS} days`,
    );
  }

  let dailyTarget = 1;
  if (input.dailyTarget !== undefined && input.dailyTarget !== null) {
    if (typeof input.dailyTarget === "string") {
      const trimmed = input.dailyTarget.trim();
      if (trimmed) {
        const parsed = Number(trimmed);
        if (!Number.isInteger(parsed) || parsed < 0) {
          throw new ContentValidationError(
            "dailyTarget must be a non-negative integer",
          );
        }
        dailyTarget = parsed;
      }
    } else if (typeof input.dailyTarget === "number") {
      if (!Number.isInteger(input.dailyTarget) || input.dailyTarget < 0) {
        throw new ContentValidationError(
          "dailyTarget must be a non-negative integer",
        );
      }
      dailyTarget = input.dailyTarget;
    } else {
      throw new ContentValidationError(
        "dailyTarget must be a non-negative integer",
      );
    }
  }

  return { startDate, endDate, dailyTarget };
}
