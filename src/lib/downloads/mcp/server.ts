import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { KanbanMcpActor } from "@/lib/kanban/mcp/tokens";
import {
  createDownload,
  deleteDownload,
  downloadsDbConfigured,
  findDownloadVersion,
  getDownloadBySlug,
  getDownloadWithVersions,
  listDownloads,
  updateDownload,
} from "@/lib/downloads/repo";
import {
  deleteObjects,
  downloadsStorageConfigured,
  headObject,
  presignPut,
  publicUrl,
  putObject,
} from "@/lib/downloads/storage";
import {
  DOWNLOAD_PLATFORMS,
  LANDING_DOWNLOADS_BASE_URL,
  MAX_BASE64_UPLOAD_BYTES,
  type DownloadRecord,
  type DownloadVersionRecord,
} from "@/lib/downloads/types";
import {
  assertUploadKeyAllowed,
  buildContentDisposition,
  buildDownloadKey,
  DownloadValidationError,
  extractFileNameFromKey,
  formatSizeLabel,
  getDownloadsMaxBytes,
  inferContentTypeFromFileName,
  isDownloadsAdminEmail,
  isLegacyApkKey,
  resolveAndValidateContentType,
  validateFileName,
  validatePlatform,
  validateSha256,
  validateSlug,
  validateVersion,
} from "@/lib/downloads/validation";

type ToolResult = {
  content: { type: "text"; text: string }[];
  isError?: boolean;
  structuredContent?: Record<string, unknown>;
};

const ok = (data: Record<string, unknown>): ToolResult => ({
  content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
  structuredContent: data,
});

const fail = (message: string): ToolResult => ({
  content: [{ type: "text", text: message }],
  isError: true,
});

function formatError(err: unknown): ToolResult {
  if (err instanceof DownloadValidationError) {
    return fail(err.message);
  }
  return fail(err instanceof Error ? err.message : String(err));
}

function formatDownload(d: DownloadRecord) {
  return {
    id: d.id,
    slug: d.slug,
    title: d.title,
    description: d.description,
    platform: d.platform,
    version: d.version,
    r2Key: d.r2Key,
    fileName: d.fileName,
    sizeBytes: d.sizeBytes,
    sizeLabel: formatSizeLabel(d.sizeBytes),
    contentType: d.contentType,
    etag: d.etag,
    sha256: d.sha256,
    published: d.published,
    sortOrder: d.sortOrder,
    publicUrl: publicUrl(d.r2Key),
    landingUrl: `${LANDING_DOWNLOADS_BASE_URL}/${encodeURIComponent(d.slug)}`,
    createdBy: d.createdBy,
    createdAt: new Date(d.createdAt).toISOString(),
    createdAtMs: d.createdAt,
    updatedAt: new Date(d.updatedAt).toISOString(),
    updatedAtMs: d.updatedAt,
    fileUpdatedAt: new Date(d.fileUpdatedAt).toISOString(),
    fileUpdatedAtMs: d.fileUpdatedAt,
  };
}

function formatVersion(v: DownloadVersionRecord) {
  return {
    id: v.id,
    downloadId: v.downloadId,
    version: v.version,
    r2Key: v.r2Key,
    fileName: v.fileName,
    sizeBytes: v.sizeBytes,
    sizeLabel: formatSizeLabel(v.sizeBytes),
    contentType: v.contentType,
    etag: v.etag,
    sha256: v.sha256,
    publicUrl: publicUrl(v.r2Key),
    createdBy: v.createdBy,
    createdAt: new Date(v.createdAt).toISOString(),
    createdAtMs: v.createdAt,
  };
}

