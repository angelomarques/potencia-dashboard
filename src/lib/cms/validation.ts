import {
  isValidGeneratorTool,
  isValidMediaType,
  isValidSocialPlatform,
  type GeneratorTool,
  type MediaType,
  type SocialPlatform,
} from "@/lib/content/types";
import {
  CMS_SLUG_MAX_LENGTH,
  isValidCmsArticleStatus,
  isValidCmsLinkRelation,
  slugifyCmsTitle,
  type CmsLinkRelation,
  type CreateCmsArticleInput,
  type CreateCmsLookInput,
  type CreateCmsLookPieceInput,
  type UpdateCmsArticleInput,
  type UpdateCmsLookInput,
} from "./types";

const CMS_SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const CMS_LOCALE_RE = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;

export class CmsValidationError extends Error {
  readonly status: 400 | 404 | 409 | 413;

  constructor(message: string, status: 400 | 404 | 409 | 413 = 400) {
    super(message);
    this.name = "CmsValidationError";
    this.status = status;
  }
}

export async function parseCmsJsonObject(
  request: Request,
): Promise<Record<string, unknown>> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    throw new CmsValidationError("Invalid JSON request body");
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new CmsValidationError("Request body must be a JSON object");
  }
  return raw as Record<string, unknown>;
}

export function parseCmsRequiredString(
  val: unknown,
  fieldName: string,
  maxLength = 500,
): string {
  if (typeof val !== "string") {
    throw new CmsValidationError(`${fieldName} is required`);
  }
  const trimmed = val.trim();
  if (!trimmed) {
    throw new CmsValidationError(`${fieldName} is required`);
  }
  if (trimmed.length > maxLength) {
    throw new CmsValidationError(
      `${fieldName} must be ${maxLength} characters or fewer`,
    );
  }
  return trimmed;
}

export function parseCmsOptionalString(
  val: unknown,
  fieldName: string,
  maxLength = 10000,
): string | null | undefined {
  if (val === undefined) return undefined;
  if (val === null) return null;
  if (typeof val !== "string") {
    throw new CmsValidationError(`${fieldName} must be a string or null`);
  }
  const trimmed = val.trim();
  if (!trimmed) return null;
  if (trimmed.length > maxLength) {
    throw new CmsValidationError(
      `${fieldName} must be ${maxLength} characters or fewer`,
    );
  }
  return trimmed;
}

export function normalizeCmsSlug(raw: unknown, fieldName = "slug"): string {
  if (typeof raw !== "string") {
    throw new CmsValidationError(`${fieldName} must be a string`);
  }
  const normalized = raw.trim().toLowerCase();
  if (
    !normalized ||
    normalized.length > CMS_SLUG_MAX_LENGTH ||
    !CMS_SLUG_RE.test(normalized)
  ) {
    throw new CmsValidationError(
      `${fieldName} must be 1-${CMS_SLUG_MAX_LENGTH} characters using lowercase letters, numbers, and single hyphens`,
    );
  }
  return normalized;
}

export function resolveArticleSlug(title: string, rawSlug?: unknown): string {
  if (rawSlug !== undefined && rawSlug !== null) {
    if (typeof rawSlug !== "string") {
      throw new CmsValidationError("slug must be a string");
    }
    if (rawSlug.trim()) {
      return normalizeCmsSlug(rawSlug, "slug");
    }
  }
  const derived = slugifyCmsTitle(title);
  if (!derived) {
    throw new CmsValidationError(
      "Could not derive a valid slug from title; provide an explicit slug",
    );
  }
  return derived;
}

