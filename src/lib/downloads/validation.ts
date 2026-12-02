import {
  DEFAULT_DOWNLOADS_MAX_BYTES,
  DOWNLOAD_PLATFORMS,
  LEGACY_APK_KEY,
  LEGACY_APK_SLUG,
  type DownloadPlatform,
} from "./types";

export class DownloadValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DownloadValidationError";
  }
}

export const SLUG_REGEX = /^[a-z0-9][a-z0-9-]{1,62}$/;
export const VERSION_REGEX = /^[0-9A-Za-z][0-9A-Za-z._+-]{0,31}$/;
export const SHA256_REGEX = /^[0-9a-f]{64}$/i;

const EXTENSION_CONTENT_TYPES: Record<string, string> = {
  ".apk": "application/vnd.android.package-archive",
  ".ipa": "application/octet-stream",
  ".zip": "application/zip",
  ".exe": "application/vnd.microsoft.portable-executable",
  ".msi": "application/x-msi",
  ".dmg": "application/x-apple-diskimage",
  ".pkg": "application/octet-stream",
  ".deb": "application/vnd.debian.binary-package",
  ".appimage": "application/octet-stream",
  ".pdf": "application/pdf",
};

const EXTENSION_PLATFORMS: Record<string, DownloadPlatform> = {
  ".apk": "android",
  ".ipa": "ios",
  ".exe": "windows",
  ".msi": "windows",
  ".dmg": "macos",
  ".pkg": "macos",
  ".deb": "linux",
  ".appimage": "linux",
  ".zip": "other",
  ".pdf": "other",
};

const ALLOWED_CONTENT_TYPES = new Set<string>([
  "application/vnd.android.package-archive",
  "application/octet-stream",
  "application/zip",
  "application/x-zip-compressed",
  "application/vnd.microsoft.portable-executable",
  "application/x-msdownload",
  "application/x-msi",
  "application/x-apple-diskimage",
  "application/vnd.debian.binary-package",
  "application/x-debian-package",
  "application/pdf",
  "application/gzip",
  "application/x-gzip",
  "application/x-tar",
  "application/x-xz",
  "application/x-7z-compressed",
  "application/x-iso9660-image",
]);

export function isValidPlatform(value: unknown): value is DownloadPlatform {
  return (
    typeof value === "string" &&
    (DOWNLOAD_PLATFORMS as readonly string[]).includes(value)
  );
}

export function validateSlug(raw: string): string {
  const slug = raw.trim();
  if (!SLUG_REGEX.test(slug)) {
    throw new DownloadValidationError(
      `Invalid slug "${raw}": must match ^[a-z0-9][a-z0-9-]{1,62}$`,
    );
  }
  return slug;
}

export function validateVersion(raw: string): string {
  const version = raw.trim();
  if (!VERSION_REGEX.test(version)) {
    throw new DownloadValidationError(
      `Invalid version "${raw}": must match ^[0-9A-Za-z][0-9A-Za-z._+-]{0,31}$`,
    );
  }
  return version;
}

export function validateFileName(raw: string): string {
  const fileName = raw.trim();
  if (!fileName || fileName.length > 120) {
    throw new DownloadValidationError(
      "Invalid fileName: must be between 1 and 120 characters",
    );
  }
  if (
    fileName === "." ||
    fileName === ".." ||
    fileName.includes("..") ||
    fileName.includes("/") ||
    fileName.includes("\\") ||
    fileName.includes('"') ||
    /[\u0000-\u001f\u007f]/.test(fileName)
  ) {
    throw new DownloadValidationError(
      `Invalid fileName "${raw}": cannot contain slashes, "..", quotes, or control characters`,
    );
  }
  return fileName;
}

export function validatePlatform(raw: string): DownloadPlatform {
  const platform = raw.trim();
  if (!isValidPlatform(platform)) {
    throw new DownloadValidationError(
      `Invalid platform "${raw}": must be one of ${DOWNLOAD_PLATFORMS.join(", ")}`,
    );
  }
  return platform;
}

export function validateSha256(
  raw: string | null | undefined,
): string | null {
  if (raw == null) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (!SHA256_REGEX.test(trimmed)) {
    throw new DownloadValidationError(
      "Invalid sha256: must be a 64-character hexadecimal string",
    );
  }
  return trimmed.toLowerCase();
}

