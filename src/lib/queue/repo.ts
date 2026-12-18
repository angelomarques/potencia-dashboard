import "server-only";
import { randomBytes } from "node:crypto";
import { d1BatchQuery, d1Query } from "@/lib/db/d1-http";
import {
  QUEUE_JOB_STATUSES,
  QueueError,
  normalizeArtifacts,
  normalizeError,
  normalizeJobId,
  normalizeKind,
  normalizeKindsFilter,
  normalizeLimit,
  normalizeOptionalProjectSlug,
  normalizeOrder,
  normalizePayload,
  normalizePriority,
  normalizeQueueName,
  normalizeSource,
  normalizeStaleAfterMs,
  normalizeStatus,
  normalizeSummary,
  normalizeTitle,
  normalizeWorkerId,
  type ClaimJobInput,
  type ClaimNextJobInput,
  type CompleteJobInput,
  type EnqueueJobInput,
  type FailJobInput,
  type ListJobsInput,
  type ListJobsResult,
  type QueueJob,
  type QueueJobPriority,
  type QueueJobSource,
  type QueueJobStatus,
  type QueueStats,
  type RetryJobInput,
} from "./types";

type QueueJobDbRow = {
  id: string;
  queue_name: string;
  kind: string;
  status: string;
  priority: string;
  title: string;
  project_slug: string | null;
  source: string;
  payload: string;
  created_at: number;
  updated_at: number;
  claimed_at: number | null;
  claimed_by: string | null;
  completed_at: number | null;
  attempts: number;
  result_summary: string | null;
  artifacts: string | null;
  error: string | null;
};

function toIso(epochMs: number): string {
  return new Date(Number(epochMs)).toISOString();
}

function toIsoOrNull(epochMs: number | null | undefined): string | null {
  return epochMs == null ? null : toIso(epochMs);
}

function rowToQueueJob(row: QueueJobDbRow): QueueJob {
  return {
    id: row.id,
    queueName: row.queue_name,
    kind: row.kind,
    status: row.status as QueueJobStatus,
    priority: row.priority as QueueJobPriority,
    title: row.title,
    projectSlug: row.project_slug ?? null,
    source: row.source as QueueJobSource,
    payload: JSON.parse(row.payload) as Record<string, unknown>,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
    claimedAt: toIsoOrNull(row.claimed_at),
    claimedBy: row.claimed_by ?? null,
    completedAt: toIsoOrNull(row.completed_at),
    attempts: Number(row.attempts),
    resultSummary: row.result_summary ?? null,
    artifacts:
      row.artifacts == null ? null : (JSON.parse(row.artifacts) as string[]),
    error: row.error ?? null,
  };
}

async function selectJobRow(id: string): Promise<QueueJobDbRow | null> {
  const { results } = await d1Query<QueueJobDbRow>(
    "SELECT * FROM queue_jobs WHERE id = ?",
    [id],
  );
  return results[0] ?? null;
}

export async function enqueueJob(
  input: EnqueueJobInput,
  now: number = Date.now(),
): Promise<QueueJob> {
  const queueName = normalizeQueueName(input.queueName);
  const kind = normalizeKind(input.kind);
  const title = normalizeTitle(input.title);
  const priority = normalizePriority(input.priority);
  const projectSlug = normalizeOptionalProjectSlug(input.projectSlug);
  const source = normalizeSource(input.source);
  const payload = normalizePayload(input.payload);
  const id = `job_${randomBytes(12).toString("hex")}`;

  const { results } = await d1Query<QueueJobDbRow>(
    `INSERT INTO queue_jobs (
      id, queue_name, kind, status, priority, title, project_slug, source,
      payload, created_at, updated_at, claimed_at, claimed_by, completed_at,
      attempts, result_summary, artifacts, error
    ) VALUES (?, ?, ?, 'queued', ?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, 0, NULL, NULL, NULL)
    RETURNING *`,
    [
      id,
      queueName,
      kind,
      priority,
      title,
      projectSlug,
      source,
      JSON.stringify(payload),
      now,
      now,
    ],
  );

  return rowToQueueJob(results[0]);
}

export async function getJob(id: string): Promise<QueueJob> {
  const cleanId = normalizeJobId(id);
  const row = await selectJobRow(cleanId);
  if (!row) {
    throw new QueueError("NOT_FOUND", `Job '${cleanId}' not found`);
  }
  return rowToQueueJob(row);
}

