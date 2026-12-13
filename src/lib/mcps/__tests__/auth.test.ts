import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { splitSql } from "../../../../scripts/d1-migrate-lib.mjs";
import { clearMemoryRateLimits } from "@/lib/daisy/ratelimit";
import {
  createUserMcpToken,
  revokeUserMcpToken,
} from "@/lib/kanban/mcp/tokens";
import {
  authenticateDaisyMcpRequest,
  authenticateOwnerMcpRequest,
  isPersonalMcpTokenHeader,
  sanitizeDaisyAgentName,
} from "../auth";
import { POST as ANALYTICS_POST } from "@/app/api/analytics/mcp/route";
import { POST as FINANCE_POST } from "@/app/api/finance/mcp/route";
import { POST as DAISY_POST } from "@/app/api/mcp/route";

const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite");

type SqliteDbInstance = {
  db: InstanceType<typeof DatabaseSync>;
  query: <T = Record<string, unknown>>(
    sql: string,
    params?: unknown[],
  ) => Promise<{ results: T[]; meta?: Record<string, unknown> }>;
  batch: (statements: { sql: string; params?: unknown[] }[]) => Promise<void>;
};

const { getTestDb, setTestDb, mockEnv } = vi.hoisted(() => {
  let dbInstance: SqliteDbInstance | null = null;
  const envState: {
    FINANCE_MCP_TOKEN: string | undefined;
    FINANCE_MCP_OWNER_EMAIL: string | undefined;
    ANALYTICS_MCP_TOKEN: string | undefined;
    ANALYTICS_MCP_OWNER_EMAIL: string | undefined;
    DAISY_MCP_TOKENS: string | undefined;
    DAISY_OWNER_EMAIL: string | undefined;
    UPSTASH_REDIS_REST_URL: string | undefined;
    UPSTASH_REDIS_REST_TOKEN: string | undefined;
  } = {
    FINANCE_MCP_TOKEN: undefined,
    FINANCE_MCP_OWNER_EMAIL: undefined,
    ANALYTICS_MCP_TOKEN: undefined,
    ANALYTICS_MCP_OWNER_EMAIL: undefined,
    DAISY_MCP_TOKENS: undefined,
    DAISY_OWNER_EMAIL: undefined,
    UPSTASH_REDIS_REST_URL: undefined,
    UPSTASH_REDIS_REST_TOKEN: undefined,
  };
  return {
    getTestDb: () => dbInstance,
    setTestDb: (inst: SqliteDbInstance | null) => {
      dbInstance = inst;
    },
    mockEnv: envState,
  };
});

vi.mock("@/env", () => ({
  env: mockEnv,
}));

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

function readMigration(rel: string): string[] {
  return splitSql(readFileSync(path.resolve(process.cwd(), rel), "utf8"));
}

function createSqliteTestDb(): SqliteDbInstance {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  for (const stmt of [
    ...readMigration("migrations/0001_init.sql"),
    ...readMigration("migrations/0003_daisy.sql"),
    ...readMigration("migrations/0004_daisy_sketch_scope.sql"),
    ...readMigration("migrations/0005_kanban_mcp_tokens.sql"),
    ...readMigration("migrations/0007_video_editor.sql"),
    ...readMigration("migrations/0009_finance.sql"),
    ...readMigration("migrations/0011_finance_hierarchy.sql"),
    ...readMigration("migrations/0012_finance_project_incomes.sql"),
    ...readMigration("migrations/0012_social_analytics.sql"),
  ]) {
    db.exec(stmt);
  }

  const insertUser = db.prepare(
    `INSERT INTO user (id, name, email, email_verified, image, created_at, updated_at)
     VALUES (?, ?, ?, 1, NULL, ?, ?)`,
  );
  insertUser.run("user_owner", "Angelo", "owner@potencia.test", 1, 1);
  insertUser.run("user_guest", "Guest", "guest@potencia.test", 1, 1);

  const query = async <T = Record<string, unknown>>(
    sql: string,
    params: unknown[] = [],
  ) => {
    const st = db.prepare(sql);
    if (st.columns().length > 0) {
      return { results: st.all(...(params as never[])) as T[] };
    }
    const run = st.run(...(params as never[]));
    return { results: [] as T[], meta: { changes: Number(run.changes) } };
  };

  const batch = async (
    statements: { sql: string; params?: unknown[] }[],
  ) => {
    db.exec("BEGIN");
    try {
      for (const statement of statements) {
        await query(statement.sql, statement.params ?? []);
      }
      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
  };

  return { db, query, batch };
}

function mcpListToolsRequest(url: string, token?: string): Request {
  return new Request(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/list",
      params: {},
    }),
  });
}

