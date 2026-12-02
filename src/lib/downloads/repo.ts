import "server-only";
import { d1Batch, d1Query } from "@/lib/db/d1-http";
import type {
  CreateDownloadInput,
  DownloadPlatform,
  DownloadRecord,
  DownloadVersionRecord,
  UpdateDownloadInput,
} from "./types";
import { isValidPlatform } from "./validation";

type DownloadDbRow = {
  id: string;
  slug: string;
  title: string;
  description: string;
  platform: string;
  version: string;
  r2_key: string;
  file_name: string;
  size_bytes: number;
  content_type: string;
  etag: string | null;
  sha256: string | null;
  published: number;
  sort_order: number;
  created_by: string | null;
  created_at: number;
  updated_at: number;
  file_updated_at: number;
};

type DownloadVersionDbRow = {
  id: string;
  download_id: string;
  version: string;
  r2_key: string;
  file_name: string;
  size_bytes: number;
  content_type: string;
  etag: string | null;
  sha256: string | null;
  created_at: number;
  created_by: string | null;
};

export function downloadsDbConfigured(): boolean {
  return Boolean(
    process.env.CLOUDFLARE_ACCOUNT_ID?.trim() &&
      process.env.D1_DATABASE_ID?.trim() &&
      process.env.CLOUDFLARE_API_TOKEN?.trim(),
  );
}

function mapDownloadRow(row: DownloadDbRow): DownloadRecord {
  const platform: DownloadPlatform = isValidPlatform(row.platform)
    ? row.platform
    : "other";
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    description: row.description,
    platform,
    version: row.version,
    r2Key: row.r2_key,
    fileName: row.file_name,
    sizeBytes: Number(row.size_bytes),
    contentType: row.content_type,
    etag: row.etag ?? null,
    sha256: row.sha256 ?? null,
    published: Number(row.published) === 1,
    sortOrder: Number(row.sort_order),
    createdBy: row.created_by ?? null,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
    fileUpdatedAt: Number(row.file_updated_at),
  };
}

function mapDownloadVersionRow(
  row: DownloadVersionDbRow,
): DownloadVersionRecord {
  return {
    id: row.id,
    downloadId: row.download_id,
    version: row.version,
    r2Key: row.r2_key,
    fileName: row.file_name,
    sizeBytes: Number(row.size_bytes),
    contentType: row.content_type,
    etag: row.etag ?? null,
    sha256: row.sha256 ?? null,
    createdAt: Number(row.created_at),
    createdBy: row.created_by ?? null,
  };
}

export async function listDownloads(opts?: {
  includeUnpublished?: boolean;
}): Promise<DownloadRecord[]> {
  const includeUnpublished = opts?.includeUnpublished ?? true;
  const where = includeUnpublished ? "" : "WHERE published = 1";
  const { results } = await d1Query<DownloadDbRow>(
    `SELECT * FROM downloads
     ${where}
     ORDER BY sort_order ASC, LOWER(title) ASC, slug ASC`,
  );
  return results.map(mapDownloadRow);
}

export async function getDownloadBySlug(
  slug: string,
): Promise<DownloadRecord | null> {
  const { results } = await d1Query<DownloadDbRow>(
    `SELECT * FROM downloads WHERE slug = ? LIMIT 1`,
    [slug],
  );
  return results[0] ? mapDownloadRow(results[0]) : null;
}

export async function listDownloadVersions(
  downloadId: string,
): Promise<DownloadVersionRecord[]> {
  const { results } = await d1Query<DownloadVersionDbRow>(
    `SELECT * FROM download_versions
     WHERE download_id = ?
     ORDER BY created_at DESC`,
    [downloadId],
  );
  return results.map(mapDownloadVersionRow);
}

export async function getDownloadWithVersions(slug: string): Promise<{
  download: DownloadRecord;
  versions: DownloadVersionRecord[];
} | null> {
  const download = await getDownloadBySlug(slug);
  if (!download) return null;
  const versions = await listDownloadVersions(download.id);
  return { download, versions };
}

export async function findDownloadVersion(
  downloadId: string,
  version: string,
): Promise<DownloadVersionRecord | null> {
  const { results } = await d1Query<DownloadVersionDbRow>(
    `SELECT * FROM download_versions
     WHERE download_id = ? AND version = ?
     ORDER BY created_at DESC
     LIMIT 1`,
    [downloadId, version],
  );
  return results[0] ? mapDownloadVersionRow(results[0]) : null;
}

