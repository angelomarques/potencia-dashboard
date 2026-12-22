import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { splitSql } from "../../../../scripts/d1-migrate-lib.mjs";
import {
  addContentAttachment,
  addInsight,
  addReviewMessage,
  createContentItem,
  deleteContentAttachment,
  deleteContentItem,
  deleteInsight,
  getContentAttachmentById,
  getContentItemById,
  listContentAttachments,
  listContentItems,
  listInsights,
  listPendingFixes,
  listReviewMessages,
  resolveReviewMessage,
  updateContentItem,
} from "../repo";

const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite");

type SqliteDbInstance = {
  db: InstanceType<typeof DatabaseSync>;
  query: <T = Record<string, unknown>>(
    sql: string,
    params?: unknown[],
  ) => Promise<{ results: T[]; meta?: Record<string, unknown> }>;
  batch: (statements: { sql: string; params?: unknown[] }[]) => Promise<void>;
};

const { getTestDb, setTestDb, deleteR2Mock, getR2Flag, setR2Flag } = vi.hoisted(() => {
  let dbInstance: SqliteDbInstance | null = null;
  let r2Ready = false;
  return {
    getTestDb: () => dbInstance,
    setTestDb: (inst: SqliteDbInstance | null) => {
      dbInstance = inst;
    },
    deleteR2Mock: vi.fn(async (key: string) => ({
      bucket: "test-bucket",
      key,
      existed: true,
    })),
    getR2Flag: () => r2Ready,
    setR2Flag: (val: boolean) => {
      r2Ready = val;
    },
  };
});

vi.mock("@/lib/r2/config", () => ({
  r2Configured: () => getR2Flag(),
}));

