import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { splitSql } from "../../../../scripts/d1-migrate-lib.mjs";
import { DELETE, GET, POST } from "@/app/api/queue/mcp/route";
import {
  authenticateKanbanMcpRequest,
  createUserMcpToken,
} from "@/lib/kanban/mcp/tokens";
import { createQueueMcpServer } from "../mcp/server";
import { MAX_TITLE_LENGTH, type QueueJob } from "../types";

const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite");

type SqliteDbInstance = {
  db: InstanceType<typeof DatabaseSync>;
  query: <T = Record<string, unknown>>(
    sql: string,
    params?: unknown[],
  ) => Promise<{ results: T[]; meta?: Record<string, unknown> }>;
  batchQuery: (
    statements: { sql: string; params?: unknown[] }[],
  ) => Promise<
    { results: Record<string, unknown>[]; meta?: Record<string, unknown> }[]
  >;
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
  d1BatchQuery: async (statements: { sql: string; params?: unknown[] }[]) => {
    const inst = getTestDb();
    if (!inst) throw new Error("Test DB not initialized");
    return inst.batchQuery(statements);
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
    ...readMigration("migrations/0005_kanban_mcp_tokens.sql"),
    ...readMigration("migrations/0014_queue_jobs.sql"),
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

  const batchQuery = async (
    statements: { sql: string; params?: unknown[] }[],
  ) => {
    db.exec("BEGIN");
    try {
      const results = statements.map((s) => {
        const st = db.prepare(s.sql);
        const params = s.params ?? [];
        if (st.columns().length > 0) {
          return { results: st.all(...params) as Record<string, unknown>[] };
        }
        const r = st.run(...params);
        return { results: [], meta: { changes: Number(r.changes) } };
      });
      db.exec("COMMIT");
      return results;
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
  };

  const batch = async (
    statements: { sql: string; params?: unknown[] }[],
  ): Promise<void> => {
    await batchQuery(statements);
  };

  return { db, query, batchQuery, batch };
}

const ISO_UTC_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

describe("Queue MCP server (node:sqlite + InMemoryTransport)", () => {
  let testDb: SqliteDbInstance;
  let client: Client;

  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const res = await client.callTool({ name, arguments: args });
    const content =
      "content" in res && Array.isArray(res.content) ? res.content : [];
    const first = content[0] as { type?: string; text?: string } | undefined;
    const textContent = typeof first?.text === "string" ? first.text : "";
    const isError = "isError" in res ? Boolean(res.isError) : false;
    const structuredContent =
      "structuredContent" in res
        ? (res.structuredContent as Record<string, unknown> | undefined)
        : undefined;
    return {
      isError,
      text: textContent,
      structuredContent,
      json: textContent ? JSON.parse(textContent) : null,
    };
  };

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-18T12:00:00.000Z"));

    testDb = createSqliteTestDb();
    setTestDb(testDb);

    const server = createQueueMcpServer();
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);

    client = new Client({ name: "test-queue-agent", version: "1.0.0" });
    await client.connect(clientTransport);
  });

  afterEach(async () => {
    await client.close();
    setTestDb(null);
    testDb.db.close();
    vi.useRealTimers();
  });

  it("registers all 10 queue tools in exact order", async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toEqual([
      "enqueue_job",
      "list_jobs",
      "get_job",
      "claim_job",
      "claim_next_job",
      "complete_job",
      "fail_job",
      "retry_job",
      "cancel_job",
      "get_queue_stats",
    ]);
  });

  it("enqueues large opaque payloads (> 15,000 chars) and returns canonical JSON shape without truncation", async () => {
    const largeText = "x".repeat(16_500);
    const created = await call("enqueue_job", {
      kind: "render_video",
      title: "  Large Render Job  ",
      projectSlug: "   ",
      payload: {
        script: largeText,
        nested: { frames: [1, 2, 3], flags: { hdr: true } },
      },
    });

    expect(created.isError).toBe(false);
    const job = created.json.job as QueueJob;
    expect(job.id).toMatch(/^job_[0-9a-f]{24}$/);
    expect(job.queueName).toBe("studio");
    expect(job.kind).toBe("render_video");
    expect(job.status).toBe("queued");
    expect(job.priority).toBe("medium");
    expect(job.title).toBe("Large Render Job");
    expect(job.projectSlug).toBeNull();
    expect(job.source).toBe("vercel");
    expect(job.createdAt).toMatch(ISO_UTC_REGEX);
    expect(job.updatedAt).toMatch(ISO_UTC_REGEX);
    expect(job.claimedAt).toBeNull();
    expect(job.claimedBy).toBeNull();
    expect(job.completedAt).toBeNull();
    expect(job.attempts).toBe(0);
    expect(job.resultSummary).toBeNull();
    expect(job.artifacts).toBeNull();
    expect(job.error).toBeNull();

    const fetched = await call("get_job", { id: job.id });
    expect(fetched.isError).toBe(false);
    expect(fetched.json.job.payload.script).toBe(largeText);
    expect(fetched.json.job.payload.script.length).toBe(16_500);
    expect(fetched.json.job.payload.nested).toEqual({
      frames: [1, 2, 3],
      flags: { hdr: true },
    });
  });

  it("handles idempotent claims, fresh-claim conflicts, and stale-claim takeover", async () => {
    const {
      json: { job: enqueued },
    } = await call("enqueue_job", { kind: "render", title: "Clip A", payload: {} });

    const claim1 = await call("claim_job", {
      id: enqueued.id,
      workerId: "worker-1",
    });
    expect(claim1.isError).toBe(false);
    expect(claim1.json.job.status).toBe("running");
    expect(claim1.json.job.claimedBy).toBe("worker-1");
    expect(claim1.json.job.attempts).toBe(1);
    const firstClaimedAt = claim1.json.job.claimedAt;

    vi.advanceTimersByTime(5_000);
    const claimAgain = await call("claim_job", {
      id: enqueued.id,
      workerId: "worker-1",
      staleAfterMs: 0,
    });
    expect(claimAgain.isError).toBe(false);
    expect(claimAgain.json.job.attempts).toBe(1);
    expect(claimAgain.json.job.claimedAt).toBe(firstClaimedAt);

    const conflict = await call("claim_job", {
      id: enqueued.id,
      workerId: "worker-2",
    });
    expect(conflict.isError).toBe(true);
    expect(conflict.structuredContent?.code).toBe("CONFLICT");

    vi.advanceTimersByTime(10_000);
    const takeover = await call("claim_job", {
      id: enqueued.id,
      workerId: "worker-2",
      staleAfterMs: 0,
    });
    expect(takeover.isError).toBe(false);
    expect(takeover.json.job.status).toBe("running");
    expect(takeover.json.job.claimedBy).toBe("worker-2");
    expect(takeover.json.job.attempts).toBe(2);
    expect(takeover.json.job.error).toBeNull();
  });

  it("allows only one parallel claim_next_job caller to win a single queued job", async () => {
    const created = await call("enqueue_job", {
      kind: "render",
      title: "Solo job",
      payload: {},
    });

    const [a, b] = await Promise.all([
      call("claim_next_job", { workerId: "worker-a" }),
      call("claim_next_job", { workerId: "worker-b" }),
    ]);

    expect(a.isError).toBe(false);
    expect(b.isError).toBe(false);

    const claimedJobs = [a.json.job, b.json.job].filter(Boolean) as QueueJob[];
    const nulls = [a.json.job, b.json.job].filter((j) => j === null);

    expect(claimedJobs).toHaveLength(1);
    expect(nulls).toHaveLength(1);
    expect(claimedJobs[0].id).toBe(created.json.job.id);
    expect(claimedJobs[0].attempts).toBe(1);
  });

  it("orders claim_next_job by priority, created_at asc, id asc, filters kinds, and takes over stale running jobs", async () => {
    const low = (
      await call("enqueue_job", { kind: "a", title: "Low", priority: "low", payload: {} })
    ).json.job as QueueJob;
    vi.advanceTimersByTime(100);
    const medFirst = (
      await call("enqueue_job", {
        kind: "a",
        title: "Med 1",
        priority: "medium",
        payload: {},
      })
    ).json.job as QueueJob;
    const medTie = (
      await call("enqueue_job", {
        kind: "a",
        title: "Med 2",
        priority: "medium",
        payload: {},
      })
    ).json.job as QueueJob;
    vi.advanceTimersByTime(100);
    const highOtherKind = (
      await call("enqueue_job", {
        kind: "b",
        title: "High Kind B",
        priority: "high",
        payload: {},
      })
    ).json.job as QueueJob;
    const urgent = (
      await call("enqueue_job", {
        kind: "a",
        title: "Urgent",
        priority: "urgent",
        payload: {},
      })
    ).json.job as QueueJob;

    const emptyKinds = await call("claim_next_job", {
      workerId: "worker-1",
      kinds: [],
    });
    expect(emptyKinds.isError).toBe(false);
    expect(emptyKinds.json.job).toBeNull();

    const kindB = await call("claim_next_job", {
      workerId: "worker-1",
      kinds: ["b"],
    });
    expect(kindB.json.job.id).toBe(highOtherKind.id);

    const expectedTieOrder = [medFirst.id, medTie.id].sort();
    const order: string[] = [];
    for (let i = 0; i < 4; i++) {
      const next = await call("claim_next_job", { workerId: "worker-1" });
      order.push(next.json.job.id);
    }
    expect(order).toEqual([
      urgent.id,
      expectedTieOrder[0],
      expectedTieOrder[1],
      low.id,
    ]);

    const noneFresh = await call("claim_next_job", { workerId: "worker-2" });
    expect(noneFresh.json.job).toBeNull();

    vi.advanceTimersByTime(60_000);
    const staleTakeover = await call("claim_next_job", {
      workerId: "worker-2",
      kinds: ["b"],
      staleAfterMs: 30_000,
    });
    expect(staleTakeover.isError).toBe(false);
    expect(staleTakeover.json.job.id).toBe(highOtherKind.id);
    expect(staleTakeover.json.job.claimedBy).toBe("worker-2");
    expect(staleTakeover.json.job.attempts).toBe(2);
  });

  it("supports complete_job, fail_job, retry_job, and cancel_job transitions and idempotency", async () => {
    const job1 = (
      await call("enqueue_job", { kind: "render", title: "Done then cancel", payload: {} })
    ).json.job as QueueJob;
    await call("claim_job", { id: job1.id, workerId: "w1" });

    const done1 = await call("complete_job", {
      id: job1.id,
      summary: "Rendered MP4",
      artifacts: ["r2://bucket/out.mp4"],
    });
    expect(done1.isError).toBe(false);
    expect(done1.json.job.status).toBe("done");
    expect(done1.json.job.resultSummary).toBe("Rendered MP4");
    expect(done1.json.job.artifacts).toEqual(["r2://bucket/out.mp4"]);
    expect(done1.json.job.completedAt).toMatch(ISO_UTC_REGEX);
    expect(done1.json.job.error).toBeNull();

    vi.advanceTimersByTime(1000);
    const doneAgain = await call("complete_job", {
      id: job1.id,
      summary: "Different summary",
    });
    expect(doneAgain.isError).toBe(false);
    expect(doneAgain.json.job.resultSummary).toBe("Rendered MP4");
    expect(doneAgain.json.job.artifacts).toEqual(["r2://bucket/out.mp4"]);
    expect(doneAgain.json.job.completedAt).toBe(done1.json.job.completedAt);

    const cancelDone = await call("cancel_job", { id: job1.id });
    expect(cancelDone.isError).toBe(true);
    expect(cancelDone.structuredContent?.code).toBe("CONFLICT");

    const failDone = await call("fail_job", { id: job1.id, error: "Boom" });
    expect(failDone.isError).toBe(true);
    expect(failDone.structuredContent?.code).toBe("CONFLICT");

    const retryDone = await call("retry_job", { id: job1.id });
    expect(retryDone.isError).toBe(true);
    expect(retryDone.structuredContent?.code).toBe("CONFLICT");

    const job2 = (
      await call("enqueue_job", { kind: "render", title: "Fail then retry", payload: {} })
    ).json.job as QueueJob;
    await call("claim_job", { id: job2.id, workerId: "w1" });

    const retryFreshRunning = await call("retry_job", { id: job2.id });
    expect(retryFreshRunning.isError).toBe(true);
    expect(retryFreshRunning.structuredContent?.code).toBe("CONFLICT");

    const failed = await call("fail_job", {
      id: job2.id,
      error: "ffmpeg exited 1",
    });
    expect(failed.isError).toBe(false);
    expect(failed.json.job.status).toBe("failed");
    expect(failed.json.job.error).toBe("ffmpeg exited 1");
    expect(failed.json.job.completedAt).toBeNull();

    const failSame = await call("fail_job", {
      id: job2.id,
      error: "ffmpeg exited 1",
    });
    expect(failSame.isError).toBe(false);
    expect(failSame.json.job.status).toBe("failed");

    const failDiff = await call("fail_job", {
      id: job2.id,
      error: "different error",
    });
    expect(failDiff.isError).toBe(true);
    expect(failDiff.structuredContent?.code).toBe("CONFLICT");

    const retried = await call("retry_job", { id: job2.id });
    expect(retried.isError).toBe(false);
    expect(retried.json.job.status).toBe("queued");
    expect(retried.json.job.error).toBeNull();
    expect(retried.json.job.claimedAt).toBeNull();
    expect(retried.json.job.claimedBy).toBeNull();
    expect(retried.json.job.completedAt).toBeNull();

    const retryQueued = await call("retry_job", { id: job2.id });
    expect(retryQueued.isError).toBe(false);
    expect(retryQueued.json.job.status).toBe("queued");

    const job3 = (
      await call("enqueue_job", { kind: "render", title: "Direct complete", payload: {} })
    ).json.job as QueueJob;
    const directComplete = await call("complete_job", {
      id: job3.id,
      summary: "Done directly",
    });
    expect(directComplete.isError).toBe(false);
    expect(directComplete.json.job.status).toBe("done");
    expect(directComplete.json.job.artifacts).toBeNull();

    const job4 = (
      await call("enqueue_job", {
        kind: "render",
        title: "Fail then complete",
        payload: {},
      })
    ).json.job as QueueJob;
    await call("fail_job", { id: job4.id, error: "transient" });
    const completeFromFailed = await call("complete_job", {
      id: job4.id,
      summary: "Recovered",
    });
    expect(completeFromFailed.isError).toBe(false);
    expect(completeFromFailed.json.job.status).toBe("done");
    expect(completeFromFailed.json.job.error).toBeNull();

    const job5 = (
      await call("enqueue_job", { kind: "render", title: "Cancel & retry", payload: {} })
    ).json.job as QueueJob;
    const cancelled = await call("cancel_job", { id: job5.id });
    expect(cancelled.isError).toBe(false);
    expect(cancelled.json.job.status).toBe("cancelled");
    expect(cancelled.json.job.completedAt).toMatch(ISO_UTC_REGEX);

    const cancelAgain = await call("cancel_job", { id: job5.id });
    expect(cancelAgain.isError).toBe(false);
    expect(cancelAgain.json.job.status).toBe("cancelled");

    const completeCancelled = await call("complete_job", {
      id: job5.id,
      summary: "nope",
    });
    expect(completeCancelled.isError).toBe(true);
    expect(completeCancelled.structuredContent?.code).toBe("CONFLICT");

    const failCancelled = await call("fail_job", {
      id: job5.id,
      error: "nope",
    });
    expect(failCancelled.isError).toBe(true);
    expect(failCancelled.structuredContent?.code).toBe("CONFLICT");

    const retryCancelled = await call("retry_job", { id: job5.id });
    expect(retryCancelled.isError).toBe(false);
    expect(retryCancelled.json.job.status).toBe("queued");
    expect(retryCancelled.json.job.completedAt).toBeNull();

    const job6 = (
      await call("enqueue_job", { kind: "render", title: "Cancel running", payload: {} })
    ).json.job as QueueJob;
    await call("claim_job", { id: job6.id, workerId: "w1" });
    const cancelRunning = await call("cancel_job", { id: job6.id });
    expect(cancelRunning.isError).toBe(false);
    expect(cancelRunning.json.job.status).toBe("cancelled");

    const job7 = (
      await call("enqueue_job", { kind: "render", title: "Cancel failed", payload: {} })
    ).json.job as QueueJob;
    await call("fail_job", { id: job7.id, error: "bad input" });
    const cancelFailed = await call("cancel_job", { id: job7.id });
    expect(cancelFailed.isError).toBe(false);
    expect(cancelFailed.json.job.status).toBe("cancelled");

    const job8 = (
      await call("enqueue_job", { kind: "render", title: "Retry stale", payload: {} })
    ).json.job as QueueJob;
    await call("claim_job", { id: job8.id, workerId: "w-stale" });
    const retryStale = await call("retry_job", {
      id: job8.id,
      staleAfterMs: 0,
    });
    expect(retryStale.isError).toBe(false);
    expect(retryStale.json.job.status).toBe("queued");
    expect(retryStale.json.job.claimedBy).toBeNull();
    expect(retryStale.json.job.claimedAt).toBeNull();
  });

  it("filters list_jobs with totalMatched before limit and computes get_queue_stats per queue", async () => {
    const j1 = (
      await call("enqueue_job", {
        queueName: "studio",
        kind: "render",
        title: "One",
        projectSlug: "lawa",
        payload: {},
      })
    ).json.job as QueueJob;
    vi.advanceTimersByTime(100);
    const j2 = (
      await call("enqueue_job", {
        queueName: "studio",
        kind: "render",
        title: "Two",
        projectSlug: "lawa",
        payload: {},
      })
    ).json.job as QueueJob;
    vi.advanceTimersByTime(100);
    const j3 = (
      await call("enqueue_job", {
        queueName: "studio",
        kind: "tts",
        title: "Three",
        projectSlug: "other",
        payload: {},
      })
    ).json.job as QueueJob;
    await call("enqueue_job", {
      queueName: "emails",
      kind: "send",
      title: "Other queue",
      payload: {},
    });

    await call("claim_job", { id: j2.id, workerId: "w1" });
    await call("complete_job", { id: j3.id, summary: "Synthesized" });

    const filtered = await call("list_jobs", {
      queueName: "studio",
      kind: "render",
      projectSlug: "lawa",
      limit: 1,
      order: "asc",
    });
    expect(filtered.isError).toBe(false);
    expect(filtered.json.totalMatched).toBe(2);
    expect(filtered.json.jobs).toHaveLength(1);
    expect(filtered.json.jobs[0].id).toBe(j1.id);

    const descList = await call("list_jobs", {
      queueName: "studio",
      status: "running",
      order: "desc",
    });
    expect(descList.json.totalMatched).toBe(1);
    expect(descList.json.jobs[0].id).toBe(j2.id);

    const studioStats = await call("get_queue_stats", { queueName: "studio" });
    expect(studioStats.isError).toBe(false);
    expect(studioStats.json).toEqual({
      queueName: "studio",
      counts: {
        queued: 1,
        running: 1,
        done: 1,
        failed: 0,
        cancelled: 0,
        total: 3,
      },
    });

    const emailStats = await call("get_queue_stats", { queueName: "emails" });
    expect(emailStats.json).toEqual({
      queueName: "emails",
      counts: {
        queued: 1,
        running: 0,
        done: 0,
        failed: 0,
        cancelled: 0,
        total: 1,
      },
    });
  });

  it("returns NOT_FOUND and VALIDATION_ERROR structured error codes", async () => {
    const missing = await call("get_job", { id: "job_does_not_exist" });
    expect(missing.isError).toBe(true);
    expect(missing.structuredContent?.code).toBe("NOT_FOUND");

    const blankTitle = await call("enqueue_job", {
      kind: "render",
      title: "   ",
      payload: {},
    });
    expect(blankTitle.isError).toBe(true);
    expect(blankTitle.structuredContent?.code).toBe("VALIDATION_ERROR");

    const longTitle = await call("enqueue_job", {
      kind: "render",
      title: "a".repeat(MAX_TITLE_LENGTH + 1),
      payload: {},
    });
    expect(longTitle.isError).toBe(true);
    expect(longTitle.structuredContent?.code).toBe("VALIDATION_ERROR");

    const blankWorker = await call("claim_next_job", { workerId: "   " });
    expect(blankWorker.isError).toBe(true);
    expect(blankWorker.structuredContent?.code).toBe("VALIDATION_ERROR");

    const badStale = await call("claim_next_job", {
      workerId: "worker-1",
      staleAfterMs: -1,
    });
    expect(badStale.isError).toBe(true);
    expect(badStale.structuredContent?.code).toBe("VALIDATION_ERROR");

    const badLimit = await call("list_jobs", { limit: 501 });
    expect(badLimit.isError).toBe(true);
    expect(badLimit.structuredContent?.code).toBe("VALIDATION_ERROR");
  });
});

