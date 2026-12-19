import "server-only";
import { d1Batch, d1Query } from "@/lib/db/d1-http";
import { ensureCmsSchema } from "./repo";
import {
  isValidCmsArticleStatus,
  slugifyCmsTitle,
  type CmsLook,
  type CmsLookPiece,
  type CmsLookStatus,
  type CreateCmsLookInput,
  type CreateCmsLookPieceInput,
  type PublicCmsLook,
  type PublicCmsLookPiece,
  type UpdateCmsLookInput,
} from "./types";
import {
  CmsValidationError,
  normalizeCmsSlug,
  parseCmsLocale,
} from "./validation";

type CmsLookDbRow = {
  id: string;
  project_slug: string;
  slug: string;
  look_number: number;
  character: string;
  title: string;
  status: string;
  locale: string;
  cover_image_url: string | null;
  scheduled_for: number | null;
  published_at: number | null;
  created_by: string | null;
  created_at: number;
  updated_at: number;
};

type CmsLookPieceDbRow = {
  id: string;
  look_id: string;
  slug: string;
  name: string;
  photo_url: string;
  affiliate_url: string;
  sort_order: number;
};

export interface ListCmsLooksFilters {
  projectSlug?: string;
  status?: CmsLookStatus;
  search?: string;
  limit?: number;
  offset?: number;
}

function cleanOptionalText(val: unknown): string | null {
  if (typeof val !== "string") return null;
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function toNullableNumber(val: unknown): number | null {
  if (val == null) return null;
  const num = Number(val);
  return Number.isFinite(num) ? num : null;
}

function normalizeNullableEpochMs(
  val: unknown,
  fieldName: string,
): number | null {
  if (val == null) return null;
  if (typeof val !== "number" || !Number.isFinite(val)) {
    throw new CmsValidationError(
      `${fieldName} must be a finite epoch timestamp in ms`,
    );
  }
  return Math.trunc(val);
}

function isUniqueConstraintError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /unique|constraint/i.test(msg);
}

function lookConflictMessage(
  err: unknown,
  projectSlug: string,
  slug: string,
  lookNumber: number,
): CmsValidationError {
  const msg = err instanceof Error ? err.message : String(err);
  if (/look_number/i.test(msg)) {
    return new CmsValidationError(
      `A look with lookNumber ${lookNumber} already exists in project '${projectSlug}'`,
      409,
    );
  }
  return new CmsValidationError(
    `A look with slug '${slug}' already exists in project '${projectSlug}'`,
    409,
  );
}

function mapPieceRow(row: CmsLookPieceDbRow): CmsLookPiece {
  return {
    id: row.id,
    lookId: row.look_id,
    slug: row.slug,
    name: row.name,
    photoUrl: row.photo_url,
    affiliateUrl: row.affiliate_url,
    sortOrder: Number(row.sort_order),
  };
}

function mapLookRow(row: CmsLookDbRow, pieces: CmsLookPiece[]): CmsLook {
  const status: CmsLookStatus = isValidCmsArticleStatus(row.status)
    ? row.status
    : "draft";
  return {
    id: row.id,
    projectSlug: row.project_slug,
    slug: row.slug,
    lookNumber: Number(row.look_number),
    character: row.character,
    title: row.title,
    status,
    locale: row.locale,
    coverImageUrl: row.cover_image_url ?? null,
    scheduledFor: toNullableNumber(row.scheduled_for),
    publishedAt: toNullableNumber(row.published_at),
    createdBy: row.created_by ?? null,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
    pieces,
  };
}

function toPublicPiece(piece: CmsLookPiece): PublicCmsLookPiece {
  return {
    slug: piece.slug,
    name: piece.name,
    photoUrl: piece.photoUrl,
    affiliateUrl: piece.affiliateUrl,
    sortOrder: piece.sortOrder,
  };
}