export function validateCmsUrl(
  val: unknown,
  fieldName: string,
  opts: { allowRelativePath?: boolean } = { allowRelativePath: true },
): string | null | undefined {
  if (val === undefined) return undefined;
  if (val === null) return null;
  if (typeof val !== "string") {
    throw new CmsValidationError(`${fieldName} must be a URL string`);
  }
  const trimmed = val.trim();
  if (!trimmed) return null;
  if (trimmed.length > 2048) {
    throw new CmsValidationError(
      `${fieldName} must be 2048 characters or fewer`,
    );
  }
  if (/[\u0000-\u001f\u007f\s]/.test(trimmed)) {
    throw new CmsValidationError(
      `${fieldName} contains invalid whitespace or control characters`,
    );
  }

  if (opts.allowRelativePath !== false && trimmed.startsWith("/")) {
    if (trimmed.startsWith("//")) {
      throw new CmsValidationError(
        `${fieldName} must not be a protocol-relative URL`,
      );
    }
    try {
      new URL(trimmed, "http://localhost");
      return trimmed;
    } catch {
      throw new CmsValidationError(`Invalid URL path for ${fieldName}`);
    }
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new CmsValidationError(`Invalid URL for ${fieldName}`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new CmsValidationError(
      `${fieldName} must use http:// or https://`,
    );
  }
  return trimmed;
}

export function parseCmsLocale(
  val: unknown,
  fieldName = "locale",
): string | undefined {
  if (val === undefined) return undefined;
  if (typeof val !== "string") {
    throw new CmsValidationError(`${fieldName} must be a string`);
  }
  const trimmed = val.trim();
  if (!trimmed) {
    throw new CmsValidationError(`${fieldName} cannot be empty`);
  }
  if (trimmed.length > 16 || !CMS_LOCALE_RE.test(trimmed)) {
    throw new CmsValidationError(
      `${fieldName} must be a valid BCP 47 locale tag (e.g. 'pt-BR', 'en-US')`,
    );
  }
  return trimmed;
}

export function parseCmsTags(val: unknown): string[] | undefined {
  if (val === undefined) return undefined;
  if (!Array.isArray(val)) {
    throw new CmsValidationError("tags must be an array of strings");
  }
  const seen = new Set<string>();
  for (const entry of val) {
    if (typeof entry !== "string") {
      throw new CmsValidationError("tags entries must be strings");
    }
    const trimmed = entry.trim();
    if (!trimmed) continue;
    if (trimmed.length > 60) {
      throw new CmsValidationError("Each tag must be 60 characters or fewer");
    }
    seen.add(trimmed);
    if (seen.size > 25) {
      throw new CmsValidationError("tags cannot exceed 25 items");
    }
  }
  return Array.from(seen);
}

export function parseCmsTimestampMs(
  val: unknown,
  fieldName: string,
): number | null | undefined {
  if (val === undefined) return undefined;
  if (val === null) return null;
  if (typeof val === "number") {
    if (!Number.isFinite(val) || Number.isNaN(val)) {
      throw new CmsValidationError(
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
        throw new CmsValidationError(
          `${fieldName} must be a finite epoch timestamp in ms`,
        );
      }
      return Math.trunc(parsed);
    }
    const parsedMs = Date.parse(trimmed);
    if (Number.isNaN(parsedMs)) {
      throw new CmsValidationError(
        `Invalid ISO 8601 timestamp for ${fieldName}: "${val}"`,
      );
    }
    return Math.trunc(parsedMs);
  }
  throw new CmsValidationError(
    `${fieldName} must be an epoch timestamp (ms) or ISO 8601 date string`,
  );
}

export function parseCmsReadingTime(val: unknown): number | undefined {
  if (val === undefined || val === null) return undefined;
  if (
    typeof val !== "number" ||
    !Number.isFinite(val) ||
    !Number.isInteger(val) ||
    val < 1 ||
    val > 1000
  ) {
    throw new CmsValidationError(
      "readingTimeMinutes must be an integer between 1 and 1000",
    );
  }
  return val;
}

export function parseCmsBoolean(
  val: unknown,
  fieldName: string,
): boolean | undefined {
  if (val === undefined) return undefined;
  if (typeof val !== "boolean") {
    throw new CmsValidationError(`${fieldName} must be a boolean`);
  }
  return val;
}

export function parseCmsBodyMarkdown(val: unknown): string | undefined {
  if (val === undefined) return undefined;
  if (val === null) return "";
  if (typeof val !== "string") {
    throw new CmsValidationError("bodyMarkdown must be a string");
  }
  if (val.length > 250_000) {
    throw new CmsValidationError(
      "bodyMarkdown must be 250000 characters or fewer",
    );
  }
  return val;
}

function parseSharedArticleFields(
  body: Record<string, unknown>,
): Omit<UpdateCmsArticleInput, "projectSlug" | "title" | "slug"> {
  const out: Omit<UpdateCmsArticleInput, "projectSlug" | "title" | "slug"> = {};

  if (body.subtitle !== undefined) {
    out.subtitle = parseCmsOptionalString(body.subtitle, "subtitle", 300);
  }
  if (body.excerpt !== undefined) {
    out.excerpt = parseCmsOptionalString(body.excerpt, "excerpt", 1000);
  }
  if (body.bodyMarkdown !== undefined) {
    out.bodyMarkdown = parseCmsBodyMarkdown(body.bodyMarkdown);
  }
  if (body.status !== undefined) {
    if (!isValidCmsArticleStatus(body.status)) {
      throw new CmsValidationError(`Invalid status '${String(body.status)}'`);
    }
    out.status = body.status;
  }
  if (body.locale !== undefined) {
    out.locale = parseCmsLocale(body.locale, "locale");
  }
  if (body.category !== undefined) {
    out.category = parseCmsOptionalString(body.category, "category", 120);
  }
  if (body.tags !== undefined) {
    out.tags = parseCmsTags(body.tags);
  }
  if (body.coverImageUrl !== undefined) {
    out.coverImageUrl = validateCmsUrl(body.coverImageUrl, "coverImageUrl");
  }
  if (body.coverImageAlt !== undefined) {
    out.coverImageAlt = parseCmsOptionalString(
      body.coverImageAlt,
      "coverImageAlt",
      300,
    );
  }
  if (body.authorName !== undefined) {
    out.authorName = parseCmsOptionalString(body.authorName, "authorName", 120);
  }
  if (body.seoTitle !== undefined) {
    out.seoTitle = parseCmsOptionalString(body.seoTitle, "seoTitle", 200);
  }
  if (body.seoDescription !== undefined) {
    out.seoDescription = parseCmsOptionalString(
      body.seoDescription,
      "seoDescription",
      500,
    );
  }
  if (body.canonicalUrl !== undefined) {
    out.canonicalUrl = validateCmsUrl(body.canonicalUrl, "canonicalUrl");
  }
  if (body.readingTimeMinutes !== undefined) {
    out.readingTimeMinutes = parseCmsReadingTime(body.readingTimeMinutes);
  }
  if (body.featured !== undefined) {
    out.featured = parseCmsBoolean(body.featured, "featured");
  }
  if (body.scheduledFor !== undefined) {
    out.scheduledFor = parseCmsTimestampMs(body.scheduledFor, "scheduledFor");
  }
  if (body.publishedAt !== undefined) {
    out.publishedAt = parseCmsTimestampMs(body.publishedAt, "publishedAt");
  }

  return out;
}

export function validateCreateCmsArticleBody(
  body: Record<string, unknown>,
): CreateCmsArticleInput {
  const projectSlug = parseCmsRequiredString(
    body.projectSlug,
    "projectSlug",
    64,
  );
  const title = parseCmsRequiredString(body.title, "title", 300);
  const slug =
    body.slug !== undefined && body.slug !== null && String(body.slug).trim() !== ""
      ? normalizeCmsSlug(body.slug, "slug")
      : undefined;
  const shared = parseSharedArticleFields(body);

  return {
    ...shared,
    projectSlug,
    title,
    ...(slug ? { slug } : {}),
  };
}

export function validateUpdateCmsArticleBody(
  body: Record<string, unknown>,
): UpdateCmsArticleInput {
  const out: UpdateCmsArticleInput = parseSharedArticleFields(body);
  if (body.projectSlug !== undefined) {
    out.projectSlug = parseCmsRequiredString(
      body.projectSlug,
      "projectSlug",
      64,
    );
  }
  if (body.title !== undefined) {
    out.title = parseCmsRequiredString(body.title, "title", 300);
  }
  if (body.slug !== undefined) {
    out.slug = normalizeCmsSlug(body.slug, "slug");
  }
  return out;
}

export type ValidatedCmsLinkRequest =
  | {
      mode: "link";
      contentItemId: string;
      relationType: CmsLinkRelation;
    }
  | {
      mode: "create";
      title?: string;
      mediaType?: MediaType;
      generatorTool?: GeneratorTool;
      targetPlatforms?: SocialPlatform[];
      relationType: CmsLinkRelation;
      caption?: string | null;
      sourcePrompt?: string | null;
    };

export function validateCreateCmsLinkBody(
  body: Record<string, unknown>,
): ValidatedCmsLinkRequest {
  let relationType: CmsLinkRelation = "promotion";
  if (body.relationType !== undefined) {
    if (!isValidCmsLinkRelation(body.relationType)) {
      throw new CmsValidationError(
        `Invalid relationType '${String(body.relationType)}'`,
      );
    }
    relationType = body.relationType;
  }

  if (body.createStudioItem === true) {
    let mediaType: MediaType | undefined;
    if (body.mediaType !== undefined) {
      if (!isValidMediaType(body.mediaType)) {
        throw new CmsValidationError(
          `Invalid mediaType '${String(body.mediaType)}'`,
        );
      }
      mediaType = body.mediaType;
    }

    let generatorTool: GeneratorTool | undefined;
    if (body.generatorTool !== undefined) {
      if (!isValidGeneratorTool(body.generatorTool)) {
        throw new CmsValidationError(
          `Invalid generatorTool '${String(body.generatorTool)}'`,
        );
      }
      generatorTool = body.generatorTool;
    }

    let targetPlatforms: SocialPlatform[] | undefined;
    if (body.targetPlatforms !== undefined) {
      if (!Array.isArray(body.targetPlatforms)) {
        throw new CmsValidationError(
          "targetPlatforms must be an array of social platforms",
        );
      }
      const seen = new Set<SocialPlatform>();
      for (const entry of body.targetPlatforms) {
        if (!isValidSocialPlatform(entry)) {
          throw new CmsValidationError(
            `Invalid social platform '${String(entry)}' in targetPlatforms`,
          );
        }
        seen.add(entry);
      }
      targetPlatforms = Array.from(seen);
    }

    return {
      mode: "create",
      title: parseCmsOptionalString(body.title, "title", 300) ?? undefined,
      mediaType,
      generatorTool,
      targetPlatforms,
      relationType,
      caption: parseCmsOptionalString(body.caption, "caption", 10000),
      sourcePrompt: parseCmsOptionalString(
        body.sourcePrompt,
        "sourcePrompt",
        10000,
      ),
    };
  }

  const contentItemId = parseCmsRequiredString(
    body.contentItemId,
    "contentItemId",
    128,
  );
  return {
    mode: "link",
    contentItemId,
    relationType,
  };
}

export function parseCmsBoundedInt(
  val: unknown,
  fieldName: string,
  opts: { min: number; max: number },
): number {
  if (typeof val !== "number" || !Number.isFinite(val) || !Number.isInteger(val)) {
    throw new CmsValidationError(`${fieldName} must be an integer`);
  }
  if (val < opts.min || val > opts.max) {
    throw new CmsValidationError(
      `${fieldName} must be between ${opts.min} and ${opts.max}`,
    );
  }
  return val;
}

export function parseRequiredHttpsUrl(val: unknown, fieldName: string): string {
  const parsed = validateCmsUrl(val, fieldName, { allowRelativePath: false });
  if (!parsed) {
    throw new CmsValidationError(`${fieldName} is required`);
  }
  return parsed;
}

export function parseCmsLookPieces(
  val: unknown,
): CreateCmsLookPieceInput[] | undefined {
  if (val === undefined) return undefined;
  if (!Array.isArray(val)) {
    throw new CmsValidationError("pieces must be an array");
  }

  const seen = new Set<string>();
  const pieces: CreateCmsLookPieceInput[] = [];

  for (let index = 0; index < val.length; index += 1) {
    const entry = val[index];
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      throw new CmsValidationError(`pieces[${index}] must be an object`);
    }
    const row = entry as Record<string, unknown>;
    const name = parseCmsRequiredString(row.name, `pieces[${index}].name`, 200);
    const slug =
      row.slug !== undefined && row.slug !== null && String(row.slug).trim() !== ""
        ? normalizeCmsSlug(row.slug, `pieces[${index}].slug`)
        : slugifyCmsTitle(name);
    if (!slug) {
      throw new CmsValidationError(
        `Could not derive a valid slug for pieces[${index}]; provide an explicit slug`,
      );
    }
    if (seen.has(slug)) {
      throw new CmsValidationError(`Duplicate piece slug '${slug}' in pieces`);
    }
    seen.add(slug);

    const sortOrder =
      row.sortOrder !== undefined
        ? parseCmsBoundedInt(row.sortOrder, `pieces[${index}].sortOrder`, {
            min: 0,
            max: 999,
          })
        : index;

    pieces.push({
      slug,
      name,
      photoUrl: parseRequiredHttpsUrl(
        row.photoUrl,
        `pieces[${index}].photoUrl`,
      ),
      affiliateUrl: parseRequiredHttpsUrl(
        row.affiliateUrl,
        `pieces[${index}].affiliateUrl`,
      ),
      sortOrder,
    });
  }

  return pieces;
}

