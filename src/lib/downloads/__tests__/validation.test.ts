import { afterEach, describe, expect, it } from "vitest";
import { LEGACY_APK_KEY, LEGACY_APK_SLUG } from "../types";
import {
  assertUploadKeyAllowed,
  buildContentDisposition,
  buildDownloadKey,
  DownloadValidationError,
  formatSizeLabel,
  getDownloadsAdminEmails,
  inferContentTypeFromFileName,
  inferPlatformFromFileName,
  isDownloadsAdminEmail,
  resolveAndValidateContentType,
  validateFileName,
  validatePlatform,
  validateSha256,
  validateSlug,
  validateVersion,
} from "../validation";

describe("downloads validation helpers", () => {
  const savedAdmin = process.env.DOWNLOADS_ADMIN_EMAILS;
  const savedDaisy = process.env.DAISY_OWNER_EMAIL;

  afterEach(() => {
    if (savedAdmin === undefined) delete process.env.DOWNLOADS_ADMIN_EMAILS;
    else process.env.DOWNLOADS_ADMIN_EMAILS = savedAdmin;
    if (savedDaisy === undefined) delete process.env.DAISY_OWNER_EMAIL;
    else process.env.DAISY_OWNER_EMAIL = savedDaisy;
  });

  it("validates slugs against ^[a-z0-9][a-z0-9-]{1,62}$", () => {
    expect(validateSlug("potencia-dashboard")).toBe("potencia-dashboard");
    expect(validateSlug("ab")).toBe("ab");
    expect(validateSlug("app-2026-v1")).toBe("app-2026-v1");

    for (const bad of [
      "",
      "a",
      "-leading-hyphen",
      "UpperCase",
      "has_underscore",
      "has space",
      "a/b",
      "a".repeat(64),
    ]) {
      expect(() => validateSlug(bad)).toThrow(DownloadValidationError);
    }
  });

  it("validates versions against ^[0-9A-Za-z][0-9A-Za-z._+-]{0,31}$", () => {
    expect(validateVersion("1.0.1")).toBe("1.0.1");
    expect(validateVersion("2.0.0-beta.1+build42")).toBe(
      "2.0.0-beta.1+build42",
    );
    expect(validateVersion("v1")).toBe("v1");

    for (const bad of [
      "",
      ".1.0",
      "-1.0",
      "1.0/2",
      "1.0 2",
      "v".repeat(33),
    ]) {
      expect(() => validateVersion(bad)).toThrow(DownloadValidationError);
    }
  });

  it("validates file names and rejects path traversal, slashes, quotes, and control chars", () => {
    expect(validateFileName("potencia-1.0.2.apk")).toBe("potencia-1.0.2.apk");
    expect(validateFileName("My App (x64).dmg")).toBe("My App (x64).dmg");

    for (const bad of [
      "",
      ".",
      "..",
      "../evil.apk",
      "foo/bar.apk",
      "foo\\bar.apk",
      'bad"quote.apk',
      "ctrl\x00char.apk",
      "ctrl\nchar.apk",
      "a".repeat(121),
    ]) {
      expect(() => validateFileName(bad)).toThrow(DownloadValidationError);
    }
  });

  it("validates platform enum and optional sha256", () => {
    expect(validatePlatform("android")).toBe("android");
    expect(validatePlatform("macos")).toBe("macos");
    expect(() => validatePlatform("symbian")).toThrow(DownloadValidationError);

    expect(validateSha256(undefined)).toBeNull();
    expect(validateSha256("")).toBeNull();
    const hex = "A".repeat(64);
    expect(validateSha256(hex)).toBe("a".repeat(64));
    expect(() => validateSha256("not-a-sha256")).toThrow(
      DownloadValidationError,
    );
  });

  it("infers content type & platform and enforces allowlist", () => {
    expect(inferContentTypeFromFileName("app.apk")).toBe(
      "application/vnd.android.package-archive",
    );
    expect(inferPlatformFromFileName("app.apk")).toBe("android");
    expect(inferPlatformFromFileName("installer.dmg")).toBe("macos");
    expect(inferPlatformFromFileName("tool.AppImage")).toBe("linux");
    expect(inferContentTypeFromFileName("manual.pdf")).toBe("application/pdf");

    expect(resolveAndValidateContentType(undefined, "release.zip")).toBe(
      "application/zip",
    );
    expect(
      resolveAndValidateContentType("application/octet-stream", "x.bin"),
    ).toBe("application/octet-stream");

    for (const dangerous of [
      "text/html",
      "image/svg+xml",
      "application/javascript",
    ]) {
      expect(() =>
        resolveAndValidateContentType(dangerous, "payload.bin"),
      ).toThrow(DownloadValidationError);
    }
  });

  it("enforces key prefix downloads/<slug>/<version>/<fileName> and legacy APK rule", () => {
    expect(buildDownloadKey("my-app", "1.0.0", "my-app.apk")).toBe(
      "downloads/my-app/1.0.0/my-app.apk",
    );
    expect(
      assertUploadKeyAllowed("my-app", "downloads/my-app/1.0.0/my-app.apk"),
    ).toBe("downloads/my-app/1.0.0/my-app.apk");

    // Legacy APK key is accepted only for the seeded legacy slug
    expect(assertUploadKeyAllowed(LEGACY_APK_SLUG, LEGACY_APK_KEY)).toBe(
      LEGACY_APK_KEY,
    );
    expect(() => assertUploadKeyAllowed("other-app", LEGACY_APK_KEY)).toThrow(
      DownloadValidationError,
    );

    // Cross-slug and traversal keys rejected
    expect(() =>
      assertUploadKeyAllowed("my-app", "downloads/other-app/1.0.0/file.zip"),
    ).toThrow(DownloadValidationError);
    expect(() =>
      assertUploadKeyAllowed("my-app", "downloads/my-app/../evil/file.zip"),
    ).toThrow(DownloadValidationError);
    expect(() =>
      assertUploadKeyAllowed("my-app", "downloads/my-app/1.0.0/sub/file.zip"),
    ).toThrow(DownloadValidationError);
  });

  it("formats sizeLabel and Content-Disposition", () => {
    expect(formatSizeLabel(32_176_031)).toBe("30.7 MB");
    expect(formatSizeLabel(512)).toBe("512 B");
    expect(formatSizeLabel(2048)).toBe("2.0 KB");
    expect(formatSizeLabel(2 * 1024 * 1024 * 1024)).toBe("2.00 GB");
    expect(buildContentDisposition("app-1.0.2.apk")).toBe(
      'attachment; filename="app-1.0.2.apk"',
    );
  });

  it("enforces admin email allowlist with DAISY_OWNER_EMAIL fallback and fails closed", () => {
    delete process.env.DOWNLOADS_ADMIN_EMAILS;
    delete process.env.DAISY_OWNER_EMAIL;
    expect(getDownloadsAdminEmails()).toEqual([]);
    expect(isDownloadsAdminEmail("angelo@example.com")).toBe(false);

    process.env.DAISY_OWNER_EMAIL = "owner@potencia.test";
    expect(isDownloadsAdminEmail("OWNER@potencia.test")).toBe(true);
    expect(isDownloadsAdminEmail("other@potencia.test")).toBe(false);

    process.env.DOWNLOADS_ADMIN_EMAILS =
      "admin1@potencia.test, admin2@potencia.test";
    expect(isDownloadsAdminEmail("admin1@potencia.test")).toBe(true);
    expect(isDownloadsAdminEmail("admin2@potencia.test")).toBe(true);
    expect(isDownloadsAdminEmail("owner@potencia.test")).toBe(false);
  });
});
