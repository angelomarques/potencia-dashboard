import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { splitSql } from "../../../../scripts/d1-migrate-lib.mjs";
import {
  GET as listLooksRoute,
  POST as createLookRoute,
} from "@/app/api/cms/looks/route";
import {
  GET as getLookRoute,
  PATCH as patchLookRoute,
} from "@/app/api/cms/looks/[id]/route";
import { GET as getPublicLooksRoute } from "@/app/api/cms/public/looks/route";
import { GET as getPublicLookBySlugRoute } from "@/app/api/cms/public/looks/[slug]/route";
import {
  FASHION_KINGDOM_LOOKS,
  FASHION_KINGDOM_PROJECT_SLUG,
  seedFashionKingdomLooks,
} from "../fashion-kingdom-seed";

const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite");

type SqliteDbInstance = {
  db: InstanceType<typeof DatabaseSync>;
  query: <T = Record<string, unknown>>(
    sql: string,
    params?: unknown[],
  ) => Promise<{ results: T[]; meta?: Record<string, unknown> }>;
  batch: (statements: { sql: string; params?: unknown[] }[]) => Promise<void>;
};

const { getTestDb, setTestDb, getMockSession, setMockSession } = vi.hoisted(
  () => {
    let dbInstance: SqliteDbInstance | null = null;
    let sessionValue: {
      user: { id: string; name: string; email: string };
    } | null = null;
    return {
      getTestDb: () => dbInstance,
      setTestDb: (inst: SqliteDbInstance | null) => {
        dbInstance = inst;
      },
      getMockSession: () => sessionValue,
      setMockSession: (
        val: { user: { id: string; name: string; email: string } } | null,
      ) => {
        sessionValue = val;
      },
    };
  },
);

vi.mock("@/lib/auth/server", () => ({
  getSession: async () => getMockSession(),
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

  const migrations = [
    ...readMigration("migrations/0001_init.sql"),
    ...readMigration("migrations/0002_add_todo_column.sql"),
    ...readMigration("migrations/0014_cms_articles.sql"),
    ...readMigration("migrations/0017_cms_looks.sql"),
  ];
  for (const stmt of migrations) {
    db.exec(stmt);
  }

  db.prepare(
    `INSERT INTO user (id, name, email, email_verified, image, created_at, updated_at)
     VALUES (?, ?, ?, 1, NULL, ?, ?)`,
  ).run("user_angelo", "Angelo", "angelo@potencia.test", 1000, 1000);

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

function nextReq(
  url: string,
  init?: ConstructorParameters<typeof NextRequest>[1],
) {
  return new NextRequest(url, init);
}

describe("CMS looks REST API and public feeds", () => {
  let testDb: SqliteDbInstance;

  beforeEach(() => {
    process.env.CLOUDFLARE_ACCOUNT_ID = "dummy-account-id";
    process.env.D1_DATABASE_ID = "dummy-database-id";
    process.env.CLOUDFLARE_API_TOKEN = "dummy-api-token";

    testDb = createSqliteTestDb();
    setTestDb(testDb);
    setMockSession({
      user: {
        id: "user_angelo",
        name: "Angelo",
        email: "angelo@potencia.test",
      },
    });
  });

  afterEach(() => {
    setTestDb(null);
    setMockSession(null);
    testDb.db.close();
  });

  it("rejects unauthenticated requests on private look endpoints with 401", async () => {
    setMockSession(null);

    const listRes = await listLooksRoute(
      nextReq("http://localhost:3000/api/cms/looks"),
    );
    expect(listRes.status).toBe(401);

    const createRes = await createLookRoute(
      nextReq("http://localhost:3000/api/cms/looks", {
        method: "POST",
        body: JSON.stringify({
          projectSlug: "fashion-kingdom",
          character: "Blocked",
          lookNumber: 9,
        }),
      }),
    );
    expect(createRes.status).toBe(401);

    const getRes = await getLookRoute(
      nextReq("http://localhost:3000/api/cms/looks/look_1"),
      { params: Promise.resolve({ id: "look_1" }) },
    );
    expect(getRes.status).toBe(401);
  });

  it("returns the 4 published Fashion Kingdom looks with 12 pieces after seed", async () => {
    await seedFashionKingdomLooks();
    setMockSession(null);

    const missingProject = await getPublicLooksRoute(
      nextReq("http://localhost:3000/api/cms/public/looks"),
    );
    expect(missingProject.status).toBe(400);

    const feedRes = await getPublicLooksRoute(
      nextReq(
        `http://localhost:3000/api/cms/public/looks?projectSlug=${FASHION_KINGDOM_PROJECT_SLUG}`,
      ),
    );
    expect(feedRes.status).toBe(200);
    expect(feedRes.headers.get("Cache-Control")).toBe(
      "public, s-maxage=30, stale-while-revalidate=300",
    );
    const feedJson = await feedRes.json();
    expect(feedJson.looks).toHaveLength(4);
    expect(feedJson.looks.map((look: { slug: string }) => look.slug)).toEqual([
      "hermione",
      "luna",
      "draco",
      "harry",
    ]);
    const pieceCount = feedJson.looks.reduce(
      (sum: number, look: { pieces: unknown[] }) => sum + look.pieces.length,
      0,
    );
    expect(pieceCount).toBe(12);
    expect(feedJson.looks[0].pieces[0].photoUrl).toBe(
      FASHION_KINGDOM_LOOKS[0]?.pieces[0]?.photoUrl,
    );
    expect("createdBy" in feedJson.looks[0]).toBe(false);
    expect("id" in feedJson.looks[0]).toBe(false);

    const itemRes = await getPublicLookBySlugRoute(
      nextReq(
        `http://localhost:3000/api/cms/public/looks/hermione?projectSlug=${FASHION_KINGDOM_PROJECT_SLUG}`,
      ),
      { params: Promise.resolve({ slug: "hermione" }) },
    );
    expect(itemRes.status).toBe(200);
    const itemJson = await itemRes.json();
    expect(itemJson.look.character).toBe("Hermione");
    expect(itemJson.look.pieces).toHaveLength(3);
  });

  it("returns 404 for unpublished looks on the public item route", async () => {
    await seedFashionKingdomLooks();
    const listRes = await listLooksRoute(
      nextReq(
        `http://localhost:3000/api/cms/looks?projectSlug=${FASHION_KINGDOM_PROJECT_SLUG}`,
      ),
    );
    const listJson = await listRes.json();
    const hermione = listJson.looks.find(
      (look: { slug: string }) => look.slug === "hermione",
    );
    expect(hermione).toBeDefined();

    const patchRes = await patchLookRoute(
      nextReq(`http://localhost:3000/api/cms/looks/${hermione.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "draft", publishedAt: null }),
      }),
      { params: Promise.resolve({ id: hermione.id }) },
    );
    expect(patchRes.status).toBe(200);

    setMockSession(null);
    const hiddenRes = await getPublicLookBySlugRoute(
      nextReq(
        `http://localhost:3000/api/cms/public/looks/hermione?projectSlug=${FASHION_KINGDOM_PROJECT_SLUG}`,
      ),
      { params: Promise.resolve({ slug: "hermione" }) },
    );
    expect(hiddenRes.status).toBe(404);
    expect(hiddenRes.headers.get("Cache-Control")).toBe("no-store");
  });
});
