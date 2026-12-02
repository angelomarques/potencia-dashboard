import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { splitSql } from "../../../../scripts/d1-migrate-lib.mjs";
import { buildSeedStatements } from "../../../../scripts/apply-downloads-migration.mjs";
import {
  createUserMcpToken,
  revokeUserMcpToken,
} from "@/lib/kanban/mcp/tokens";
import { LEGACY_APK_KEY } from "../types";
import { createDownloadsMcpServer } from "../mcp/server";
import {
  DELETE as MCP_DELETE,
  GET as MCP_GET,
  POST as MCP_POST,
} from "@/app/api/downloads/mcp/route";
import { GET as PUBLIC_GET } from "@/app/api/downloads/public/route";

const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite");

type SqliteDbInstance = {
  db: InstanceType<typeof DatabaseSync>;
  query: <T = Record<string, unknown>>(
    sql: string,
    params?: unknown[],
  ) => Promise<{ results: T[]; meta?: Record<string, unknown> }>;
  batch: (statements: { sql: string; params?: unknown[] }[]) => Promise<void>;
};

type FakeR2Object = {
  bytes: Buffer;
  contentType: string;
  contentDisposition?: string;
  etag: string;
};

const { getTestDb, setTestDb, fakeBucket } = vi.hoisted(() => {
  let dbInstance: SqliteDbInstance | null = null;
  const bucket = new Map<string, FakeR2Object>();
  return {
    getTestDb: () => dbInstance,
    setTestDb: (inst: SqliteDbInstance | null) => {
      dbInstance = inst;
    },
    fakeBucket: bucket,
  };
});

vi.mock("@/lib/db/d1-http", () => ({
  d1Query: async <T = Record<string, unknown>>(
    sql: string,
    params: unknown[] = [],
  ) => {
    const inst = getTestDb();
    if (!inst) throw new Error("Test DB not initialized");
    return inst.query<T>(sql, params);
  },
  d1Batch: async (statements: { sql: string; params?: unknown[] }[]) => {
    const inst = getTestDb();
    if (!inst) throw new Error("Test DB not initialized");
    return inst.batch(statements);
  },
}));

vi.mock("@/lib/downloads/storage", () => ({
  downloadsStorageConfigured: () => Boolean(process.env.DOWNLOADS_R2_API_TOKEN),
  getDownloadsBucket: () =>
    process.env.DOWNLOADS_R2_BUCKET || "potencia-downloads",
  publicUrl: (key: string) => {
    const base = (
      process.env.DOWNLOADS_PUBLIC_BASE_URL ||
      "https://pub-26586a5abfd04c41acdf4d8edec27840.r2.dev"
    ).replace(/\/+$/, "");
    return `${base}/${key
      .replace(/^\/+/, "")
      .split("/")
      .map((s) => encodeURIComponent(s))
      .join("/")}`;
  },
  presignPut: async (opts: {
    key: string;
    contentType: string;
    contentDisposition: string;
    expiresIn?: number;
  }) => {
    const expiresIn = opts.expiresIn ?? 900;
    const url =
      `https://fake-account.r2.cloudflarestorage.com/potencia-downloads/${opts.key}` +
      `?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Expires=${expiresIn}` +
      `&X-Amz-SignedHeaders=content-disposition%3Bcontent-type%3Bhost&X-Amz-Signature=deadbeef`;
    return {
      url,
      headers: {
        "Content-Type": opts.contentType,
        "Content-Disposition": opts.contentDisposition,
      },
      expiresIn,
      bucket: process.env.DOWNLOADS_R2_BUCKET || "potencia-downloads",
      key: opts.key,
    };
  },
  headObject: async (key: string) => {
    const obj = fakeBucket.get(key);
    if (!obj) return { exists: false };
    return {
      exists: true,
      sizeBytes: obj.bytes.byteLength,
      contentType: obj.contentType,
      etag: obj.etag,
    };
  },
  putObject: async (
    key: string,
    bytes: Uint8Array | Buffer,
    contentType: string,
    contentDisposition?: string,
  ) => {
    if (key === "potencia-dashboard/potencia-dashboard.apk") {
      throw new Error("Refusing to overwrite protected legacy key");
    }
    const buf = Buffer.from(bytes);
    const etag = createHash("md5").update(buf).digest("hex");
    fakeBucket.set(key, {
      bytes: buf,
      contentType,
      contentDisposition,
      etag,
    });
    return {
      bucket: process.env.DOWNLOADS_R2_BUCKET || "potencia-downloads",
      key,
      sizeBytes: buf.byteLength,
      contentType,
      etag,
    };
  },
  deleteObjects: async (keys: string[]) => {
    const deleted: string[] = [];
    const skippedProtected: string[] = [];
    for (const k of Array.from(new Set(keys))) {
      if (k === "potencia-dashboard/potencia-dashboard.apk") {
        skippedProtected.push(k);
        continue;
      }
      fakeBucket.delete(k);
      deleted.push(k);
    }
    return { deleted, skippedProtected };
  },
}));