function mcpCallToolRequest(
  url: string,
  token: string,
  name: string,
  args: Record<string, unknown>,
): Request {
  return new Request(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name, arguments: args },
    }),
  });
}

describe("unified MCP auth helpers", () => {
  it("detects personal kbn_ Bearer headers case-insensitively", () => {
    expect(isPersonalMcpTokenHeader("Bearer kbn_abcdef1234567890")).toBe(true);
    expect(isPersonalMcpTokenHeader("bearer kbn_abcdef1234567890")).toBe(true);
    expect(isPersonalMcpTokenHeader("  BEARER   kbn_token  ")).toBe(true);
    expect(isPersonalMcpTokenHeader("Bearer legacy_secret_token")).toBe(false);
    expect(isPersonalMcpTokenHeader("Basic kbn_abcdef1234567890")).toBe(false);
    expect(isPersonalMcpTokenHeader("Bearer ")).toBe(false);
    expect(isPersonalMcpTokenHeader(null)).toBe(false);
  });

  it("sanitizes token names into valid Daisy agent slugs", () => {
    const validPattern = /^[a-z0-9][a-z0-9_-]{0,31}$/i;
    const cases: [string, string][] = [
      ["Cursor Routine Agent", "cursor-routine-agent"],
      ["  Antigravity! ", "antigravity"],
      ["my_agent_01", "my-agent-01"],
      ["___---!!!", "agent"],
      ["", "agent"],
      ["a".repeat(40), "a".repeat(32)],
      [`${"a".repeat(31)}-b`, "a".repeat(31)],
    ];

    for (const [input, expected] of cases) {
      const result = sanitizeDaisyAgentName(input);
      expect(result).toBe(expected);
      expect(result).toMatch(validPattern);
    }
  });
});