export function toPublicCmsLook(look: CmsLook): PublicCmsLook {
  const publishedMs = look.publishedAt ?? look.updatedAt ?? look.createdAt;
  return {
    projectSlug: look.projectSlug,
    slug: look.slug,
    lookNumber: look.lookNumber,
    character: look.character,
    title: look.title,
    coverImageUrl: look.coverImageUrl,
    publishedAt: new Date(publishedMs).toISOString(),
    updatedAt: new Date(look.updatedAt).toISOString(),
    pieces: look.pieces.map(toPublicPiece),
  };
}

async function listPiecesForLookIds(
  lookIds: string[],
): Promise<Map<string, CmsLookPiece[]>> {
  const grouped = new Map<string, CmsLookPiece[]>();
  if (lookIds.length === 0) return grouped;

  const placeholders = lookIds.map(() => "?").join(", ");
  const { results } = await d1Query<CmsLookPieceDbRow>(
    `SELECT id, look_id, slug, name, photo_url, affiliate_url, sort_order
     FROM cms_look_pieces
     WHERE look_id IN (${placeholders})
     ORDER BY sort_order ASC, slug ASC`,
    lookIds,
  );

  for (const row of results) {
    const piece = mapPieceRow(row);
    const bucket = grouped.get(piece.lookId);
    if (bucket) {
      bucket.push(piece);
    } else {
      grouped.set(piece.lookId, [piece]);
    }
  }
  return grouped;
}

async function attachPieces(rows: CmsLookDbRow[]): Promise<CmsLook[]> {
  const piecesByLook = await listPiecesForLookIds(rows.map((row) => row.id));
  return rows.map((row) => mapLookRow(row, piecesByLook.get(row.id) ?? []));
}

function buildLookWhereClause(filters?: ListCmsLooksFilters): {
  whereSql: string;
  params: unknown[];
} {
  const whereClauses: string[] = [];
  const params: unknown[] = [];

  if (filters?.projectSlug && filters.projectSlug !== "all") {
    whereClauses.push("project_slug = ?");
    params.push(filters.projectSlug.trim());
  }

  if (filters?.status && isValidCmsArticleStatus(filters.status)) {
    whereClauses.push("status = ?");
    params.push(filters.status);
  }

  if (filters?.search && filters.search.trim()) {
    const term = `%${filters.search.trim().toLowerCase()}%`;
    whereClauses.push(
      "(lower(character) LIKE ? OR lower(title) LIKE ? OR lower(slug) LIKE ?)",
    );
    params.push(term, term, term);
  }

  const whereSql =
    whereClauses.length > 0 ? `WHERE ${whereClauses.join(" AND ")}` : "";
  return { whereSql, params };
}

export async function listLooks(
  filters?: ListCmsLooksFilters,
): Promise<CmsLook[]> {
  await ensureCmsSchema();

  const { whereSql, params } = buildLookWhereClause(filters);
  const limit = Math.min(Math.max(filters?.limit ?? 200, 1), 200);
  const offset = Math.max(filters?.offset ?? 0, 0);

  const { results } = await d1Query<CmsLookDbRow>(
    `SELECT * FROM cms_looks
     ${whereSql}
     ORDER BY look_number ASC, project_slug ASC
     LIMIT ? OFFSET ?`,
    [...params, limit, offset],
  );

  return attachPieces(results);
}

export async function listPublicLooks(
  projectSlug: string,
): Promise<PublicCmsLook[]> {
  await ensureCmsSchema();

  const cleanProject = projectSlug.trim();
  if (!cleanProject) {
    throw new CmsValidationError("projectSlug is required");
  }

  const { results } = await d1Query<CmsLookDbRow>(
    `SELECT * FROM cms_looks
     WHERE project_slug = ? AND status = 'published'
     ORDER BY look_number ASC`,
    [cleanProject],
  );

  const looks = await attachPieces(results);
  return looks.map(toPublicCmsLook);
}

export async function getLookById(id: string): Promise<CmsLook | null> {
  await ensureCmsSchema();

  const { results } = await d1Query<CmsLookDbRow>(
    `SELECT * FROM cms_looks WHERE id = ? LIMIT 1`,
    [id],
  );
  if (!results[0]) return null;
  const [look] = await attachPieces(results);
  return look ?? null;
}

