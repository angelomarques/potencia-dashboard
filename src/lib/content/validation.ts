import { z } from "zod";
import { getMonthRange, type PostingFrequencyPeriod } from "./calendar";
import {
  FORMAT_ORIENTATIONS,
  FORMAT_OUTPUT_CATEGORIES,
  FORMAT_SCENE_ARCHITECTURES,
  SKILL_SCOPES,
  isValidAttachmentKind,
  isValidAttachmentRole,
  isValidContentStatus,
  isValidGeneratorTool,
  isValidInsightSource,
  isValidMediaType,
  isValidReviewAuthorType,
  isValidReviewMessageKind,
  isValidSocialPlatform,
  parseTimestampSeconds,
  type AttachmentRole,
  type ContentEntityLookup,
  type CreateContentAttachmentInput,
  type CreateContentItemInput,
  type CreateInsightInput,
  type SocialPlatform,
  type UpdateContentFormatInput,
  type UpdateContentItemInput,
  type UpdateContentSkillInput,
  type UpsertContentFormatInput,
  type UpsertContentSkillInput,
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

const EXTENSION_ATTACHMENT_MIME: Record<string, string> = {
  ...EXTENSION_MEDIA_MIME,
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".oga": "audio/ogg",
  ".m4a": "audio/mp4",
  ".aac": "audio/aac",
  ".flac": "audio/flac",
  ".opus": "audio/opus",
  ".txt": "text/plain",
  ".md": "text/markdown",
  ".markdown": "text/markdown",
  ".csv": "text/csv",
  ".tsv": "text/tab-separated-values",
  ".vtt": "text/vtt",
  ".srt": "text/plain",
  ".yaml": "text/yaml",
  ".yml": "text/yaml",
  ".py": "text/x-python",
  ".json": "application/json",
  ".pdf": "application/pdf",
  ".zip": "application/zip",
  ".glb": "model/gltf-binary",
  ".gltf": "model/gltf+json",
  ".obj": "model/obj",
  ".fbx": "application/octet-stream",
  ".blend": "application/octet-stream",
  ".usdz": "model/vnd.usdz+zip",
  ".stl": "model/stl",
};

const ATTACHMENT_ALLOWED_PREFIXES = [
  "video/",
  "image/",
  "audio/",
  "text/",
  "model/",
] as const;

const ATTACHMENT_ALLOWED_EXACT_TYPES = new Set([
  "application/json",
  "application/pdf",
  "application/zip",
  "application/octet-stream",
]);

export type ContentUploadPurpose = "media" | "attachment";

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

export function parseUploadPurpose(
  raw: FormDataEntryValue | string | null | undefined,
): ContentUploadPurpose {
  if (raw == null) return "media";
  if (typeof raw !== "string") {
    throw new ContentValidationError("purpose must be 'media' or 'attachment'");
  }
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed || trimmed === "media") return "media";
  if (trimmed === "attachment") return "attachment";
  throw new ContentValidationError(
    `Invalid upload purpose '${raw}'. Expected 'media' or 'attachment'`,
  );
}

export function buildContentR2Key(
  projectSlug: string,
  filename: string,
  opts?: { purpose?: ContentUploadPurpose },
): string {
  const safeProjectSlug = sanitizeContentProjectSlug(projectSlug);
  const safeFilename = sanitizeContentFilename(filename);
  const folder =
    opts?.purpose === "attachment"
      ? `${safeProjectSlug}/attachments`
      : safeProjectSlug;
  return `${CONTENT_MEDIA_PREFIX}${folder}/${crypto.randomUUID()}_${safeFilename}`;
}

function getLowercaseExtension(filename: string): string {
  const idx = filename.lastIndexOf(".");
  return idx > 0 ? filename.slice(idx).toLowerCase() : "";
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

  const inferred = EXTENSION_MEDIA_MIME[getLowercaseExtension(filename)];
  if (inferred) {
    return inferred;
  }
  throw new ContentValidationError(
    "Unsupported or missing media content type. Only video/* and image/* are allowed",
  );
}