function readMigration(rel: string): string[] {
  const full = path.resolve(process.cwd(), rel);
  return splitSql(readFileSync(full, "utf8"));
}

function createSqliteTestDb(): SqliteDbInstance {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");

  const migrations = [
    ...readMigration("migrations/0001_init.sql"),
    ...readMigration("migrations/0005_kanban_mcp_tokens.sql"),
    ...readMigration("migrations/0010_downloads.sql"),
  ];
  for (const stmt of migrations) {
    db.exec(stmt);
  }

  // Apply seed twice to prove idempotency
  for (const stmt of buildSeedStatements(1764623400000)) {
    db.exec(stmt);
  }
  for (const stmt of buildSeedStatements(1764623400000)) {
    db.exec(stmt);
  }

  db.prepare(
    `INSERT INTO user (id, name, email, email_verified, image, created_at, updated_at)
     VALUES (?, ?, ?, 1, NULL, ?, ?)`,
  ).run("user_admin", "Angelo", "angelo@potencia.test", 1000, 1000);

  db.prepare(
    `INSERT INTO user (id, name, email, email_verified, image, created_at, updated_at)
     VALUES (?, ?, ?, 1, NULL, ?, ?)`,
  ).run("user_guest", "Guest", "guest@potencia.test", 1000, 1000);

  const query = async <T = Record<string, unknown>>(
    sql: string,
    params: unknown[] = [],
  ): Promise<{ results: T[]; meta?: Record<string, unknown> }> => {
    const st = db.prepare(sql);
    if (st.columns().length > 0) {
      return { results: st.all(...params) as T[] };
    }
    const r = st.run(...params);
    return { results: [], meta: { changes: Number(r.changes) } };
  };

  const batch = async (
    statements: { sql: string; params?: unknown[] }[],
  ): Promise<void> => {
    db.exec("BEGIN");
    try {
      for (const s of statements) {
        const st = db.prepare(s.sql);
        const params = s.params ?? [];
        if (st.columns().length > 0) {
          st.all(...params);
        } else {
          st.run(...params);
        }
      }
      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
  };

  return { db, query, batch };
}

function seedFakeLegacyApk() {
  fakeBucket.set(LEGACY_APK_KEY, {
    bytes: Buffer.alloc(16, 1),
    contentType: "application/vnd.android.package-archive",
    etag: "4c156faa1f6aba32cca0cdabf58aaa53",
  });
}

describe("Downloads MCP server (in-memory sqlite + mocked storage)", () => {
  let testDb: SqliteDbInstance;
  let client: Client;

  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const res = await client.callTool({ name, arguments: args });
    const content =
      "content" in res && Array.isArray(res.content) ? res.content : [];
    const first = content[0] as { type?: string; text?: string } | undefined;
    const textContent = typeof first?.text === "string" ? first.text : "";
    const isError = "isError" in res ? Boolean(res.isError) : false;
    return {
      isError,
      text: textContent,
      json: isError || !textContent ? null : JSON.parse(textContent),
      structuredContent:
        "structuredContent" in res
          ? (res.structuredContent as Record<string, unknown> | undefined)
          : undefined,
    };
  };

  beforeEach(async () => {
    process.env.CLOUDFLARE_ACCOUNT_ID = "dummy-account-id";
    process.env.D1_DATABASE_ID = "dummy-database-id";
    process.env.CLOUDFLARE_API_TOKEN = "dummy-api-token";
    process.env.DOWNLOADS_R2_API_TOKEN = "dummy-r2-token";
    process.env.DOWNLOADS_ADMIN_EMAILS = "angelo@potencia.test";
    delete process.env.DAISY_OWNER_EMAIL;
    delete process.env.DOWNLOADS_MAX_BYTES;

    fakeBucket.clear();
    seedFakeLegacyApk();

    testDb = createSqliteTestDb();
    setTestDb(testDb);

    const server = createDownloadsMcpServer({
      userId: "user_admin",
      userName: "Angelo",
      userEmail: "angelo@potencia.test",
      tokenId: "kmcp_admin",
      tokenName: "Antigravity",
    });

    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);

    client = new Client({ name: "test-downloads-agent", version: "1.0.0" });
    await client.connect(clientTransport);
  });

  afterEach(async () => {
    await client.close();
    setTestDb(null);
    testDb.db.close();
    fakeBucket.clear();
  });

  it("tools/list registers all 7 expected downloads tools", async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      "create_download",
      "create_upload_url",
      "delete_download",
      "get_download",
      "list_downloads",
      "update_download",
      "upload_file_base64",
    ]);
  });

  it("includes the idempotently seeded potencia-dashboard APK row and version", async () => {
    const list = await call("list_downloads");
    expect(list.isError).toBe(false);
    expect(list.json.total).toBe(1);
    expect(list.json.downloads[0].slug).toBe("potencia-dashboard");
    expect(list.json.downloads[0].version).toBe("1.0.1");
    expect(list.json.downloads[0].sizeLabel).toBe("30.7 MB");
    expect(list.json.downloads[0].r2Key).toBe(LEGACY_APK_KEY);

    const detail = await call("get_download", { slug: "potencia-dashboard" });
    expect(detail.isError).toBe(false);
    expect(detail.json.versions).toHaveLength(1);
    expect(detail.json.versions[0].version).toBe("1.0.1");
  });

  it("rejects invalid slugs, versions, file names, content types, key prefixes, and missing R2 objects", async () => {
    const badSlug = await call("create_upload_url", {
      slug: "Bad_Slug!",
      version: "1.0.0",
      fileName: "app.apk",
    });
    expect(badSlug.isError).toBe(true);

    const badFile = await call("create_upload_url", {
      slug: "good-slug",
      version: "1.0.0",
      fileName: "../evil.apk",
    });
    expect(badFile.isError).toBe(true);

    const badMime = await call("create_upload_url", {
      slug: "good-slug",
      version: "1.0.0",
      fileName: "page.bin",
      contentType: "text/html",
    });
    expect(badMime.isError).toBe(true);

    const tooBig = await call("create_upload_url", {
      slug: "good-slug",
      version: "1.0.0",
      fileName: "huge.apk",
      contentLength: 900_000_000,
    });
    expect(tooBig.isError).toBe(true);

    // Key prefix mismatch (trying to reference another slug's key)
    const crossSlug = await call("create_download", {
      slug: "my-tool",
      title: "My Tool",
      description: "Desc",
      platform: "linux",
      version: "1.0.0",
      uploadKey: "downloads/other-tool/1.0.0/tool.deb",
    });
    expect(crossSlug.isError).toBe(true);
    expect(crossSlug.text).toContain("downloads/my-tool/");

    // Missing object in R2
    const missingObj = await call("create_download", {
      slug: "my-tool",
      title: "My Tool",
      description: "Desc",
      platform: "linux",
      version: "1.0.0",
      uploadKey: "downloads/my-tool/1.0.0/tool.deb",
    });
    expect(missingObj.isError).toBe(true);
    expect(missingObj.text).toContain("not found");
  });

  it("executes full lifecycle: presign -> create -> replace+bump -> same-version reject -> unpublish -> rollback -> delete", async () => {
    // 1. Presign upload for v1.0.0
    const presign1 = await call("create_upload_url", {
      slug: "potencia-cli",
      version: "1.0.0",
      fileName: "potencia-cli-1.0.0.zip",
    });
    expect(presign1.isError).toBe(false);
    expect(presign1.json.key).toBe(
      "downloads/potencia-cli/1.0.0/potencia-cli-1.0.0.zip",
    );
    expect(presign1.json.headers["Content-Type"]).toBe("application/zip");
    expect(presign1.json.headers["Content-Disposition"]).toBe(
      'attachment; filename="potencia-cli-1.0.0.zip"',
    );
    expect(presign1.json.uploadUrl).toContain("content-type");

    // Simulate client PUT to R2
    const v1Bytes = Buffer.from("zip-bytes-version-1");
    fakeBucket.set(presign1.json.key, {
      bytes: v1Bytes,
      contentType: "application/zip",
      etag: "etag-v1",
    });

    // 2. Create download (reads authoritative size/etag/contentType from R2)
    const created = await call("create_download", {
      slug: "potencia-cli",
      title: "Potencia CLI",
      description: "Command line utility",
      platform: "macos",
      version: "1.0.0",
      uploadKey: presign1.json.key,
    });
    expect(created.isError).toBe(false);
    expect(created.structuredContent).toBeDefined();
    expect(created.json.download.sizeBytes).toBe(v1Bytes.byteLength);
    expect(created.json.download.etag).toBe("etag-v1");
    expect(created.json.download.contentType).toBe("application/zip");
    expect(created.json.download.landingUrl).toBe(
      "https://www.potenciaapps.com.br/downloads/potencia-cli",
    );
    expect(typeof created.json.download.createdAt).toBe("string");
    expect(typeof created.json.download.createdAtMs).toBe("number");
    expect(typeof created.json.download.fileUpdatedAt).toBe("string");
    expect(typeof created.json.download.fileUpdatedAtMs).toBe("number");

    // Public API includes it
    const pub1 = await PUBLIC_GET();
    expect(pub1.status).toBe(200);
    expect(pub1.headers.get("Cache-Control")).toBe(
      "public, s-maxage=30, stale-while-revalidate=300",
    );
    const pub1Json = await pub1.json();
    expect(
      pub1Json.downloads.some(
        (d: { slug: string }) => d.slug === "potencia-cli",
      ),
    ).toBe(true);

    // 3. Upload v2.0.0 via upload_file_base64
    const v2Bytes = Buffer.from("zip-bytes-version-2-larger-payload");
    const up2 = await call("upload_file_base64", {
      slug: "potencia-cli",
      version: "2.0.0",
      fileName: "potencia-cli-2.0.0.zip",
      dataBase64: v2Bytes.toString("base64"),
    });
    expect(up2.isError).toBe(false);
    expect(up2.json.uploadKey).toBe(
      "downloads/potencia-cli/2.0.0/potencia-cli-2.0.0.zip",
    );

    // 4. Replace file + bump version to 2.0.0
    const bumped = await call("update_download", {
      slug: "potencia-cli",
      version: "2.0.0",
      uploadKey: up2.json.uploadKey,
      description: "Updated CLI v2",
    });
    expect(bumped.isError).toBe(false);
    expect(bumped.json.download.version).toBe("2.0.0");
    expect(bumped.json.download.sizeBytes).toBe(v2Bytes.byteLength);
    expect(bumped.json.download.description).toBe("Updated CLI v2");

    // 5. Same-version replace rejected without allowSameVersion: true
    const sameVersionRejected = await call("update_download", {
      slug: "potencia-cli",
      version: "2.0.0",
      uploadKey: up2.json.uploadKey,
    });
    expect(sameVersionRejected.isError).toBe(true);
    expect(sameVersionRejected.text).toMatch(/same-version/i);

    // Same-version replace allowed with allowSameVersion: true
    const sameVersionOk = await call("update_download", {
      slug: "potencia-cli",
      version: "2.0.0",
      uploadKey: up2.json.uploadKey,
      allowSameVersion: true,
    });
    expect(sameVersionOk.isError).toBe(false);

    // 6. Unpublish -> excluded from public API, still in list_downloads
    const unpub = await call("update_download", {
      slug: "potencia-cli",
      published: false,
    });
    expect(unpub.isError).toBe(false);
    expect(unpub.json.download.published).toBe(false);

    const pub2Json = await (await PUBLIC_GET()).json();
    expect(
      pub2Json.downloads.some(
        (d: { slug: string }) => d.slug === "potencia-cli",
      ),
    ).toBe(false);

    const listAll = await call("list_downloads", { includeUnpublished: true });
    expect(
      listAll.json.downloads.some(
        (d: { slug: string }) => d.slug === "potencia-cli",
      ),
    ).toBe(true);

    // 7. Rollback to 1.0.0
    const rolledBack = await call("update_download", {
      slug: "potencia-cli",
      rollbackToVersion: "1.0.0",
    });
    expect(rolledBack.isError).toBe(false);
    expect(rolledBack.json.rolledBackTo).toBe("1.0.0");
    expect(rolledBack.json.download.version).toBe("1.0.0");
    expect(rolledBack.json.download.r2Key).toBe(presign1.json.key);

    // 8. Delete requires confirm: true
    const delUnconfirmed = await call("delete_download", {
      slug: "potencia-cli",
      confirm: false,
    });
    expect(delUnconfirmed.isError).toBe(true);

    const delOk = await call("delete_download", {
      slug: "potencia-cli",
      confirm: true,
      deleteFiles: true,
    });
    expect(delOk.isError).toBe(false);
    expect(delOk.json.deleted).toBe(true);
    expect(delOk.json.deletedKeys).toContain(presign1.json.key);
    expect(delOk.json.deletedKeys).toContain(up2.json.uploadKey);
    expect(fakeBucket.has(presign1.json.key)).toBe(false);
    expect(fakeBucket.has(up2.json.uploadKey)).toBe(false);
  });

  it("upload_file_base64 rejects payloads exceeding 3 MB", async () => {
    const big = Buffer.alloc(3 * 1024 * 1024 + 10, 0x41).toString("base64");
    const res = await call("upload_file_base64", {
      slug: "big-test",
      version: "1.0.0",
      fileName: "big.zip",
      dataBase64: big,
    });
    expect(res.isError).toBe(true);
    expect(res.text).toMatch(/3 MB/i);
  });

  it("delete_download with deleteFiles:true NEVER deletes the protected legacy APK key", async () => {
    expect(fakeBucket.has(LEGACY_APK_KEY)).toBe(true);
    const del = await call("delete_download", {
      slug: "potencia-dashboard",
      confirm: true,
      deleteFiles: true,
    });
    expect(del.isError).toBe(false);
    expect(del.json.deletedKeys).not.toContain(LEGACY_APK_KEY);
    expect(del.json.skippedProtectedKeys).toContain(LEGACY_APK_KEY);
    // Legacy APK object is still intact in R2!
    expect(fakeBucket.has(LEGACY_APK_KEY)).toBe(true);
  });

  it("tool-level admin gate rejects non-admin actor even on direct server invocation", async () => {
    const nonAdminServer = createDownloadsMcpServer({
      userId: "user_guest",
      userName: "Guest",
      userEmail: "guest@potencia.test",
      tokenId: "kmcp_guest",
      tokenName: "Guest",
    });
    const [ct, st] = InMemoryTransport.createLinkedPair();
    await nonAdminServer.connect(st);
    const guestClient = new Client({ name: "guest-agent", version: "1.0.0" });
    await guestClient.connect(ct);
    try {
      const res = await guestClient.callTool({
        name: "list_downloads",
        arguments: {},
      });
      expect("isError" in res && res.isError).toBe(true);
    } finally {
      await guestClient.close();
    }
  });
});

