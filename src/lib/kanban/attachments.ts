import { mkdir, readFile, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { d1Query } from "@/lib/db/d1-http";
import {
  deleteR2Object,
  headR2Object,
  kanbanAttachmentKey,
  presignR2GetUrl,
  presignR2PutUrl,
  putR2Object,
} from "@/lib/r2/client";
import { r2Configured } from "@/lib/r2/config";
import type {
  CardAttachmentMediaType,
  CardAttachmentStage,
  CardAttachmentUploaderRole,
  KanbanCardAttachmentCounts,
  KanbanCardAttachmentData,
} from "@/types/kanban";

export const CARD_ATTACHMENT_STAGES = ["report", "resolution"] as const;
export const MAX_DIRECT_UPLOAD_BYTES = 4 * 1024 * 1024; // 4 MB (fits Vercel serverless body limit)
export const MAX_BASE64_UPLOAD_BYTES = 3 * 1024 * 1024; // 3 MB decoded for MCP base64 tool
export const MAX_PRESIGNED_UPLOAD_BYTES = 100 * 1024 * 1024; // 100 MB for direct-to-R2 video/media
export const MAX_CAPTION_LENGTH = 2000;

const ALLOWED_IMAGE_MIMES = new Set([
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/webp",
  "image/gif",
  "image/avif",
]);

const ALLOWED_VIDEO_MIMES = new Set([
  "video/mp4",
  "video/webm",
  "video/quicktime",
  "video/x-matroska",
  "video/ogg",
]);

const EXT_TO_MIME: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".avif": "image/avif",
  ".mp4": "video/mp4",
  ".m4v": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".mkv": "video/x-matroska",
  ".ogv": "video/ogg",
};

export class KanbanAttachmentError extends Error {
  status: 400 | 404 | 413 | 503;

  constructor(status: 400 | 404 | 413 | 503, message: string) {
    super(message);
    this.name = "KanbanAttachmentError";
    this.status = status;
  }
}

export interface KanbanAttachmentStorage {
  isConfigured: () => boolean;
  putObject: (opts: {
    key: string;
    body: Buffer;
    contentType: string;
  }) => Promise<{ bucket: string; key: string; sizeBytes: number }>;
  headObject: (
    key: string,
    bucket?: string,
  ) => Promise<{ exists: boolean; sizeBytes?: number; contentType?: string }>;
  deleteObject: (key: string, bucket?: string) => Promise<void>;
  presignPutUrl: (opts: {
    key: string;
    contentType: string;
    expiresInSeconds?: number;
  }) => Promise<{ url: string; expiresIn: number; bucket: string; key: string }>;
  presignGetUrl: (opts: {
    key: string;
    bucket?: string;
    expiresInSeconds?: number;
    responseContentType?: string;
  }) => Promise<{ url: string; expiresIn: number; bucket: string; key: string } | null>;
  readObjectBytes?: (
    key: string,
    bucket?: string,
  ) => Promise<{ bytes: Buffer; contentType?: string }>;
}

export interface KanbanAttachmentDeps {
  query: typeof d1Query;
  now: () => number;
  newId: () => string;
  storage: KanbanAttachmentStorage;
}

function localFallbackDir(): string | null {
  const dir = process.env.KANBAN_ATTACHMENTS_LOCAL_DIR?.trim();
  return dir ? path.resolve(dir) : null;
}

function safeLocalPath(rootDir: string, key: string): string {
  const normalized = key.replace(/^\/+/, "").replace(/\.\.+/g, "_");
  const full = path.resolve(rootDir, normalized);
  if (!full.startsWith(rootDir + path.sep) && full !== rootDir) {
    throw new KanbanAttachmentError(400, "Invalid attachment storage key");
  }
  return full;
}

