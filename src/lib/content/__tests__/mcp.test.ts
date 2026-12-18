import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { splitSql } from "../../../../scripts/d1-migrate-lib.mjs";
import { DELETE, GET, POST } from "@/app/api/content/mcp/route";
import {
  authenticateKanbanMcpRequest,
  createUserMcpToken,
} from "@/lib/kanban/mcp/tokens";
import { createContentMcpServer } from "../mcp/server";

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
  const full = path.resolve(process.cwd(), rel);
  return splitSql(readFileSync(full, "utf8"));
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

describe("AI Content Studio MCP server (node:sqlite + InMemoryTransport)", () => {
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

    const server = createContentMcpServer({
      userId: "user_angelo",
      userName: "Angelo",
      userEmail: "angelo@potencia.test",
      tokenId: "kmcp_angelo",
      tokenName: "Blender Studio Agent",
    });

    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);

    client = new Client({ name: "test-content-agent", version: "1.0.0" });
    await client.connect(clientTransport);
  });

  afterEach(async () => {
    await client.close();
    setTestDb(null);
    testDb.db.close();
  });

  it("tools/list registers all 20 content studio tools", async () => {
    const { tools } = await client.listTools();
    const toolNames = tools.map((t) => t.name).sort();
    expect(toolNames).toEqual([
      "add_content_attachment",
      "create_content_upload_url",
      "delete_content_attachment",
      "delete_content_format",
      "delete_content_skill",
      "get_content_format",
      "get_content_item",
      "get_pending_fixes",
      "get_schedule_gaps",
      "list_content_attachments",
      "list_content_formats",
      "list_content_items",
      "list_content_projects",
      "list_content_skills",
      "log_content_insight",
      "post_review_message",
      "resolve_review_comment",
      "upsert_content_format",
      "upsert_content_item",
      "upsert_content_skill",
    ]);
  });

  it("list_content_projects returns available dashboard projects", async () => {
    const res = await call("list_content_projects");
    expect(res.isError).toBe(false);
    expect(Array.isArray(res.json.projects)).toBe(true);
    const lawa = res.json.projects.find(
      (p: { slug: string }) => p.slug === "lawa",
    );
    expect(lawa).toBeDefined();
    expect(lawa.name).toBe("Lawa");
  });

  it("upsert_content_item creates and updates items with URL and timestamp handling", async () => {
    const scheduledIso = "2026-06-15T14:00:00.000Z";
    const created = await call("upsert_content_item", {
      projectSlug: "lawa",
      title: "3D Courtroom Flythrough v1",
      mediaType: "video",
      status: "in_review",
      generatorTool: "blender",
      mediaUrl: "https://cdn.example.com/flythrough-v1.mp4",
      thumbnailUrl: "/api/content/media?key=potencia-dashboard%2Fcontent%2Flawa%2Fthumb.png",
      durationSeconds: 24.5,
      targetPlatforms: ["youtube", "instagram"],
      caption: "See how Lawa organizes evidence in 3D",
      sourcePrompt: "Cinematic camera push through dark glass courtroom",
      scheduledFor: scheduledIso,
    });

    expect(created.isError).toBe(false);
    expect(created.json.created).toBe(true);
    const itemId = created.json.item.id;
    expect(itemId).toMatch(/^ci_/);
    expect(created.json.item.createdBy).toBe("user_angelo");
    expect(created.json.item.generatorTool).toBe("blender");
    expect(created.json.item.scheduledFor).toBe(scheduledIso);
    expect(created.json.item.scheduledForMs).toBe(Date.parse(scheduledIso));

    const updated = await call("upsert_content_item", {
      id: itemId,
      title: "3D Courtroom Flythrough v2",
      mediaUrl: "https://cdn.example.com/flythrough-v2.mp4",
      durationSeconds: 26,
    });
    expect(updated.isError).toBe(false);
    expect(updated.json.created).toBe(false);
    expect(updated.json.item.title).toBe("3D Courtroom Flythrough v2");
    expect(updated.json.item.mediaUrl).toBe(
      "https://cdn.example.com/flythrough-v2.mp4",
    );
    expect(updated.json.item.projectSlug).toBe("lawa");

    // Rejects invalid URL schemes
    const badUrl = await call("upsert_content_item", {
      projectSlug: "lawa",
      title: "Bad URL",
      mediaUrl: "javascript:alert(1)",
    });
    expect(badUrl.isError).toBe(true);
    expect(badUrl.text).toContain("http:// or https://");
  });

  it("handles clip-anchored change_request, get_pending_fixes, resolve_review_comment, and moveToInReview", async () => {
    const created = await call("upsert_content_item", {
      projectSlug: "lawa",
      title: "Three.js Feature Teaser",
      mediaType: "video",
      status: "in_review",
      generatorTool: "threejs",
      mediaUrl: "https://cdn.example.com/teaser-v1.mp4",
      sourcePrompt: "Orbit around floating legal timeline cards",
    });
    const itemId = created.json.item.id;

    // Human posts clip-anchored change_request -> transitions item to changes_requested
    const humanFix = await call("post_review_message", {
      contentItemId: itemId,
      authorType: "human",
      authorName: "Angelo",
      kind: "change_request",
      body: "Lighting pops too brightly during card transition",
      clipStartSec: 4.5,
      clipEndSec: 8,
      clipLabel: "Hook transition",
    });
    expect(humanFix.isError).toBe(false);
    expect(humanFix.json.message.clipRange).toBe("0:04.5 - 0:08");
    expect(humanFix.json.message.status).toBe("open");
    expect(humanFix.json.item.status).toBe("changes_requested");

    // External agent queries pending fixes queue
    const pending = await call("get_pending_fixes", { projectSlug: "lawa" });
    expect(pending.isError).toBe(false);
    expect(pending.json.totalPending).toBe(1);
    const fix = pending.json.fixes[0];
    expect(fix.messageId).toBe(humanFix.json.message.id);
    expect(fix.clipRange).toBe("0:04.5 - 0:08");
    expect(fix.clipStartSec).toBe(4.5);
    expect(fix.clipEndSec).toBe(8);
    expect(fix.clipLabel).toBe("Hook transition");
    expect(fix.body).toBe("Lighting pops too brightly during card transition");
    expect(fix.title).toBe("Three.js Feature Teaser");
    expect(fix.projectSlug).toBe("lawa");
    expect(fix.mediaUrl).toBe("https://cdn.example.com/teaser-v1.mp4");
    expect(fix.generatorTool).toBe("threejs");
    expect(fix.sourcePrompt).toBe("Orbit around floating legal timeline cards");

    // Agent resolves the review comment with an agent_update reply
    const resolved = await call("resolve_review_comment", {
      messageId: fix.messageId,
      resolved: true,
      replyBody: "Softened key light curve between 4.5s and 8.0s in Three.js pass",
    });
    expect(resolved.isError).toBe(false);
    expect(resolved.json.message.status).toBe("resolved");
    expect(resolved.json.message.resolvedBy).toBe("Blender Studio Agent");
    expect(resolved.json.replyMessage).not.toBeNull();
    expect(resolved.json.replyMessage.kind).toBe("agent_update");
    expect(resolved.json.replyMessage.authorType).toBe("agent");

    // Queue is now empty
    const pendingAfter = await call("get_pending_fixes", { contentItemId: itemId });
    expect(pendingAfter.json.totalPending).toBe(0);

    // Agent posts follow-up message and transitions item back to in_review
    const reReview = await call("post_review_message", {
      contentItemId: itemId,
      body: "Uploaded teaser-v2.mp4 for final look",
      moveToInReview: true,
    });
    expect(reReview.isError).toBe(false);
    expect(reReview.json.message.kind).toBe("agent_update");
    expect(reReview.json.message.authorName).toBe("Blender Studio Agent");
    expect(reReview.json.item.status).toBe("in_review");

    // List items and get full item bundle
    const listed = await call("list_content_items", {
      projectSlug: "lawa",
      status: "in_review",
    });
    expect(listed.isError).toBe(false);
    expect(listed.json.totalMatched).toBe(1);

    const detail = await call("get_content_item", { id: itemId });
    expect(detail.isError).toBe(false);
    expect(detail.json.messages).toHaveLength(3);
    expect(detail.json.openFixes).toHaveLength(0);
  });

  it("log_content_insight records snapshots and surfaces them in get_content_item", async () => {
    const created = await call("upsert_content_item", {
      projectSlug: "lawa",
      title: "Launch Reel",
      status: "posted",
      targetPlatforms: ["youtube"],
      publishedAt: "2026-06-01T12:00:00.000Z",
    });
    const itemId = created.json.item.id;

    const logged = await call("log_content_insight", {
      contentItemId: itemId,
      platform: "youtube",
      source: "manual",
      views: 2400,
      likes: 180,
      comments: 24,
      shares: 12,
      saves: 24,
      watchTimeSeconds: 18500,
      avgViewDurationSeconds: 15.4,
      ctrPercent: 6.2,
      followersGained: 19,
      externalPostId: "yt_vid_999",
      notes: "24h check-in",
    });

    expect(logged.isError).toBe(false);
    expect(logged.json.insight.views).toBe(2400);
    expect(logged.json.insight.likes).toBe(180);
    expect(logged.json.insight.ctrPercent).toBe(6.2);
    expect(logged.json.insight.createdBy).toBe("user_angelo");

    const detail = await call("get_content_item", { id: itemId });
    expect(detail.isError).toBe(false);
    expect(detail.json.insights).toHaveLength(1);
    expect(detail.json.insights[0].externalPostId).toBe("yt_vid_999");

    const listed = await call("list_content_items", { projectSlug: "lawa" });
    expect(listed.json.items[0].latestViews).toBe(2400);
    expect(listed.json.items[0].latestEngagementRate).toBe(10);
  });

  it("get_schedule_gaps reports missing/partial dates and ready-unscheduled items", async () => {
    await call("upsert_content_item", {
      projectSlug: "lawa",
      title: "Scheduled Day 1",
      status: "scheduled",
      scheduledFor: "2026-06-01T10:00:00.000Z",
    });
    await call("upsert_content_item", {
      projectSlug: "lawa",
      title: "Posted Day 2",
      status: "posted",
      publishedAt: "2026-06-02T10:00:00.000Z",
    });
    await call("upsert_content_item", {
      projectSlug: "lawa",
      title: "Ready Asset Waiting for Slot",
      status: "ready",
    });

    const gaps = await call("get_schedule_gaps", {
      projectSlug: "lawa",
      startDate: "2026-06-01",
      endDate: "2026-06-04",
      dailyTarget: 2,
    });

    expect(gaps.isError).toBe(false);
    expect(gaps.json.summary.totalDays).toBe(4);
    expect(gaps.json.summary.coveredDays).toBe(0);
    expect(gaps.json.summary.partialDays).toBe(2);
    expect(gaps.json.summary.missingDays).toBe(2);
    expect(gaps.json.summary.readyUnscheduledCount).toBe(1);
    expect(gaps.json.missingDates).toEqual(["2026-06-03", "2026-06-04"]);
    expect(gaps.json.partialDates).toEqual([
      {
        date: "2026-06-01",
        currentCount: 1,
        targetCount: 2,
        missingCount: 1,
      },
      {
        date: "2026-06-02",
        currentCount: 1,
        targetCount: 2,
        missingCount: 1,
      },
    ]);
    expect(gaps.json.readyUnscheduledItems).toHaveLength(1);
    expect(gaps.json.readyUnscheduledItems[0].title).toBe(
      "Ready Asset Waiting for Slot",
    );
  });

  it("supports add_content_attachment, list_content_attachments, get_content_item, get_pending_fixes, and delete_content_attachment", async () => {
    const itemARes = await call("upsert_content_item", {
      projectSlug: "lawa",
      title: "Courtroom Scene v1",
      generatorTool: "blender",
    });
    const itemBRes = await call("upsert_content_item", {
      projectSlug: "lawa",
      title: "Other Scene",
      generatorTool: "threejs",
    });
    const itemAId = itemARes.json.item.id;
    const itemBId = itemBRes.json.item.id;

    // Validation and missing-item guards
    const missingItem = await call("add_content_attachment", {
      contentItemId: "ci_missing",
      kind: "text",
      title: "Prompt",
      textContent: "Hello",
    });
    expect(missingItem.isError).toBe(true);

    const missingTextBody = await call("add_content_attachment", {
      contentItemId: itemAId,
      kind: "text",
      title: "Missing body",
    });
    expect(missingTextBody.isError).toBe(true);

    const missingFileTarget = await call("add_content_attachment", {
      contentItemId: itemAId,
      kind: "file",
      title: "Missing URL/R2",
    });
    expect(missingFileTarget.isError).toBe(true);

    // 1. Add inline text attachment
    const textAdded = await call("add_content_attachment", {
      contentItemId: itemAId,
      kind: "text",
      role: "prompt",
      title: "Blender Camera & Lighting Prompt",
      notes: "Use 35mm lens",
      textContent: "Warm key light across mahogany bench",
    });
    expect(textAdded.isError).toBe(false);
    expect(textAdded.json.attachment.id).toMatch(/^cat_/);
    expect(textAdded.json.attachment.kind).toBe("text");
    expect(textAdded.json.attachment.role).toBe("prompt");
    expect(textAdded.json.attachment.textContent).toBe(
      "Warm key light across mahogany bench",
    );
    expect(textAdded.json.attachment.downloadUrl).toBeNull();
    expect(textAdded.json.attachment.createdBy).toBe("user_angelo");

    // 2. Add R2-backed file attachment (gracefully returns downloadUrl: null when R2 env is unconfigured)
    const r2Added = await call("add_content_attachment", {
      contentItemId: itemAId,
      kind: "file",
      role: "model_3d",
      title: "Gavel Mesh",
      notes: "Subsurf level 2",
      r2Key: "potencia-dashboard/content/lawa/attachments/gavel.glb",
      fileUrl:
        "/api/content/media?key=potencia-dashboard%2Fcontent%2Flawa%2Fattachments%2Fgavel.glb",
      fileName: "gavel.glb",
      contentType: "model/gltf-binary",
      sizeBytes: 4096,
    });
    expect(r2Added.isError).toBe(false);
    expect(r2Added.json.attachment.kind).toBe("file");
    expect(r2Added.json.attachment.role).toBe("model_3d");
    expect(r2Added.json.attachment.downloadUrl).toBeNull();
    expect(r2Added.json.attachment.downloadUrlExpiresInSeconds).toBeNull();

    // 3. Add external HTTP(S) file attachment (uses fileUrl directly as downloadUrl)
    const extAdded = await call("add_content_attachment", {
      contentItemId: itemAId,
      kind: "file",
      role: "reference",
      title: "Moodboard Frame",
      fileUrl: "https://cdn.example.com/moodboard.png",
    });
    expect(extAdded.isError).toBe(false);
    expect(extAdded.json.attachment.downloadUrl).toBe(
      "https://cdn.example.com/moodboard.png",
    );

    // Unfiltered & filtered list_content_attachments
    const listAll = await call("list_content_attachments", {
      contentItemId: itemAId,
    });
    expect(listAll.isError).toBe(false);
    expect(listAll.json.contentItemId).toBe(itemAId);
    expect(listAll.json.count).toBe(3);
    expect(listAll.json.attachments).toHaveLength(3);

    const listText = await call("list_content_attachments", {
      contentItemId: itemAId,
      kind: "text",
    });
    expect(listText.json.count).toBe(1);
    expect(listText.json.attachments[0].id).toBe(textAdded.json.attachment.id);
    expect(listText.json.attachments[0].textContent).toBe(
      "Warm key light across mahogany bench",
    );

    const listModel = await call("list_content_attachments", {
      contentItemId: itemAId,
      kind: "file",
      role: "model_3d",
    });
    expect(listModel.json.count).toBe(1);
    expect(listModel.json.attachments[0].id).toBe(r2Added.json.attachment.id);

    // get_content_item surfaces attachments + attachmentCount
    const detail = await call("get_content_item", { id: itemAId });
    expect(detail.isError).toBe(false);
    expect(detail.json.attachmentCount).toBe(3);
    expect(detail.json.attachments).toHaveLength(3);

    // get_pending_fixes surfaces attachmentCount and attachment summaries
    await call("post_review_message", {
      contentItemId: itemAId,
      authorType: "human",
      authorName: "Angelo",
      kind: "change_request",
      body: "Use attached gavel mesh at 0:03",
      clipStartSec: 3,
      clipEndSec: 5,
    });
    const pending = await call("get_pending_fixes", { contentItemId: itemAId });
    expect(pending.isError).toBe(false);
    expect(pending.json.totalPending).toBe(1);
    expect(pending.json.fixes[0].attachmentCount).toBe(3);
    expect(pending.json.fixes[0].attachments).toHaveLength(3);
    expect(pending.json.fixes[0].attachments[0]).toMatchObject({
      id: textAdded.json.attachment.id,
      kind: "text",
      role: "prompt",
      title: "Blender Camera & Lighting Prompt",
      notes: "Use 35mm lens",
    });

    // delete_content_attachment enforces cross-item ownership
    const wrongDelete = await call("delete_content_attachment", {
      contentItemId: itemBId,
      attachmentId: r2Added.json.attachment.id,
    });
    expect(wrongDelete.isError).toBe(true);

    const afterWrongDelete = await call("list_content_attachments", {
      contentItemId: itemAId,
    });
    expect(afterWrongDelete.json.count).toBe(3);

    // Owning delete removes attachment
    const okDelete = await call("delete_content_attachment", {
      contentItemId: itemAId,
      attachmentId: r2Added.json.attachment.id,
    });
    expect(okDelete.isError).toBe(false);
    expect(okDelete.json).toEqual({
      deleted: true,
      attachmentId: r2Added.json.attachment.id,
    });

    const afterDelete = await call("list_content_attachments", {
      contentItemId: itemAId,
    });
    expect(afterDelete.json.count).toBe(2);
  });

  it("generates short-lived presigned downloadUrl for R2 attachments when R2 is configured", async () => {
    const prev = {
      CLOUDFLARE_R2_ACCESS_KEY_ID: process.env.CLOUDFLARE_R2_ACCESS_KEY_ID,
      CLOUDFLARE_R2_SECRET_ACCESS_KEY:
        process.env.CLOUDFLARE_R2_SECRET_ACCESS_KEY,
      CLOUDFLARE_R2_BUCKET: process.env.CLOUDFLARE_R2_BUCKET,
      CLOUDFLARE_R2_ENDPOINT: process.env.CLOUDFLARE_R2_ENDPOINT,
    };

    process.env.CLOUDFLARE_R2_ACCESS_KEY_ID = "test-access-key";
    process.env.CLOUDFLARE_R2_SECRET_ACCESS_KEY = "test-secret-key";
    process.env.CLOUDFLARE_R2_BUCKET = "potencia-test";
    process.env.CLOUDFLARE_R2_ENDPOINT =
      "https://test-account.r2.cloudflarestorage.com";

    try {
      const created = await call("upsert_content_item", {
        projectSlug: "lawa",
        title: "Presign Test",
      });
      const itemId = created.json.item.id;

      const added = await call("add_content_attachment", {
        contentItemId: itemId,
        kind: "file",
        role: "audio",
        title: "Voiceover WAV",
        r2Key: "potencia-dashboard/content/lawa/attachments/vo.wav",
        fileUrl:
          "/api/content/media?key=potencia-dashboard%2Fcontent%2Flawa%2Fattachments%2Fvo.wav",
      });

      expect(added.isError).toBe(false);
      expect(added.json.attachment.downloadUrl).toMatch(
        /^https:\/\/.*r2\.cloudflarestorage\.com\/.*potencia-dashboard\/content\/lawa\/attachments\/vo\.wav/,
      );
      expect(added.json.attachment.downloadUrl).toContain("X-Amz-Signature=");
      expect(added.json.attachment.downloadUrlExpiresInSeconds).toBe(900);

      const listed = await call("list_content_attachments", {
        contentItemId: itemId,
      });
      expect(listed.json.attachments[0].downloadUrl).toContain(
        "X-Amz-Signature=",
      );
      expect(listed.json.attachments[0].downloadUrlExpiresInSeconds).toBe(900);
    } finally {
      for (const [k, v] of Object.entries(prev)) {
        if (v === undefined) {
          delete process.env[k];
        } else {
          process.env[k] = v;
        }
      }
    }
  });

  it("create_content_upload_url validates inputs, respects R2 config, and presigns PUT URLs for media and attachments", async () => {
    const prev = {
      CLOUDFLARE_R2_ACCESS_KEY_ID: process.env.CLOUDFLARE_R2_ACCESS_KEY_ID,
      CLOUDFLARE_R2_SECRET_ACCESS_KEY:
        process.env.CLOUDFLARE_R2_SECRET_ACCESS_KEY,
      CLOUDFLARE_R2_BUCKET: process.env.CLOUDFLARE_R2_BUCKET,
      CLOUDFLARE_R2_ENDPOINT: process.env.CLOUDFLARE_R2_ENDPOINT,
      R2_ACCESS_KEY_ID: process.env.R2_ACCESS_KEY_ID,
      R2_SECRET_ACCESS_KEY: process.env.R2_SECRET_ACCESS_KEY,
      R2_BUCKET_NAME: process.env.R2_BUCKET_NAME,
      R2_ENDPOINT: process.env.R2_ENDPOINT,
    };

    try {
      for (const k of Object.keys(prev)) {
        delete process.env[k];
      }

      const unconfigured = await call("create_content_upload_url", {
        projectSlug: "fashion-kingdom",
        filename: "reel.mp4",
      });
      expect(unconfigured.isError).toBe(true);
      expect(unconfigured.text).toContain("R2 is not configured");

      process.env.CLOUDFLARE_R2_ACCESS_KEY_ID = "test-access-key";
      process.env.CLOUDFLARE_R2_SECRET_ACCESS_KEY = "test-secret-key";
      process.env.CLOUDFLARE_R2_BUCKET = "potencia-test";
      process.env.CLOUDFLARE_R2_ENDPOINT =
        "https://test-account.r2.cloudflarestorage.com";

      // Default purpose='media', infers video/mp4 from filename
      const videoRes = await call("create_content_upload_url", {
        projectSlug: "fashion-kingdom",
        filename: "rule-of-thirds.mp4",
        contentLength: 11_880_474,
      });
      expect(videoRes.isError).toBe(false);
      expect(videoRes.json.method).toBe("PUT");
      expect(videoRes.json.purpose).toBe("media");
      expect(videoRes.json.contentType).toBe("video/mp4");
      expect(videoRes.json.headers).toEqual({ "Content-Type": "video/mp4" });
      expect(videoRes.json.expiresInSeconds).toBe(900);
      expect(videoRes.json.r2Key).toMatch(
        /^potencia-dashboard\/content\/fashion-kingdom\/[0-9a-f-]+_rule-of-thirds\.mp4$/,
      );
      expect(videoRes.json.mediaUrl).toBe(
        `/api/content/media?key=${encodeURIComponent(videoRes.json.r2Key)}`,
      );
      expect(videoRes.json.fileUrl).toBe(videoRes.json.mediaUrl);
      expect(videoRes.json.uploadUrl).toContain("X-Amz-Signature=");

      // Chaining returned r2Key + mediaUrl into upsert_content_item works
      const created = await call("upsert_content_item", {
        projectSlug: "fashion-kingdom",
        title: "Rule of Thirds",
        mediaType: "video",
        r2Key: videoRes.json.r2Key,
        mediaUrl: videoRes.json.mediaUrl,
        status: "in_review",
      });
      expect(created.isError).toBe(false);
      expect(created.json.item.r2Key).toBe(videoRes.json.r2Key);
      expect(created.json.item.mediaUrl).toBe(videoRes.json.mediaUrl);

      // Attachment purpose allows non-media files like markdown/json/audio
      const attRes = await call("create_content_upload_url", {
        projectSlug: "fashion-kingdom",
        filename: "narration-words.json",
        purpose: "attachment",
        expiresInSeconds: 300,
      });
      expect(attRes.isError).toBe(false);
      expect(attRes.json.purpose).toBe("attachment");
      expect(attRes.json.contentType).toBe("application/json");
      expect(attRes.json.expiresInSeconds).toBe(300);
      expect(attRes.json.r2Key).toMatch(
        /^potencia-dashboard\/content\/fashion-kingdom\/attachments\/[0-9a-f-]+_narration-words\.json$/,
      );

      // Rejects non-media extension for purpose='media'
      const badMedia = await call("create_content_upload_url", {
        projectSlug: "fashion-kingdom",
        filename: "notes.txt",
        purpose: "media",
      });
      expect(badMedia.isError).toBe(true);

      // Rejects oversized contentLength (> 100 MB)
      const tooBig = await call("create_content_upload_url", {
        projectSlug: "fashion-kingdom",
        filename: "huge.mp4",
        contentLength: 100 * 1024 * 1024 + 1,
      });
      expect(tooBig.isError).toBe(true);
      expect(tooBig.text).toContain("100 MB");

      // Rejects invalid projectSlug
      const badSlug = await call("create_content_upload_url", {
        projectSlug: "...",
        filename: "reel.mp4",
      });
      expect(badSlug.isError).toBe(true);
    } finally {
      for (const [k, v] of Object.entries(prev)) {
        if (v === undefined) {
          delete process.env[k];
        } else {
          process.env[k] = v;
        }
      }
    }
  });

  it("handles unconfigured database storage cleanly", async () => {
    delete process.env.CLOUDFLARE_ACCOUNT_ID;
    const res = await call("list_content_items");
    expect(res.isError).toBe(true);
    expect(res.text).toBe("Database storage is not configured");
  });

  it("supports upsert_content_item with formatSlug (set, update, clear to null) across list and get", async () => {
    const created = await call("upsert_content_item", {
      projectSlug: "lawa",
      title: "Motion Hook v1",
      generatorTool: "hyperframes",
      formatSlug: "explainer-short",
    });
    expect(created.isError).toBe(false);
    expect(created.json.item.formatSlug).toBe("explainer-short");

    const itemId = created.json.item.id;
    const detail = await call("get_content_item", { id: itemId });
    expect(detail.isError).toBe(false);
    expect(detail.json.item.formatSlug).toBe("explainer-short");

    const listed = await call("list_content_items", { projectSlug: "lawa" });
    expect(listed.isError).toBe(false);
    expect(listed.json.items[0].formatSlug).toBe("explainer-short");

    const updated = await call("upsert_content_item", {
      id: itemId,
      formatSlug: "case-breakdown",
    });
    expect(updated.isError).toBe(false);
    expect(updated.json.item.formatSlug).toBe("case-breakdown");

    const cleared = await call("upsert_content_item", {
      id: itemId,
      formatSlug: null,
    });
    expect(cleared.isError).toBe(false);
    expect(cleared.json.item.formatSlug).toBeNull();

    const detailAfterClear = await call("get_content_item", { id: itemId });
    expect(detailAfterClear.json.item.formatSlug).toBeNull();
  });

  it("supports content formats & skills MCP tools (upsert, list, get with skillRecords, delete)", async () => {
    // 1. Upsert skills
    const skillCreate = await call("upsert_content_skill", {
      slug: "Kinetic-Type",
      name: "Kinetic Typography",
      description: "High-contrast beat-synced kinetic captions",
      scope: "local",
      sourcePath: ".agents/skills/kinetic-type/SKILL.md",
      instructionsMarkdown: "# Kinetic Type\nSync word reveals to beat markers.",
      tags: ["captions", "motion", "captions"],
    });
    expect(skillCreate.isError).toBe(false);
    expect(skillCreate.json.created).toBe(true);
    const skillId = skillCreate.json.skill.id;
    expect(skillId).toMatch(/^skl_/);
    expect(skillCreate.json.skill.slug).toBe("kinetic-type");
    expect(skillCreate.json.skill.tags).toEqual(["captions", "motion"]);
    expect(skillCreate.json.skill.instructionsMarkdown).toContain("# Kinetic Type");

    // Idempotent upsert by slug preserves id and keeps omitted fields
    const skillUpdate = await call("upsert_content_skill", {
      slug: "kinetic-type",
      name: "Kinetic Typography v2",
    });
    expect(skillUpdate.isError).toBe(false);
    expect(skillUpdate.json.created).toBe(false);
    expect(skillUpdate.json.skill.id).toBe(skillId);
    expect(skillUpdate.json.skill.instructionsMarkdown).toContain("# Kinetic Type");

    // Inactive global skill
    await call("upsert_content_skill", {
      slug: "legacy-fade",
      name: "Legacy Fade",
      scope: "global",
      instructionsMarkdown: "Secret legacy instructions",
      isActive: false,
    });

    // list_content_skills omits instructionsMarkdown by default
    const skillsLight = await call("list_content_skills", {});
    expect(skillsLight.isError).toBe(false);
    expect(skillsLight.json.totalMatched).toBe(1);
    expect(skillsLight.json.skills[0].slug).toBe("kinetic-type");
    expect("instructionsMarkdown" in skillsLight.json.skills[0]).toBe(false);

    // includeInstructions: true + includeInactive: true returns full markdown & inactive
    const skillsFull = await call("list_content_skills", {
      includeInactive: true,
      includeInstructions: true,
    });
    expect(skillsFull.isError).toBe(false);
    expect(skillsFull.json.totalMatched).toBe(2);
    const kineticFull = skillsFull.json.skills.find(
      (s: { slug: string }) => s.slug === "kinetic-type",
    );
    expect(kineticFull.instructionsMarkdown).toContain("# Kinetic Type");

    // 2. Upsert formats
    const fmtCreate = await call("upsert_content_format", {
      slug: "Explainer-Short",
      name: "Explainer Short",
      orientations: ["9:16", "1:1", "9:16"],
      defaultOrientation: "9:16",
      lengthRange: "45-60s",
      engine: "hyperframes",
      skills: ["kinetic-type", "missing-skill"],
      outputCategory: "shorts",
      supportedNiches: ["legaltech", "saas"],
      sceneArchitecture: "single_hyperframes",
      pacingMinSec: 1.5,
      pacingMaxSec: 3.5,
      animationNotes: "Fast hook punch-in at 0.3s",
      scriptTemplate: "Hook -> Problem -> Payoff",
    });
    expect(fmtCreate.isError).toBe(false);
    expect(fmtCreate.json.created).toBe(true);
    const fmtId = fmtCreate.json.format.id;
    expect(fmtId).toMatch(/^fmt_/);
    expect(fmtCreate.json.format.slug).toBe("explainer-short");
    expect(fmtCreate.json.format.orientations).toEqual(["9:16", "1:1"]);
    expect(fmtCreate.json.format.createdBy).toBe("user_angelo");

    // Idempotent upsert by id updates fields and preserves createdBy/id
    const fmtUpdate = await call("upsert_content_format", {
      id: fmtId,
      slug: "explainer-short",
      name: "Explainer Short Pro",
      engine: "hyperframes",
    });
    expect(fmtUpdate.isError).toBe(false);
    expect(fmtUpdate.json.created).toBe(false);
    expect(fmtUpdate.json.format.id).toBe(fmtId);
    expect(fmtUpdate.json.format.animationNotes).toBe("Fast hook punch-in at 0.3s");

    // Inactive format for filter check
    await call("upsert_content_format", {
      slug: "archived-doc",
      name: "Archived Doc",
      engine: "ffmpeg",
      outputCategory: "docs",
      isActive: false,
    });

    const formatsListed = await call("list_content_formats", {
      outputCategory: "shorts",
      orientation: "9:16",
      niche: "LegalTech",
    });
    expect(formatsListed.isError).toBe(false);
    expect(formatsListed.json.totalMatched).toBe(1);
    expect(formatsListed.json.formats[0].id).toBe(fmtId);

    const formatsWithInactive = await call("list_content_formats", {
      includeInactive: true,
    });
    expect(formatsWithInactive.json.totalMatched).toBe(2);

    // get_content_format returns format + matching skillRecords
    const fmtDetail = await call("get_content_format", { slug: "explainer-short" });
    expect(fmtDetail.isError).toBe(false);
    expect(fmtDetail.json.format.id).toBe(fmtId);
    expect(fmtDetail.json.skillRecords).toHaveLength(1);
    expect(fmtDetail.json.skillRecords[0].slug).toBe("kinetic-type");
    expect(fmtDetail.json.skillRecords[0].instructionsMarkdown).toContain("# Kinetic Type");

    // Validation failure on get_content_format without id or slug
    const missingLookup = await call("get_content_format", {});
    expect(missingLookup.isError).toBe(true);

    // delete_content_format and delete_content_skill return { ok: true, id }
    const fmtDeleted = await call("delete_content_format", { slug: "explainer-short" });
    expect(fmtDeleted.isError).toBe(false);
    expect(fmtDeleted.json).toEqual({ ok: true, id: fmtId });

    const fmtAfterDelete = await call("get_content_format", { id: fmtId });
    expect(fmtAfterDelete.isError).toBe(true);

    const skillDeleted = await call("delete_content_skill", { id: skillId });
    expect(skillDeleted.isError).toBe(false);
    expect(skillDeleted.json).toEqual({ ok: true, id: skillId });
  });
});

