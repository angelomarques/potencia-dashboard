import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { splitSql } from "../../../../scripts/d1-migrate-lib.mjs";
import {
  GET as listArticlesRoute,
  POST as createArticleRoute,
} from "@/app/api/cms/articles/route";
import {
  DELETE as deleteArticleRoute,
  GET as getArticleRoute,
  PATCH as patchArticleRoute,
} from "@/app/api/cms/articles/[id]/route";
import {
  GET as listArticleLinksRoute,
  POST as linkArticleRoute,
} from "@/app/api/cms/articles/[id]/links/route";
import { DELETE as unlinkArticleRoute } from "@/app/api/cms/articles/[id]/links/[contentItemId]/route";
import { GET as getPublicFeedRoute } from "@/app/api/cms/public/route";
import { GET as getPublicArticleBySlugRoute } from "@/app/api/cms/public/[slug]/route";
import { createContentItem } from "@/lib/content/repo";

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
    ...readMigration("migrations/0002_youtube.sql"),
    ...readMigration("migrations/0007_video_editor.sql"),
    ...readMigration("migrations/0012_ai_content_studio.sql"),
    ...readMigration("migrations/0013_content_attachments.sql"),
    ...readMigration("migrations/0014_cms_articles.sql"),
    ...readMigration("migrations/0015_content_formats_and_skills.sql"),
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