export const defaultKanbanAttachmentStorage: KanbanAttachmentStorage = {
  isConfigured() {
    return r2Configured() || Boolean(localFallbackDir());
  },
  async putObject({ key, body, contentType }) {
    if (r2Configured()) {
      const put = await putR2Object({
        key,
        body,
        contentType,
        contentLength: body.length,
      });
      return { bucket: put.bucket, key: put.key, sizeBytes: body.length };
    }
    const localDir = localFallbackDir();
    if (!localDir) {
      throw new KanbanAttachmentError(
        503,
        "R2 storage is not configured (set CLOUDFLARE_R2_* or R2_* environment variables)",
      );
    }
    const target = safeLocalPath(localDir, key);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, body);
    return { bucket: "local-dev", key, sizeBytes: body.length };
  },
  async headObject(key, bucket) {
    if (r2Configured()) {
      return headR2Object(key, bucket);
    }
    const localDir = localFallbackDir();
    if (!localDir) {
      throw new KanbanAttachmentError(
        503,
        "R2 storage is not configured (set CLOUDFLARE_R2_* or R2_* environment variables)",
      );
    }
    const target = safeLocalPath(localDir, key);
    try {
      const info = await stat(target);
      return { exists: info.isFile(), sizeBytes: info.size };
    } catch {
      return { exists: false };
    }
  },
  async deleteObject(key, bucket) {
    if (r2Configured()) {
      await deleteR2Object(key, bucket);
      return;
    }
    const localDir = localFallbackDir();
    if (!localDir) return;
    const target = safeLocalPath(localDir, key);
    await unlink(target).catch(() => {});
  },
  async presignPutUrl({ key, contentType, expiresInSeconds = 900 }) {
    if (!r2Configured()) {
      throw new KanbanAttachmentError(
        503,
        "Presigned uploads require R2 storage (set CLOUDFLARE_R2_* or R2_* environment variables)",
      );
    }
    return presignR2PutUrl({ key, contentType, expiresInSeconds });
  },
  async presignGetUrl({ key, bucket, expiresInSeconds = 900, responseContentType }) {
    if (!r2Configured()) {
      return null;
    }
    return presignR2GetUrl({
      key,
      bucket,
      expiresInSeconds,
      responseContentType,
    });
  },
  async readObjectBytes(key) {
    const localDir = localFallbackDir();
    if (!localDir) {
      throw new KanbanAttachmentError(503, "Local attachment storage not configured");
    }
    const target = safeLocalPath(localDir, key);
    const bytes = await readFile(target);
    return { bytes };
  },
};

export const defaultKanbanAttachmentDeps: KanbanAttachmentDeps = {
  query: d1Query,
  now: () => Date.now(),
  newId: () => crypto.randomUUID(),
  storage: defaultKanbanAttachmentStorage,
};

export function normalizeStage(raw?: string | null): CardAttachmentStage {
  const val = (raw ?? "report").trim().toLowerCase();
  if (val === "report" || val === "resolution") return val;
  throw new KanbanAttachmentError(
    400,
    `Invalid stage '${raw}'. Expected 'report' or 'resolution'.`,
  );
}

export function normalizeCaption(raw?: string | null): string | null {
  if (raw == null) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.length > MAX_CAPTION_LENGTH) {
    throw new KanbanAttachmentError(
      400,
      `Caption exceeds maximum length of ${MAX_CAPTION_LENGTH} characters`,
    );
  }
  return trimmed;
}

export function sanitizeFilename(raw: string): string {
  const base = path.basename(raw.trim() || "attachment");
  const cleaned = base.replace(/[\r\n\0]/g, "").slice(0, 180);
  return cleaned || "attachment";
}