function decodeBase64Payload(raw: string): Buffer {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new DownloadValidationError("dataBase64 must not be empty");
  }
  const stripped = trimmed.startsWith("data:")
    ? trimmed.slice(trimmed.indexOf(",") + 1)
    : trimmed;
  const cleaned = stripped.replace(/\s+/g, "");
  if (
    cleaned.length === 0 ||
    cleaned.length % 4 === 1 ||
    !/^[A-Za-z0-9+/]*={0,2}$/.test(cleaned)
  ) {
    throw new DownloadValidationError("dataBase64 is not valid base64");
  }
  const buf = Buffer.from(cleaned, "base64");
  if (buf.byteLength === 0) {
    throw new DownloadValidationError("Decoded file payload is empty");
  }
  return buf;
}

export function createDownloadsMcpServer(actor: KanbanMcpActor): McpServer {
  const requireAdmin = (): ToolResult | null => {
    if (!isDownloadsAdminEmail(actor.userEmail)) {
      return fail(
        "Forbidden: user email is not authorized for Downloads MCP (check DOWNLOADS_ADMIN_EMAILS)",
      );
    }
    return null;
  };

  const server = new McpServer(
    { name: "potencia-downloads", version: "1.0.0" },
    {
      instructions:
        "Potencia Dashboard Downloads MCP. Manage files hosted in R2 bucket `potencia-downloads` and published on https://www.potenciaapps.com.br/downloads. " +
        "For large files (APKs, installers), call create_upload_url, upload bytes directly via HTTP PUT with the returned headers, then commit with create_download or update_download. " +
        "For small files (<= 3 MB), upload_file_base64 uploads directly and returns an uploadKey.",
    },
  );

  server.registerTool(
    "list_downloads",
    {
      description:
        "List cataloged downloads with public R2 URLs, landing page URLs, versions, and sizes.",
      inputSchema: {
        includeUnpublished: z
          .boolean()
          .default(true)
          .optional()
          .describe(
            "Whether to include unpublished entries (default true).",
          ),
      },
    },
    async ({ includeUnpublished }) => {
      const denied = requireAdmin();
      if (denied) return denied;
      if (!downloadsDbConfigured()) {
        return fail("Database storage is not configured");
      }
      try {
        const items = await listDownloads({
          includeUnpublished: includeUnpublished ?? true,
        });
        return ok({
          total: items.length,
          downloads: items.map(formatDownload),
        });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  server.registerTool(
    "get_download",
    {
      description:
        "Get full details of a single download by slug, including its recorded version history.",
      inputSchema: {
        slug: z.string().min(1).max(64).describe("Unique download slug."),
      },
    },
    async ({ slug }) => {
      const denied = requireAdmin();
      if (denied) return denied;
      if (!downloadsDbConfigured()) {
        return fail("Database storage is not configured");
      }
      try {
        const validSlug = validateSlug(slug);
        const result = await getDownloadWithVersions(validSlug);
        if (!result) {
          return fail(`Download '${validSlug}' not found`);
        }
        return ok({
          download: formatDownload(result.download),
          versions: result.versions.map(formatVersion),
        });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  server.registerTool(
    "create_upload_url",
    {
      description:
        "Generate a short-lived presigned R2 PUT URL for uploading a file directly to `downloads/<slug>/<version>/<fileName>`.",
      inputSchema: {
        slug: z.string().min(2).max(63).describe("Download slug (lowercase alphanumeric + hyphens)."),
        version: z.string().min(1).max(32).describe("Release version string (e.g. '1.0.2')."),
        fileName: z.string().min(1).max(120).describe("File name without slashes (e.g. 'potencia-1.0.2.apk')."),
        contentType: z
          .string()
          .max(120)
          .optional()
          .describe("MIME content type (inferred from extension if omitted)."),
        contentLength: z
          .number()
          .int()
          .positive()
          .optional()
          .describe("Optional expected file size in bytes (checked against DOWNLOADS_MAX_BYTES)."),
        expiresInSeconds: z
          .number()
          .int()
          .min(60)
          .max(3600)
          .default(900)
          .optional()
          .describe("Presigned URL TTL in seconds (60..3600, default 900)."),
      },
    },
    async ({
      slug,
      version,
      fileName,
      contentType,
      contentLength,
      expiresInSeconds,
    }) => {
      const denied = requireAdmin();
      if (denied) return denied;
      if (!downloadsStorageConfigured()) {
        return fail("Downloads R2 storage is not configured");
      }
      try {
        const safeSlug = validateSlug(slug);
        const safeVersion = validateVersion(version);
        const safeFileName = validateFileName(fileName);
        const resolvedContentType = resolveAndValidateContentType(
          contentType,
          safeFileName,
        );

        const maxBytes = getDownloadsMaxBytes();
        if (contentLength !== undefined && contentLength > maxBytes) {
          return fail(
            `File size ${contentLength} bytes exceeds maximum allowed size of ${maxBytes} bytes`,
          );
        }

        const key = buildDownloadKey(safeSlug, safeVersion, safeFileName);
        const contentDisposition = buildContentDisposition(safeFileName);
        const signed = await presignPut({
          key,
          contentType: resolvedContentType,
          contentDisposition,
          expiresIn: expiresInSeconds ?? 900,
        });

        const curlExample =
          `curl -f -X PUT ` +
          `-H 'Content-Type: ${signed.headers["Content-Type"]}' ` +
          `-H 'Content-Disposition: ${signed.headers["Content-Disposition"]}' ` +
          `--upload-file '${safeFileName}' ` +
          `'${signed.url}'`;

        return ok({
          key: signed.key,
          bucket: signed.bucket,
          uploadUrl: signed.url,
          method: "PUT",
          headers: signed.headers,
          expiresIn: signed.expiresIn,
          publicUrl: publicUrl(signed.key),
          curlExample,
        });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  server.registerTool(
    "create_download",
    {
      description:
        "Register a newly uploaded R2 object as a downloadable item. HEADs the object in R2 to record authoritative size, ETag, and Content-Type.",
      inputSchema: {
        slug: z.string().min(2).max(63).describe("Unique download slug."),
        title: z.string().min(1).max(200).describe("Display title shown on /downloads."),
        description: z
          .string()
          .min(1)
          .max(2000)
          .describe("Description shown on the download card."),
        platform: z
          .enum(DOWNLOAD_PLATFORMS)
          .describe("Target platform."),
        version: z.string().min(1).max(32).describe("Initial version string."),
        uploadKey: z
          .string()
          .min(1)
          .max(500)
          .describe("R2 object key returned by create_upload_url or upload_file_base64."),
        sha256: z
          .string()
          .max(64)
          .optional()
          .describe("Optional 64-char hex SHA-256 checksum of the file."),
        published: z
          .boolean()
          .default(true)
          .optional()
          .describe("Whether visible on /downloads and public API (default true)."),
        sortOrder: z
          .number()
          .int()
          .default(0)
          .optional()
          .describe("Display sort order (ascending, default 0)."),
      },
    },
    async (args) => {
      const denied = requireAdmin();
      if (denied) return denied;
      if (!downloadsDbConfigured()) {
        return fail("Database storage is not configured");
      }
      if (!downloadsStorageConfigured()) {
        return fail("Downloads R2 storage is not configured");
      }
      try {
        const safeSlug = validateSlug(args.slug);
        const safeVersion = validateVersion(args.version);
        const safePlatform = validatePlatform(args.platform);
        const safeTitle = args.title.trim();
        const safeDescription = args.description.trim();
        if (!safeTitle) return fail("title cannot be empty");
        if (!safeDescription) return fail("description cannot be empty");
        const safeSha256 = validateSha256(args.sha256);
        const safeKey = assertUploadKeyAllowed(safeSlug, args.uploadKey);
        const fileName = extractFileNameFromKey(safeKey);

        const existing = await getDownloadBySlug(safeSlug);
        if (existing) {
          return fail(
            `Download with slug '${safeSlug}' already exists; use update_download instead`,
          );
        }

        const head = await headObject(safeKey);
        if (!head.exists) {
          return fail(
            `Uploaded R2 object not found at key '${safeKey}'. Upload the file first via create_upload_url or upload_file_base64.`,
          );
        }

        const sizeBytes = head.sizeBytes ?? 0;
        const maxBytes = getDownloadsMaxBytes();
        if (sizeBytes > maxBytes) {
          return fail(
            `Uploaded object size (${sizeBytes} bytes) exceeds maximum allowed size (${maxBytes} bytes)`,
          );
        }

        const contentType =
          head.contentType?.trim() || inferContentTypeFromFileName(fileName);

        const created = await createDownload({
          slug: safeSlug,
          title: safeTitle,
          description: safeDescription,
          platform: safePlatform,
          version: safeVersion,
          r2Key: safeKey,
          fileName,
          sizeBytes,
          contentType,
          etag: head.etag ?? null,
          sha256: safeSha256,
          published: args.published ?? true,
          sortOrder: args.sortOrder ?? 0,
          createdBy: actor.userId,
        });

        return ok({
          created: true,
          download: formatDownload(created.download),
          version: formatVersion(created.version),
        });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  server.registerTool(
    "update_download",
    {
      description:
        "Update metadata, publish/unpublish, replace the file with a new version, or roll back to a previously recorded version.",
      inputSchema: {
        slug: z.string().min(2).max(63).describe("Download slug to update."),
        title: z.string().min(1).max(200).optional(),
        description: z.string().min(1).max(2000).optional(),
        platform: z.enum(DOWNLOAD_PLATFORMS).optional(),
        published: z.boolean().optional(),
        sortOrder: z.number().int().optional(),
        version: z
          .string()
          .min(1)
          .max(32)
          .optional()
          .describe("New version string (required when replacing the file via uploadKey)."),
        uploadKey: z
          .string()
          .min(1)
          .max(500)
          .optional()
          .describe("New R2 object key under downloads/<slug>/ to replace the current file."),
        allowSameVersion: z
          .boolean()
          .default(false)
          .optional()
          .describe("Explicitly allow replacing the file without bumping version (default false)."),
        sha256: z
          .string()
          .max(64)
          .nullable()
          .optional()
          .describe("Optional 64-char hex SHA-256 checksum (or null to clear)."),
        rollbackToVersion: z
          .string()
          .min(1)
          .max(32)
          .optional()
          .describe("Roll back active file to an earlier recorded version from download_versions."),
      },
    },
    async (args) => {
      const denied = requireAdmin();
      if (denied) return denied;
      if (!downloadsDbConfigured()) {
        return fail("Database storage is not configured");
      }
      try {
        const safeSlug = validateSlug(args.slug);
        const existing = await getDownloadBySlug(safeSlug);
        if (!existing) {
          return fail(`Download '${safeSlug}' not found`);
        }

        if (args.rollbackToVersion && args.uploadKey) {
          return fail(
            "Cannot provide both rollbackToVersion and uploadKey in the same update_download call",
          );
        }

        const nextTitle =
          args.title !== undefined ? args.title.trim() : undefined;
        if (nextTitle !== undefined && !nextTitle) {
          return fail("title cannot be empty");
        }
        const nextDescription =
          args.description !== undefined ? args.description.trim() : undefined;
        if (nextDescription !== undefined && !nextDescription) {
          return fail("description cannot be empty");
        }
        const nextPlatform =
          args.platform !== undefined
            ? validatePlatform(args.platform)
            : undefined;
        const parsedSha256 =
          args.sha256 !== undefined ? validateSha256(args.sha256) : undefined;

        if (args.rollbackToVersion) {
          if (!downloadsStorageConfigured()) {
            return fail("Downloads R2 storage is not configured");
          }
          const targetVersionStr = validateVersion(args.rollbackToVersion);
          const targetVersion = await findDownloadVersion(
            existing.id,
            targetVersionStr,
          );
          if (!targetVersion) {
            return fail(
              `Version '${targetVersionStr}' not found in history for download '${safeSlug}'`,
            );
          }

          const head = await headObject(targetVersion.r2Key);
          if (!head.exists) {
            return fail(
              `Cannot roll back to version '${targetVersionStr}': R2 object '${targetVersion.r2Key}' no longer exists`,
            );
          }

          const updated = await updateDownload(safeSlug, {
            title: nextTitle,
            description: nextDescription,
            platform: nextPlatform,
            published: args.published,
            sortOrder: args.sortOrder,
            file: {
              version: targetVersion.version,
              r2Key: targetVersion.r2Key,
              fileName: targetVersion.fileName,
              sizeBytes: head.sizeBytes ?? targetVersion.sizeBytes,
              contentType:
                head.contentType?.trim() || targetVersion.contentType,
              etag: head.etag ?? targetVersion.etag,
              sha256:
                parsedSha256 !== undefined ? parsedSha256 : targetVersion.sha256,
              createdBy: actor.userId,
              recordVersionRow: false,
            },
          });

          return ok({
            updated: true,
            rolledBackTo: targetVersion.version,
            download: formatDownload(updated.download),
            newVersion: null,
          });
        }

        if (args.uploadKey !== undefined) {
          if (!downloadsStorageConfigured()) {
            return fail("Downloads R2 storage is not configured");
          }
          if (!args.version) {
            return fail(
              "version is required when replacing a file with uploadKey",
            );
          }
          const nextVersion = validateVersion(args.version);
          if (nextVersion === existing.version && !args.allowSameVersion) {
            return fail(
              `Same-version file replacement rejected for version '${nextVersion}'. Bump version or set allowSameVersion: true.`,
            );
          }

          const safeKey = assertUploadKeyAllowed(safeSlug, args.uploadKey);
          const fileName = extractFileNameFromKey(safeKey);

          const head = await headObject(safeKey);
          if (!head.exists) {
            return fail(
              `Uploaded R2 object not found at key '${safeKey}'. Upload the file first via create_upload_url or upload_file_base64.`,
            );
          }

          const sizeBytes = head.sizeBytes ?? 0;
          const maxBytes = getDownloadsMaxBytes();
          if (sizeBytes > maxBytes) {
            return fail(
              `Uploaded object size (${sizeBytes} bytes) exceeds maximum allowed size (${maxBytes} bytes)`,
            );
          }

          const contentType =
            head.contentType?.trim() || inferContentTypeFromFileName(fileName);

          const updated = await updateDownload(safeSlug, {
            title: nextTitle,
            description: nextDescription,
            platform: nextPlatform,
            published: args.published,
            sortOrder: args.sortOrder,
            file: {
              version: nextVersion,
              r2Key: safeKey,
              fileName,
              sizeBytes,
              contentType,
              etag: head.etag ?? null,
              sha256: parsedSha256 ?? null,
              createdBy: actor.userId,
              recordVersionRow: true,
            },
          });

          return ok({
            updated: true,
            rolledBackTo: null,
            download: formatDownload(updated.download),
            newVersion: updated.versionRecord
              ? formatVersion(updated.versionRecord)
              : null,
          });
        }

        if (args.version !== undefined) {
          return fail(
            "Providing version requires uploadKey (or use rollbackToVersion to switch to an existing version)",
          );
        }

        const updated = await updateDownload(safeSlug, {
          title: nextTitle,
          description: nextDescription,
          platform: nextPlatform,
          published: args.published,
          sortOrder: args.sortOrder,
          sha256: parsedSha256,
        });

        return ok({
          updated: true,
          rolledBackTo: null,
          download: formatDownload(updated.download),
          newVersion: null,
        });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  server.registerTool(
    "delete_download",
    {
      description:
        "Delete a download entry and its version history from D1. Optionally deletes its R2 objects (never deletes the protected legacy APK key).",
      inputSchema: {
        slug: z.string().min(2).max(63).describe("Download slug to delete."),
        confirm: z
          .boolean()
          .describe("Must be true to confirm deletion."),
        deleteFiles: z
          .boolean()
          .default(false)
          .optional()
          .describe(
            "When true, also deletes all R2 objects referenced by this download and its versions (default false).",
          ),
      },
    },
    async ({ slug, confirm, deleteFiles }) => {
      const denied = requireAdmin();
      if (denied) return denied;
      if (!downloadsDbConfigured()) {
        return fail("Database storage is not configured");
      }
      if (confirm !== true) {
        return fail("confirm: true is required to delete a download");
      }
      try {
        const safeSlug = validateSlug(slug);
        if (deleteFiles && !downloadsStorageConfigured()) {
          return fail("Downloads R2 storage is not configured");
        }

        const removed = await deleteDownload(safeSlug);
        if (!removed) {
          return fail(`Download '${safeSlug}' not found`);
        }

        let deletedKeys: string[] = [];
        let skippedProtectedKeys: string[] = [];

        if (deleteFiles) {
          const safeToDelete: string[] = [];
          for (const key of removed.allKeys) {
            if (isLegacyApkKey(key)) {
              skippedProtectedKeys.push(key);
            } else {
              safeToDelete.push(key);
            }
          }
          if (safeToDelete.length > 0) {
            const r2Res = await deleteObjects(safeToDelete);
            deletedKeys = r2Res.deleted;
            skippedProtectedKeys = Array.from(
              new Set([...skippedProtectedKeys, ...r2Res.skippedProtected]),
            );
          }
        }

        return ok({
          deleted: true,
          slug: safeSlug,
          deletedId: removed.deleted.id,
          deletedFiles: deleteFiles === true,
          deletedKeys,
          skippedProtectedKeys,
        });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  server.registerTool(
    "upload_file_base64",
    {
      description:
        "Upload a small file (<= 3 MB raw) directly to R2 via base64 and return its uploadKey for create_download or update_download.",
      inputSchema: {
        slug: z.string().min(2).max(63).describe("Download slug."),
        version: z.string().min(1).max(32).describe("Version string."),
        fileName: z.string().min(1).max(120).describe("File name without slashes."),
        contentType: z
          .string()
          .max(120)
          .optional()
          .describe("MIME content type (inferred from extension if omitted)."),
        dataBase64: z
          .string()
          .min(1)
          .describe("Base64-encoded file bytes (raw or data URL; decoded size must be <= 3 MB)."),
      },
    },
    async ({ slug, version, fileName, contentType, dataBase64 }) => {
      const denied = requireAdmin();
      if (denied) return denied;
      if (!downloadsStorageConfigured()) {
        return fail("Downloads R2 storage is not configured");
      }
      try {
        const safeSlug = validateSlug(slug);
        const safeVersion = validateVersion(version);
        const safeFileName = validateFileName(fileName);
        const resolvedContentType = resolveAndValidateContentType(
          contentType,
          safeFileName,
        );
        const bytes = decodeBase64Payload(dataBase64);

        if (bytes.byteLength > MAX_BASE64_UPLOAD_BYTES) {
          return fail(
            `Decoded file size (${bytes.byteLength} bytes) exceeds 3 MB limit (${MAX_BASE64_UPLOAD_BYTES} bytes) for upload_file_base64. Use create_upload_url instead.`,
          );
        }

        const key = buildDownloadKey(safeSlug, safeVersion, safeFileName);
        const contentDisposition = buildContentDisposition(safeFileName);
        const uploaded = await putObject(
          key,
          bytes,
          resolvedContentType,
          contentDisposition,
        );

        return ok({
          uploadKey: uploaded.key,
          bucket: uploaded.bucket,
          fileName: safeFileName,
          sizeBytes: uploaded.sizeBytes,
          sizeLabel: formatSizeLabel(uploaded.sizeBytes),
          contentType: uploaded.contentType,
          etag: uploaded.etag,
          publicUrl: publicUrl(uploaded.key),
        });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  return server;
}