describe("Queue MCP authentication & HTTP route handler", () => {
  let testDb: SqliteDbInstance;

  beforeEach(() => {
    testDb = createSqliteTestDb();
    setTestDb(testDb);
  });

  afterEach(() => {
    setTestDb(null);
    testDb.db.close();
  });

  it("rejects missing and invalid bearer tokens with 401 and realm queue-mcp", async () => {
    const missingRes = await POST(
      new Request("http://localhost:3000/api/queue/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", method: "tools/list", id: 1 }),
      }),
    );
    expect(missingRes.status).toBe(401);
    expect(missingRes.headers.get("WWW-Authenticate")).toBe(
      'Bearer realm="queue-mcp"',
    );
    expect(missingRes.headers.get("Cache-Control")).toBe("no-store");

    const invalidRes = await POST(
      new Request("http://localhost:3000/api/queue/mcp", {
        method: "POST",
        headers: {
          Authorization: "Bearer kbn_invalid_token_value_1234567890",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ jsonrpc: "2.0", method: "tools/list", id: 2 }),
      }),
    );
    expect(invalidRes.status).toBe(401);
    expect(invalidRes.headers.get("WWW-Authenticate")).toBe(
      'Bearer realm="queue-mcp"',
    );
  });

  it("rejects GET and DELETE with 405 Method Not Allowed", async () => {
    const created = await createUserMcpToken("user_angelo", "Queue Agent");
    const authCheck = await authenticateKanbanMcpRequest(
      `Bearer ${created.token}`,
    );
    expect(authCheck.ok).toBe(true);

    const getRes = await GET(
      new Request("http://localhost:3000/api/queue/mcp", {
        method: "GET",
        headers: { Authorization: `Bearer ${created.token}` },
      }),
    );
    expect(getRes.status).toBe(405);
    expect(getRes.headers.get("Allow")).toBe("POST");

    const delRes = await DELETE(
      new Request("http://localhost:3000/api/queue/mcp", {
        method: "DELETE",
        headers: { Authorization: `Bearer ${created.token}` },
      }),
    );
    expect(delRes.status).toBe(405);
    expect(delRes.headers.get("Allow")).toBe("POST");
  });

  it("serves authenticated Streamable HTTP tools/list and enqueue_job tools/call via POST", async () => {
    const created = await createUserMcpToken("user_angelo", "Queue HTTP");

    const listRes = await POST(
      new Request("http://localhost:3000/api/queue/mcp", {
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

    expect(listRes.status).toBe(200);
    const listJson = await listRes.json();
    const names = (listJson.result?.tools ?? []).map(
      (t: { name: string }) => t.name,
    );
    expect(names).toHaveLength(10);
    expect(names).toContain("enqueue_job");
    expect(names).toContain("claim_next_job");

    const enqueueRes = await POST(
      new Request("http://localhost:3000/api/queue/mcp", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${created.token}`,
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          method: "tools/call",
          id: 2,
          params: {
            name: "enqueue_job",
            arguments: {
              kind: "render",
              title: "HTTP enqueued job",
              payload: { step: "final" },
            },
          },
        }),
      }),
    );

    expect(enqueueRes.status).toBe(200);
    const enqueueJson = await enqueueRes.json();
    expect(enqueueJson.result?.isError).not.toBe(true);
    expect(enqueueJson.result?.structuredContent?.job?.id).toMatch(
      /^job_[0-9a-f]{24}$/,
    );
    expect(enqueueJson.result?.structuredContent?.job?.title).toBe(
      "HTTP enqueued job",
    );
  });
});