export function resolveMediaType(
  rawMimeType: string | null | undefined,
  filename: string,
): { mediaType: CardAttachmentMediaType; mimeType: string } {
  const lowerMime = (rawMimeType ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
  let mime = lowerMime;

  if (!mime || mime === "application/octet-stream") {
    const ext = path.extname(filename).toLowerCase();
    mime = EXT_TO_MIME[ext] ?? "";
  }

  if (mime === "image/jpg") {
    mime = "image/jpeg";
  }

  if (ALLOWED_IMAGE_MIMES.has(mime)) {
    return { mediaType: "image", mimeType: mime };
  }
  if (ALLOWED_VIDEO_MIMES.has(mime)) {
    return { mediaType: "video", mimeType: mime };
  }

  throw new KanbanAttachmentError(
    400,
    `Unsupported media type '${rawMimeType || path.extname(filename) || "unknown"}'. Allowed: PNG, JPEG, WebP, GIF, AVIF, MP4, WebM, MOV, MKV, OGG.`,
  );
}

export function buildAttachmentContentUrl(cardId: string, attachmentId: string): string {
  return `/api/cards/${encodeURIComponent(cardId)}/attachments/${encodeURIComponent(attachmentId)}/content`;
}

async function requireCard(
  cardId: string,
  deps: KanbanAttachmentDeps,
): Promise<{ id: string; board_id: string }> {
  const trimmed = cardId.trim();
  if (!trimmed) {
    throw new KanbanAttachmentError(400, "Card ID is required");
  }
  const res = await deps.query<{ id: string; board_id: string }>(
    "SELECT id, board_id FROM cards WHERE id = ? LIMIT 1",
    [trimmed],
  );
  const card = res.results?.[0];
  if (!card) {
    throw new KanbanAttachmentError(404, `Card '${trimmed}' not found`);
  }
  return card;
}

async function enrichAttachment(
  row: KanbanCardAttachmentData,
  deps: KanbanAttachmentDeps,
  includeDownloadUrl: boolean,
): Promise<KanbanCardAttachmentData> {
  let downloadUrl: string | null = null;
  if (includeDownloadUrl) {
    try {
      const signed = await deps.storage.presignGetUrl({
        key: row.r2_key,
        bucket: row.r2_bucket,
        expiresInSeconds: 900,
        responseContentType: row.mime_type,
      });
      downloadUrl = signed?.url ?? null;
    } catch {
      downloadUrl = null;
    }
  }
  return {
    ...row,
    content_url: buildAttachmentContentUrl(row.card_id, row.id),
    ...(includeDownloadUrl ? { download_url: downloadUrl } : {}),
  };
}

export async function listCardAttachments(
  cardId: string,
  opts: {
    stage?: CardAttachmentStage;
    includeDownloadUrls?: boolean;
  } = {},
  overrides: Partial<KanbanAttachmentDeps> = {},
): Promise<KanbanCardAttachmentData[]> {
  const deps: KanbanAttachmentDeps = { ...defaultKanbanAttachmentDeps, ...overrides };
  const card = await requireCard(cardId, deps);

  const stage = opts.stage ? normalizeStage(opts.stage) : undefined;
  const sql = stage
    ? "SELECT * FROM card_attachments WHERE card_id = ? AND stage = ? ORDER BY created_at ASC"
    : "SELECT * FROM card_attachments WHERE card_id = ? ORDER BY created_at ASC";
  const params = stage ? [card.id, stage] : [card.id];

  let rows: KanbanCardAttachmentData[] = [];
  try {
    const res = await deps.query<KanbanCardAttachmentData>(sql, params);
    rows = res.results ?? [];
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes("no such table: card_attachments")) {
      return [];
    }
    throw err;
  }

  return Promise.all(
    rows.map((row) =>
      enrichAttachment(row, deps, Boolean(opts.includeDownloadUrls)),
    ),
  );
}

