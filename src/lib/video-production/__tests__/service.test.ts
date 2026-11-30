import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { splitSql } from "../../../../scripts/d1-migrate-lib.mjs";
import {
  loadProductionGraphForProject,
  openEditorSession,
  patchProductionNode,
  VideoProductionError,
} from "../service";
import { nodeWorkspace } from "../graph";
import type { ProductionDbDeps } from "../service";

const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite");

function readMigration(rel: string): string[] {
  const full = path.resolve(process.cwd(), rel);
  return splitSql(readFileSync(full, "utf8"));
}

function createSqliteTestDb() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  const migrations = [
    ...readMigration("migrations/0001_init.sql"),
    ...readMigration("migrations/0002_add_todo_column.sql"),
    ...readMigration("migrations/0002_youtube.sql"),
    ...readMigration("migrations/0007_video_editor.sql"),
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

describe("video production service", () => {
  let testDb: ReturnType<typeof createSqliteTestDb>;
  let clock = 1;
  let ids = 0;
  let deps: Partial<ProductionDbDeps>;

  beforeEach(() => {
    testDb = createSqliteTestDb();
    clock = 1;
    ids = 0;
    deps = {
      query: testDb.query,
      batch: testDb.batch,
      now: () => ++clock,
      newId: () => String(++ids),
    };
  });

  afterEach(() => {
    testDb.db.close();
  });

  it("loads the seeded YouTube flowchart", async () => {
    const { project, graph } = await loadProductionGraphForProject(
      "youtube",
      deps,
    );
    expect(project.kind).toBe("video_creation");
    expect(project.youtubeChannelId).toBe("ytch_empire_oddities");
    expect(graph.nodes).toHaveLength(7);
    expect(graph.edges).toHaveLength(7);
  });

  it("rejects the editor on a notes step and opens it on editing", async () => {
    await expect(
      openEditorSession("pnode_yt_research", deps),
    ).rejects.toBeInstanceOf(VideoProductionError);

    const session = await openEditorSession("pnode_yt_editing", deps);
    expect(nodeWorkspace(session.node.kind)).toBe("editor");
    expect(session.video.status).toBe("draft");
    expect(session.composition.clips).toEqual([]);

    const again = await openEditorSession("pnode_yt_editing", deps);
    expect(again.video.id).toBe(session.video.id);

    const updated = await patchProductionNode(
      "pnode_yt_editing",
      { status: "in_progress", notes: "Cut A-roll" },
      deps,
    );
    expect(updated.status).toBe("in_progress");
    expect(updated.notes).toBe("Cut A-roll");
  });

  it("does not open a production graph for Lawa", async () => {
    await expect(loadProductionGraphForProject("lawa", deps)).rejects.toMatchObject(
      { status: 409 },
    );
  });
});