export function resolveAndValidateAttachmentContentType(
  rawType: string | undefined,
  filename: string,
): string {
  const normalized = (rawType ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
  const inferred = EXTENSION_ATTACHMENT_MIME[getLowercaseExtension(filename)];

  if (!normalized || normalized === "application/octet-stream") {
    if (inferred) {
      return inferred;
    }
    if (normalized === "application/octet-stream") {
      return normalized;
    }
    throw new ContentValidationError(
      "Unsupported or missing attachment content type",
    );
  }

  const allowed =
    ATTACHMENT_ALLOWED_PREFIXES.some((prefix) =>
      normalized.startsWith(prefix),
    ) || ATTACHMENT_ALLOWED_EXACT_TYPES.has(normalized);
  if (!allowed) {
    throw new ContentValidationError(
      `Unsupported attachment content type "${rawType}". Allowed: video/*, image/*, audio/*, text/*, model/*, application/json, application/pdf, application/zip, application/octet-stream`,
    );
  }
  return normalized;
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
  if (body.formatSlug !== undefined) {
    out.formatSlug = parseOptionalString(body.formatSlug, "formatSlug", 128);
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

export function parseCreateAttachmentBody(
  body: Record<string, unknown>,
  contentItemId: string,
): CreateContentAttachmentInput {
  const normalizedContentItemId = parseRequiredString(
    contentItemId,
    "contentItemId",
    128,
  );

  if (!isValidAttachmentKind(body.kind)) {
    throw new ContentValidationError(
      `Invalid or missing attachment kind '${String(body.kind)}'`,
    );
  }
  const kind = body.kind;

  let role: AttachmentRole = "reference";
  if (body.role !== undefined) {
    if (!isValidAttachmentRole(body.role)) {
      throw new ContentValidationError(
        `Invalid attachment role '${String(body.role)}'`,
      );
    }
    role = body.role;
  }

  const title = parseRequiredString(body.title, "title", 200);
  const notes = parseOptionalString(body.notes, "notes", 10000) ?? null;

  const fileUrl =
    validateContentUrl(body.fileUrl, "fileUrl", {
      allowRelativePath: true,
    }) ?? null;
  const r2Key = validateR2KeyInput(body.r2Key, "r2Key") ?? null;
  const fileName =
    parseOptionalString(body.fileName, "fileName", 255) ?? null;
  const contentType =
    parseOptionalString(body.contentType, "contentType", 255) ?? null;

  let sizeBytes: number | null = null;
  if (body.sizeBytes !== undefined && body.sizeBytes !== null) {
    if (
      typeof body.sizeBytes !== "number" ||
      !Number.isInteger(body.sizeBytes) ||
      body.sizeBytes < 0
    ) {
      throw new ContentValidationError(
        "sizeBytes must be a non-negative integer",
      );
    }
    sizeBytes = body.sizeBytes;
  }

  let textContent: string | null;
  if (kind === "text") {
    textContent = parseRequiredString(body.textContent, "textContent", 100_000);
  } else {
    textContent =
      parseOptionalString(body.textContent, "textContent", 100_000) ?? null;
    if (!fileUrl && !r2Key) {
      throw new ContentValidationError(
        "Either fileUrl or r2Key is required for file attachments",
      );
    }
  }

  return {
    contentItemId: normalizedContentItemId,
    kind,
    role,
    title,
    notes,
    textContent,
    fileUrl,
    r2Key,
    fileName,
    contentType,
    sizeBytes,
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

const CONTENT_SLUG_RE = /^[a-z0-9][a-z0-9_-]{0,127}$/;

export const contentSlugSchema = z
  .string({ error: "slug is required" })
  .trim()
  .toLowerCase()
  .regex(
    CONTENT_SLUG_RE,
    "slug must be 1–128 lowercase letters, digits, hyphens, or underscores starting with a letter or digit",
  );

const entityIdSchema = z
  .string({ error: "id must be a string" })
  .trim()
  .min(1, "id cannot be empty")
  .max(128, "id must be 128 characters or fewer");

export const contentEntityLookupSchema = z
  .object({
    id: entityIdSchema.optional(),
    slug: contentSlugSchema.optional(),
  })
  .refine((val) => Boolean(val.id || val.slug), {
    message: "Either id or slug is required",
  });

const formatOrientationsSchema = z
  .array(
    z.enum(FORMAT_ORIENTATIONS, {
      error: "Invalid orientation; expected 16:9, 9:16, or 1:1",
    }),
    { error: "orientations must be an array" },
  )
  .min(1, "orientations must contain at least one orientation")
  .transform((arr) => Array.from(new Set(arr)));

function uniqueStringArraySchema(fieldName: string, maxItemLength = 128) {
  return z
    .array(
      z
        .string({ error: `${fieldName} entries must be strings` })
        .trim()
        .max(
          maxItemLength,
          `${fieldName} entries must be ${maxItemLength} characters or fewer`,
        ),
      { error: `${fieldName} must be an array of strings` },
    )
    .transform((arr) => Array.from(new Set(arr.filter((s) => s.length > 0))));
}

const formatBaseFields = {
  orientations: formatOrientationsSchema.optional(),
  defaultOrientation: z
    .enum(FORMAT_ORIENTATIONS, {
      error: "Invalid defaultOrientation; expected 16:9, 9:16, or 1:1",
    })
    .optional(),
  lengthRange: z
    .string({ error: "lengthRange must be a string" })
    .trim()
    .max(120, "lengthRange must be 120 characters or fewer")
    .optional(),
  skills: uniqueStringArraySchema("skills", 128).optional(),
  outputCategory: z
    .enum(FORMAT_OUTPUT_CATEGORIES, {
      error: "Invalid outputCategory; expected shorts, series, docs, or brand",
    })
    .optional(),
  supportedNiches: uniqueStringArraySchema("supportedNiches", 128).optional(),
  sceneArchitecture: z
    .enum(FORMAT_SCENE_ARCHITECTURES, {
      error:
        "Invalid sceneArchitecture; expected modular_chapters, single_hyperframes, ffmpeg_batch, or unknown",
    })
    .optional(),
  pacingMinSec: z
    .number({ error: "pacingMinSec must be a number" })
    .finite("pacingMinSec must be a finite number")
    .min(0, "pacingMinSec must be >= 0")
    .optional(),
  pacingMaxSec: z
    .number({ error: "pacingMaxSec must be a number" })
    .finite("pacingMaxSec must be a finite number")
    .min(0, "pacingMaxSec must be >= 0")
    .optional(),
  animationNotes: z
    .string({ error: "animationNotes must be a string" })
    .trim()
    .max(20000, "animationNotes must be 20000 characters or fewer")
    .optional(),
  scriptTemplate: z
    .string({ error: "scriptTemplate must be a string" })
    .trim()
    .max(50000, "scriptTemplate must be 50000 characters or fewer")
    .optional(),
  isActive: z.boolean({ error: "isActive must be a boolean" }).optional(),
};

function hasValidPacingRange(data: {
  pacingMinSec?: number;
  pacingMaxSec?: number;
}): boolean {
  return (
    data.pacingMinSec === undefined ||
    data.pacingMaxSec === undefined ||
    data.pacingMinSec <= data.pacingMaxSec
  );
}

export const upsertContentFormatSchema = z
  .object({
    id: entityIdSchema.optional(),
    slug: contentSlugSchema,
    name: z
      .string({ error: "name is required" })
      .trim()
      .min(1, "name is required")
      .max(200, "name must be 200 characters or fewer"),
    engine: z
      .string({ error: "engine is required" })
      .trim()
      .min(1, "engine is required")
      .max(120, "engine must be 120 characters or fewer"),
    ...formatBaseFields,
  })
  .refine(hasValidPacingRange, {
    message: "pacingMinSec must be less than or equal to pacingMaxSec",
    path: ["pacingMinSec"],
  });

export const updateContentFormatSchema = z
  .object({
    slug: contentSlugSchema.optional(),
    name: z
      .string({ error: "name must be a string" })
      .trim()
      .min(1, "name cannot be empty")
      .max(200, "name must be 200 characters or fewer")
      .optional(),
    engine: z
      .string({ error: "engine must be a string" })
      .trim()
      .min(1, "engine cannot be empty")
      .max(120, "engine must be 120 characters or fewer")
      .optional(),
    ...formatBaseFields,
  })
  .refine(hasValidPacingRange, {
    message: "pacingMinSec must be less than or equal to pacingMaxSec",
    path: ["pacingMinSec"],
  });

const skillBaseFields = {
  description: z
    .string({ error: "description must be a string" })
    .trim()
    .max(5000, "description must be 5000 characters or fewer")
    .optional(),
  scope: z
    .enum(SKILL_SCOPES, {
      error: "Invalid scope; expected local or global",
    })
    .optional(),
  sourcePath: z
    .string({ error: "sourcePath must be a string or null" })
    .trim()
    .max(1000, "sourcePath must be 1000 characters or fewer")
    .transform((val) => (val.length > 0 ? val : null))
    .nullable()
    .optional(),
  instructionsMarkdown: z
    .string({ error: "instructionsMarkdown must be a string" })
    .trim()
    .max(200_000, "instructionsMarkdown must be 200000 characters or fewer")
    .optional(),
  tags: uniqueStringArraySchema("tags", 100).optional(),
  isActive: z.boolean({ error: "isActive must be a boolean" }).optional(),
};

export const upsertContentSkillSchema = z.object({
  id: entityIdSchema.optional(),
  slug: contentSlugSchema,
  name: z
    .string({ error: "name is required" })
    .trim()
    .min(1, "name is required")
    .max(200, "name must be 200 characters or fewer"),
  ...skillBaseFields,
});

export const updateContentSkillSchema = z.object({
  slug: contentSlugSchema.optional(),
  name: z
    .string({ error: "name must be a string" })
    .trim()
    .min(1, "name cannot be empty")
    .max(200, "name must be 200 characters or fewer")
    .optional(),
  ...skillBaseFields,
});

function parseWithSchema<T>(schema: z.ZodType<T>, raw: unknown): T {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new ContentValidationError(
      parsed.error.issues[0]?.message ?? "Invalid request body",
    );
  }
  return parsed.data;
}

export function validateContentEntityLookup(
  raw: unknown,
): ContentEntityLookup {
  return parseWithSchema(contentEntityLookupSchema, raw);
}

export function validateUpsertContentFormatBody(
  body: unknown,
): UpsertContentFormatInput {
  return parseWithSchema(upsertContentFormatSchema, body);
}

export function validateUpdateContentFormatBody(
  body: unknown,
): UpdateContentFormatInput {
  return parseWithSchema(updateContentFormatSchema, body);
}

export function validateUpsertContentSkillBody(
  body: unknown,
): UpsertContentSkillInput {
  return parseWithSchema(upsertContentSkillSchema, body);
}

export function validateUpdateContentSkillBody(
  body: unknown,
): UpdateContentSkillInput {
  return parseWithSchema(updateContentSkillSchema, body);
}

export const upsertPostingFrequencySchema = z.object({
  projectSlug: z
    .string({ error: "projectSlug is required" })
    .trim()
    .min(1, "projectSlug is required")
    .max(64, "projectSlug must be 64 characters or fewer"),
  targetCount: z
    .number({ error: "targetCount must be an integer between 0 and 21" })
    .int("targetCount must be an integer between 0 and 21")
    .min(0, "targetCount must be an integer between 0 and 21")
    .max(21, "targetCount must be an integer between 0 and 21"),
  period: z.enum(["day", "week"], {
    error: "period must be 'day' or 'week'",
  }),
});

export function validateUpsertPostingFrequencyBody(body: unknown): {
  projectSlug: string;
  targetCount: number;
  period: PostingFrequencyPeriod;
} {
  return parseWithSchema(upsertPostingFrequencySchema, body);
}
