import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { splitSql } from "../../../../scripts/d1-migrate-lib.mjs";
import {
  getAttachmentCountsForBoard,
  KanbanAttachmentError,
  listCardAttachments,
  resolveMediaType,
  updateCardAttachment,
  uploadCardAttachmentBuffer,
  type KanbanAttachmentDeps,
  type KanbanAttachmentStorage,
} from "../attachments";

const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite");

function readMigration(rel: string): string[] {
  const full = path.resolve(process.cwd(), rel);
  return splitSql(readFileSync(full, "utf8"));
}

function createTestEnv() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  for (const stmt of [
    ...readMigration("migrations/0001_init.sql"),
    ...readMigration("migrations/0012_card_attachments.sql"),
  ]) {
    db.exec(stmt);
  }

  const objects = new Map<string, { body: Buffer; contentType: string }>();
  const storage: KanbanAttachmentStorage = {
    isConfigured: () => true,
    async putObject({ key, body, contentType }) {
      objects.set(key, { body, contentType });
      return { bucket: "test-r2", key, sizeBytes: body.length };
    },
    async headObject(key) {
      const obj = objects.get(key);
      return obj
        ? { exists: true, sizeBytes: obj.body.length, contentType: obj.contentType }
        : { exists: false };
    },
    async deleteObject(key) {
      objects.delete(key);
    },
    async presignPutUrl({ key, contentType, expiresInSeconds = 900 }) {
      return {
        url: `https://r2.local/put/${encodeURIComponent(key)}?ct=${encodeURIComponent(contentType)}`,
        expiresIn: expiresInSeconds,
        bucket: "test-r2",
        key,
      };
    },
    async presignGetUrl({ key, expiresInSeconds = 900 }) {
      return {
        url: `https://r2.local/get/${encodeURIComponent(key)}`,
        expiresIn: expiresInSeconds,
        bucket: "test-r2",
        key,
      };
    },
  };

  let clock = 1_000_000;
  let seq = 0;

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

  const deps: KanbanAttachmentDeps = {
    query,
    now: () => ++clock,
    newId: () => `attid_${++seq}`,
    storage,
  };

  return { db, deps, objects };
}

describe("Kanban card attachments service", () => {
  let env: ReturnType<typeof createTestEnv>;

  beforeEach(() => {
    env = createTestEnv();
  });

  afterEach(() => {
    env.db.close();
  });

  it("validates image and video MIME types and infers from extension", () => {
    expect(resolveMediaType("image/png", "shot.png")).toEqual({
      mediaType: "image",
      mimeType: "image/png",
    });
    expect(resolveMediaType("application/octet-stream", "clip.mp4")).toEqual({
      mediaType: "video",
      mimeType: "video/mp4",
    });
    expect(resolveMediaType("", "screen.MOV")).toEqual({
      mediaType: "video",
      mimeType: "video/quicktime",
    });
    expect(() => resolveMediaType("application/pdf", "doc.pdf")).toThrowError(
      KanbanAttachmentError,
    );
  });

  it("uploads multiple report and resolution files, edits captions, and aggregates board counts", async () => {
    const imgBuf = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x01, 0x02]);
    const vidBuf = Buffer.from("fake-mp4-data");

    const a1 = await uploadCardAttachmentBuffer(
      {
        cardId: "card_welcome",
        filename: "bug-1.png",
        mimeType: "image/png",
        buffer: imgBuf,
        stage: "report",
        caption: "Header misaligned on Safari",
      },
      env.deps,
    );
    const a2 = await uploadCardAttachmentBuffer(
      {
        cardId: "card_welcome",
        filename: "bug-repro.mp4",
        mimeType: "video/mp4",
        buffer: vidBuf,
        stage: "report",
        caption: "Repro recording",
      },
      env.deps,
    );
    const a3 = await uploadCardAttachmentBuffer(
      {
        cardId: "card_welcome",
        filename: "fixed-1.png",
        mimeType: "image/png",
        buffer: imgBuf,
        stage: "resolution",
        caption: "Fixed layout verified",
        uploadedByRole: "agent",
      },
      env.deps,
    );

    expect(a1.stage).toBe("report");
    expect(a2.media_type).toBe("video");
    expect(a3.uploaded_by_role).toBe("agent");

    const updated = await updateCardAttachment(
      {
        cardId: "card_welcome",
        attachmentId: a1.id,
        caption: "Header misaligned on Safari 18",
      },
      env.deps,
    );
    expect(updated.caption).toBe("Header misaligned on Safari 18");

    const reportList = await listCardAttachments(
      "card_welcome",
      { stage: "report" },
      env.deps,
    );
    expect(reportList).toHaveLength(2);

    const countsMap = await getAttachmentCountsForBoard("board_lawa", env.deps);
    expect(countsMap.get("card_welcome")).toEqual({
      report: 2,
      resolution: 1,
      total: 3,
    });
  });

  it("enforces maxBytes limit and rejects empty buffers", async () => {
    await expect(
      uploadCardAttachmentBuffer(
        {
          cardId: "card_welcome",
          filename: "empty.png",
          mimeType: "image/png",
          buffer: Buffer.alloc(0),
        },
        env.deps,
      ),
    ).rejects.toMatchObject({ status: 400 });

    await expect(
      uploadCardAttachmentBuffer(
        {
          cardId: "card_welcome",
          filename: "huge.png",
          mimeType: "image/png",
          buffer: Buffer.alloc(1024),
          maxBytes: 100,
        },
        env.deps,
      ),
    ).rejects.toMatchObject({ status: 413 });
  });
});