export async function getLookBySlug(
  projectSlug: string,
  slug: string,
): Promise<CmsLook | null> {
  await ensureCmsSchema();

  const normalizedSlug = normalizeCmsSlug(slug, "slug");
  const { results } = await d1Query<CmsLookDbRow>(
    `SELECT * FROM cms_looks WHERE project_slug = ? AND slug = ? LIMIT 1`,
    [projectSlug.trim(), normalizedSlug],
  );
  if (!results[0]) return null;
  const [look] = await attachPieces(results);
  return look ?? null;
}

export async function getPublicLookBySlug(
  slug: string,
  projectSlug?: string,
): Promise<PublicCmsLook | null> {
  await ensureCmsSchema();

  const normalizedSlug = normalizeCmsSlug(slug, "slug");
  const cleanProject = projectSlug?.trim();

  if (cleanProject) {
    const { results } = await d1Query<CmsLookDbRow>(
      `SELECT * FROM cms_looks
       WHERE project_slug = ? AND slug = ? AND status = 'published'
       LIMIT 1`,
      [cleanProject, normalizedSlug],
    );
    if (!results[0]) return null;
    const [look] = await attachPieces(results);
    return look ? toPublicCmsLook(look) : null;
  }

  const { results } = await d1Query<CmsLookDbRow>(
    `SELECT * FROM cms_looks
     WHERE slug = ? AND status = 'published'
     LIMIT 2`,
    [normalizedSlug],
  );
  if (results.length === 0) return null;
  if (results.length > 1) {
    throw new CmsValidationError(
      `Multiple published looks match slug '${normalizedSlug}'; specify projectSlug`,
      409,
    );
  }
  const [look] = await attachPieces(results);
  return look ? toPublicCmsLook(look) : null;
}

function resolveLookSlug(character: string, rawSlug?: unknown): string {
  if (rawSlug !== undefined && rawSlug !== null) {
    if (typeof rawSlug !== "string") {
      throw new CmsValidationError("slug must be a string");
    }
    if (rawSlug.trim()) {
      return normalizeCmsSlug(rawSlug, "slug");
    }
  }
  const derived = slugifyCmsTitle(character);
  if (!derived) {
    throw new CmsValidationError(
      "Could not derive a valid slug from character; provide an explicit slug",
    );
  }
  return derived;
}