function parseSharedLookFields(
  body: Record<string, unknown>,
): Omit<UpdateCmsLookInput, "projectSlug" | "slug" | "character" | "title"> {
  const out: Omit<
    UpdateCmsLookInput,
    "projectSlug" | "slug" | "character" | "title"
  > = {};

  if (body.lookNumber !== undefined) {
    out.lookNumber = parseCmsBoundedInt(body.lookNumber, "lookNumber", {
      min: 1,
      max: 9999,
    });
  }
  if (body.status !== undefined) {
    if (!isValidCmsArticleStatus(body.status)) {
      throw new CmsValidationError(`Invalid status '${String(body.status)}'`);
    }
    out.status = body.status;
  }
  if (body.locale !== undefined) {
    out.locale = parseCmsLocale(body.locale, "locale");
  }
  if (body.coverImageUrl !== undefined) {
    if (body.coverImageUrl === null || body.coverImageUrl === "") {
      out.coverImageUrl = null;
    } else {
      out.coverImageUrl = parseRequiredHttpsUrl(
        body.coverImageUrl,
        "coverImageUrl",
      );
    }
  }
  if (body.scheduledFor !== undefined) {
    out.scheduledFor = parseCmsTimestampMs(body.scheduledFor, "scheduledFor");
  }
  if (body.publishedAt !== undefined) {
    out.publishedAt = parseCmsTimestampMs(body.publishedAt, "publishedAt");
  }
  if (body.pieces !== undefined) {
    out.pieces = parseCmsLookPieces(body.pieces);
  }

  return out;
}