describe("Downloads MCP HTTP route auth (401 / 403 / 405 / fail-closed)", () => {
  let testDb: SqliteDbInstance;

  beforeEach(() => {
    process.env.CLOUDFLARE_ACCOUNT_ID = "dummy-account-id";
    process.env.D1_DATABASE_ID = "dummy-database-id";
    process.env.CLOUDFLARE_API_TOKEN = "dummy-api-token";
    process.env.DOWNLOADS_R2_API_TOKEN = "dummy-r2-token";
    process.env.DOWNLOADS_ADMIN_EMAILS = "angelo@potencia.test";
    delete process.env.DAISY_OWNER_EMAIL;

    fakeBucket.clear();
    seedFakeLegacyApk();

    testDb = createSqliteTestDb();
    setTestDb(testDb);
  });

  afterEach(() => {
    setTestDb(null);
    testDb.db.close();
    fakeBucket.clear();
  });

  it("returns 401 without token or with revoked token", async () => {
    const noAuthReq = new Request("http://localhost:3000/api/downloads/mcp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", method: "tools/list", id: 1 }),
    });
    const res1 = await MCP_POST(noAuthReq);
    expect(res1.status).toBe(401);
    expect(res1.headers.get("WWW-Authenticate")).toBe(
      'Bearer realm="downloads-mcp"',
    );
    expect(res1.headers.get("Cache-Control")).toBe("no-store");

    const created = await createUserMcpToken("user_admin", "Revokable");
    await revokeUserMcpToken("user_admin", created.record.id);

    const revokedReq = new Request("http://localhost:3000/api/downloads/mcp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        Authorization: `Bearer ${created.token}`,
      },
      body: JSON.stringify({ jsonrpc: "2.0", method: "tools/list", id: 2 }),
    });
    const res2 = await MCP_POST(revokedReq);
    expect(res2.status).toBe(401);
  });

  it("returns 403 for authenticated non-admin user and fails closed when admin env vars are empty", async () => {
    const guestTok = await createUserMcpToken("user_guest", "Guest Token");
    const guestReq = new Request("http://localhost:3000/api/downloads/mcp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        Authorization: `Bearer ${guestTok.token}`,
      },
      body: JSON.stringify({ jsonrpc: "2.0", method: "tools/list", id: 1 }),
    });
    const guestRes = await MCP_POST(guestReq);
    expect(guestRes.status).toBe(403);
    const guestJson = await guestRes.json();
    expect(guestJson.error.message).toBe("forbidden");

    // Fail closed when both DOWNLOADS_ADMIN_EMAILS and DAISY_OWNER_EMAIL are unset
    delete process.env.DOWNLOADS_ADMIN_EMAILS;
    delete process.env.DAISY_OWNER_EMAIL;
    const adminTok = await createUserMcpToken("user_admin", "Admin Token");
    const closedReq = new Request("http://localhost:3000/api/downloads/mcp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        Authorization: `Bearer ${adminTok.token}`,
      },
      body: JSON.stringify({ jsonrpc: "2.0", method: "tools/list", id: 2 }),
    });
    const closedRes = await MCP_POST(closedReq);
    expect(closedRes.status).toBe(403);

    // Fallback to DAISY_OWNER_EMAIL works
    process.env.DAISY_OWNER_EMAIL = "angelo@potencia.test";
    const okReq = new Request("http://localhost:3000/api/downloads/mcp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        Authorization: `Bearer ${adminTok.token}`,
      },
      body: JSON.stringify({ jsonrpc: "2.0", method: "tools/list", id: 3 }),
    });
    const okRes = await MCP_POST(okReq);
    expect(okRes.status).toBe(200);
  });

  it("returns 405 Method Not Allowed for GET and DELETE on /api/downloads/mcp", async () => {
    const adminTok = await createUserMcpToken("user_admin", "Method Test");

    const getRes = await MCP_GET(
      new Request("http://localhost:3000/api/downloads/mcp", {
        method: "GET",
        headers: { Authorization: `Bearer ${adminTok.token}` },
      }),
    );
    expect(getRes.status).toBe(405);
    expect(getRes.headers.get("Allow")).toBe("POST");

    const delRes = await MCP_DELETE(
      new Request("http://localhost:3000/api/downloads/mcp", {
        method: "DELETE",
        headers: { Authorization: `Bearer ${adminTok.token}` },
      }),
    );
    expect(delRes.status).toBe(405);
  });
});
