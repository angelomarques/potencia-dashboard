import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { splitSql } from "../../../../scripts/d1-migrate-lib.mjs";
import { DELETE, GET, POST } from "@/app/api/cms/mcp/route";
import { createContentItem, getContentItemById } from "@/lib/content/repo";
import {
  authenticateKanbanMcpRequest,
  createUserMcpToken,
} from "@/lib/kanban/mcp/tokens";
import { seedFashionKingdomLooks } from "../fashion-kingdom-seed";
import { createCmsMcpServer } from "../mcp/server";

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
    ...readMigration("migrations/0002_add_todo_column.sql"),
    ...readMigration("migrations/0002_youtube.sql"),
    ...readMigration("migrations/0005_kanban_mcp_tokens.sql"),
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

describe("Website CMS MCP server (node:sqlite + InMemoryTransport)", () => {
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
    };
  };

  beforeEach(async () => {
    process.env.CLOUDFLARE_ACCOUNT_ID = "dummy-account-id";
    process.env.D1_DATABASE_ID = "dummy-database-id";
    process.env.CLOUDFLARE_API_TOKEN = "dummy-api-token";

    testDb = createSqliteTestDb();
    setTestDb(testDb);

    const server = createCmsMcpServer({
      userId: "user_angelo",
      userName: "Angelo",
      userEmail: "angelo@potencia.test",
      tokenId: "kmcp_angelo",
      tokenName: "Website Writer Agent",
    });

    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);

    client = new Client({ name: "test-cms-agent", version: "1.0.0" });
    await client.connect(clientTransport);
  });

  afterEach(async () => {
    await client.close();
    setTestDb(null);
    testDb.db.close();
  });

  it("tools/list registers all 14 CMS tools in exact order", async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toEqual([
      "list_cms_projects",
      "list_articles",
      "get_article",
      "upsert_article",
      "publish_article",
      "delete_article",
      "link_content_item",
      "unlink_content_item",
      "create_studio_item_from_article",
      "list_looks",
      "get_look",
      "upsert_look",
      "publish_look",
      "delete_look",
    ]);
  });

  it("list_cms_projects returns available dashboard projects", async () => {
    const res = await call("list_cms_projects");
    expect(res.isError).toBe(false);
    expect(Array.isArray(res.json.projects)).toBe(true);
    const lawa = res.json.projects.find(
      (p: { slug: string }) => p.slug === "lawa",
    );
    expect(lawa).toBeDefined();
    expect(lawa.name).toBe("Lawa");
  });

  it("list_looks returns seeded Fashion Kingdom looks", async () => {
    await seedFashionKingdomLooks();
    const res = await call("list_looks", {
      projectSlug: "fashion-kingdom",
    });
    expect(res.isError).toBe(false);
    expect(res.json.totalMatched).toBe(4);
    expect(res.json.looks.map((look: { slug: string }) => look.slug)).toEqual([
      "hermione",
      "luna",
      "draco",
      "harry",
    ]);
    const pieceCount = res.json.looks.reduce(
      (sum: number, look: { pieces: unknown[] }) => sum + look.pieces.length,
      0,
    );
    expect(pieceCount).toBe(12);
  });

  it("upsert_article creates, upserts idempotently by (projectSlug, slug), and updates by id", async () => {
    const created = await call("upsert_article", {
      projectSlug: "lawa",
      title: "Inteligência Artificial na Advocacia",
      excerpt: "Como escritórios automatizam peças e prazos.",
      bodyMarkdown: "# Guia Completo\n\nTexto introdutório com 2026.",
      tags: ["ia", "legal"],
      featured: true,
      canonicalUrl: "https://lawa.app/blog/inteligencia-artificial-na-advocacia",
    });

    expect(created.isError).toBe(false);
    expect(created.json.created).toBe(true);
    const articleId = created.json.article.id;
    expect(articleId).toMatch(/^cms_/);
    expect(created.json.article.slug).toBe(
      "inteligencia-artificial-na-advocacia",
    );
    expect(created.json.article.authorName).toBe("Angelo");

    // Upsert by (projectSlug, slug) without id updates in place
    const upsertedBySlug = await call("upsert_article", {
      projectSlug: "lawa",
      slug: "inteligencia-artificial-na-advocacia",
      subtitle: "Atualizado via slug",
      category: "Produto",
    });
    expect(upsertedBySlug.isError).toBe(false);
    expect(upsertedBySlug.json.created).toBe(false);
    expect(upsertedBySlug.json.article.id).toBe(articleId);
    expect(upsertedBySlug.json.article.subtitle).toBe("Atualizado via slug");

    // Update by id
    const updatedById = await call("upsert_article", {
      id: articleId,
      seoTitle: "IA na Advocacia | Lawa",
      seoDescription: "Automação jurídica de ponta.",
    });
    expect(updatedById.isError).toBe(false);
    expect(updatedById.json.created).toBe(false);
    expect(updatedById.json.article.seoTitle).toBe("IA na Advocacia | Lawa");

    // Rejects unsafe URLs
    const badUrl = await call("upsert_article", {
      projectSlug: "lawa",
      title: "Invalid Cover",
      coverImageUrl: "javascript:alert(1)",
    });
    expect(badUrl.isError).toBe(true);
    expect(badUrl.text).toContain("http:// or https://");
  });

  it("supports list_articles, get_article, publish_article transitions, and delete_article", async () => {
    const created = await call("upsert_article", {
      projectSlug: "lawa",
      slug: "launch-playbook",
      title: "Launch Playbook",
      bodyMarkdown: "# Launch\n\nStep 1.",
      locale: "en-US",
      tags: ["playbook"],
    });
    const articleId = created.json.article.id;

    // Scheduled without scheduledFor fails cleanly
    const missingSchedule = await call("publish_article", {
      id: articleId,
      status: "scheduled",
    });
    expect(missingSchedule.isError).toBe(true);
    expect(missingSchedule.text).toContain("scheduledFor");

    const scheduleIso = "2026-08-01T15:00:00.000Z";
    const scheduled = await call("publish_article", {
      projectSlug: "lawa",
      slug: "launch-playbook",
      status: "scheduled",
      scheduledFor: scheduleIso,
    });
    expect(scheduled.isError).toBe(false);
    expect(scheduled.json.article.status).toBe("scheduled");
    expect(scheduled.json.article.scheduledFor).toBe(scheduleIso);

    const published = await call("publish_article", {
      id: articleId,
      status: "published",
    });
    expect(published.isError).toBe(false);
    expect(published.json.article.status).toBe("published");
    expect(published.json.article.publishedAt).not.toBeNull();

    const listed = await call("list_articles", {
      projectSlug: "lawa",
      status: "published",
      locale: "en-US",
      tag: "playbook",
    });
    expect(listed.isError).toBe(false);
    expect(listed.json.totalMatched).toBe(1);

    const detail = await call("get_article", {
      projectSlug: "lawa",
      slug: "launch-playbook",
    });
    expect(detail.isError).toBe(false);
    expect(detail.json.article.bodyMarkdown).toBe("# Launch\n\nStep 1.");

    const unpublished = await call("publish_article", {
      id: articleId,
      status: "draft",
    });
    expect(unpublished.isError).toBe(false);
    expect(unpublished.json.article.status).toBe("draft");
    expect(unpublished.json.article.publishedAt).toBeNull();
    expect(unpublished.json.article.scheduledFor).toBeNull();

    const archived = await call("publish_article", {
      id: articleId,
      status: "archived",
    });
    expect(archived.isError).toBe(false);
    expect(archived.json.article.status).toBe("archived");

    const deleted = await call("delete_article", {
      projectSlug: "lawa",
      slug: "launch-playbook",
    });
    expect(deleted.isError).toBe(false);
    expect(deleted.json.deleted).toBe(true);

    const afterDelete = await call("get_article", { id: articleId });
    expect(afterDelete.isError).toBe(true);
  });

  it("links Content Studio items, spawns new studio items, and unlinks cleanly", async () => {
    const articleRes = await call("upsert_article", {
      projectSlug: "lawa",
      title: "3D Courtroom Architecture",
      excerpt: "Behind the scenes of our visual timeline.",
      coverImageUrl: "https://cdn.example.com/courtroom.png",
      tags: ["3d", "architecture"],
    });
    const articleId = articleRes.json.article.id;

    const existingStudio = await createContentItem(
      {
        projectSlug: "lawa",
        title: "Existing Explainer Cut",
        mediaType: "video",
        generatorTool: "blender",
      },
      "user_angelo",
    );

    const linked = await call("link_content_item", {
      articleId,
      contentItemId: existingStudio.id,
      relationType: "source",
    });
    expect(linked.isError).toBe(false);
    expect(linked.json.link.relationType).toBe("source");
    expect(linked.json.link.title).toBe("Existing Explainer Cut");

    const spawned = await call("create_studio_item_from_article", {
      articleId,
      mediaType: "video",
      generatorTool: "hyperframes",
      targetPlatforms: ["youtube", "x"],
      relationType: "promotion",
    });
    expect(spawned.isError).toBe(false);
    expect(spawned.json.item.id).toMatch(/^ci_/);
    expect(spawned.json.item.generatorTool).toBe("hyperframes");
    expect(spawned.json.item.targetPlatforms).toEqual(["youtube", "x"]);
    expect(spawned.json.link.relationType).toBe("promotion");

    const detail = await call("get_article", { id: articleId });
    expect(detail.isError).toBe(false);
    expect(detail.json.linkedContentCount).toBe(2);
    expect(detail.json.links).toHaveLength(2);

    const unlinked = await call("unlink_content_item", {
      articleId,
      contentItemId: existingStudio.id,
    });
    expect(unlinked.isError).toBe(false);
    expect(unlinked.json.deleted).toBe(true);
    expect(await getContentItemById(existingStudio.id)).not.toBeNull();

    const afterUnlink = await call("get_article", { id: articleId });
    expect(afterUnlink.json.linkedContentCount).toBe(1);
  });

  it("handles unconfigured database storage cleanly", async () => {
    delete process.env.CLOUDFLARE_ACCOUNT_ID;
    const res = await call("list_articles");
    expect(res.isError).toBe(true);
    expect(res.text).toBe("Database storage is not configured");
  });
});