export async function listJobs(
  input: ListJobsInput = {},
): Promise<ListJobsResult> {
  const queueName = normalizeQueueName(input.queueName);
  const limit = normalizeLimit(input.limit);
  const order = normalizeOrder(input.order);
  const whereClauses: string[] = ["queue_name = ?"];
  const params: unknown[] = [queueName];

  if (input.status !== undefined) {
    whereClauses.push("status = ?");
    params.push(normalizeStatus(input.status));
  }
  if (input.kind !== undefined) {
    whereClauses.push("kind = ?");
    params.push(normalizeKind(input.kind));
  }
  if (input.projectSlug !== undefined) {
    const projectSlug = normalizeOptionalProjectSlug(input.projectSlug);
    if (projectSlug !== null) {
      whereClauses.push("project_slug = ?");
      params.push(projectSlug);
    }
  }

  const whereSql = whereClauses.join(" AND ");
  const dir = order === "asc" ? "ASC" : "DESC";

  const [countRes, rowsRes] = await d1BatchQuery([
    {
      sql: `SELECT COUNT(*) AS total FROM queue_jobs WHERE ${whereSql}`,
      params,
    },
    {
      sql: `SELECT * FROM queue_jobs WHERE ${whereSql} ORDER BY created_at ${dir}, id ${dir} LIMIT ?`,
      params: [...params, limit],
    },
  ]);

  const totalRow = countRes.results[0] as { total?: number } | undefined;
  const rows = rowsRes.results as QueueJobDbRow[];

  return {
    jobs: rows.map(rowToQueueJob),
    totalMatched: Number(totalRow?.total ?? 0),
  };
}

export async function claimJob(
  input: ClaimJobInput,
  now: number = Date.now(),
): Promise<QueueJob> {
  const id = normalizeJobId(input.id);
  const workerId = normalizeWorkerId(input.workerId);
  const staleAfterMs = normalizeStaleAfterMs(input.staleAfterMs);

  const { results } = await d1Query<QueueJobDbRow>(
    `UPDATE queue_jobs
     SET status = 'running', claimed_at = ?, claimed_by = ?, updated_at = ?, attempts = attempts + 1, error = NULL
     WHERE id = ?
       AND (
         status = 'queued'
         OR (
           status = 'running'
           AND COALESCE(claimed_by, '') != ?
           AND (? - COALESCE(claimed_at, updated_at)) >= ?
         )
       )
     RETURNING *`,
    [now, workerId, now, id, workerId, now, staleAfterMs],
  );

  if (results[0]) return rowToQueueJob(results[0]);

  const existing = await selectJobRow(id);
  if (!existing) {
    throw new QueueError("NOT_FOUND", `Job '${id}' not found`);
  }
  if (existing.status === "running" && existing.claimed_by === workerId) {
    return rowToQueueJob(existing);
  }
  throw new QueueError(
    "CONFLICT",
    `Job '${id}' cannot be claimed (status='${existing.status}'${existing.claimed_by ? `, claimedBy='${existing.claimed_by}'` : ""})`,
  );
}

export async function claimNextJob(
  input: ClaimNextJobInput,
  now: number = Date.now(),
): Promise<QueueJob | null> {
  const queueName = normalizeQueueName(input.queueName);
  const workerId = normalizeWorkerId(input.workerId);
  const kinds = normalizeKindsFilter(input.kinds);
  const staleAfterMs = normalizeStaleAfterMs(input.staleAfterMs);

  if (kinds !== undefined && kinds.length === 0) {
    return null;
  }

  const kindClause =
    kinds !== undefined
      ? ` AND kind IN (${kinds.map(() => "?").join(", ")})`
      : "";

  const params: unknown[] = [
    now,
    workerId,
    now,
    queueName,
    now,
    staleAfterMs,
    ...(kinds ?? []),
  ];

  const { results } = await d1Query<QueueJobDbRow>(
    `UPDATE queue_jobs
     SET status = 'running', claimed_at = ?, claimed_by = ?, updated_at = ?, attempts = attempts + 1, error = NULL
     WHERE id = (
       SELECT id FROM queue_jobs
       WHERE queue_name = ?
         AND (
           status = 'queued'
           OR (status = 'running' AND (? - COALESCE(claimed_at, updated_at)) >= ?)
         )${kindClause}
       ORDER BY
         CASE priority
           WHEN 'urgent' THEN 1
           WHEN 'high' THEN 2
           WHEN 'medium' THEN 3
           WHEN 'low' THEN 4
           ELSE 5
         END ASC,
         created_at ASC,
         id ASC
       LIMIT 1
     )
     RETURNING *`,
    params,
  );

  return results[0] ? rowToQueueJob(results[0]) : null;
}