export function validateCreateCmsLookBody(
  body: Record<string, unknown>,
): CreateCmsLookInput {
  const projectSlug = parseCmsRequiredString(
    body.projectSlug,
    "projectSlug",
    64,
  );
  const character = parseCmsRequiredString(body.character, "character", 120);
  const title =
    body.title !== undefined && body.title !== null && String(body.title).trim() !== ""
      ? parseCmsRequiredString(body.title, "title", 300)
      : character;
  const slug =
    body.slug !== undefined && body.slug !== null && String(body.slug).trim() !== ""
      ? normalizeCmsSlug(body.slug, "slug")
      : undefined;
  const lookNumber = parseCmsBoundedInt(body.lookNumber, "lookNumber", {
    min: 1,
    max: 9999,
  });
  const shared = parseSharedLookFields(body);

  return {
    ...shared,
    projectSlug,
    character,
    title,
    lookNumber,
    ...(slug ? { slug } : {}),
  };
}

export function validateUpdateCmsLookBody(
  body: Record<string, unknown>,
): UpdateCmsLookInput {
  const out: UpdateCmsLookInput = parseSharedLookFields(body);
  if (body.projectSlug !== undefined) {
    out.projectSlug = parseCmsRequiredString(
      body.projectSlug,
      "projectSlug",
      64,
    );
  }
  if (body.character !== undefined) {
    out.character = parseCmsRequiredString(body.character, "character", 120);
  }
  if (body.title !== undefined) {
    out.title = parseCmsRequiredString(body.title, "title", 300);
  }
  if (body.slug !== undefined) {
    out.slug = normalizeCmsSlug(body.slug, "slug");
  }
  return out;
}