describe("Website CMS MCP authentication & HTTP route handler", () => {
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

  it("rejects unauthenticated POST with 401 and realm cms-mcp", async () => {
    const req = new Request("http://localhost:3000/api/cms/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", method: "tools/list", id: 1 }),
    });

    const res = await POST(req);
    expect(res.status).toBe(401);
    expect(res.headers.get("WWW-Authenticate")).toBe('Bearer realm="cms-mcp"');
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("rejects GET and DELETE with 405 Method Not Allowed", async () => {
    const created = await createUserMcpToken("user_angelo", "CMS Agent");
    const authCheck = await authenticateKanbanMcpRequest(
      `Bearer ${created.token}`,
    );
    expect(authCheck.ok).toBe(true);

    const getRes = await GET(
      new Request("http://localhost:3000/api/cms/mcp", {
        method: "GET",
        headers: { Authorization: `Bearer ${created.token}` },
      }),
    );
    expect(getRes.status).toBe(405);
    expect(getRes.headers.get("Allow")).toBe("POST");

    const delRes = await DELETE(
      new Request("http://localhost:3000/api/cms/mcp", {
        method: "DELETE",
        headers: { Authorization: `Bearer ${created.token}` },
      }),
    );
    expect(delRes.status).toBe(405);
  });

  it("serves authenticated Streamable HTTP tools/list via POST", async () => {
    const created = await createUserMcpToken("user_angelo", "CMS HTTP");

    const res = await POST(
      new Request("http://localhost:3000/api/cms/mcp", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${created.token}`,
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          method: "tools/list",
          id: 1,
        }),
      }),
    );

    expect(res.status).toBe(200);
    const json = await res.json();
    const names = (json.result?.tools ?? []).map((t: { name: string }) => t.name);
    expect(names).toEqual([
      "list_cms_projects",
      "list_articles",
      "get_article",
      "upsert_article",
      "publish_article",
      "delete_article",
      "link_content_item",
      "unlink_content_item",
      "create_studio_item_from_article",
      "list_looks",
      "get_look",
      "upsert_look",
      "publish_look",
      "delete_look",
    ]);
  });
});