function pieceInsertStatement(
  lookId: string,
  piece: CreateCmsLookPieceInput,
  now: number,
): { sql: string; params: unknown[] } {
  const slug = piece.slug
    ? normalizeCmsSlug(piece.slug, "slug")
    : slugifyCmsTitle(piece.name);
  if (!slug) {
    throw new CmsValidationError(
      "Could not derive a valid slug for a piece; provide an explicit slug",
    );
  }
  return {
    sql: `INSERT INTO cms_look_pieces (
            id, look_id, slug, name, photo_url, affiliate_url, sort_order,
            created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    params: [
      `lookpiece_${crypto.randomUUID()}`,
      lookId,
      slug,
      piece.name,
      piece.photoUrl,
      piece.affiliateUrl,
      piece.sortOrder ?? 0,
      now,
      now,
    ],
  };
}

async function replacePieces(
  lookId: string,
  pieces: CreateCmsLookPieceInput[],
  now: number,
): Promise<void> {
  const { results: existingRows } = await d1Query<CmsLookPieceDbRow>(
    `SELECT id, look_id, slug, name, photo_url, affiliate_url, sort_order
     FROM cms_look_pieces WHERE look_id = ?`,
    [lookId],
  );
  const existingBySlug = new Map(
    existingRows.map((row) => [row.slug, row] as const),
  );
  const incomingSlugs = new Set(
    pieces.map((piece) =>
      piece.slug
        ? normalizeCmsSlug(piece.slug, "slug")
        : slugifyCmsTitle(piece.name),
    ),
  );

  const statements: { sql: string; params: unknown[] }[] = [];

  for (const piece of pieces) {
    const slug = piece.slug
      ? normalizeCmsSlug(piece.slug, "slug")
      : slugifyCmsTitle(piece.name);
    if (!slug) {
      throw new CmsValidationError(
        "Could not derive a valid slug for a piece; provide an explicit slug",
      );
    }
    const found = existingBySlug.get(slug);
    if (found) {
      statements.push({
        sql: `UPDATE cms_look_pieces
              SET name = ?, photo_url = ?, affiliate_url = ?, sort_order = ?, updated_at = ?
              WHERE id = ?`,
        params: [
          piece.name,
          piece.photoUrl,
          piece.affiliateUrl,
          piece.sortOrder ?? 0,
          now,
          found.id,
        ],
      });
    } else {
      statements.push(pieceInsertStatement(lookId, { ...piece, slug }, now));
    }
  }

  for (const row of existingRows) {
    if (!incomingSlugs.has(row.slug)) {
      statements.push({
        sql: `DELETE FROM cms_look_pieces WHERE id = ?`,
        params: [row.id],
      });
    }
  }

  if (statements.length > 0) {
    await d1Batch(statements);
  }
}

export async function createLook(
  input: CreateCmsLookInput,
  createdBy?: string | null,
): Promise<CmsLook> {
  await ensureCmsSchema();

  const projectSlug = input.projectSlug?.trim();
  if (!projectSlug) {
    throw new CmsValidationError("projectSlug is required");
  }
  const character = input.character?.trim();
  if (!character) {
    throw new CmsValidationError("character is required");
  }
  const title = input.title?.trim() || character;
  const slug = resolveLookSlug(character, input.slug);
  const lookNumber = input.lookNumber;
  if (
    typeof lookNumber !== "number" ||
    !Number.isInteger(lookNumber) ||
    lookNumber < 1
  ) {
    throw new CmsValidationError("lookNumber must be an integer of 1 or more");
  }

  const status: CmsLookStatus =
    input.status !== undefined ? input.status : "draft";
  if (!isValidCmsArticleStatus(status)) {
    throw new CmsValidationError(`Invalid status '${String(input.status)}'`);
  }

  const locale =
    input.locale !== undefined
      ? (parseCmsLocale(input.locale, "locale") ?? "en-US")
      : "en-US";
  const pieces = input.pieces ?? [];
  const coverImageUrl =
    input.coverImageUrl !== undefined
      ? cleanOptionalText(input.coverImageUrl)
      : (pieces[0]?.photoUrl ?? null);
  const scheduledFor = normalizeNullableEpochMs(
    input.scheduledFor,
    "scheduledFor",
  );
  const now = Date.now();
  const explicitPublishedAt = normalizeNullableEpochMs(
    input.publishedAt,
    "publishedAt",
  );
  const publishedAt =
    status === "published" && explicitPublishedAt == null
      ? now
      : explicitPublishedAt;

  const existing = await getLookBySlug(projectSlug, slug);
  if (existing) {
    throw new CmsValidationError(
      `A look with slug '${slug}' already exists in project '${projectSlug}'`,
      409,
    );
  }

  const id = `look_${crypto.randomUUID()}`;
  const statements: { sql: string; params: unknown[] }[] = [
    {
      sql: `INSERT INTO cms_looks (
              id, project_slug, slug, look_number, character, title, status,
              locale, cover_image_url, scheduled_for, published_at, created_by,
              created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [
        id,
        projectSlug,
        slug,
        lookNumber,
        character,
        title,
        status,
        locale,
        coverImageUrl,
        scheduledFor,
        publishedAt,
        createdBy ?? null,
        now,
        now,
      ],
    },
    ...pieces.map((piece) => pieceInsertStatement(id, piece, now)),
  ];

  try {
    await d1Batch(statements);
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      throw lookConflictMessage(err, projectSlug, slug, lookNumber);
    }
    throw err;
  }

  const created = await getLookById(id);
  if (!created) {
    throw new Error("Failed to load newly created look");
  }
  return created;
}

