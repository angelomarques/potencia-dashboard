import "server-only";
import { createHash } from "node:crypto";
import {
  DeleteObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import axios from "axios";
import {
  DEFAULT_DOWNLOADS_BUCKET,
  DEFAULT_DOWNLOADS_PUBLIC_BASE_URL,
  LEGACY_APK_KEY,
} from "./types";
import { isLegacyApkKey } from "./validation";

export interface DownloadsS3Credentials {
  accessKeyId: string;
  secretAccessKey: string;
}

export interface DownloadsStorageConfig {
  accountId: string;
  bucket: string;
  endpoint: string;
  publicBaseUrl: string;
}

const verifiedTokenIdCache = new Map<string, string>();
let cachedClient: { cacheKey: string; client: S3Client } | null = null;

function envValue(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value && value.length > 0 ? value : undefined;
}

export function getDownloadsBucket(): string {
  return envValue("DOWNLOADS_R2_BUCKET") ?? DEFAULT_DOWNLOADS_BUCKET;
}

export function getDownloadsPublicBaseUrl(): string {
  return (
    envValue("DOWNLOADS_PUBLIC_BASE_URL") ?? DEFAULT_DOWNLOADS_PUBLIC_BASE_URL
  ).replace(/\/+$/, "");
}

export function publicUrl(key: string): string {
  const encodedPath = key
    .replace(/^\/+/, "")
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
  return `${getDownloadsPublicBaseUrl()}/${encodedPath}`;
}

export function downloadsStorageConfigured(): boolean {
  const accountId = envValue("CLOUDFLARE_ACCOUNT_ID");
  if (!accountId) return false;

  const hasExplicitPair = Boolean(
    envValue("DOWNLOADS_R2_ACCESS_KEY_ID") &&
      envValue("DOWNLOADS_R2_SECRET_ACCESS_KEY"),
  );
  if (hasExplicitPair) return true;

  return Boolean(envValue("DOWNLOADS_R2_API_TOKEN"));
}

export async function deriveS3CredentialsFromApiToken(
  apiToken: string,
  explicitTokenId?: string,
): Promise<DownloadsS3Credentials> {
  const secretAccessKey = createHash("sha256").update(apiToken).digest("hex");

  const providedId = explicitTokenId?.trim();
  if (providedId) {
    return { accessKeyId: providedId, secretAccessKey };
  }

  const cachedId = verifiedTokenIdCache.get(secretAccessKey);
  if (cachedId) {
    return { accessKeyId: cachedId, secretAccessKey };
  }

  const response = await axios.get<{
    success?: boolean;
    result?: { id?: string };
    errors?: Array<{ message?: string }>;
  }>("https://api.cloudflare.com/client/v4/user/tokens/verify", {
    headers: {
      Authorization: `Bearer ${apiToken}`,
    },
    timeout: 10_000,
    validateStatus: () => true,
  });

  const tokenId = response.data?.result?.id?.trim();
  if (response.status < 200 || response.status >= 300 || !response.data?.success || !tokenId) {
    const errDetail =
      response.data?.errors
        ?.map((e) => e.message)
        .filter(Boolean)
        .join("; ") || `HTTP ${response.status}`;
    throw new Error(
      `Failed to verify DOWNLOADS_R2_API_TOKEN for R2 S3 credentials (${errDetail})`,
    );
  }

  verifiedTokenIdCache.set(secretAccessKey, tokenId);
  return { accessKeyId: tokenId, secretAccessKey };
}

async function resolveStorageClient(): Promise<{
  config: DownloadsStorageConfig;
  client: S3Client;
}> {
  const accountId = envValue("CLOUDFLARE_ACCOUNT_ID");
  if (!accountId) {
    throw new Error("Missing CLOUDFLARE_ACCOUNT_ID for downloads R2 storage");
  }

  const bucket = getDownloadsBucket();
  const endpoint = `https://${accountId}.r2.cloudflarestorage.com`;
  const publicBaseUrl = getDownloadsPublicBaseUrl();

  let credentials: DownloadsS3Credentials;
  const explicitKeyId = envValue("DOWNLOADS_R2_ACCESS_KEY_ID");
  const explicitSecret = envValue("DOWNLOADS_R2_SECRET_ACCESS_KEY");

  if (explicitKeyId && explicitSecret) {
    credentials = {
      accessKeyId: explicitKeyId,
      secretAccessKey: explicitSecret,
    };
  } else {
    const apiToken = envValue("DOWNLOADS_R2_API_TOKEN");
    if (!apiToken) {
      throw new Error(
        "Downloads R2 storage is not configured (set DOWNLOADS_R2_API_TOKEN or DOWNLOADS_R2_ACCESS_KEY_ID + DOWNLOADS_R2_SECRET_ACCESS_KEY)",
      );
    }
    credentials = await deriveS3CredentialsFromApiToken(
      apiToken,
      envValue("DOWNLOADS_R2_API_TOKEN_ID"),
    );
  }

  const cacheKey = createHash("sha256")
    .update(
      `${endpoint}|${credentials.accessKeyId}|${credentials.secretAccessKey}`,
    )
    .digest("hex");

  if (cachedClient && cachedClient.cacheKey === cacheKey) {
    return {
      config: { accountId, bucket, endpoint, publicBaseUrl },
      client: cachedClient.client,
    };
  }

  const client = new S3Client({
    region: "auto",
    endpoint,
    credentials,
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });

  cachedClient = { cacheKey, client };
  return {
    config: { accountId, bucket, endpoint, publicBaseUrl },
    client,
  };
}

export async function presignPut(opts: {
  key: string;
  contentType: string;
  contentDisposition: string;
  expiresIn?: number;
}): Promise<{
  url: string;
  headers: { "Content-Type": string; "Content-Disposition": string };
  expiresIn: number;
  bucket: string;
  key: string;
}> {
  if (isLegacyApkKey(opts.key)) {
    throw new Error(
      `Refusing to presign PUT for protected legacy key: ${LEGACY_APK_KEY}`,
    );
  }

  const { config, client } = await resolveStorageClient();
  const expiresIn = Math.max(60, Math.min(3600, Math.floor(opts.expiresIn ?? 900)));

  const command = new PutObjectCommand({
    Bucket: config.bucket,
    Key: opts.key,
    ContentType: opts.contentType,
    ContentDisposition: opts.contentDisposition,
  });

  const url = await getSignedUrl(client, command, {
    expiresIn,
    signableHeaders: new Set(["content-type", "content-disposition"]),
  });

  return {
    url,
    headers: {
      "Content-Type": opts.contentType,
      "Content-Disposition": opts.contentDisposition,
    },
    expiresIn,
    bucket: config.bucket,
    key: opts.key,
  };
}

export async function headObject(key: string): Promise<{
  exists: boolean;
  sizeBytes?: number;
  contentType?: string;
  etag?: string;
}> {
  const { config, client } = await resolveStorageClient();
  try {
    const res = await client.send(
      new HeadObjectCommand({
        Bucket: config.bucket,
        Key: key,
      }),
    );
    return {
      exists: true,
      sizeBytes: res.ContentLength ?? 0,
      contentType: res.ContentType,
      etag: res.ETag ? res.ETag.replace(/^"|"$/g, "") : undefined,
    };
  } catch (err: unknown) {
    const maybe = err as {
      name?: string;
      $metadata?: { httpStatusCode?: number };
    };
    if (maybe?.name === "NotFound" || maybe?.$metadata?.httpStatusCode === 404) {
      return { exists: false };
    }
    throw err;
  }
}

export async function putObject(
  key: string,
  bytes: Uint8Array | Buffer,
  contentType: string,
  contentDisposition?: string,
): Promise<{
  bucket: string;
  key: string;
  sizeBytes: number;
  contentType: string;
  etag: string | null;
}> {
  if (isLegacyApkKey(key)) {
    throw new Error(
      `Refusing to overwrite protected legacy key: ${LEGACY_APK_KEY}`,
    );
  }

  const { config, client } = await resolveStorageClient();
  const res = await client.send(
    new PutObjectCommand({
      Bucket: config.bucket,
      Key: key,
      Body: bytes,
      ContentType: contentType,
      ContentLength: bytes.byteLength,
      ...(contentDisposition ? { ContentDisposition: contentDisposition } : {}),
    }),
  );

  return {
    bucket: config.bucket,
    key,
    sizeBytes: bytes.byteLength,
    contentType,
    etag: res.ETag ? res.ETag.replace(/^"|"$/g, "") : null,
  };
}

export async function deleteObjects(keys: string[]): Promise<{
  deleted: string[];
  skippedProtected: string[];
}> {
  const unique = Array.from(
    new Set(keys.map((k) => k.trim()).filter((k) => k.length > 0)),
  );
  const skippedProtected: string[] = [];
  const toDelete: string[] = [];

  for (const key of unique) {
    if (isLegacyApkKey(key)) {
      skippedProtected.push(key);
      continue;
    }
    toDelete.push(key);
  }

  if (toDelete.length === 0) {
    return { deleted: [], skippedProtected };
  }

  const { config, client } = await resolveStorageClient();
  const deleted: string[] = [];
  for (const key of toDelete) {
    await client.send(
      new DeleteObjectCommand({
        Bucket: config.bucket,
        Key: key,
      }),
    );
    deleted.push(key);
  }

  return { deleted, skippedProtected };
}

export function resetDownloadsStorageCacheForTests(): void {
  cachedClient = null;
  verifiedTokenIdCache.clear();
}
