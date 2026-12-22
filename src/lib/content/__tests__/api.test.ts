import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { splitSql } from "../../../../scripts/d1-migrate-lib.mjs";
import { GET as listContent, POST as createContent } from "@/app/api/content/route";
import {
  DELETE as deleteContent,
  GET as getContent,
  PATCH as patchContent,
} from "@/app/api/content/[id]/route";
import {
  GET as listMessages,
  POST as postMessage,
} from "@/app/api/content/[id]/messages/route";
import { PATCH as patchMessage } from "@/app/api/content/[id]/messages/[messageId]/route";
import {
  GET as listItemInsights,
  POST as postItemInsight,
} from "@/app/api/content/[id]/insights/route";
import { DELETE as deleteItemInsight } from "@/app/api/content/[id]/insights/[insightId]/route";
import { GET as getAggregatedInsights } from "@/app/api/content/insights/route";
import { GET as getCalendar } from "@/app/api/content/calendar/route";
import { POST as uploadMedia } from "@/app/api/content/upload/route";
import { GET as getSignedMedia } from "@/app/api/content/media/route";
import {
  GET as listAttachments,
  POST as postAttachment,
} from "@/app/api/content/[id]/attachments/route";
import { DELETE as deleteAttachment } from "@/app/api/content/[id]/attachments/[attachmentId]/route";

const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite");

type SqliteDbInstance = {
  db: InstanceType<typeof DatabaseSync>;
  query: <T = Record<string, unknown>>(
    sql: string,
    params?: unknown[],
  ) => Promise<{ results: T[]; meta?: Record<string, unknown> }>;
  batch: (statements: { sql: string; params?: unknown[] }[]) => Promise<void>;
};

const {
  getTestDb,
  setTestDb,
  getMockSession,
  setMockSession,
  getR2Flag,
  setR2Flag,
  putR2Mock,
  presignR2Mock,
  deleteR2Mock,
} = vi.hoisted(() => {
  let dbInstance: SqliteDbInstance | null = null;
  let sessionValue: {
    user: { id: string; name: string; email: string };
  } | null = null;
  let r2Ready = true;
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
    getR2Flag: () => r2Ready,
    setR2Flag: (flag: boolean) => {
      r2Ready = flag;
    },
    putR2Mock: vi.fn(async (opts: { key: string; contentLength?: number }) => ({
      bucket: "test-bucket",
      key: opts.key,
      sizeBytes: opts.contentLength,
    })),
    presignR2Mock: vi.fn(async (opts: { key: string; expiresInSeconds?: number }) => ({
      url: `https://test-bucket.r2.cloudflarestorage.com/${opts.key}?X-Sig=test`,
      expiresIn: opts.expiresInSeconds ?? 600,
      bucket: "test-bucket",
      key: opts.key,
    })),
    deleteR2Mock: vi.fn(async (key: string) => ({
      bucket: "test-bucket",
      key,
      existed: true,
    })),
  };
});

vi.mock("@/lib/auth/server", () => ({
  getSession: async () => getMockSession(),
}));

vi.mock("@/lib/r2/config", () => ({
  r2Configured: () => getR2Flag(),
}));

