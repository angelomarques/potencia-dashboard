import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { splitSql } from "../../../../scripts/d1-migrate-lib.mjs";
import { createContentItem, getContentItemById } from "@/lib/content/repo";
import {
  createArticle,
  createStudioItemFromArticle,
  deleteArticle,
  getArticleById,
  getArticleBySlug,
  getArticleWithLinks,
  getPublicArticleBySlug,
  linkContentItemToArticle,
  listArticleLinks,
  listArticles,
  listPublicArticles,
  unlinkContentItemFromArticle,
  updateArticle,
} from "../repo";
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
        db.prepare(s.sql).run(...(s.params ?? []));
      }
      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
  };

  return { db, query, batch };
}

describe("Website CMS - Repository (SQLite)", () => {
  let instance: SqliteDbInstance;

  beforeEach(() => {
    process.env.CLOUDFLARE_ACCOUNT_ID = "dummy-account-id";
    process.env.D1_DATABASE_ID = "dummy-database-id";
    process.env.CLOUDFLARE_API_TOKEN = "dummy-api-token";

    instance = createSqliteTestDb();
    setTestDb(instance);
  });

  afterEach(() => {
    setTestDb(null);
    instance.db.close();
  });

  it("creates, reads, filters, updates, and deletes articles with unique (project_slug, slug)", async () => {
    const body450 = Array.from({ length: 450 }, (_, i) => `token${i}`).join(
      " ",
    );
    const created = await createArticle(
      {
        projectSlug: "lawa",
        title: "Automação de Contratos com IA",
        subtitle: "Como reduzir revisões manuais",
        excerpt: "Guia prático para escritórios.",
        bodyMarkdown: body450,
        category: "Engenharia",
        tags: ["ia", "juridico", "ia"],
        coverImageUrl: "/images/lawa-cover.png",
        authorName: "Angelo",
        featured: true,
      },
      "user_angelo",
    );

    expect(created.id).toMatch(/^cms_/);
    expect(created.slug).toBe("automacao-de-contratos-com-ia");
    expect(created.status).toBe("draft");
    expect(created.locale).toBe("pt-BR");
    expect(created.tags).toEqual(["ia", "juridico"]);
    expect(created.readingTimeMinutes).toBe(3);
    expect(created.featured).toBe(true);
    expect(created.publishedAt).toBeNull();
    expect(created.createdBy).toBe("user_angelo");

    // Duplicate (projectSlug, slug) fails with 409
    await expect(
      createArticle({
        projectSlug: "lawa",
        slug: "automacao-de-contratos-com-ia",
        title: "Outro Título",
      }),
    ).rejects.toMatchObject({ status: 409 });

    // Same slug in a DIFFERENT project succeeds
    const geoArticle = await createArticle({
      projectSlug: "geo-realty",
      slug: "automacao-de-contratos-com-ia",
      title: "Same slug on Geo",
      locale: "en-US",
      status: "published",
    });
    expect(geoArticle.publishedAt).not.toBeNull();

    const loaded = await getArticleBySlug(
      "lawa",
      "automacao-de-contratos-com-ia",
    );
    expect(loaded?.id).toBe(created.id);

    const byTag = await listArticles({ tag: "JURIDICO" });
    expect(byTag.map((a) => a.id)).toEqual([created.id]);

    const byLocale = await listArticles({ locale: "en-US" });
    expect(byLocale.map((a) => a.id)).toEqual([geoArticle.id]);

    const bySearch = await listArticles({ search: "escritórios" });
    expect(bySearch.map((a) => a.id)).toEqual([created.id]);

    // Updating body recomputes readingTimeMinutes automatically
    const updated = await updateArticle(created.id, {
      bodyMarkdown: "Short post now.",
      status: "published",
    });
    expect(updated.readingTimeMinutes).toBe(1);
    expect(updated.status).toBe("published");
    expect(updated.publishedAt).not.toBeNull();

    expect(await deleteArticle(geoArticle.id)).toBe(true);
    expect(await getArticleById(geoArticle.id)).toBeNull();
    expect(await deleteArticle(geoArticle.id)).toBe(false);
  });

  it("links, updates relation types idempotently, unlinks, and spawns Content Studio items", async () => {
    const article = await createArticle(
      {
        projectSlug: "lawa",
        title: "Lawa v2 Launch Post",
        excerpt: "Introducing automated evidence graphs.",
        bodyMarkdown: "# Lawa v2\n\nLaunch notes.",
        tags: ["launch", "lawa"],
        coverImageUrl: "https://cdn.example.com/lawa-cover.jpg",
        canonicalUrl: "https://lawa.app/blog/lawa-v2",
      },
      "user_angelo",
    );

    const existingStudio = await createContentItem(
      {
        projectSlug: "lawa",
        title: "Teaser Cut",
        mediaType: "video",
        generatorTool: "blender",
      },
      "user_angelo",
    );

    const linked = await linkContentItemToArticle({
      articleId: article.id,
      contentItemId: existingStudio.id,
      relationType: "companion",
    });
    expect(linked.relationType).toBe("companion");
    expect(linked.title).toBe("Teaser Cut");

    // Linking again updates relationType idempotently without duplicating rows
    const relinked = await linkContentItemToArticle({
      articleId: article.id,
      contentItemId: existingStudio.id,
      relationType: "embed",
    });
    expect(relinked.relationType).toBe("embed");
    expect(await listArticleLinks(article.id)).toHaveLength(1);

    // Spawn new Content Studio item directly from article
    const spawned = await createStudioItemFromArticle(
      article.id,
      {
        mediaType: "video",
        generatorTool: "hyperframes",
        targetPlatforms: ["youtube", "linkedin"],
        relationType: "promotion",
      },
      "user_angelo",
    );
    expect(spawned.item.id).toMatch(/^ci_/);
    expect(spawned.item.projectSlug).toBe("lawa");
    expect(spawned.item.status).toBe("idea");
    expect(spawned.item.generatorTool).toBe("hyperframes");
    expect(spawned.item.thumbnailUrl).toBe(
      "https://cdn.example.com/lawa-cover.jpg",
    );
    expect(spawned.item.tags).toEqual(["launch", "lawa"]);
    expect(spawned.item.sourcePrompt).toContain("Lawa v2 Launch Post");
    expect(spawned.link.relationType).toBe("promotion");

    const withLinks = await getArticleWithLinks(article.id);
    expect(withLinks?.links).toHaveLength(2);

    const summaries = await listArticles({ projectSlug: "lawa" });
    expect(summaries[0]?.linkedContentCount).toBe(2);

    // Unlink first item (content item remains in Content Studio)
    expect(
      await unlinkContentItemFromArticle(article.id, existingStudio.id),
    ).toBe(true);
    expect(
      await unlinkContentItemFromArticle(article.id, existingStudio.id),
    ).toBe(false);
    expect(await getContentItemById(existingStudio.id)).not.toBeNull();
    expect(await listArticleLinks(article.id)).toHaveLength(1);

    // Deleting parent article cascades links but keeps spawned Content Studio item
    expect(await deleteArticle(article.id)).toBe(true);
    expect(await listArticleLinks(article.id)).toHaveLength(0);
    expect(await getContentItemById(spawned.item.id)).not.toBeNull();
  });

  it("never exposes non-published articles in public queries and enforces slug disambiguation", async () => {
    await createArticle({
      projectSlug: "lawa",
      slug: "draft-only",
      title: "Secret Draft",
      status: "draft",
    });
    await createArticle({
      projectSlug: "lawa",
      slug: "scheduled-post",
      title: "Future Post",
      status: "scheduled",
      scheduledFor: Date.now() + 60_000,
    });
    await createArticle({
      projectSlug: "lawa",
      slug: "shared-slug",
      title: "Published on Lawa",
      status: "published",
    });
    await createArticle({
      projectSlug: "geo-realty",
      slug: "shared-slug",
      title: "Draft on Geo",
      status: "draft",
    });

    const pubList = await listPublicArticles();
    expect(pubList.map((a) => a.slug)).toEqual(["shared-slug"]);
    expect("createdBy" in pubList[0]!).toBe(false);

    expect(await getPublicArticleBySlug("draft-only")).toBeNull();
    expect(await getPublicArticleBySlug("scheduled-post")).toBeNull();

    // Unique among published articles even though a draft shares the slug
    const single = await getPublicArticleBySlug("shared-slug");
    expect(single?.projectSlug).toBe("lawa");

    // Once geo-realty also publishes the same slug, omitting projectSlug throws 409
    const geo = await getArticleBySlug("geo-realty", "shared-slug");
    await updateArticle(geo!.id, { status: "published" });

    await expect(
      getPublicArticleBySlug("shared-slug"),
    ).rejects.toBeInstanceOf(CmsValidationError);
    await expect(getPublicArticleBySlug("shared-slug")).rejects.toMatchObject({
      status: 409,
    });

    const disambiguated = await getPublicArticleBySlug(
      "shared-slug",
      "geo-realty",
    );
    expect(disambiguated?.projectSlug).toBe("geo-realty");
  });
});