export async function createDownload(input: CreateDownloadInput): Promise<{
  download: DownloadRecord;
  version: DownloadVersionRecord;
}> {
  const id = `dl_${crypto.randomUUID()}`;
  const versionId = `dlv_${crypto.randomUUID()}`;
  const now = Date.now();

  await d1Batch([
    {
      sql: `INSERT INTO downloads (
        id, slug, title, description, platform, version, r2_key, file_name,
        size_bytes, content_type, etag, sha256, published, sort_order,
        created_by, created_at, updated_at, file_updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [
        id,
        input.slug,
        input.title,
        input.description,
        input.platform,
        input.version,
        input.r2Key,
        input.fileName,
        input.sizeBytes,
        input.contentType,
        input.etag,
        input.sha256,
        input.published ? 1 : 0,
        input.sortOrder,
        input.createdBy,
        now,
        now,
        now,
      ],
    },
    {
      sql: `INSERT INTO download_versions (
        id, download_id, version, r2_key, file_name, size_bytes,
        content_type, etag, sha256, created_at, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [
        versionId,
        id,
        input.version,
        input.r2Key,
        input.fileName,
        input.sizeBytes,
        input.contentType,
        input.etag,
        input.sha256,
        now,
        input.createdBy,
      ],
    },
  ]);

  const created = await getDownloadBySlug(input.slug);
  if (!created) {
    throw new Error("Failed to load newly created download");
  }
  const version: DownloadVersionRecord = {
    id: versionId,
    downloadId: id,
    version: input.version,
    r2Key: input.r2Key,
    fileName: input.fileName,
    sizeBytes: input.sizeBytes,
    contentType: input.contentType,
    etag: input.etag,
    sha256: input.sha256,
    createdAt: now,
    createdBy: input.createdBy,
  };
  return { download: created, version };
}

export async function updateDownload(
  slug: string,
  input: UpdateDownloadInput,
): Promise<{
  download: DownloadRecord;
  versionRecord: DownloadVersionRecord | null;
}> {
  const existing = await getDownloadBySlug(slug);
  if (!existing) {
    throw new Error(`Download '${slug}' not found`);
  }

  const now = Date.now();
  const nextTitle = input.title !== undefined ? input.title : existing.title;
  const nextDescription =
    input.description !== undefined ? input.description : existing.description;
  const nextPlatform =
    input.platform !== undefined ? input.platform : existing.platform;
  const nextPublished =
    input.published !== undefined ? input.published : existing.published;
  const nextSortOrder =
    input.sortOrder !== undefined ? input.sortOrder : existing.sortOrder;

  const nextVersion = input.file ? input.file.version : existing.version;
  const nextR2Key = input.file ? input.file.r2Key : existing.r2Key;
  const nextFileName = input.file ? input.file.fileName : existing.fileName;
  const nextSizeBytes = input.file ? input.file.sizeBytes : existing.sizeBytes;
  const nextContentType = input.file
    ? input.file.contentType
    : existing.contentType;
  const nextEtag = input.file ? input.file.etag : existing.etag;
  const nextSha256 = input.file
    ? input.file.sha256
    : input.sha256 !== undefined
      ? input.sha256
      : existing.sha256;
  const nextFileUpdatedAt = input.file ? now : existing.fileUpdatedAt;

  const statements: { sql: string; params: unknown[] }[] = [
    {
      sql: `UPDATE downloads
            SET title = ?,
                description = ?,
                platform = ?,
                version = ?,
                r2_key = ?,
                file_name = ?,
                size_bytes = ?,
                content_type = ?,
                etag = ?,
                sha256 = ?,
                published = ?,
                sort_order = ?,
                updated_at = ?,
                file_updated_at = ?
            WHERE id = ?`,
      params: [
        nextTitle,
        nextDescription,
        nextPlatform,
        nextVersion,
        nextR2Key,
        nextFileName,
        nextSizeBytes,
        nextContentType,
        nextEtag,
        nextSha256,
        nextPublished ? 1 : 0,
        nextSortOrder,
        now,
        nextFileUpdatedAt,
        existing.id,
      ],
    },
  ];

  let versionRecord: DownloadVersionRecord | null = null;
  if (input.file && input.file.recordVersionRow) {
    const versionId = `dlv_${crypto.randomUUID()}`;
    statements.push({
      sql: `INSERT INTO download_versions (
        id, download_id, version, r2_key, file_name, size_bytes,
        content_type, etag, sha256, created_at, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [
        versionId,
        existing.id,
        input.file.version,
        input.file.r2Key,
        input.file.fileName,
        input.file.sizeBytes,
        input.file.contentType,
        input.file.etag,
        input.file.sha256,
        now,
        input.file.createdBy,
      ],
    });
    versionRecord = {
      id: versionId,
      downloadId: existing.id,
      version: input.file.version,
      r2Key: input.file.r2Key,
      fileName: input.file.fileName,
      sizeBytes: input.file.sizeBytes,
      contentType: input.file.contentType,
      etag: input.file.etag,
      sha256: input.file.sha256,
      createdAt: now,
      createdBy: input.file.createdBy,
    };
  }

  await d1Batch(statements);

  const updated = await getDownloadBySlug(slug);
  if (!updated) {
    throw new Error(`Failed to reload updated download '${slug}'`);
  }
  return { download: updated, versionRecord };
}

export async function deleteDownload(slug: string): Promise<{
  deleted: DownloadRecord;
  allKeys: string[];
} | null> {
  const withVersions = await getDownloadWithVersions(slug);
  if (!withVersions) return null;

  const allKeys = Array.from(
    new Set([
      withVersions.download.r2Key,
      ...withVersions.versions.map((v) => v.r2Key),
    ]),
  );

  await d1Batch([
    {
      sql: `DELETE FROM download_versions WHERE download_id = ?`,
      params: [withVersions.download.id],
    },
    {
      sql: `DELETE FROM downloads WHERE id = ?`,
      params: [withVersions.download.id],
    },
  ]);

  return { deleted: withVersions.download, allKeys };
}