export function extractFileExtension(fileName: string): string {
  const idx = fileName.lastIndexOf(".");
  if (idx <= 0 || idx === fileName.length - 1) return "";
  return fileName.slice(idx).toLowerCase();
}

export function inferContentTypeFromFileName(fileName: string): string {
  const ext = extractFileExtension(fileName);
  return EXTENSION_CONTENT_TYPES[ext] ?? "application/octet-stream";
}

export function inferPlatformFromFileName(fileName: string): DownloadPlatform {
  const ext = extractFileExtension(fileName);
  return EXTENSION_PLATFORMS[ext] ?? "other";
}

export function resolveAndValidateContentType(
  contentType: string | undefined,
  fileName: string,
): string {
  const raw = contentType?.trim();
  if (!raw) {
    return inferContentTypeFromFileName(fileName);
  }
  const normalized = raw.split(";")[0]?.trim().toLowerCase() ?? "";
  if (!ALLOWED_CONTENT_TYPES.has(normalized)) {
    throw new DownloadValidationError(
      `Unsupported contentType "${raw}". Allowed types: ${Array.from(ALLOWED_CONTENT_TYPES).join(", ")}`,
    );
  }
  return normalized;
}

export function isLegacyApkKey(key: string): boolean {
  return key === LEGACY_APK_KEY;
}

export function buildDownloadKey(
  slug: string,
  version: string,
  fileName: string,
): string {
  const safeSlug = validateSlug(slug);
  const safeVersion = validateVersion(version);
  const safeFileName = validateFileName(fileName);
  return `downloads/${safeSlug}/${safeVersion}/${safeFileName}`;
}

export function assertUploadKeyAllowed(slug: string, rawKey: string): string {
  const safeSlug = validateSlug(slug);
  const key = rawKey.trim();

  if (
    !key ||
    key.startsWith("/") ||
    key.includes("\\") ||
    key.includes("..") ||
    /[\u0000-\u001f\u007f]/.test(key)
  ) {
    throw new DownloadValidationError(
      `Invalid uploadKey "${rawKey}": unsafe path`,
    );
  }

  if (key === LEGACY_APK_KEY) {
    if (safeSlug === LEGACY_APK_SLUG) {
      return key;
    }
    throw new DownloadValidationError(
      `Legacy APK key "${LEGACY_APK_KEY}" is only allowed for slug "${LEGACY_APK_SLUG}"`,
    );
  }

  const requiredPrefix = `downloads/${safeSlug}/`;
  if (!key.startsWith(requiredPrefix)) {
    throw new DownloadValidationError(
      `Invalid uploadKey "${rawKey}": must start with "${requiredPrefix}"`,
    );
  }

  const remainder = key.slice(requiredPrefix.length);
  const segments = remainder.split("/");
  if (segments.length !== 2 || !segments[0] || !segments[1]) {
    throw new DownloadValidationError(
      `Invalid uploadKey "${rawKey}": expected format "downloads/${safeSlug}/<version>/<fileName>"`,
    );
  }

  validateVersion(segments[0]);
  validateFileName(segments[1]);
  return key;
}

export function extractFileNameFromKey(key: string): string {
  const segments = key.split("/");
  const last = segments[segments.length - 1] ?? "";
  return validateFileName(last);
}

export function buildContentDisposition(fileName: string): string {
  const safe = validateFileName(fileName);
  return `attachment; filename="${safe}"`;
}

export function formatSizeLabel(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function getDownloadsMaxBytes(): number {
  const raw = process.env.DOWNLOADS_MAX_BYTES?.trim();
  if (!raw) return DEFAULT_DOWNLOADS_MAX_BYTES;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return DEFAULT_DOWNLOADS_MAX_BYTES;
  }
  return Math.floor(parsed);
}

export function getDownloadsAdminEmails(): string[] {
  const primary = process.env.DOWNLOADS_ADMIN_EMAILS?.trim();
  const source = primary || process.env.DAISY_OWNER_EMAIL?.trim() || "";
  if (!source) return [];
  return source
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter((e) => e.length > 0);
}

export function isDownloadsAdminEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  const allowed = getDownloadsAdminEmails();
  if (allowed.length === 0) return false;
  return allowed.includes(email.trim().toLowerCase());
}