describe("Website CMS REST API & Public Feeds", () => {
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

  it("rejects unauthenticated requests on private CMS endpoints with 401", async () => {
    setMockSession(null);

    const listRes = await listArticlesRoute(
      nextReq("http://localhost:3000/api/cms/articles"),
    );
    expect(listRes.status).toBe(401);

    const createRes = await createArticleRoute(
      nextReq("http://localhost:3000/api/cms/articles", {
        method: "POST",
        body: JSON.stringify({ projectSlug: "lawa", title: "Blocked" }),
      }),
    );
    expect(createRes.status).toBe(401);

    const getRes = await getArticleRoute(
      nextReq("http://localhost:3000/api/cms/articles/cms_1"),
      { params: Promise.resolve({ id: "cms_1" }) },
    );
    expect(getRes.status).toBe(401);

    const linkRes = await linkArticleRoute(
      nextReq("http://localhost:3000/api/cms/articles/cms_1/links", {
        method: "POST",
        body: JSON.stringify({ createStudioItem: true }),
      }),
      { params: Promise.resolve({ id: "cms_1" }) },
    );
    expect(linkRes.status).toBe(401);

    const unlinkRes = await unlinkArticleRoute(
      nextReq("http://localhost:3000/api/cms/articles/cms_1/links/ci_1", {
        method: "DELETE",
      }),
      { params: Promise.resolve({ id: "cms_1", contentItemId: "ci_1" }) },
    );
    expect(unlinkRes.status).toBe(401);
  });

  it("supports authenticated CRUD, duplicate slug 409, and Content Studio linking/spawning", async () => {
    const createRes = await createArticleRoute(
      nextReq("http://localhost:3000/api/cms/articles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectSlug: "lawa",
          title: "Automação Jurídica",
          excerpt: "Resumo do artigo.",
          bodyMarkdown: "# Título\n\nConteúdo em português.",
          tags: ["ia", "legal"],
        }),
      }),
    );
    expect(createRes.status).toBe(201);
    const createdJson = await createRes.json();
    const articleId = createdJson.article.id;
    expect(createdJson.article.slug).toBe("automacao-juridica");

    // Duplicate slug within same project returns 409
    const dupRes = await createArticleRoute(
      nextReq("http://localhost:3000/api/cms/articles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectSlug: "lawa",
          slug: "automacao-juridica",
          title: "Duplicado",
        }),
      }),
    );
    expect(dupRes.status).toBe(409);

    const existingStudio = await createContentItem(
      {
        projectSlug: "lawa",
        title: "Companion 3D Shot",
        mediaType: "image",
        generatorTool: "midjourney",
      },
      "user_angelo",
    );

    const linkExistingRes = await linkArticleRoute(
      nextReq(`http://localhost:3000/api/cms/articles/${articleId}/links`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contentItemId: existingStudio.id,
          relationType: "embed",
        }),
      }),
      { params: Promise.resolve({ id: articleId }) },
    );
    expect(linkExistingRes.status).toBe(201);
    expect((await linkExistingRes.json()).link.relationType).toBe("embed");

    const spawnRes = await linkArticleRoute(
      nextReq(`http://localhost:3000/api/cms/articles/${articleId}/links`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          createStudioItem: true,
          mediaType: "video",
          generatorTool: "veo",
          targetPlatforms: ["youtube"],
          relationType: "promotion",
        }),
      }),
      { params: Promise.resolve({ id: articleId }) },
    );
    expect(spawnRes.status).toBe(201);
    const spawnedJson = await spawnRes.json();
    expect(spawnedJson.item.id).toMatch(/^ci_/);
    expect(spawnedJson.link.relationType).toBe("promotion");

    const detailRes = await getArticleRoute(
      nextReq(`http://localhost:3000/api/cms/articles/${articleId}`),
      { params: Promise.resolve({ id: articleId }) },
    );
    expect(detailRes.status).toBe(200);
    const detailJson = await detailRes.json();
    expect(detailJson.links).toHaveLength(2);

    const linksListRes = await listArticleLinksRoute(
      nextReq(`http://localhost:3000/api/cms/articles/${articleId}/links`),
      { params: Promise.resolve({ id: articleId }) },
    );
    expect(linksListRes.status).toBe(200);
    expect((await linksListRes.json()).links).toHaveLength(2);

    const unlinkRes = await unlinkArticleRoute(
      nextReq(
        `http://localhost:3000/api/cms/articles/${articleId}/links/${existingStudio.id}`,
        { method: "DELETE" },
      ),
      {
        params: Promise.resolve({
          id: articleId,
          contentItemId: existingStudio.id,
        }),
      },
    );
    expect(unlinkRes.status).toBe(200);

    const patchRes = await patchArticleRoute(
      nextReq(`http://localhost:3000/api/cms/articles/${articleId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "published", featured: true }),
      }),
      { params: Promise.resolve({ id: articleId }) },
    );
    expect(patchRes.status).toBe(200);
    const patchedJson = await patchRes.json();
    expect(patchedJson.article.status).toBe("published");
    expect(patchedJson.article.featured).toBe(true);

    const listRes = await listArticlesRoute(
      nextReq(
        "http://localhost:3000/api/cms/articles?projectSlug=lawa&status=published&featured=true",
      ),
    );
    expect(listRes.status).toBe(200);
    const listJson = await listRes.json();
    expect(listJson.articles).toHaveLength(1);
    expect(listJson.articles[0].linkedContentCount).toBe(1);

    const delRes = await deleteArticleRoute(
      nextReq(`http://localhost:3000/api/cms/articles/${articleId}`, {
        method: "DELETE",
      }),
      { params: Promise.resolve({ id: articleId }) },
    );
    expect(delRes.status).toBe(200);

    const afterDel = await getArticleRoute(
      nextReq(`http://localhost:3000/api/cms/articles/${articleId}`),
      { params: Promise.resolve({ id: articleId }) },
    );
    expect(afterDel.status).toBe(404);
  });

  it("never leaks draft, in_review, scheduled, or archived articles on unauthenticated public routes", async () => {
    const payloads = [
      {
        projectSlug: "lawa",
        slug: "public-post",
        title: "Public Lawa Post",
        bodyMarkdown: "# Live",
        status: "published",
        locale: "pt-BR",
        category: "Product",
        tags: ["release", "ai"],
        featured: true,
      },
      {
        projectSlug: "lawa",
        slug: "draft-post",
        title: "Hidden Draft",
        status: "draft",
      },
      {
        projectSlug: "lawa",
        slug: "review-post",
        title: "Hidden In Review",
        status: "in_review",
      },
      {
        projectSlug: "lawa",
        slug: "scheduled-post",
        title: "Hidden Scheduled",
        status: "scheduled",
        scheduledFor: Date.now() + 3600_000,
      },
      {
        projectSlug: "geo-realty",
        slug: "archived-post",
        title: "Hidden Archived",
        status: "archived",
      },
      {
        projectSlug: "geo-realty",
        slug: "geo-news",
        title: "Geo Public News",
        status: "published",
        locale: "en-US",
        category: "Market",
        tags: ["real-estate"],
      },
    ];

    for (const p of payloads) {
      const r = await createArticleRoute(
        nextReq("http://localhost:3000/api/cms/articles", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(p),
        }),
      );
      expect(r.status).toBe(201);
    }

    // Clear session to verify unauthenticated public access
    setMockSession(null);

    const feedRes = await getPublicFeedRoute(
      nextReq("http://localhost:3000/api/cms/public"),
    );
    expect(feedRes.status).toBe(200);
    expect(feedRes.headers.get("Cache-Control")).toBe(
      "public, s-maxage=30, stale-while-revalidate=300",
    );
    const feedJson = await feedRes.json();
    expect(feedJson.articles.map((a: { slug: string }) => a.slug)).toEqual([
      "public-post",
      "geo-news",
    ]);
    expect("createdBy" in feedJson.articles[0]).toBe(false);

    const filteredRes = await getPublicFeedRoute(
      nextReq(
        "http://localhost:3000/api/cms/public?projectSlug=lawa&locale=pt-BR&tag=release&featured=true&limit=10&offset=0",
      ),
    );
    expect(filteredRes.status).toBe(200);
    const filteredJson = await filteredRes.json();
    expect(filteredJson.articles).toHaveLength(1);
    expect(filteredJson.articles[0].slug).toBe("public-post");

    // Non-published slugs return 404 on /api/cms/public/[slug]
    for (const hiddenSlug of [
      "draft-post",
      "review-post",
      "scheduled-post",
      "archived-post",
    ]) {
      const hiddenRes = await getPublicArticleBySlugRoute(
        nextReq(`http://localhost:3000/api/cms/public/${hiddenSlug}`),
        { params: Promise.resolve({ slug: hiddenSlug }) },
      );
      expect(hiddenRes.status).toBe(404);
      expect(hiddenRes.headers.get("Cache-Control")).toBe("no-store");
    }

    // Unique published slug resolves without projectSlug
    const slugRes = await getPublicArticleBySlugRoute(
      nextReq("http://localhost:3000/api/cms/public/public-post"),
      { params: Promise.resolve({ slug: "public-post" }) },
    );
    expect(slugRes.status).toBe(200);
    expect(slugRes.headers.get("Cache-Control")).toBe(
      "public, s-maxage=30, stale-while-revalidate=300",
    );
    const slugJson = await slugRes.json();
    expect(slugJson.article.title).toBe("Public Lawa Post");
    expect(slugJson.article.bodyMarkdown).toBe("# Live");

    // Duplicate published slug across projects returns 409 without ?projectSlug=
    setMockSession({
      user: {
        id: "user_angelo",
        name: "Angelo",
        email: "angelo@potencia.test",
      },
    });
    const dupPub = await createArticleRoute(
      nextReq("http://localhost:3000/api/cms/articles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectSlug: "geo-realty",
          slug: "public-post",
          title: "Geo Copy",
          status: "published",
        }),
      }),
    );
    expect(dupPub.status).toBe(201);
    setMockSession(null);

    const ambigRes = await getPublicArticleBySlugRoute(
      nextReq("http://localhost:3000/api/cms/public/public-post"),
      { params: Promise.resolve({ slug: "public-post" }) },
    );
    expect(ambigRes.status).toBe(409);

    const scopedRes = await getPublicArticleBySlugRoute(
      nextReq(
        "http://localhost:3000/api/cms/public/public-post?projectSlug=geo-realty",
      ),
      { params: Promise.resolve({ slug: "public-post" }) },
    );
    expect(scopedRes.status).toBe(200);
    expect((await scopedRes.json()).article.title).toBe("Geo Copy");
  });

  it("returns 503 with no-store when database storage is unconfigured", async () => {
    delete process.env.CLOUDFLARE_ACCOUNT_ID;
    const pubRes = await getPublicFeedRoute(
      nextReq("http://localhost:3000/api/cms/public"),
    );
    expect(pubRes.status).toBe(503);
    expect(pubRes.headers.get("Cache-Control")).toBe("no-store");

    const slugRes = await getPublicArticleBySlugRoute(
      nextReq("http://localhost:3000/api/cms/public/anything"),
      { params: Promise.resolve({ slug: "anything" }) },
    );
    expect(slugRes.status).toBe(503);
  });
});