describe("Content MCP authentication & HTTP route handler", () => {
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

  it("rejects unauthenticated POST with 401 and realm content-mcp", async () => {
    const req = new Request("http://localhost:3000/api/content/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", method: "tools/list", id: 1 }),
    });

    const res = await POST(req);
    expect(res.status).toBe(401);
    expect(res.headers.get("WWW-Authenticate")).toBe(
      'Bearer realm="content-mcp"',
    );
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("rejects GET and DELETE with 405 Method Not Allowed", async () => {
    const created = await createUserMcpToken("user_angelo", "Content Agent");
    const authCheck = await authenticateKanbanMcpRequest(
      `Bearer ${created.token}`,
    );
    expect(authCheck.ok).toBe(true);

    const getRes = await GET(
      new Request("http://localhost:3000/api/content/mcp", {
        method: "GET",
        headers: { Authorization: `Bearer ${created.token}` },
      }),
    );
    expect(getRes.status).toBe(405);
    expect(getRes.headers.get("Allow")).toBe("POST");

    const delRes = await DELETE(
      new Request("http://localhost:3000/api/content/mcp", {
        method: "DELETE",
        headers: { Authorization: `Bearer ${created.token}` },
      }),
    );
    expect(delRes.status).toBe(405);
  });

  it("serves authenticated Streamable HTTP tools/list via POST", async () => {
    const created = await createUserMcpToken("user_angelo", "Content HTTP");

    const res = await POST(
      new Request("http://localhost:3000/api/content/mcp", {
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
    expect(names).toContain("get_pending_fixes");
    expect(names).toContain("upsert_content_item");
    expect(names).toContain("list_content_formats");
    expect(names).toContain("upsert_content_format");
    expect(names).toContain("list_content_skills");
  });

  it("executes upsert_content_format and list_content_formats via /api/content/mcp POST with kbn_ bearer token", async () => {
    const created = await createUserMcpToken("user_angelo", "Motion Studio");

    const upsertRes = await POST(
      new Request("http://localhost:3000/api/content/mcp", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${created.token}`,
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          method: "tools/call",
          params: {
            name: "upsert_content_format",
            arguments: {
              slug: "brand-loop",
              name: "Brand Loop",
              engine: "hyperframes",
              outputCategory: "brand",
              orientations: ["16:9", "1:1"],
            },
          },
          id: 2,
        }),
      }),
    );

    expect(upsertRes.status).toBe(200);
    const upsertJson = await upsertRes.json();
    const upsertPayload = JSON.parse(upsertJson.result.content[0].text);
    expect(upsertPayload.created).toBe(true);
    expect(upsertPayload.format.slug).toBe("brand-loop");
    expect(upsertPayload.format.createdBy).toBe("user_angelo");

    const listRes = await POST(
      new Request("http://localhost:3000/api/content/mcp", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${created.token}`,
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          method: "tools/call",
          params: {
            name: "list_content_formats",
            arguments: { outputCategory: "brand" },
          },
          id: 3,
        }),
      }),
    );

    expect(listRes.status).toBe(200);
    const listJson = await listRes.json();
    const listPayload = JSON.parse(listJson.result.content[0].text);
    expect(listPayload.totalMatched).toBe(1);
    expect(listPayload.formats[0].slug).toBe("brand-loop");
  });
});