vi.mock("@/lib/r2/client", () => ({
  putR2Object: putR2Mock,
  presignR2GetUrl: presignR2Mock,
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
    ...readMigration("migrations/0002_add_todo_column.sql"),
    ...readMigration("migrations/0002_youtube.sql"),
    ...readMigration("migrations/0007_video_editor.sql"),
    ...readMigration("migrations/0012_ai_content_studio.sql"),
    ...readMigration("migrations/0013_content_attachments.sql"),
    ...readMigration("migrations/0015_content_formats_and_skills.sql"),
    ...readMigration("migrations/0018_content_posting_frequencies.sql"),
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

function nextReq(url: string, init?: ConstructorParameters<typeof NextRequest>[1]) {
  return new NextRequest(url, init);
}

describe("AI Content Studio REST API routes", () => {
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
    setR2Flag(true);
    putR2Mock.mockClear();
    presignR2Mock.mockClear();
  });

  afterEach(() => {
    setTestDb(null);
    testDb.db.close();
  });

  it("enforces session authentication (401) across all content endpoints", async () => {
    setMockSession(null);

    const routes = await Promise.all([
      listContent(nextReq("http://localhost:3000/api/content")),
      createContent(
        nextReq("http://localhost:3000/api/content", {
          method: "POST",
          body: JSON.stringify({ projectSlug: "lawa", title: "Test" }),
        }),
      ),
      getContent(nextReq("http://localhost:3000/api/content/ci_1"), {
        params: Promise.resolve({ id: "ci_1" }),
      }),
      listMessages(nextReq("http://localhost:3000/api/content/ci_1/messages"), {
        params: Promise.resolve({ id: "ci_1" }),
      }),
      patchMessage(
        nextReq("http://localhost:3000/api/content/ci_1/messages/crm_1", {
          method: "PATCH",
          body: JSON.stringify({ resolved: true }),
        }),
        { params: Promise.resolve({ id: "ci_1", messageId: "crm_1" }) },
      ),
      listItemInsights(
        nextReq("http://localhost:3000/api/content/ci_1/insights"),
        { params: Promise.resolve({ id: "ci_1" }) },
      ),
      deleteItemInsight(
        nextReq("http://localhost:3000/api/content/ci_1/insights/cin_1", {
          method: "DELETE",
        }),
        { params: Promise.resolve({ id: "ci_1", insightId: "cin_1" }) },
      ),
      getAggregatedInsights(
        nextReq("http://localhost:3000/api/content/insights"),
      ),
      getCalendar(nextReq("http://localhost:3000/api/content/calendar")),
      uploadMedia(
        nextReq("http://localhost:3000/api/content/upload", { method: "POST" }),
      ),
      getSignedMedia(
        nextReq(
          "http://localhost:3000/api/content/media?key=potencia-dashboard/content/lawa/a.mp4",
        ),
      ),
      listAttachments(
        nextReq("http://localhost:3000/api/content/ci_1/attachments"),
        { params: Promise.resolve({ id: "ci_1" }) },
      ),
      postAttachment(
        nextReq("http://localhost:3000/api/content/ci_1/attachments", {
          method: "POST",
          body: JSON.stringify({
            kind: "text",
            title: "Prompt",
            textContent: "Hello",
          }),
        }),
        { params: Promise.resolve({ id: "ci_1" }) },
      ),
      deleteAttachment(
        nextReq("http://localhost:3000/api/content/ci_1/attachments/cat_1", {
          method: "DELETE",
        }),
        { params: Promise.resolve({ id: "ci_1", attachmentId: "cat_1" }) },
      ),
    ]);

    for (const res of routes) {
      expect(res.status).toBe(401);
    }
  });

  it("supports full CRUD, filtering, and validation on /api/content and /api/content/[id]", async () => {
    const badCreate = await createContent(
      nextReq("http://localhost:3000/api/content", {
        method: "POST",
        body: JSON.stringify({
          projectSlug: "lawa",
          title: "Bad URL",
          mediaUrl: "ftp://example.com/file.mp4",
        }),
      }),
    );
    expect(badCreate.status).toBe(400);

    const createRes = await createContent(
      nextReq("http://localhost:3000/api/content", {
        method: "POST",
        body: JSON.stringify({
          projectSlug: "lawa",
          title: "Blender Hero Shot",
          mediaType: "video",
          generatorTool: "blender",
          mediaUrl: "/api/content/media?key=potencia-dashboard%2Fcontent%2Flawa%2Fhero.mp4",
          targetPlatforms: ["youtube", "x"],
          scheduledFor: "2026-07-10T16:00:00.000Z",
        }),
      }),
    );
    expect(createRes.status).toBe(201);
    const createdJson = await createRes.json();
    const itemId = createdJson.item.id;
    expect(createdJson.item.createdBy).toBe("user_angelo");
    expect(createdJson.item.scheduledFor).toBe(
      Date.parse("2026-07-10T16:00:00.000Z"),
    );

    const listRes = await listContent(
      nextReq("http://localhost:3000/api/content?projectSlug=lawa&platform=x"),
    );
    expect(listRes.status).toBe(200);
    const listJson = await listRes.json();
    expect(listJson.storageConfigured).toBe(true);
    expect(listJson.items).toHaveLength(1);
    expect(listJson.projects.length).toBeGreaterThanOrEqual(1);

    const patchRes = await patchContent(
      nextReq(`http://localhost:3000/api/content/${itemId}`, {
        method: "PATCH",
        body: JSON.stringify({ status: "ready", caption: "Updated caption" }),
      }),
      { params: Promise.resolve({ id: itemId }) },
    );
    expect(patchRes.status).toBe(200);
    const patchJson = await patchRes.json();
    expect(patchJson.item.status).toBe("ready");
    expect(patchJson.item.caption).toBe("Updated caption");

    const getRes = await getContent(
      nextReq(`http://localhost:3000/api/content/${itemId}`),
      { params: Promise.resolve({ id: itemId }) },
    );
    expect(getRes.status).toBe(200);
    const getJson = await getRes.json();
    expect(getJson.item.id).toBe(itemId);
    expect(getJson.messages).toEqual([]);
    expect(getJson.insights).toEqual([]);
    expect(getJson.attachments).toEqual([]);

    const delRes = await deleteContent(
      nextReq(`http://localhost:3000/api/content/${itemId}`, {
        method: "DELETE",
      }),
      { params: Promise.resolve({ id: itemId }) },
    );
    expect(delRes.status).toBe(200);
    expect(await delRes.json()).toEqual({ deleted: true });

    const notFound = await getContent(
      nextReq(`http://localhost:3000/api/content/${itemId}`),
      { params: Promise.resolve({ id: itemId }) },
    );
    expect(notFound.status).toBe(404);
  });

  it("handles review messages, clip timestamps, resolution, and cross-item protection", async () => {
    const itemARes = await createContent(
      nextReq("http://localhost:3000/api/content", {
        method: "POST",
        body: JSON.stringify({ projectSlug: "lawa", title: "Item A" }),
      }),
    );
    const itemBRes = await createContent(
      nextReq("http://localhost:3000/api/content", {
        method: "POST",
        body: JSON.stringify({ projectSlug: "lawa", title: "Item B" }),
      }),
    );
    const itemAId = (await itemARes.json()).item.id;
    const itemBId = (await itemBRes.json()).item.id;

    const msgRes = await postMessage(
      nextReq(`http://localhost:3000/api/content/${itemAId}/messages`, {
        method: "POST",
        body: JSON.stringify({
          kind: "change_request",
          body: "Fix jitter at intro",
          clipStartSec: 2,
          clipEndSec: 5.5,
          clipLabel: "Intro",
          autoTransition: true,
        }),
      }),
      { params: Promise.resolve({ id: itemAId }) },
    );
    expect(msgRes.status).toBe(201);
    const msgJson = await msgRes.json();
    expect(msgJson.message.authorType).toBe("human");
    expect(msgJson.message.authorName).toBe("Angelo");
    expect(msgJson.item.status).toBe("changes_requested");

    // Item A should appear in hasOpenFixes=true filter
    const openFixesRes = await listContent(
      nextReq("http://localhost:3000/api/content?hasOpenFixes=1"),
    );
    const openFixesJson = await openFixesRes.json();
    expect(openFixesJson.items.map((i: { id: string }) => i.id)).toEqual([
      itemAId,
    ]);

    // Cross-item IDOR attempt must 404
    const wrongItemResolve = await patchMessage(
      nextReq(
        `http://localhost:3000/api/content/${itemBId}/messages/${msgJson.message.id}`,
        {
          method: "PATCH",
          body: JSON.stringify({ resolved: true }),
        },
      ),
      {
        params: Promise.resolve({
          id: itemBId,
          messageId: msgJson.message.id,
        }),
      },
    );
    expect(wrongItemResolve.status).toBe(404);

    // Resolving on owning item succeeds
    const resolvedRes = await patchMessage(
      nextReq(
        `http://localhost:3000/api/content/${itemAId}/messages/${msgJson.message.id}`,
        {
          method: "PATCH",
          body: JSON.stringify({ resolved: true }),
        },
      ),
      {
        params: Promise.resolve({
          id: itemAId,
          messageId: msgJson.message.id,
        }),
      },
    );
    expect(resolvedRes.status).toBe(200);
    const resolvedJson = await resolvedRes.json();
    expect(resolvedJson.message.status).toBe("resolved");
    expect(resolvedJson.message.resolvedBy).toBe("Angelo");
  });

  it("handles item insights, aggregated /api/content/insights, and /api/content/calendar", async () => {
    const createRes = await createContent(
      nextReq("http://localhost:3000/api/content", {
        method: "POST",
        body: JSON.stringify({
          projectSlug: "lawa",
          title: "Posted Walkthrough",
          status: "posted",
          publishedAt: "2026-08-05T12:00:00.000Z",
          targetPlatforms: ["youtube"],
        }),
      }),
    );
    const itemId = (await createRes.json()).item.id;

    const addIns = await postItemInsight(
      nextReq(`http://localhost:3000/api/content/${itemId}/insights`, {
        method: "POST",
        body: JSON.stringify({
          platform: "youtube",
          views: 500,
          likes: 40,
          comments: 10,
          followersGained: 5,
        }),
      }),
      { params: Promise.resolve({ id: itemId }) },
    );
    expect(addIns.status).toBe(201);
    const insightId = (await addIns.json()).insight.id;

    const aggRes = await getAggregatedInsights(
      nextReq("http://localhost:3000/api/content/insights?projectSlug=lawa"),
    );
    expect(aggRes.status).toBe(200);
    const aggJson = await aggRes.json();
    expect(aggJson.summary.totals.views).toBe(500);
    expect(aggJson.providers).toHaveLength(6);

    const calRes = await getCalendar(
      nextReq(
        "http://localhost:3000/api/content/calendar?projectSlug=lawa&startDate=2026-08-01&endDate=2026-08-05&dailyTarget=1",
      ),
    );
    expect(calRes.status).toBe(200);
    const calJson = await calRes.json();
    expect(calJson.calendar.totalPosted).toBe(1);
    expect(calJson.calendar.coveredDays).toBe(1);
    expect(calJson.calendar.missingDays).toBe(4);

    const delIns = await deleteItemInsight(
      nextReq(
        `http://localhost:3000/api/content/${itemId}/insights/${insightId}`,
        { method: "DELETE" },
      ),
      { params: Promise.resolve({ id: itemId, insightId }) },
    );
    expect(delIns.status).toBe(200);
    expect(await delIns.json()).toEqual({ deleted: true });
  });

  it("handles R2 upload validation, 503 when R2 unconfigured, and media presign guards", async () => {
    // 1. R2 not configured -> 503
    setR2Flag(false);
    const formUnconf = new FormData();
    formUnconf.set("projectSlug", "lawa");
    formUnconf.set("file", new File(["abc"], "clip.mp4", { type: "video/mp4" }));
    const unconfRes = await uploadMedia(
      nextReq("http://localhost:3000/api/content/upload", {
        method: "POST",
        body: formUnconf,
      }),
    );
    expect(unconfRes.status).toBe(503);

    // 2. Rejects unsupported MIME type
    setR2Flag(true);
    const badForm = new FormData();
    badForm.set("projectSlug", "lawa");
    badForm.set("file", new File(["hello"], "evil.html", { type: "text/html" }));
    const badTypeRes = await uploadMedia(
      nextReq("http://localhost:3000/api/content/upload", {
        method: "POST",
        body: badForm,
      }),
    );
    expect(badTypeRes.status).toBe(400);

    // 3. Valid video upload succeeds
    const okForm = new FormData();
    okForm.set("projectSlug", "Lawa App");
    okForm.set(
      "file",
      new File([new Uint8Array([1, 2, 3, 4])], "hero render.mp4", {
        type: "video/mp4",
      }),
    );
    const okRes = await uploadMedia(
      nextReq("http://localhost:3000/api/content/upload", {
        method: "POST",
        body: okForm,
      }),
    );
    expect(okRes.status).toBe(201);
    const okJson = await okRes.json();
    expect(okJson.r2Key).toMatch(
      /^potencia-dashboard\/content\/lawa_app\/[0-9a-f-]+_hero_render\.mp4$/,
    );
    expect(okJson.mediaUrl).toBe(
      `/api/content/media?key=${encodeURIComponent(okJson.r2Key)}`,
    );
    expect(okJson.contentType).toBe("video/mp4");
    expect(okJson.sizeBytes).toBe(4);
    expect(putR2Mock).toHaveBeenCalledTimes(1);

    // 4. Media route rejects bad keys (400) and redirects valid keys (302)
    const badPrefix = await getSignedMedia(
      nextReq(
        "http://localhost:3000/api/content/media?key=potencia-dashboard/youtube/secret.mp4",
      ),
    );
    expect(badPrefix.status).toBe(400);

    const traversal = await getSignedMedia(
      nextReq(
        "http://localhost:3000/api/content/media?key=potencia-dashboard/content/lawa/../secret.mp4",
      ),
    );
    expect(traversal.status).toBe(400);

    const validMedia = await getSignedMedia(
      nextReq(
        `http://localhost:3000/api/content/media?key=${encodeURIComponent(okJson.r2Key)}`,
      ),
    );
    expect(validMedia.status).toBe(302);
    expect(validMedia.headers.get("location")).toContain(okJson.r2Key);
    expect(presignR2Mock).toHaveBeenCalledWith({
      key: okJson.r2Key,
      expiresInSeconds: 900,
    });
  });

  it("handles attachments CRUD, filtering, cross-item 404 guard, and GET /api/content/[id] inclusion", async () => {
    const itemARes = await createContent(
      nextReq("http://localhost:3000/api/content", {
        method: "POST",
        body: JSON.stringify({ projectSlug: "lawa", title: "3D Scene A" }),
      }),
    );
    const itemBRes = await createContent(
      nextReq("http://localhost:3000/api/content", {
        method: "POST",
        body: JSON.stringify({ projectSlug: "lawa", title: "3D Scene B" }),
      }),
    );
    const itemAId = (await itemARes.json()).item.id;
    const itemBId = (await itemBRes.json()).item.id;

    // 404 when parent content item does not exist
    const missingGet = await listAttachments(
      nextReq("http://localhost:3000/api/content/ci_missing/attachments"),
      { params: Promise.resolve({ id: "ci_missing" }) },
    );
    expect(missingGet.status).toBe(404);

    const missingPost = await postAttachment(
      nextReq("http://localhost:3000/api/content/ci_missing/attachments", {
        method: "POST",
        body: JSON.stringify({
          kind: "text",
          title: "Prompt",
          textContent: "Hello",
        }),
      }),
      { params: Promise.resolve({ id: "ci_missing" }) },
    );
    expect(missingPost.status).toBe(404);

    // 400 on invalid attachment payload
    const badPost = await postAttachment(
      nextReq(`http://localhost:3000/api/content/${itemAId}/attachments`, {
        method: "POST",
        body: JSON.stringify({
          kind: "text",
          title: "Empty text snippet",
        }),
      }),
      { params: Promise.resolve({ id: itemAId }) },
    );
    expect(badPost.status).toBe(400);

    // Create text attachment
    const createTextRes = await postAttachment(
      nextReq(`http://localhost:3000/api/content/${itemAId}/attachments`, {
        method: "POST",
        body: JSON.stringify({
          kind: "text",
          role: "prompt",
          title: "Camera Prompt",
          notes: "Keep subtle handheld sway",
          textContent: "Slow dolly forward into sunlit desk",
        }),
      }),
      { params: Promise.resolve({ id: itemAId }) },
    );
    expect(createTextRes.status).toBe(201);
    const textAtt = (await createTextRes.json()).attachment;
    expect(textAtt.id).toMatch(/^cat_/);
    expect(textAtt.createdBy).toBe("user_angelo");
    expect(textAtt.kind).toBe("text");
    expect(textAtt.role).toBe("prompt");

    // Create file attachment
    const createFileRes = await postAttachment(
      nextReq(`http://localhost:3000/api/content/${itemAId}/attachments`, {
        method: "POST",
        body: JSON.stringify({
          kind: "file",
          role: "model_3d",
          title: "Bottle Mesh",
          r2Key: "potencia-dashboard/content/lawa/attachments/bottle.glb",
          fileUrl:
            "/api/content/media?key=potencia-dashboard%2Fcontent%2Flawa%2Fattachments%2Fbottle.glb",
          fileName: "bottle.glb",
          contentType: "model/gltf-binary",
          sizeBytes: 2048,
        }),
      }),
      { params: Promise.resolve({ id: itemAId }) },
    );
    expect(createFileRes.status).toBe(201);
    const fileAtt = (await createFileRes.json()).attachment;
    expect(fileAtt.role).toBe("model_3d");
    expect(fileAtt.sizeBytes).toBe(2048);

    // List all, filter by kind, filter by role
    const allRes = await listAttachments(
      nextReq(`http://localhost:3000/api/content/${itemAId}/attachments`),
      { params: Promise.resolve({ id: itemAId }) },
    );
    expect(allRes.status).toBe(200);
    expect((await allRes.json()).attachments).toHaveLength(2);

    const textOnlyRes = await listAttachments(
      nextReq(
        `http://localhost:3000/api/content/${itemAId}/attachments?kind=text`,
      ),
      { params: Promise.resolve({ id: itemAId }) },
    );
    expect(textOnlyRes.status).toBe(200);
    expect(
      (await textOnlyRes.json()).attachments.map((a: { id: string }) => a.id),
    ).toEqual([textAtt.id]);

    const modelOnlyRes = await listAttachments(
      nextReq(
        `http://localhost:3000/api/content/${itemAId}/attachments?role=model_3d`,
      ),
      { params: Promise.resolve({ id: itemAId }) },
    );
    expect(modelOnlyRes.status).toBe(200);
    expect(
      (await modelOnlyRes.json()).attachments.map((a: { id: string }) => a.id),
    ).toEqual([fileAtt.id]);

    // Invalid query filter returns 400
    const badFilterRes = await listAttachments(
      nextReq(
        `http://localhost:3000/api/content/${itemAId}/attachments?kind=invalid`,
      ),
      { params: Promise.resolve({ id: itemAId }) },
    );
    expect(badFilterRes.status).toBe(400);

    // GET /api/content/[id] includes attachments
    const detailRes = await getContent(
      nextReq(`http://localhost:3000/api/content/${itemAId}`),
      { params: Promise.resolve({ id: itemAId }) },
    );
    expect(detailRes.status).toBe(200);
    const detailJson = await detailRes.json();
    expect(detailJson.attachments).toHaveLength(2);
    expect(detailJson.attachments.map((a: { id: string }) => a.id)).toEqual([
      textAtt.id,
      fileAtt.id,
    ]);

    // Cross-item DELETE guard returns 404 without deleting
    const crossDeleteRes = await deleteAttachment(
      nextReq(
        `http://localhost:3000/api/content/${itemBId}/attachments/${fileAtt.id}`,
        { method: "DELETE" },
      ),
      { params: Promise.resolve({ id: itemBId, attachmentId: fileAtt.id }) },
    );
    expect(crossDeleteRes.status).toBe(404);

    // Owning DELETE succeeds
    const delRes = await deleteAttachment(
      nextReq(
        `http://localhost:3000/api/content/${itemAId}/attachments/${fileAtt.id}`,
        { method: "DELETE" },
      ),
      { params: Promise.resolve({ id: itemAId, attachmentId: fileAtt.id }) },
    );
    expect(delRes.status).toBe(200);
    expect(await delRes.json()).toEqual({ deleted: true });

    const remainingRes = await listAttachments(
      nextReq(`http://localhost:3000/api/content/${itemAId}/attachments`),
      { params: Promise.resolve({ id: itemAId }) },
    );
    expect(
      (await remainingRes.json()).attachments.map((a: { id: string }) => a.id),
    ).toEqual([textAtt.id]);
  });

  it("accepts purpose=attachment uploads for .glb, .txt, and .mp3 files and stores under /attachments/", async () => {
    // Default purpose=media still rejects .mp3
    const mediaMp3Form = new FormData();
    mediaMp3Form.set("projectSlug", "lawa");
    mediaMp3Form.set(
      "file",
      new File(["mp3"], "voice.mp3", { type: "audio/mpeg" }),
    );
    const rejectedMediaMp3 = await uploadMedia(
      nextReq("http://localhost:3000/api/content/upload", {
        method: "POST",
        body: mediaMp3Form,
      }),
    );
    expect(rejectedMediaMp3.status).toBe(400);

    // Invalid purpose returns 400
    const badPurposeForm = new FormData();
    badPurposeForm.set("projectSlug", "lawa");
    badPurposeForm.set("purpose", "avatar");
    badPurposeForm.set(
      "file",
      new File(["abc"], "hero.png", { type: "image/png" }),
    );
    const badPurposeRes = await uploadMedia(
      nextReq("http://localhost:3000/api/content/upload", {
        method: "POST",
        body: badPurposeForm,
      }),
    );
    expect(badPurposeRes.status).toBe(400);

    // Unsupported executable attachment returns 400
    const exeForm = new FormData();
    exeForm.set("projectSlug", "lawa");
    exeForm.set("purpose", "attachment");
    exeForm.set(
      "file",
      new File(["MZ"], "installer.exe", { type: "application/x-msdownload" }),
    );
    const exeRes = await uploadMedia(
      nextReq("http://localhost:3000/api/content/upload", {
        method: "POST",
        body: exeForm,
      }),
    );
    expect(exeRes.status).toBe(400);

    // 1. .glb with empty MIME inferred to model/gltf-binary
    const glbForm = new FormData();
    glbForm.set("projectSlug", "Lawa App");
    glbForm.set("purpose", "attachment");
    glbForm.set("file", new File([new Uint8Array([103, 108, 84, 70])], "hero bottle.glb"));
    const glbRes = await uploadMedia(
      nextReq("http://localhost:3000/api/content/upload", {
        method: "POST",
        body: glbForm,
      }),
    );
    expect(glbRes.status).toBe(201);
    const glbJson = await glbRes.json();
    expect(glbJson.r2Key).toMatch(
      /^potencia-dashboard\/content\/lawa_app\/attachments\/[0-9a-f-]+_hero_bottle\.glb$/,
    );
    expect(glbJson.fileUrl).toBe(glbJson.mediaUrl);
    expect(glbJson.fileName).toBe("hero bottle.glb");
    expect(glbJson.contentType).toBe("model/gltf-binary");
    expect(glbJson.sizeBytes).toBe(4);

    // Ensure /api/content/media serves the attachment R2 key seamlessly
    const glbMediaRes = await getSignedMedia(
      nextReq(
        `http://localhost:3000/api/content/media?key=${encodeURIComponent(glbJson.r2Key)}`,
      ),
    );
    expect(glbMediaRes.status).toBe(302);

    // 2. .txt attachment
    const txtForm = new FormData();
    txtForm.set("projectSlug", "lawa");
    txtForm.set("purpose", "attachment");
    txtForm.set(
      "file",
      new File(["Scene shot list"], "shotlist.txt", { type: "text/plain" }),
    );
    const txtRes = await uploadMedia(
      nextReq("http://localhost:3000/api/content/upload", {
        method: "POST",
        body: txtForm,
      }),
    );
    expect(txtRes.status).toBe(201);
    const txtJson = await txtRes.json();
    expect(txtJson.r2Key).toMatch(
      /^potencia-dashboard\/content\/lawa\/attachments\/[0-9a-f-]+_shotlist\.txt$/,
    );
    expect(txtJson.fileUrl).toBe(txtJson.mediaUrl);
    expect(txtJson.fileName).toBe("shotlist.txt");
    expect(txtJson.contentType).toBe("text/plain");

    // 3. .mp3 attachment
    const mp3Form = new FormData();
    mp3Form.set("projectSlug", "lawa");
    mp3Form.set("purpose", "attachment");
    mp3Form.set(
      "file",
      new File(["ID3"], "narration.mp3", { type: "audio/mpeg" }),
    );
    const mp3Res = await uploadMedia(
      nextReq("http://localhost:3000/api/content/upload", {
        method: "POST",
        body: mp3Form,
      }),
    );
    expect(mp3Res.status).toBe(201);
    const mp3Json = await mp3Res.json();
    expect(mp3Json.r2Key).toMatch(
      /^potencia-dashboard\/content\/lawa\/attachments\/[0-9a-f-]+_narration\.mp3$/,
    );
    expect(mp3Json.fileUrl).toBe(mp3Json.mediaUrl);
    expect(mp3Json.fileName).toBe("narration.mp3");
    expect(mp3Json.contentType).toBe("audio/mpeg");
  });

  it("deletes R2 media when status becomes scheduled_native, but keeps it for scheduled (dashboard)", async () => {
    deleteR2Mock.mockClear();
    setR2Flag(true);

    const r2Key = "potencia-dashboard/content/lawa/native-cleanup-video.mp4";
    const mediaUrl = `/api/content/media?key=${encodeURIComponent(r2Key)}`;
    const thumbnailUrl = "https://cdn.example.com/thumb.jpg";

    const createRes = await createContent(
      nextReq("http://localhost:3000/api/content", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectSlug: "lawa",
          title: "Native Schedule Cleanup Test",
          mediaType: "video",
          status: "ready",
          r2Key,
          mediaUrl,
          thumbnailUrl,
        }),
      }),
    );
    expect(createRes.status).toBe(201);
    const { item: created } = await createRes.json();

    // Moving to "scheduled" (Dashboard) keeps R2 media intact
    const dashRes = await patchContent(
      nextReq(`http://localhost:3000/api/content/${created.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "scheduled" }),
      }),
      { params: Promise.resolve({ id: created.id }) },
    );
    expect(dashRes.status).toBe(200);
    const { item: dashItem } = await dashRes.json();
    expect(dashItem.status).toBe("scheduled");
    expect(dashItem.r2Key).toBe(r2Key);
    expect(dashItem.mediaUrl).toBe(mediaUrl);
    expect(deleteR2Mock).not.toHaveBeenCalled();

    // Moving to "scheduled_native" deletes R2 object and clears r2Key + R2 mediaUrl
    const nativeRes = await patchContent(
      nextReq(`http://localhost:3000/api/content/${created.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "scheduled_native" }),
      }),
      { params: Promise.resolve({ id: created.id }) },
    );
    expect(nativeRes.status).toBe(200);
    const { item: nativeItem } = await nativeRes.json();
    expect(nativeItem.status).toBe("scheduled_native");
    expect(nativeItem.r2Key).toBeNull();
    expect(nativeItem.mediaUrl).toBeNull();
    expect(nativeItem.thumbnailUrl).toBe(thumbnailUrl);
    expect(deleteR2Mock).toHaveBeenCalledTimes(1);
    expect(deleteR2Mock).toHaveBeenCalledWith(r2Key);
  });
});