export async function getAttachmentCountsForBoard(
  boardId: string,
  overrides: Partial<KanbanAttachmentDeps> = {},
): Promise<Map<string, KanbanCardAttachmentCounts>> {
  const deps: KanbanAttachmentDeps = { ...defaultKanbanAttachmentDeps, ...overrides };
  const map = new Map<string, KanbanCardAttachmentCounts>();

  try {
    const res = await deps.query<{
      card_id: string;
      stage: CardAttachmentStage;
      cnt: number;
    }>(
      `SELECT a.card_id, a.stage, COUNT(*) AS cnt
       FROM card_attachments a
       INNER JOIN cards c ON c.id = a.card_id
       WHERE c.board_id = ?
       GROUP BY a.card_id, a.stage`,
      [boardId],
    );

    for (const row of res.results ?? []) {
      const existing = map.get(row.card_id) ?? {
        report: 0,
        resolution: 0,
        total: 0,
      };
      const count = Number(row.cnt) || 0;
      if (row.stage === "resolution") {
        existing.resolution += count;
      } else {
        existing.report += count;
      }
      existing.total = existing.report + existing.resolution;
      map.set(row.card_id, existing);
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes("no such table: card_attachments")) {
      return map;
    }
    throw err;
  }

  return map;
}

export async function getAttachmentCountsForCard(
  cardId: string,
  overrides: Partial<KanbanAttachmentDeps> = {},
): Promise<KanbanCardAttachmentCounts> {
  const deps: KanbanAttachmentDeps = { ...defaultKanbanAttachmentDeps, ...overrides };
  const counts: KanbanCardAttachmentCounts = { report: 0, resolution: 0, total: 0 };

  try {
    const res = await deps.query<{ stage: CardAttachmentStage; cnt: number }>(
      `SELECT stage, COUNT(*) AS cnt
       FROM card_attachments
       WHERE card_id = ?
       GROUP BY stage`,
      [cardId],
    );
    for (const row of res.results ?? []) {
      const count = Number(row.cnt) || 0;
      if (row.stage === "resolution") {
        counts.resolution += count;
      } else {
        counts.report += count;
      }
    }
    counts.total = counts.report + counts.resolution;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes("no such table: card_attachments")) {
      return counts;
    }
    throw err;
  }

  return counts;
}

export interface UploadCardAttachmentBufferInput {
  cardId: string;
  filename: string;
  mimeType?: string | null;
  buffer: Buffer;
  stage?: CardAttachmentStage;
  caption?: string | null;
  uploadedBy?: string | null;
  uploadedByRole?: CardAttachmentUploaderRole;
  maxBytes?: number;
  includeDownloadUrl?: boolean;
}

