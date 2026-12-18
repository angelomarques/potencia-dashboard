export const QUEUE_JOB_STATUSES = [
  "queued",
  "running",
  "done",
  "failed",
  "cancelled",
] as const;
export const QUEUE_JOB_PRIORITIES = ["low", "medium", "high", "urgent"] as const;
export const QUEUE_JOB_SOURCES = ["vercel", "local", "cli", "api"] as const;
export const QUEUE_ERROR_CODES = [
  "VALIDATION_ERROR",
  "NOT_FOUND",
  "CONFLICT",
] as const;
export const QUEUE_LIST_ORDERS = ["asc", "desc"] as const;

export const DEFAULT_QUEUE_NAME = "studio";
export const DEFAULT_PRIORITY: QueueJobPriority = "medium";
export const DEFAULT_SOURCE: QueueJobSource = "vercel";
export const DEFAULT_STALE_AFTER_MS = 1_800_000;
export const DEFAULT_LIST_LIMIT = 100;
export const MAX_LIST_LIMIT = 500;
export const MAX_TITLE_LENGTH = 240;
export const MAX_WORKER_ID_LENGTH = 120;
export const MAX_TEXT_LENGTH = 4000;

export type QueueJobStatus = (typeof QUEUE_JOB_STATUSES)[number];
export type QueueJobPriority = (typeof QUEUE_JOB_PRIORITIES)[number];
export type QueueJobSource = (typeof QUEUE_JOB_SOURCES)[number];
export type QueueErrorCode = (typeof QUEUE_ERROR_CODES)[number];
export type QueueListOrder = (typeof QUEUE_LIST_ORDERS)[number];

export type QueueJob = {
  id: string;
  queueName: string;
  kind: string;
  status: QueueJobStatus;
  priority: QueueJobPriority;
  title: string;
  projectSlug: string | null;
  source: QueueJobSource;
  payload: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
  claimedAt: string | null;
  claimedBy: string | null;
  completedAt: string | null;
  attempts: number;
  resultSummary: string | null;
  artifacts: string[] | null;
  error: string | null;
};

export type QueueStats = {
  queueName: string;
  counts: Record<QueueJobStatus | "total", number>;
};

export type ListJobsResult = {
  jobs: QueueJob[];
  totalMatched: number;
};

export type EnqueueJobInput = {
  queueName?: string;
  kind: string;
  title: string;
  priority?: QueueJobPriority;
  projectSlug?: string | null;
  source?: QueueJobSource;
  payload: Record<string, unknown>;
};

export type ListJobsInput = {
  queueName?: string;
  status?: QueueJobStatus;
  kind?: string;
  projectSlug?: string | null;
  limit?: number;
  order?: QueueListOrder;
};

export type ClaimJobInput = {
  id: string;
  workerId: string;
  staleAfterMs?: number;
};

export type ClaimNextJobInput = {
  queueName?: string;
  workerId: string;
  kinds?: string[];
  staleAfterMs?: number;
};

export type CompleteJobInput = {
  id: string;
  summary: string;
  artifacts?: string[] | null;
};

export type FailJobInput = {
  id: string;
  error: string;
};

export type RetryJobInput = {
  id: string;
  staleAfterMs?: number;
};

export class QueueError extends Error {
  readonly code: QueueErrorCode;

  constructor(code: QueueErrorCode, message: string) {
    super(message);
    this.name = "QueueError";
    this.code = code;
  }
}

function assertNonEmptyTrimmed(
  value: unknown,
  field: string,
  maxLength?: number,
): string {
  if (typeof value !== "string") {
    throw new QueueError("VALIDATION_ERROR", `${field} must be a string`);
  }
  const trimmed = value.trim();
  if (!trimmed) {
    throw new QueueError("VALIDATION_ERROR", `${field} must not be empty`);
  }
  if (maxLength !== undefined && trimmed.length > maxLength) {
    throw new QueueError(
      "VALIDATION_ERROR",
      `${field} must be at most ${maxLength} characters`,
    );
  }
  return trimmed;
}

export function normalizeQueueName(value?: unknown): string {
  if (value === undefined) return DEFAULT_QUEUE_NAME;
  return assertNonEmptyTrimmed(value, "queueName");
}

export function normalizeJobId(value: unknown): string {
  return assertNonEmptyTrimmed(value, "id");
}