describe("unified kbn_ token & legacy fallback across Finance, Analytics, and Daisy routes", () => {
  let testDb: SqliteDbInstance;
  const envBackup = {
    CLOUDFLARE_ACCOUNT_ID: process.env.CLOUDFLARE_ACCOUNT_ID,
    D1_DATABASE_ID: process.env.D1_DATABASE_ID,
    CLOUDFLARE_API_TOKEN: process.env.CLOUDFLARE_API_TOKEN,
    DAISY_OWNER_EMAIL: process.env.DAISY_OWNER_EMAIL,
    VERCEL_ENV: process.env.VERCEL_ENV,
  };

  beforeEach(() => {
    process.env.CLOUDFLARE_ACCOUNT_ID = "acct";
    process.env.D1_DATABASE_ID = "db";
    process.env.CLOUDFLARE_API_TOKEN = "token";
    delete process.env.DAISY_OWNER_EMAIL;
    delete process.env.VERCEL_ENV;

    clearMemoryRateLimits();
    mockEnv.FINANCE_MCP_TOKEN = undefined;
    mockEnv.FINANCE_MCP_OWNER_EMAIL = undefined;
    mockEnv.ANALYTICS_MCP_TOKEN = undefined;
    mockEnv.ANALYTICS_MCP_OWNER_EMAIL = undefined;
    mockEnv.DAISY_MCP_TOKENS = undefined;
    mockEnv.DAISY_OWNER_EMAIL = undefined;

    testDb = createSqliteTestDb();
    setTestDb(testDb);
  });

  afterEach(() => {
    setTestDb(null);
    testDb.db.close();
    process.env.CLOUDFLARE_ACCOUNT_ID = envBackup.CLOUDFLARE_ACCOUNT_ID;
    process.env.D1_DATABASE_ID = envBackup.D1_DATABASE_ID;
    process.env.CLOUDFLARE_API_TOKEN = envBackup.CLOUDFLARE_API_TOKEN;
    process.env.DAISY_OWNER_EMAIL = envBackup.DAISY_OWNER_EMAIL;
    process.env.VERCEL_ENV = envBackup.VERCEL_ENV;
  });

  it("authenticates Finance, Analytics, and Daisy with the exact same kbn_ token and attributes Daisy agent slug", async () => {
    mockEnv.DAISY_OWNER_EMAIL = "owner@potencia.test";
    const { token } = await createUserMcpToken(
      "user_owner",
      "Cursor Routine Agent",
    );

    const financeRes = await FINANCE_POST(
      mcpListToolsRequest("http://localhost/api/finance/mcp", token),
    );
    expect(financeRes.status).toBe(200);
    const financeJson = (await financeRes.json()) as {
      result?: { tools?: { name: string }[] };
    };
    expect(financeJson.result?.tools?.length).toBe(23);

    const analyticsRes = await ANALYTICS_POST(
      mcpListToolsRequest("http://localhost/api/analytics/mcp", token),
    );
    expect(analyticsRes.status).toBe(200);
    const analyticsJson = (await analyticsRes.json()) as {
      result?: { tools?: { name: string }[] };
    };
    expect(analyticsJson.result?.tools?.length).toBe(11);

    const daisyRes = await DAISY_POST(
      mcpListToolsRequest("http://localhost/api/mcp", token),
    );
    expect(daisyRes.status).toBe(200);
    const daisyJson = (await daisyRes.json()) as {
      result?: { tools?: { name: string }[] };
    };
    expect(daisyJson.result?.tools?.length).toBe(6);

    const daisyPostMsg = await DAISY_POST(
      mcpCallToolRequest("http://localhost/api/mcp", token, "post_message", {
        projectId: "proj_1",
        body: "Hello from unified token",
        idempotencyKey: "msg_1",
      }),
    );
    expect(daisyPostMsg.status).toBe(200);
    const msgRow = testDb.db
      .prepare("SELECT id, body FROM daisy_messages WHERE project_id = ?")
      .get("proj_1") as { id: string; body: string } | undefined;
    expect(msgRow).toEqual({
      id: "mcp_cursor-routine-agent_msg_1",
      body: "[cursor-routine-agent] Hello from unified token",
    });
  });

  it("enforces Daisy owner email (403 without WWW-Authenticate for non-owner and fail-closed prod) while allowing non-owner personal scopes on Finance & Analytics", async () => {
    mockEnv.DAISY_OWNER_EMAIL = "owner@potencia.test";
    const guestTok = await createUserMcpToken("user_guest", "Guest Agent");

    const daisyForbidden = await DAISY_POST(
      mcpListToolsRequest("http://localhost/api/mcp", guestTok.token),
    );
    expect(daisyForbidden.status).toBe(403);
    expect(daisyForbidden.headers.get("WWW-Authenticate")).toBeNull();
    expect(daisyForbidden.headers.get("Cache-Control")).toBe("no-store");
    expect(
      ((await daisyForbidden.json()) as { error: { message: string } }).error
        .message,
    ).toBe("forbidden");

    // Fail closed in production when DAISY_OWNER_EMAIL is unset
    mockEnv.DAISY_OWNER_EMAIL = undefined;
    process.env.VERCEL_ENV = "production";
    const ownerTok = await createUserMcpToken("user_owner", "Owner Agent");
    const prodClosed = await DAISY_POST(
      mcpListToolsRequest("http://localhost/api/mcp", ownerTok.token),
    );
    expect(prodClosed.status).toBe(403);
    expect(
      ((await prodClosed.json()) as { error: { message: string } }).error.message,
    ).toBe("forbidden");

    // Non-owner kbn_ token still works on Finance & Analytics (scoped to user_guest)
    const finGuest = await FINANCE_POST(
      mcpListToolsRequest("http://localhost/api/finance/mcp", guestTok.token),
    );
    expect(finGuest.status).toBe(200);
    const anaGuest = await ANALYTICS_POST(
      mcpListToolsRequest("http://localhost/api/analytics/mcp", guestTok.token),
    );
    expect(anaGuest.status).toBe(200);
  });

  it("returns 401 for revoked/invalid kbn_ tokens, missing headers, and unknown non-kbn_ tokens without leaking 503", async () => {
    mockEnv.DAISY_OWNER_EMAIL = "owner@potencia.test";
    const created = await createUserMcpToken("user_owner", "Revokable");
    await revokeUserMcpToken("user_owner", created.record.id);

    const endpoints: [string, (req: Request) => Promise<Response>, string][] = [
      ["http://localhost/api/finance/mcp", FINANCE_POST, "finance-mcp"],
      ["http://localhost/api/analytics/mcp", ANALYTICS_POST, "analytics-mcp"],
      ["http://localhost/api/mcp", DAISY_POST, "daisy-mcp"],
    ];

    for (const [url, handler, realm] of endpoints) {
      // Missing authorization -> 401 missing_authorization
      const missingRes = await handler(mcpListToolsRequest(url));
      expect(missingRes.status).toBe(401);
      expect(missingRes.headers.get("WWW-Authenticate")).toBe(
        `Bearer realm="${realm}"`,
      );
      expect(
        ((await missingRes.json()) as { error: { message: string } }).error
          .message,
      ).toBe("missing_authorization");

      // Revoked kbn_ token -> 401 unauthorized
      const revokedRes = await handler(
        mcpListToolsRequest(url, created.token),
      );
      expect(revokedRes.status).toBe(401);
      expect(
        ((await revokedRes.json()) as { error: { message: string } }).error
          .message,
      ).toBe("unauthorized");

      // Invalid kbn_ token -> 401 unauthorized
      const invalidKbnRes = await handler(
        mcpListToolsRequest(url, "kbn_does_not_exist_at_all_1234567890"),
      );
      expect(invalidKbnRes.status).toBe(401);

      // Non-kbn_ token when legacy env vars are unset -> 401 unauthorized (not 503!)
      const unknownBearerRes = await handler(
        mcpListToolsRequest(url, "legacy_unconfigured_token_1234567890"),
      );
      expect(unknownBearerRes.status).toBe(401);
      expect(
        ((await unknownBearerRes.json()) as { error: { message: string } }).error
          .message,
      ).toBe("unauthorized");
    }
  });

  it("preserves legacy env-token fallback on Finance, Analytics, and Daisy", async () => {
    const finToken = "f".repeat(32);
    const anaToken = "a".repeat(32);
    const daisyToken = "d".repeat(32);

    mockEnv.FINANCE_MCP_TOKEN = finToken;
    mockEnv.FINANCE_MCP_OWNER_EMAIL = "owner@potencia.test";
    mockEnv.ANALYTICS_MCP_TOKEN = anaToken;
    mockEnv.ANALYTICS_MCP_OWNER_EMAIL = "owner@potencia.test";
    mockEnv.DAISY_MCP_TOKENS = `legacy-cursor:${daisyToken}`;

    expect(
      (
        await FINANCE_POST(
          mcpListToolsRequest("http://localhost/api/finance/mcp", finToken),
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await FINANCE_POST(
          mcpListToolsRequest("http://localhost/api/finance/mcp", "wrong-token"),
        )
      ).status,
    ).toBe(401);

    expect(
      (
        await ANALYTICS_POST(
          mcpListToolsRequest("http://localhost/api/analytics/mcp", anaToken),
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await ANALYTICS_POST(
          mcpListToolsRequest("http://localhost/api/analytics/mcp", "wrong-token"),
        )
      ).status,
    ).toBe(401);

    const daisyCall = await DAISY_POST(
      mcpCallToolRequest("http://localhost/api/mcp", daisyToken, "post_message", {
        projectId: "proj_legacy",
        body: "Legacy token works",
        idempotencyKey: "legacy_1",
      }),
    );
    expect(daisyCall.status).toBe(200);
    const msgRow = testDb.db
      .prepare("SELECT id, body FROM daisy_messages WHERE project_id = ?")
      .get("proj_legacy") as { id: string; body: string } | undefined;
    expect(msgRow).toEqual({
      id: "mcp_legacy-cursor_legacy_1",
      body: "[legacy-cursor] Legacy token works",
    });

    // Direct helper unit checks for legacy owner_not_found and missing auth
    const missingOwner = await authenticateOwnerMcpRequest({
      authHeader: `Bearer ${finToken}`,
      legacyEnvToken: finToken,
      legacyOwnerEmail: "missing@potencia.test",
      lookupUserId: async () => null,
      notConfiguredCode: "finance_mcp_not_configured",
    });
    expect(missingOwner).toEqual({
      ok: false,
      status: 403,
      code: "owner_not_found",
    });

    const daisyMissing = await authenticateDaisyMcpRequest(
      null,
      mockEnv.DAISY_MCP_TOKENS,
    );
    expect(daisyMissing).toEqual({
      ok: false,
      status: 401,
      code: "missing_authorization",
    });
  });
});