export async function uploadCardAttachmentBuffer(
  input: UploadCardAttachmentBufferInput,
  overrides: Partial<KanbanAttachmentDeps> = {},
): Promise<KanbanCardAttachmentData> {
  const deps: KanbanAttachmentDeps = { ...defaultKanbanAttachmentDeps, ...overrides };
  const card = await requireCard(input.cardId, deps);

  if (!deps.storage.isConfigured()) {
    throw new KanbanAttachmentError(
      503,
      "R2 storage is not configured (set CLOUDFLARE_R2_* or R2_* environment variables)",
    );
  }

  const stage = normalizeStage(input.stage);
  const caption = normalizeCaption(input.caption);
  const filename = sanitizeFilename(input.filename);
  const { mediaType, mimeType } = resolveMediaType(input.mimeType, filename);

  const maxBytes = input.maxBytes ?? MAX_DIRECT_UPLOAD_BYTES;
  if (input.buffer.length === 0) {
    throw new KanbanAttachmentError(400, "Attachment file is empty");
  }
  if (input.buffer.length > maxBytes) {
    throw new KanbanAttachmentError(
      413,
      `File exceeds maximum direct upload size of ${Math.round(maxBytes / (1024 * 1024))} MB`,
    );
  }

  const attachmentId = `att_${deps.newId().replace(/-/g, "").slice(0, 16)}`;
  const key = kanbanAttachmentKey({
    boardId: card.board_id,
    cardId: card.id,
    attachmentId,
    filename,
  });

  const put = await deps.storage.putObject({
    key,
    body: input.buffer,
    contentType: mimeType,
  });

  const now = deps.now();
  const role: CardAttachmentUploaderRole =
    input.uploadedByRole === "agent" ? "agent" : "user";

  try {
    await deps.query(
      `INSERT INTO card_attachments (
        id, card_id, stage, media_type, mime_type, filename, caption,
        size_bytes, r2_bucket, r2_key, uploaded_by, uploaded_by_role, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        attachmentId,
        card.id,
        stage,
        mediaType,
        mimeType,
        filename,
        caption,
        put.sizeBytes,
        put.bucket,
        put.key,
        input.uploadedBy ?? null,
        role,
        now,
      ],
    );
  } catch (err) {
    await deps.storage.deleteObject(put.key, put.bucket).catch(() => {});
    throw err;
  }

  const row: KanbanCardAttachmentData = {
    id: attachmentId,
    card_id: card.id,
    stage,
    media_type: mediaType,
    mime_type: mimeType,
    filename,
    caption,
    size_bytes: put.sizeBytes,
    r2_bucket: put.bucket,
    r2_key: put.key,
    uploaded_by: input.uploadedBy ?? null,
    uploaded_by_role: role,
    created_at: now,
  };

  return enrichAttachment(row, deps, Boolean(input.includeDownloadUrl));
}

export interface CreateUploadUrlInput {
  cardId: string;
  filename: string;
  mimeType?: string | null;
  expiresInSeconds?: number;
}

export async function createCardAttachmentUploadUrl(
  input: CreateUploadUrlInput,
  overrides: Partial<KanbanAttachmentDeps> = {},
): Promise<{
  attachmentId: string;
  uploadKey: string;
  uploadUrl: string;
  method: "PUT";
  headers: Record<string, string>;
  mediaType: CardAttachmentMediaType;
  mimeType: string;
  expiresIn: number;
  maxBytes: number;
  curlExample: string;
}> {
  const deps: KanbanAttachmentDeps = { ...defaultKanbanAttachmentDeps, ...overrides };
  const card = await requireCard(input.cardId, deps);
  const filename = sanitizeFilename(input.filename);
  const { mediaType, mimeType } = resolveMediaType(input.mimeType, filename);

  const expiresInSeconds = Math.min(
    Math.max(Math.floor(input.expiresInSeconds ?? 900), 60),
    3600,
  );
  const attachmentId = `att_${deps.newId().replace(/-/g, "").slice(0, 16)}`;
  const key = kanbanAttachmentKey({
    boardId: card.board_id,
    cardId: card.id,
    attachmentId,
    filename,
  });

  const signed = await deps.storage.presignPutUrl({
    key,
    contentType: mimeType,
    expiresInSeconds,
  });

  const headers = {
    "Content-Type": mimeType,
  };
  const curlExample = `curl -X PUT --upload-file "${filename}" -H "Content-Type: ${mimeType}" "${signed.url}"`;

  return {
    attachmentId,
    uploadKey: signed.key,
    uploadUrl: signed.url,
    method: "PUT",
    headers,
    mediaType,
    mimeType,
    expiresIn: signed.expiresIn,
    maxBytes: MAX_PRESIGNED_UPLOAD_BYTES,
    curlExample,
  };
}

export interface RegisterCardAttachmentInput {
  cardId: string;
  uploadKey: string;
  filename: string;
  mimeType?: string | null;
  stage?: CardAttachmentStage;
  caption?: string | null;
  uploadedBy?: string | null;
  uploadedByRole?: CardAttachmentUploaderRole;
  includeDownloadUrl?: boolean;
}

export async function registerCardAttachment(
  input: RegisterCardAttachmentInput,
  overrides: Partial<KanbanAttachmentDeps> = {},
): Promise<KanbanCardAttachmentData> {
  const deps: KanbanAttachmentDeps = { ...defaultKanbanAttachmentDeps, ...overrides };
  const card = await requireCard(input.cardId, deps);

  const expectedPrefix = `potencia-dashboard/kanban/${card.board_id}/${card.id}/`;
  const uploadKey = input.uploadKey.trim();
  if (!uploadKey.startsWith(expectedPrefix)) {
    throw new KanbanAttachmentError(
      400,
      `uploadKey must belong to card '${card.id}' (expected prefix '${expectedPrefix}')`,
    );
  }

  const stage = normalizeStage(input.stage);
  const caption = normalizeCaption(input.caption);
  const filename = sanitizeFilename(input.filename);
  const { mediaType, mimeType } = resolveMediaType(input.mimeType, filename);

  const head = await deps.storage.headObject(uploadKey);
  if (!head.exists) {
    throw new KanbanAttachmentError(
      400,
      `Uploaded object not found in storage at key '${uploadKey}'. Upload the file first using uploadUrl.`,
    );
  }

  const sizeBytes = head.sizeBytes ?? 0;
  if (sizeBytes <= 0) {
    throw new KanbanAttachmentError(400, "Uploaded object is empty");
  }
  if (sizeBytes > MAX_PRESIGNED_UPLOAD_BYTES) {
    throw new KanbanAttachmentError(
      413,
      `Uploaded object exceeds maximum size of ${Math.round(MAX_PRESIGNED_UPLOAD_BYTES / (1024 * 1024))} MB`,
    );
  }

  // Extract attachment ID from key segment if present, else generate one
  const leaf = uploadKey.slice(expectedPrefix.length);
  const match = leaf.match(/^(att_[a-zA-Z0-9]+)_/);
  const attachmentId =
    match?.[1] ?? `att_${deps.newId().replace(/-/g, "").slice(0, 16)}`;

  const bucket =
    process.env.CLOUDFLARE_R2_BUCKET?.trim() ||
    process.env.R2_BUCKET_NAME?.trim() ||
    "r2";
  const now = deps.now();
  const role: CardAttachmentUploaderRole =
    input.uploadedByRole === "agent" ? "agent" : "user";

  await deps.query(
    `INSERT INTO card_attachments (
      id, card_id, stage, media_type, mime_type, filename, caption,
      size_bytes, r2_bucket, r2_key, uploaded_by, uploaded_by_role, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      attachmentId,
      card.id,
      stage,
      mediaType,
      mimeType,
      filename,
      caption,
      sizeBytes,
      bucket,
      uploadKey,
      input.uploadedBy ?? null,
      role,
      now,
    ],
  );

  const row: KanbanCardAttachmentData = {
    id: attachmentId,
    card_id: card.id,
    stage,
    media_type: mediaType,
    mime_type: mimeType,
    filename,
    caption,
    size_bytes: sizeBytes,
    r2_bucket: bucket,
    r2_key: uploadKey,
    uploaded_by: input.uploadedBy ?? null,
    uploaded_by_role: role,
    created_at: now,
  };

  return enrichAttachment(row, deps, Boolean(input.includeDownloadUrl));
}

export async function updateCardAttachment(
  input: {
    cardId: string;
    attachmentId: string;
    caption?: string | null;
    stage?: CardAttachmentStage;
  },
  overrides: Partial<KanbanAttachmentDeps> = {},
): Promise<KanbanCardAttachmentData> {
  const deps: KanbanAttachmentDeps = { ...defaultKanbanAttachmentDeps, ...overrides };
  await requireCard(input.cardId, deps);

  const existingRes = await deps.query<KanbanCardAttachmentData>(
    "SELECT * FROM card_attachments WHERE id = ? AND card_id = ? LIMIT 1",
    [input.attachmentId.trim(), input.cardId.trim()],
  );
  const existing = existingRes.results?.[0];
  if (!existing) {
    throw new KanbanAttachmentError(404, "Attachment not found");
  }

  const updates: string[] = [];
  const params: unknown[] = [];

  if (input.caption !== undefined) {
    updates.push("caption = ?");
    params.push(normalizeCaption(input.caption));
  }
  if (input.stage !== undefined) {
    updates.push("stage = ?");
    params.push(normalizeStage(input.stage));
  }

  if (updates.length > 0) {
    params.push(existing.id, existing.card_id);
    await deps.query(
      `UPDATE card_attachments SET ${updates.join(", ")} WHERE id = ? AND card_id = ?`,
      params,
    );
  }

  const refreshed = await deps.query<KanbanCardAttachmentData>(
    "SELECT * FROM card_attachments WHERE id = ? AND card_id = ? LIMIT 1",
    [existing.id, existing.card_id],
  );
  const updated = refreshed.results?.[0] ?? existing;
  return enrichAttachment(updated, deps, false);
}

export async function deleteCardAttachment(
  cardId: string,
  attachmentId: string,
  overrides: Partial<KanbanAttachmentDeps> = {},
): Promise<{ id: string; cardId: string }> {
  const deps: KanbanAttachmentDeps = { ...defaultKanbanAttachmentDeps, ...overrides };
  await requireCard(cardId, deps);

  const existingRes = await deps.query<KanbanCardAttachmentData>(
    "SELECT * FROM card_attachments WHERE id = ? AND card_id = ? LIMIT 1",
    [attachmentId.trim(), cardId.trim()],
  );
  const existing = existingRes.results?.[0];
  if (!existing) {
    throw new KanbanAttachmentError(404, "Attachment not found");
  }

  await deps.query(
    "DELETE FROM card_attachments WHERE id = ? AND card_id = ?",
    [existing.id, existing.card_id],
  );

  await deps.storage.deleteObject(existing.r2_key, existing.r2_bucket).catch(() => {});

  return { id: existing.id, cardId: existing.card_id };
}

export async function getCardAttachmentForContent(
  cardId: string,
  attachmentId: string,
  overrides: Partial<KanbanAttachmentDeps> = {},
): Promise<{
  attachment: KanbanCardAttachmentData;
  presignedUrl: string | null;
  bytes?: Buffer;
}> {
  const deps: KanbanAttachmentDeps = { ...defaultKanbanAttachmentDeps, ...overrides };
  const res = await deps.query<KanbanCardAttachmentData>(
    "SELECT * FROM card_attachments WHERE id = ? AND card_id = ? LIMIT 1",
    [attachmentId.trim(), cardId.trim()],
  );
  const attachment = res.results?.[0];
  if (!attachment) {
    throw new KanbanAttachmentError(404, "Attachment not found");
  }

  const signed = await deps.storage.presignGetUrl({
    key: attachment.r2_key,
    bucket: attachment.r2_bucket,
    expiresInSeconds: 600,
    responseContentType: attachment.mime_type,
  });

  if (signed?.url) {
    return { attachment, presignedUrl: signed.url };
  }

  if (deps.storage.readObjectBytes) {
    const read = await deps.storage.readObjectBytes(
      attachment.r2_key,
      attachment.r2_bucket,
    );
    return { attachment, presignedUrl: null, bytes: read.bytes };
  }

  throw new KanbanAttachmentError(503, "Attachment storage is not available");
}

export async function cleanupCardAttachmentsStorage(
  cardId: string,
  overrides: Partial<KanbanAttachmentDeps> = {},
): Promise<void> {
  const deps: KanbanAttachmentDeps = { ...defaultKanbanAttachmentDeps, ...overrides };
  try {
    const res = await deps.query<{ r2_key: string; r2_bucket: string }>(
      "SELECT r2_key, r2_bucket FROM card_attachments WHERE card_id = ?",
      [cardId],
    );
    for (const row of res.results ?? []) {
      await deps.storage.deleteObject(row.r2_key, row.r2_bucket).catch(() => {});
    }
  } catch {
    // Ignore if table does not exist or storage is unavailable
  }
}