vi.mock("@/lib/r2/client", () => ({
  deleteR2Object: deleteR2Mock,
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
    ...readMigration("migrations/0012_ai_content_studio.sql"),
    ...readMigration("migrations/0013_content_attachments.sql"),
    ...readMigration("migrations/0015_content_formats_and_skills.sql"),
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

describe("AI Content Studio - Repository (SQLite)", () => {
  let instance: SqliteDbInstance;

  beforeEach(() => {
    instance = createSqliteTestDb();
    setTestDb(instance);
  });

  afterEach(() => {
    setTestDb(null);
    instance.db.close();
  });

  it("creates, updates, filters, and deletes content items with platform and search filters", async () => {
    const itemA = await createContentItem(
      {
        projectSlug: "lawa",
        title: "Courtroom 3D Intro",
        mediaType: "video",
        status: "in_review",
        generatorTool: "blender",
        targetPlatforms: ["youtube", "x"],
        tags: ["legal", "3d", "legal"],
        durationSeconds: 18.5,
      },
      "user_angelo",
    );

    expect(itemA.id).toMatch(/^ci_/);
    expect(itemA.targetPlatforms).toEqual(["youtube", "x"]);
    expect(itemA.tags).toEqual(["legal", "3d"]);

    const itemB = await createContentItem({
      projectSlug: "geo-realty",
      title: "Skyline Exterior Pan",
      mediaType: "image",
      status: "ready",
      generatorTool: "midjourney",
      targetPlatforms: ["instagram"],
      sourcePrompt: "external architectural lighting",
    });

    const loaded = await getContentItemById(itemA.id);
    expect(loaded?.title).toBe("Courtroom 3D Intro");

    const updated = await updateContentItem(itemA.id, {
      caption: "Automated case timeline preview",
      externalPostIds: { youtube: "yt_abc123" },
    });
    expect(updated.caption).toBe("Automated case timeline preview");
    expect(updated.externalPostIds).toEqual({ youtube: "yt_abc123" });

    // Platform filter for "x" must NOT match itemB whose source_prompt has "external"
    const xOnly = await listContentItems({ platform: "x" });
    expect(xOnly.map((i) => i.id)).toEqual([itemA.id]);

    const geoOnly = await listContentItems({ projectSlug: "geo-realty" });
    expect(geoOnly.map((i) => i.id)).toEqual([itemB.id]);

    const searchMatches = await listContentItems({ search: "skyline" });
    expect(searchMatches.map((i) => i.id)).toEqual([itemB.id]);

    expect(await deleteContentItem(itemB.id)).toBe(true);
    expect(await getContentItemById(itemB.id)).toBeNull();
    expect(await deleteContentItem(itemB.id)).toBe(false);
  });

  it("handles review messages, auto-transitions, fix resolution, and pending fixes queue", async () => {
    const item = await createContentItem({
      projectSlug: "lawa",
      title: "Hero Reel v1",
      status: "in_review",
      generatorTool: "threejs",
      mediaUrl: "https://cdn.example.com/reel-v1.mp4",
    });

    // Adding a change_request on in_review auto-transitions to changes_requested
    const firstFix = await addReviewMessage(
      {
        contentItemId: item.id,
        authorType: "human",
        authorName: "Angelo",
        kind: "change_request",
        body: "Camera eases out too fast before logo reveal",
        clipStartSec: 4.5,
        clipEndSec: 8,
        clipLabel: "Hook transition",
      },
      "user_angelo",
    );
    expect(firstFix.item.status).toBe("changes_requested");
    expect(firstFix.message.status).toBe("open");

    // Opting out preserves status
    const itemReady = await createContentItem({
      projectSlug: "lawa",
      title: "Ready Static Banner",
      mediaType: "image",
      status: "ready",
    });
    const optedOut = await addReviewMessage({
      contentItemId: itemReady.id,
      authorName: "Angelo",
      kind: "change_request",
      body: "Minor note, keep status ready",
      autoTransitionStatus: false,
    });
    expect(optedOut.item.status).toBe("ready");

    // Pending fixes returns open change_request messages joined with item metadata
    const pendingForFirst = await listPendingFixes({
      projectSlug: "lawa",
      contentItemId: item.id,
    });
    expect(pendingForFirst).toHaveLength(1);
    expect(pendingForFirst[0]?.itemTitle).toBe("Hero Reel v1");
    expect(pendingForFirst[0]?.generatorTool).toBe("threejs");
    expect(pendingForFirst[0]?.itemStatus).toBe("changes_requested");

    const withOpenFixes = await listContentItems({ hasOpenFixes: true });
    expect(withOpenFixes.map((i) => i.id).sort()).toEqual(
      [item.id, itemReady.id].sort(),
    );

    // Resolving fix clears it from open fixes queue
    const resolved = await resolveReviewMessage(firstFix.message.id, {
      resolved: true,
      resolvedBy: "blender-agent",
    });
    expect(resolved.status).toBe("resolved");
    expect(resolved.resolvedBy).toBe("blender-agent");
    expect(resolved.resolvedAt).not.toBeNull();

    expect(await listPendingFixes({ contentItemId: item.id })).toHaveLength(0);

    // Approval transitions changes_requested -> ready
    const approved = await addReviewMessage({
      contentItemId: item.id,
      authorType: "human",
      authorName: "Angelo",
      kind: "approval",
      body: "Looks sharp after v2 render",
    });
    expect(approved.item.status).toBe("ready");

    const thread = await listReviewMessages(item.id);
    expect(thread).toHaveLength(2);
    expect(thread[0]?.kind).toBe("change_request");
    expect(thread[1]?.kind).toBe("approval");
  });

  it("tracks deduplicated insight stats per item and cleans up on delete", async () => {
    const item = await createContentItem({
      projectSlug: "lawa",
      title: "Launch Cut",
      status: "posted",
      publishedAt: 1_700_000_000_000,
    });

    const olderYt = await addInsight({
      contentItemId: item.id,
      platform: "youtube",
      recordedAt: 1_700_010_000_000,
      views: 300,
      likes: 10,
      comments: 1,
    });
    await addInsight({
      contentItemId: item.id,
      platform: "youtube",
      recordedAt: 1_700_050_000_000,
      views: 1000,
      likes: 60,
      comments: 10,
      shares: 5,
      saves: 5,
    });
    await addInsight({
      contentItemId: item.id,
      platform: "instagram",
      recordedAt: 1_700_040_000_000,
      views: 500,
      likes: 40,
      comments: 5,
      shares: 5,
      saves: 10,
    });

    const allForProject = await listInsights({ projectSlug: "lawa" });
    expect(allForProject).toHaveLength(3);

    const listed = await listContentItems({ projectSlug: "lawa" });
    expect(listed[0]?.latestViews).toBe(1500);
    expect(listed[0]?.latestLikes).toBe(100);
    // (60+10+5+5 + 40+5+5+10) / 1500 * 100 = 140 / 1500 * 100 = 9.33
    expect(listed[0]?.latestEngagementRate).toBe(9.33);

    expect(await deleteInsight(olderYt.id)).toBe(true);
    expect(await deleteInsight(olderYt.id)).toBe(false);
    expect(await listInsights({ contentItemId: item.id })).toHaveLength(2);

    await deleteContentItem(item.id);
    expect(await listInsights({ contentItemId: item.id })).toHaveLength(0);
  });

  it("creates, filters, counts, deletes, and cascades content attachments", async () => {
    const itemA = await createContentItem(
      {
        projectSlug: "lawa",
        title: "Courtroom Render",
        generatorTool: "blender",
      },
      "user_angelo",
    );
    const itemB = await createContentItem({
      projectSlug: "lawa",
      title: "Separate Item",
    });

    const initialList = await listContentItems({ projectSlug: "lawa" });
    expect(initialList.find((i) => i.id === itemA.id)?.attachmentCount).toBe(0);

    const promptAtt = await addContentAttachment(
      {
        contentItemId: itemA.id,
        kind: "text",
        role: "prompt",
        title: "Camera & Lighting Prompt",
        notes: "Primary Blender MCP prompt",
        textContent: "Volumetric dusk light through tall courtroom windows",
      },
      "user_angelo",
    );
    expect(promptAtt.id).toMatch(/^cat_/);
    expect(promptAtt.kind).toBe("text");
    expect(promptAtt.role).toBe("prompt");
    expect(promptAtt.createdBy).toBe("user_angelo");
    expect(promptAtt.fileUrl).toBeNull();

    const modelAtt = await addContentAttachment(
      {
        contentItemId: itemA.id,
        kind: "file",
        role: "model_3d",
        title: "Gavel Mesh",
        r2Key: "potencia-dashboard/content/lawa/gavel.glb",
        fileUrl: "/api/content/media?key=potencia-dashboard%2Fcontent%2Flawa%2Fgavel.glb",
        fileName: "gavel.glb",
        contentType: "model/gltf-binary",
        sizeBytes: 24576,
      },
      "user_angelo",
    );
    expect(modelAtt.kind).toBe("file");
    expect(modelAtt.role).toBe("model_3d");
    expect(modelAtt.sizeBytes).toBe(24576);

    const refAtt = await addContentAttachment({
      contentItemId: itemA.id,
      kind: "file",
      title: "Moodboard Link",
      fileUrl: "https://example.com/moodboard.png",
    });
    expect(refAtt.role).toBe("reference");

    const itemBAtt = await addContentAttachment({
      contentItemId: itemB.id,
      kind: "text",
      role: "script",
      title: "VO Script",
      textContent: "Opening narration line",
    });

    expect((await getContentAttachmentById(promptAtt.id))?.title).toBe(
      "Camera & Lighting Prompt",
    );
    expect(await getContentAttachmentById("cat_missing")).toBeNull();

    const allItemA = await listContentAttachments(itemA.id);
    expect(allItemA.map((a) => a.id)).toEqual([
      promptAtt.id,
      modelAtt.id,
      refAtt.id,
    ]);

    const textOnly = await listContentAttachments(itemA.id, { kind: "text" });
    expect(textOnly.map((a) => a.id)).toEqual([promptAtt.id]);

    const filesOnly = await listContentAttachments(itemA.id, { kind: "file" });
    expect(filesOnly.map((a) => a.id)).toEqual([modelAtt.id, refAtt.id]);

    const modelsOnly = await listContentAttachments(itemA.id, {
      role: "model_3d",
    });
    expect(modelsOnly.map((a) => a.id)).toEqual([modelAtt.id]);

    const listedAfterAdd = await listContentItems({ projectSlug: "lawa" });
    expect(listedAfterAdd.find((i) => i.id === itemA.id)?.attachmentCount).toBe(3);
    expect(listedAfterAdd.find((i) => i.id === itemB.id)?.attachmentCount).toBe(1);

    expect(await deleteContentAttachment(refAtt.id)).toBe(true);
    expect(await deleteContentAttachment(refAtt.id)).toBe(false);
    expect(await getContentAttachmentById(refAtt.id)).toBeNull();

    const listedAfterDelete = await listContentItems({ projectSlug: "lawa" });
    expect(
      listedAfterDelete.find((i) => i.id === itemA.id)?.attachmentCount,
    ).toBe(2);

    // Deleting parent content item removes its attachments (via deleteContentItem)
    expect(await deleteContentItem(itemA.id)).toBe(true);
    expect(await listContentAttachments(itemA.id)).toHaveLength(0);

    // Raw SQL DELETE on parent content_items triggers SQLite ON DELETE CASCADE
    instance.db
      .prepare("DELETE FROM content_items WHERE id = ?")
      .run(itemB.id);
    expect(await getContentAttachmentById(itemBAtt.id)).toBeNull();
    expect(await listContentAttachments(itemB.id)).toHaveLength(0);
  });

  it("deletes R2 media on scheduled_native transition while preserving external mediaUrl", async () => {
    deleteR2Mock.mockClear();
    setR2Flag(true);

    const r2Key = "potencia-dashboard/content/lawa/ext-url-video.mp4";
    const externalUrl = "https://cdn.example.com/mirror.mp4";
    const item = await createContentItem(
      {
        projectSlug: "lawa",
        title: "External Mirror Video",
        status: "ready",
        r2Key,
        mediaUrl: externalUrl,
      },
      "user_angelo",
    );

    const updated = await updateContentItem(item.id, {
      status: "scheduled_native",
    });

    expect(updated.status).toBe("scheduled_native");
    expect(updated.r2Key).toBeNull();
    expect(updated.mediaUrl).toBe(externalUrl);
    expect(deleteR2Mock).toHaveBeenCalledTimes(1);
    expect(deleteR2Mock).toHaveBeenCalledWith(r2Key);

    setR2Flag(false);
  });
});
