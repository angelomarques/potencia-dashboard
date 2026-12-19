import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { splitSql } from "../../../../scripts/d1-migrate-lib.mjs";
import {
  FASHION_KINGDOM_LOOKS,
  FASHION_KINGDOM_PROJECT_SLUG,
  fashionKingdomPieceId,
  seedFashionKingdomLooks,
} from "../fashion-kingdom-seed";
import {
  createLook,
  getLookById,
  getLookBySlug,
  getPublicLookBySlug,
  listLooks,
  listPublicLooks,
  updateLook,
} from "../looks-repo";
import { CmsValidationError } from "../validation";

const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite");

type SqliteDbInstance = {
  db: InstanceType<typeof DatabaseSync>;
  query: <T = Record<string, unknown>>(
    sql: string,
    params?: unknown[],
  ) => Promise<{ results: T[]; meta?: Record<string, unknown> }>;
  batch: (statements: { sql: string; params?: unknown[] }[]) => Promise<void>;
};

const { getTestDb, setTestDb } = vi.hoisted(() => {
  let dbInstance: SqliteDbInstance | null = null;
  return {
    getTestDb: () => dbInstance,
    setTestDb: (inst: SqliteDbInstance | null) => {
      dbInstance = inst;
    },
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

function readMigration(rel: string): string[] {
  return splitSql(readFileSync(path.resolve(process.cwd(), rel), "utf8"));
}

function createSqliteTestDb(): SqliteDbInstance {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");

  const migrations = [
    ...readMigration("migrations/0001_init.sql"),
    ...readMigration("migrations/0014_cms_articles.sql"),
    ...readMigration("migrations/0017_cms_looks.sql"),
  ];
  for (const stmt of migrations) {
    db.exec(stmt);
  }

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

describe("CMS looks repo and Fashion Kingdom seed", () => {
  let testDb: SqliteDbInstance;

  beforeEach(() => {
    process.env.CLOUDFLARE_ACCOUNT_ID = "dummy-account-id";
    process.env.D1_DATABASE_ID = "dummy-database-id";
    process.env.CLOUDFLARE_API_TOKEN = "dummy-api-token";
    testDb = createSqliteTestDb();
    setTestDb(testDb);
  });

  afterEach(() => {
    setTestDb(null);
    testDb.db.close();
  });

  it("seeds once, stays idempotent, and does not clobber an edited photoUrl", async () => {
    await seedFashionKingdomLooks();
    await seedFashionKingdomLooks();

    const apps = await testDb.query<{ slug: string }>(
      "SELECT slug FROM apps WHERE slug = ?",
      [FASHION_KINGDOM_PROJECT_SLUG],
    );
    expect(apps.results).toHaveLength(1);

    const looks = await listLooks({ projectSlug: FASHION_KINGDOM_PROJECT_SLUG });
    expect(looks).toHaveLength(4);
    expect(looks.map((look) => look.slug)).toEqual([
      "hermione",
      "luna",
      "draco",
      "harry",
    ]);
    expect(looks.reduce((sum, look) => sum + look.pieces.length, 0)).toBe(12);

    const hermioneCardiganId = fashionKingdomPieceId("hermione", "cardigan");
    const editedUrl = "https://cdn.example.com/edited-cardigan.jpg";
    await testDb.query(
      "UPDATE cms_look_pieces SET photo_url = ? WHERE id = ?",
      [editedUrl, hermioneCardiganId],
    );

    await seedFashionKingdomLooks();

    const hermione = await getLookBySlug(FASHION_KINGDOM_PROJECT_SLUG, "hermione");
    expect(hermione).not.toBeNull();
    expect(hermione?.pieces.find((piece) => piece.slug === "cardigan")?.photoUrl).toBe(
      editedUrl,
    );
    expect(
      (await listLooks({ projectSlug: FASHION_KINGDOM_PROJECT_SLUG })).length,
    ).toBe(4);
  });

  it("omits pieces on update and replaces by slug when pieces are present", async () => {
    const created = await createLook({
      projectSlug: "fashion-kingdom",
      character: "Ginny",
      lookNumber: 10,
      pieces: [
        {
          slug: "sweater",
          name: "Sweater",
          photoUrl: "https://cdn.example.com/sweater.jpg",
          affiliateUrl: "https://onelink.shein.com/64/sweater",
          sortOrder: 0,
        },
        {
          slug: "scarf",
          name: "Scarf",
          photoUrl: "https://cdn.example.com/scarf.jpg",
          affiliateUrl: "https://onelink.shein.com/64/scarf",
          sortOrder: 1,
        },
      ],
    });
    expect(created.pieces).toHaveLength(2);

    const titleOnly = await updateLook(created.id, { title: "Ginny Weasley" });
    expect(titleOnly.title).toBe("Ginny Weasley");
    expect(titleOnly.pieces).toHaveLength(2);
    expect(titleOnly.pieces.map((piece) => piece.slug)).toEqual([
      "sweater",
      "scarf",
    ]);

    const replaced = await updateLook(created.id, {
      pieces: [
        {
          slug: "sweater",
          name: "Updated sweater",
          photoUrl: "https://cdn.example.com/sweater-2.jpg",
          affiliateUrl: "https://onelink.shein.com/64/sweater",
          sortOrder: 0,
        },
        {
          slug: "hat",
          name: "Hat",
          photoUrl: "https://cdn.example.com/hat.jpg",
          affiliateUrl: "https://onelink.shein.com/64/hat",
          sortOrder: 1,
        },
      ],
    });
    expect(replaced.pieces.map((piece) => piece.slug)).toEqual(["sweater", "hat"]);
    expect(replaced.pieces[0]?.name).toBe("Updated sweater");
    expect(replaced.pieces.find((piece) => piece.slug === "scarf")).toBeUndefined();
  });

  it("hides unpublished looks from the public feed and 409s on ambiguous slugs", async () => {
    await seedFashionKingdomLooks();
    const hermione = await getLookBySlug(FASHION_KINGDOM_PROJECT_SLUG, "hermione");
    expect(hermione).not.toBeNull();
    await updateLook(hermione!.id, { status: "draft", publishedAt: null });

    const publicLooks = await listPublicLooks(FASHION_KINGDOM_PROJECT_SLUG);
    expect(publicLooks.map((look) => look.slug)).toEqual([
      "luna",
      "draco",
      "harry",
    ]);
    expect(await getPublicLookBySlug("hermione", FASHION_KINGDOM_PROJECT_SLUG)).toBeNull();

    await createLook({
      projectSlug: "other-shop",
      slug: "luna",
      character: "Luna",
      lookNumber: 1,
      status: "published",
    });

    await expect(getPublicLookBySlug("luna")).rejects.toMatchObject({
      status: 409,
    });
    const scoped = await getPublicLookBySlug("luna", FASHION_KINGDOM_PROJECT_SLUG);
    expect(scoped?.character).toBe("Luna");
    expect(scoped?.pieces).toHaveLength(
      FASHION_KINGDOM_LOOKS.find((look) => look.slug === "luna")?.pieces.length ?? 0,
    );

    const loaded = await getLookById(hermione!.id);
    expect(loaded?.status).toBe("draft");
  });

  it("rejects duplicate slug and lookNumber with 409", async () => {
    await createLook({
      projectSlug: "fashion-kingdom",
      character: "Hermione",
      lookNumber: 1,
    });
    await expect(
      createLook({
        projectSlug: "fashion-kingdom",
        character: "Hermione",
        lookNumber: 2,
      }),
    ).rejects.toBeInstanceOf(CmsValidationError);
  });
});