export async function updateLook(
  id: string,
  input: UpdateCmsLookInput,
): Promise<CmsLook> {
  await ensureCmsSchema();

  const existing = await getLookById(id);
  if (!existing) {
    throw new CmsValidationError("Look not found", 404);
  }

  const nextProjectSlug =
    input.projectSlug !== undefined
      ? input.projectSlug.trim()
      : existing.projectSlug;
  if (!nextProjectSlug) {
    throw new CmsValidationError("projectSlug cannot be empty");
  }

  const nextCharacter =
    input.character !== undefined
      ? input.character.trim()
      : existing.character;
  if (!nextCharacter) {
    throw new CmsValidationError("character cannot be empty");
  }

  const nextTitle =
    input.title !== undefined ? input.title.trim() : existing.title;
  if (!nextTitle) {
    throw new CmsValidationError("title cannot be empty");
  }

  const nextSlug =
    input.slug !== undefined
      ? normalizeCmsSlug(input.slug, "slug")
      : existing.slug;
  const nextLookNumber =
    input.lookNumber !== undefined ? input.lookNumber : existing.lookNumber;

  if (
    nextProjectSlug !== existing.projectSlug ||
    nextSlug !== existing.slug
  ) {
    const conflict = await getLookBySlug(nextProjectSlug, nextSlug);
    if (conflict && conflict.id !== id) {
      throw new CmsValidationError(
        `A look with slug '${nextSlug}' already exists in project '${nextProjectSlug}'`,
        409,
      );
    }
  }

  let nextStatus = existing.status;
  if (input.status !== undefined) {
    if (!isValidCmsArticleStatus(input.status)) {
      throw new CmsValidationError(`Invalid status '${String(input.status)}'`);
    }
    nextStatus = input.status;
  }

  const nextLocale =
    input.locale !== undefined
      ? (parseCmsLocale(input.locale, "locale") ?? existing.locale)
      : existing.locale;

  const nextScheduledFor =
    input.scheduledFor !== undefined
      ? normalizeNullableEpochMs(input.scheduledFor, "scheduledFor")
      : existing.scheduledFor;

  const now = Date.now();
  let nextPublishedAt = existing.publishedAt;
  if (input.publishedAt !== undefined) {
    nextPublishedAt = normalizeNullableEpochMs(
      input.publishedAt,
      "publishedAt",
    );
  } else if (nextStatus === "published" && existing.publishedAt == null) {
    nextPublishedAt = now;
  }

  const nextCoverImageUrl =
    input.coverImageUrl !== undefined
      ? cleanOptionalText(input.coverImageUrl)
      : existing.coverImageUrl;

  try {
    await d1Query(
      `UPDATE cms_looks
       SET project_slug = ?,
           slug = ?,
           look_number = ?,
           character = ?,
           title = ?,
           status = ?,
           locale = ?,
           cover_image_url = ?,
           scheduled_for = ?,
           published_at = ?,
           updated_at = ?
       WHERE id = ?`,
      [
        nextProjectSlug,
        nextSlug,
        nextLookNumber,
        nextCharacter,
        nextTitle,
        nextStatus,
        nextLocale,
        nextCoverImageUrl,
        nextScheduledFor,
        nextPublishedAt,
        now,
        id,
      ],
    );
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      throw lookConflictMessage(err, nextProjectSlug, nextSlug, nextLookNumber);
    }
    throw err;
  }

  if (input.pieces !== undefined) {
    await replacePieces(id, input.pieces, now);
  }

  const updated = await getLookById(id);
  if (!updated) {
    throw new Error("Failed to load updated look");
  }
  return updated;
}

export async function deleteLook(id: string): Promise<boolean> {
  await ensureCmsSchema();

  const existing = await getLookById(id);
  if (!existing) return false;

  await d1Query(`DELETE FROM cms_looks WHERE id = ?`, [id]);
  return true;
}