export async function completeJob(
  input: CompleteJobInput,
  now: number = Date.now(),
): Promise<QueueJob> {
  const id = normalizeJobId(input.id);
  const summary = normalizeSummary(input.summary);
  const artifacts = normalizeArtifacts(input.artifacts);
  const artifactsJson = artifacts === null ? null : JSON.stringify(artifacts);

  const { results } = await d1Query<QueueJobDbRow>(
    `UPDATE queue_jobs
     SET status = 'done', completed_at = ?, updated_at = ?, result_summary = ?, artifacts = ?, error = NULL
     WHERE id = ? AND status IN ('queued', 'running', 'failed')
     RETURNING *`,
    [now, now, summary, artifactsJson, id],
  );

  if (results[0]) return rowToQueueJob(results[0]);

  const existing = await selectJobRow(id);
  if (!existing) {
    throw new QueueError("NOT_FOUND", `Job '${id}' not found`);
  }
  if (existing.status === "done") {
    return rowToQueueJob(existing);
  }
  throw new QueueError(
    "CONFLICT",
    `Job '${id}' cannot be completed from status '${existing.status}'`,
  );
}

export async function failJob(
  input: FailJobInput,
  now: number = Date.now(),
): Promise<QueueJob> {
  const id = normalizeJobId(input.id);
  const error = normalizeError(input.error);

  const { results } = await d1Query<QueueJobDbRow>(
    `UPDATE queue_jobs
     SET status = 'failed', updated_at = ?, error = ?
     WHERE id = ? AND status IN ('queued', 'running')
     RETURNING *`,
    [now, error, id],
  );

  if (results[0]) return rowToQueueJob(results[0]);

  const existing = await selectJobRow(id);
  if (!existing) {
    throw new QueueError("NOT_FOUND", `Job '${id}' not found`);
  }
  if (existing.status === "failed" && existing.error === error) {
    return rowToQueueJob(existing);
  }
  throw new QueueError(
    "CONFLICT",
    `Job '${id}' cannot be marked failed from status '${existing.status}'`,
  );
}

export async function retryJob(
  input: RetryJobInput,
  now: number = Date.now(),
): Promise<QueueJob> {
  const id = normalizeJobId(input.id);
  const staleAfterMs = normalizeStaleAfterMs(input.staleAfterMs);

  const { results } = await d1Query<QueueJobDbRow>(
    `UPDATE queue_jobs
     SET status = 'queued', updated_at = ?, claimed_at = NULL, claimed_by = NULL, completed_at = NULL, error = NULL
     WHERE id = ?
       AND (
         status IN ('failed', 'cancelled')
         OR (status = 'running' AND (? - COALESCE(claimed_at, updated_at)) >= ?)
       )
     RETURNING *`,
    [now, id, now, staleAfterMs],
  );

  if (results[0]) return rowToQueueJob(results[0]);

  const existing = await selectJobRow(id);
  if (!existing) {
    throw new QueueError("NOT_FOUND", `Job '${id}' not found`);
  }
  if (existing.status === "queued") {
    return rowToQueueJob(existing);
  }
  throw new QueueError(
    "CONFLICT",
    `Job '${id}' cannot be retried from status '${existing.status}'`,
  );
}

export async function cancelJob(
  id: string,
  now: number = Date.now(),
): Promise<QueueJob> {
  const cleanId = normalizeJobId(id);

  const { results } = await d1Query<QueueJobDbRow>(
    `UPDATE queue_jobs
     SET status = 'cancelled', completed_at = ?, updated_at = ?
     WHERE id = ? AND status IN ('queued', 'running', 'failed')
     RETURNING *`,
    [now, now, cleanId],
  );

  if (results[0]) return rowToQueueJob(results[0]);

  const existing = await selectJobRow(cleanId);
  if (!existing) {
    throw new QueueError("NOT_FOUND", `Job '${cleanId}' not found`);
  }
  if (existing.status === "cancelled") {
    return rowToQueueJob(existing);
  }
  throw new QueueError(
    "CONFLICT",
    `Job '${cleanId}' cannot be cancelled from status '${existing.status}'`,
  );
}

export async function getQueueStats(
  queueName?: string,
): Promise<QueueStats> {
  const cleanQueueName = normalizeQueueName(queueName);

  const { results } = await d1Query<{ status: string; count: number }>(
    "SELECT status, COUNT(*) AS count FROM queue_jobs WHERE queue_name = ? GROUP BY status",
    [cleanQueueName],
  );

  const counts: Record<QueueJobStatus | "total", number> = {
    queued: 0,
    running: 0,
    done: 0,
    failed: 0,
    cancelled: 0,
    total: 0,
  };

  for (const row of results) {
    if ((QUEUE_JOB_STATUSES as readonly string[]).includes(row.status)) {
      const count = Number(row.count);
      counts[row.status as QueueJobStatus] = count;
      counts.total += count;
    }
  }

  return { queueName: cleanQueueName, counts };
}