export function normalizeKind(value: unknown): string {
  return assertNonEmptyTrimmed(value, "kind");
}

export function normalizeTitle(value: unknown): string {
  return assertNonEmptyTrimmed(value, "title", MAX_TITLE_LENGTH);
}

export function normalizeOptionalProjectSlug(value?: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") {
    throw new QueueError("VALIDATION_ERROR", "projectSlug must be a string");
  }
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

export function normalizeWorkerId(value: unknown): string {
  return assertNonEmptyTrimmed(value, "workerId", MAX_WORKER_ID_LENGTH);
}

export function normalizeSummary(value: unknown): string {
  return assertNonEmptyTrimmed(value, "summary", MAX_TEXT_LENGTH);
}

export function normalizeError(value: unknown): string {
  return assertNonEmptyTrimmed(value, "error", MAX_TEXT_LENGTH);
}

export function normalizeStaleAfterMs(value?: unknown): number {
  if (value === undefined) return DEFAULT_STALE_AFTER_MS;
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    !Number.isInteger(value) ||
    value < 0
  ) {
    throw new QueueError(
      "VALIDATION_ERROR",
      "staleAfterMs must be an integer >= 0",
    );
  }
  return value;
}

export function normalizeLimit(value?: unknown): number {
  if (value === undefined) return DEFAULT_LIST_LIMIT;
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    !Number.isInteger(value) ||
    value < 1 ||
    value > MAX_LIST_LIMIT
  ) {
    throw new QueueError(
      "VALIDATION_ERROR",
      `limit must be an integer between 1 and ${MAX_LIST_LIMIT}`,
    );
  }
  return value;
}

export function normalizeOrder(value?: unknown): QueueListOrder {
  if (value === undefined) return "desc";
  if (value === "asc" || value === "desc") return value;
  throw new QueueError("VALIDATION_ERROR", "order must be 'asc' or 'desc'");
}

export function normalizeStatus(value: unknown): QueueJobStatus {
  if (
    typeof value === "string" &&
    (QUEUE_JOB_STATUSES as readonly string[]).includes(value)
  ) {
    return value as QueueJobStatus;
  }
  throw new QueueError(
    "VALIDATION_ERROR",
    `status must be one of: ${QUEUE_JOB_STATUSES.join(", ")}`,
  );
}

export function normalizePriority(value?: unknown): QueueJobPriority {
  if (value === undefined) return DEFAULT_PRIORITY;
  if (
    typeof value === "string" &&
    (QUEUE_JOB_PRIORITIES as readonly string[]).includes(value)
  ) {
    return value as QueueJobPriority;
  }
  throw new QueueError(
    "VALIDATION_ERROR",
    `priority must be one of: ${QUEUE_JOB_PRIORITIES.join(", ")}`,
  );
}

export function normalizeSource(value?: unknown): QueueJobSource {
  if (value === undefined) return DEFAULT_SOURCE;
  if (
    typeof value === "string" &&
    (QUEUE_JOB_SOURCES as readonly string[]).includes(value)
  ) {
    return value as QueueJobSource;
  }
  throw new QueueError(
    "VALIDATION_ERROR",
    `source must be one of: ${QUEUE_JOB_SOURCES.join(", ")}`,
  );
}

export function normalizeArtifacts(value?: unknown): string[] | null {
  if (value === undefined || value === null) return null;
  if (!Array.isArray(value) || !value.every((entry) => typeof entry === "string")) {
    throw new QueueError(
      "VALIDATION_ERROR",
      "artifacts must be an array of strings",
    );
  }
  return value;
}

export function normalizePayload(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new QueueError(
      "VALIDATION_ERROR",
      "payload must be a plain JSON object",
    );
  }
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) {
    throw new QueueError(
      "VALIDATION_ERROR",
      "payload must be a plain JSON object",
    );
  }
  try {
    JSON.stringify(value);
  } catch {
    throw new QueueError(
      "VALIDATION_ERROR",
      "payload must be JSON-serializable",
    );
  }
  return value as Record<string, unknown>;
}

export function normalizeKindsFilter(value?: unknown): string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) {
    throw new QueueError("VALIDATION_ERROR", "kinds must be an array of strings");
  }
  return value.map((entry, idx) =>
    assertNonEmptyTrimmed(entry, `kinds[${idx}]`),
  );
}
