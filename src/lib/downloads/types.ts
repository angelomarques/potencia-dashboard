export const DOWNLOAD_PLATFORMS = [
  "android",
  "ios",
  "windows",
  "macos",
  "linux",
  "web",
  "other",
] as const;

export type DownloadPlatform = (typeof DOWNLOAD_PLATFORMS)[number];

export const LEGACY_APK_SLUG = "potencia-dashboard";
export const LEGACY_APK_KEY = "potencia-dashboard/potencia-dashboard.apk";

export const DEFAULT_DOWNLOADS_BUCKET = "potencia-downloads";
export const DEFAULT_DOWNLOADS_PUBLIC_BASE_URL =
  "https://pub-26586a5abfd04c41acdf4d8edec27840.r2.dev";
export const DEFAULT_DOWNLOADS_MAX_BYTES = 524_288_000; // 500 MB
export const MAX_BASE64_UPLOAD_BYTES = 3 * 1024 * 1024; // 3 MB
export const LANDING_DOWNLOADS_BASE_URL =
  "https://www.potenciaapps.com.br/downloads";

export interface DownloadRecord {
  id: string;
  slug: string;
  title: string;
  description: string;
  platform: DownloadPlatform;
  version: string;
  r2Key: string;
  fileName: string;
  sizeBytes: number;
  contentType: string;
  etag: string | null;
  sha256: string | null;
  published: boolean;
  sortOrder: number;
  createdBy: string | null;
  createdAt: number;
  updatedAt: number;
  fileUpdatedAt: number;
}

export interface DownloadVersionRecord {
  id: string;
  downloadId: string;
  version: string;
  r2Key: string;
  fileName: string;
  sizeBytes: number;
  contentType: string;
  etag: string | null;
  sha256: string | null;
  createdAt: number;
  createdBy: string | null;
}

export interface PublicDownloadItem {
  slug: string;
  title: string;
  description: string;
  platform: DownloadPlatform;
  version: string;
  fileName: string;
  sizeBytes: number;
  sizeLabel: string;
  contentType: string;
  url: string;
  sha256: string | null;
  updatedAt: string;
}

export interface CreateDownloadInput {
  slug: string;
  title: string;
  description: string;
  platform: DownloadPlatform;
  version: string;
  r2Key: string;
  fileName: string;
  sizeBytes: number;
  contentType: string;
  etag: string | null;
  sha256: string | null;
  published: boolean;
  sortOrder: number;
  createdBy: string | null;
}

export interface UpdateDownloadFileReplacement {
  version: string;
  r2Key: string;
  fileName: string;
  sizeBytes: number;
  contentType: string;
  etag: string | null;
  sha256: string | null;
  createdBy: string | null;
  recordVersionRow: boolean;
}

export interface UpdateDownloadInput {
  title?: string;
  description?: string;
  platform?: DownloadPlatform;
  published?: boolean;
  sortOrder?: number;
  sha256?: string | null;
  file?: UpdateDownloadFileReplacement;
}
