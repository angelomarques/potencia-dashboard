import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  deleteObjects,
  deriveS3CredentialsFromApiToken,
  presignPut,
  publicUrl,
  putObject,
  resetDownloadsStorageCacheForTests,
} from "../storage";
import { LEGACY_APK_KEY } from "../types";

describe("downloads R2 storage (offline presigner & legacy key guards)", () => {
  const origEnv = { ...process.env };

  beforeEach(() => {
    resetDownloadsStorageCacheForTests();
    process.env.CLOUDFLARE_ACCOUNT_ID = "0123456789abcdef0123456789abcdef";
    process.env.DOWNLOADS_R2_ACCESS_KEY_ID = "fake-access-key-id";
    process.env.DOWNLOADS_R2_SECRET_ACCESS_KEY = "fake-secret-access-key";
    process.env.DOWNLOADS_R2_BUCKET = "potencia-downloads";
    delete process.env.DOWNLOADS_R2_API_TOKEN;
    delete process.env.DOWNLOADS_R2_API_TOKEN_ID;
    delete process.env.DOWNLOADS_PUBLIC_BASE_URL;
  });

  afterEach(() => {
    resetDownloadsStorageCacheForTests();
    for (const key of Object.keys(process.env)) {
      if (!(key in origEnv)) {
        delete process.env[key];
      }
    }
    Object.assign(process.env, origEnv);
  });

  it("presignPut generates an R2 URL that signs content-type and content-disposition without network", async () => {
    const signed = await presignPut({
      key: "downloads/my-app/1.2.3/my-app-1.2.3.apk",
      contentType: "application/vnd.android.package-archive",
      contentDisposition: 'attachment; filename="my-app-1.2.3.apk"',
      expiresIn: 600,
    });

    expect(signed.bucket).toBe("potencia-downloads");
    expect(signed.expiresIn).toBe(600);
    expect(signed.headers).toEqual({
      "Content-Type": "application/vnd.android.package-archive",
      "Content-Disposition": 'attachment; filename="my-app-1.2.3.apk"',
    });

    const parsed = new URL(signed.url);
    expect(parsed.hostname).toBe(
      "potencia-downloads.0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com",
    );
    expect(parsed.pathname).toBe(
      "/downloads/my-app/1.2.3/my-app-1.2.3.apk",
    );
    expect(parsed.searchParams.get("X-Amz-Expires")).toBe("600");
    expect(parsed.searchParams.get("X-Amz-Signature")).toMatch(/^[0-9a-f]+$/);

    const signedHeaders = (parsed.searchParams.get("X-Amz-SignedHeaders") ?? "")
      .toLowerCase()
      .split(";");
    expect(signedHeaders).toContain("content-type");
    expect(signedHeaders).toContain("content-disposition");
    // Ensure WHEN_REQUIRED checksum setting does not bake CRC32 into signed headers
    expect(signedHeaders.some((h) => h.includes("checksum"))).toBe(false);
    expect(parsed.searchParams.has("x-amz-checksum-crc32")).toBe(false);
  });

  it("derives S3 credentials deterministically when DOWNLOADS_R2_API_TOKEN_ID is provided", async () => {
    const creds = await deriveS3CredentialsFromApiToken(
      "fake-cf-api-token-value",
      "fake-token-id-123",
    );
    expect(creds.accessKeyId).toBe("fake-token-id-123");
    expect(creds.secretAccessKey).toBe(
      createHash("sha256").update("fake-cf-api-token-value").digest("hex"),
    );
  });

  it("builds publicUrl from default or custom DOWNLOADS_PUBLIC_BASE_URL", () => {
    expect(publicUrl("downloads/app/1.0.0/app.apk")).toBe(
      "https://pub-26586a5abfd04c41acdf4d8edec27840.r2.dev/downloads/app/1.0.0/app.apk",
    );
    process.env.DOWNLOADS_PUBLIC_BASE_URL =
      "https://downloads.potenciaapps.com.br/";
    expect(publicUrl(LEGACY_APK_KEY)).toBe(
      "https://downloads.potenciaapps.com.br/potencia-dashboard/potencia-dashboard.apk",
    );
  });

  it("refuses to presign, overwrite, or delete the protected legacy APK key", async () => {
    await expect(
      presignPut({
        key: LEGACY_APK_KEY,
        contentType: "application/vnd.android.package-archive",
        contentDisposition: 'attachment; filename="potencia-dashboard.apk"',
      }),
    ).rejects.toThrow(/protected legacy key/i);

    await expect(
      putObject(
        LEGACY_APK_KEY,
        Buffer.from("nope"),
        "application/vnd.android.package-archive",
      ),
    ).rejects.toThrow(/protected legacy key/i);

    // Deleting only the legacy key skips it without making any network/S3 call
    const res = await deleteObjects([LEGACY_APK_KEY]);
    expect(res.deleted).toEqual([]);
    expect(res.skippedProtected).toEqual([LEGACY_APK_KEY]);
  });
});
