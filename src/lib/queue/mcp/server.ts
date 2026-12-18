import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  cancelJob,
  claimJob,
  claimNextJob,
  completeJob,
  enqueueJob,
  failJob,
  getJob,
  getQueueStats,
  listJobs,
  retryJob,
} from "@/lib/queue/repo";
import {
  DEFAULT_LIST_LIMIT,
  DEFAULT_PRIORITY,
  DEFAULT_QUEUE_NAME,
  DEFAULT_SOURCE,
  DEFAULT_STALE_AFTER_MS,
  QUEUE_JOB_PRIORITIES,
  QUEUE_JOB_SOURCES,
  QUEUE_JOB_STATUSES,
  QUEUE_LIST_ORDERS,
  QueueError,
} from "@/lib/queue/types";

type ToolResult = {
  content: { type: "text"; text: string }[];
  isError?: boolean;
  structuredContent?: Record<string, unknown>;
};

const ok = (data: Record<string, unknown>): ToolResult => ({
  content: [{ type: "text", text: JSON.stringify(data) }],
  structuredContent: data,
});

const fail = (code: string, message: string): ToolResult => ({
  content: [{ type: "text", text: JSON.stringify({ code, message }) }],
  structuredContent: { code, message },
  isError: true,
});

function formatError(err: unknown): ToolResult {
  if (err instanceof QueueError) {
    return fail(err.code, err.message);
  }
  if (err instanceof z.ZodError) {
    const message = err.issues.map((issue) => issue.message).join("; ");
    return fail("VALIDATION_ERROR", message || err.message);
  }
  return fail("INTERNAL_ERROR", err instanceof Error ? err.message : String(err));
}

export function createQueueMcpServer(): McpServer {
  const server = new McpServer(
    { name: "potencia-queue", version: "1.0.0" },
    {
      instructions:
        "Potencia persistent job queue MCP. Coordinate asynchronous jobs across Vercel, local workers, CLIs, and agents with atomic claims, stale-claim takeover, and idempotent state transitions.",
    },
  );

  server.registerTool(
    "enqueue_job",
    {
      description:
        "Create a new job in 'queued' status with an opaque JSON object payload.",
      inputSchema: {
        queueName: z
          .string()
          .optional()
          .describe(`Target queue name (default '${DEFAULT_QUEUE_NAME}').`),
        kind: z.string().describe("Job type identifier."),
        title: z.string().describe("Human-readable job title (max 240 chars)."),
        priority: z
          .enum(QUEUE_JOB_PRIORITIES)
          .optional()
          .describe(`Job priority (default '${DEFAULT_PRIORITY}').`),
        projectSlug: z
          .string()
          .nullable()
          .optional()
          .describe("Optional project slug."),
        source: z
          .enum(QUEUE_JOB_SOURCES)
          .optional()
          .describe(`Originating source (default '${DEFAULT_SOURCE}').`),
        payload: z
          .record(z.string(), z.unknown())
          .describe("Opaque JSON object payload (no size truncation)."),
      },
    },
    async (args) => {
      try {
        const job = await enqueueJob(args);
        return ok({ job });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  server.registerTool(
    "list_jobs",
    {
      description:
        "List jobs filtered by queueName, status, kind, or projectSlug, with totalMatched before limit.",
      inputSchema: {
        queueName: z
          .string()
          .optional()
          .describe(`Queue name filter (default '${DEFAULT_QUEUE_NAME}').`),
        status: z
          .enum(QUEUE_JOB_STATUSES)
          .optional()
          .describe("Optional job status filter."),
        kind: z.string().optional().describe("Optional job kind filter."),
        projectSlug: z
          .string()
          .nullable()
          .optional()
          .describe("Optional project slug filter."),
        limit: z
          .number()
          .optional()
          .describe(`Max rows returned (1-500, default ${DEFAULT_LIST_LIMIT}).`),
        order: z
          .enum(QUEUE_LIST_ORDERS)
          .optional()
          .describe("Sort order by createdAt, id (default 'desc')."),
      },
    },
    async (args) => {
      try {
        const result = await listJobs(args);
        return ok(result);
      } catch (err) {
        return formatError(err);
      }
    },
  );

  server.registerTool(
    "get_job",
    {
      description: "Fetch a single queue job by ID.",
      inputSchema: {
        id: z.string().describe("Job ID (e.g. 'job_...')."),
      },
    },
    async ({ id }) => {
      try {
        const job = await getJob(id);
        return ok({ job });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  server.registerTool(
    "claim_job",
    {
      description:
        "Atomically claim a queued job or take over a stale running job held by another worker. Idempotent when already claimed by the same workerId.",
      inputSchema: {
        id: z.string().describe("Job ID to claim."),
        workerId: z
          .string()
          .describe("Claiming worker identifier (max 120 chars)."),
        staleAfterMs: z
          .number()
          .optional()
          .describe(
            `Takeover threshold in ms for running jobs (default ${DEFAULT_STALE_AFTER_MS}).`,
          ),
      },
    },
    async (args) => {
      try {
        const job = await claimJob(args);
        return ok({ job });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  server.registerTool(
    "claim_next_job",
    {
      description:
        "Atomically claim the highest-priority queued (or stale running) job, optionally filtered by kinds. Returns { job: null } if none match.",
      inputSchema: {
        queueName: z
          .string()
          .optional()
          .describe(`Queue name (default '${DEFAULT_QUEUE_NAME}').`),
        workerId: z
          .string()
          .describe("Claiming worker identifier (max 120 chars)."),
        kinds: z
          .array(z.string())
          .optional()
          .describe("Optional list of job kinds to accept."),
        staleAfterMs: z
          .number()
          .optional()
          .describe(
            `Takeover threshold in ms for running jobs (default ${DEFAULT_STALE_AFTER_MS}).`,
          ),
      },
    },
    async (args) => {
      try {
        const job = await claimNextJob(args);
        return ok({ job });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  server.registerTool(
    "complete_job",
    {
      description:
        "Mark a queued, running, or failed job as done with a summary and optional artifacts list. Idempotent when already done.",
      inputSchema: {
        id: z.string().describe("Job ID to complete."),
        summary: z
          .string()
          .describe("Result summary text (max 4000 chars)."),
        artifacts: z
          .array(z.string())
          .nullable()
          .optional()
          .describe("Optional list of output artifact references."),
      },
    },
    async (args) => {
      try {
        const job = await completeJob(args);
        return ok({ job });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  server.registerTool(
    "fail_job",
    {
      description:
        "Mark a queued or running job as failed with an error message. Idempotent when already failed with the exact same error.",
      inputSchema: {
        id: z.string().describe("Job ID to fail."),
        error: z.string().describe("Error description (max 4000 chars)."),
      },
    },
    async (args) => {
      try {
        const job = await failJob(args);
        return ok({ job });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  server.registerTool(
    "retry_job",
    {
      description:
        "Return a failed, cancelled, or stale running job back to queued status, clearing claim and completion metadata. Idempotent when already queued.",
      inputSchema: {
        id: z.string().describe("Job ID to retry."),
        staleAfterMs: z
          .number()
          .optional()
          .describe(
            `Stale threshold in ms for retrying running jobs (default ${DEFAULT_STALE_AFTER_MS}).`,
          ),
      },
    },
    async (args) => {
      try {
        const job = await retryJob(args);
        return ok({ job });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  server.registerTool(
    "cancel_job",
    {
      description:
        "Cancel a queued, running, or failed job. Idempotent when already cancelled.",
      inputSchema: {
        id: z.string().describe("Job ID to cancel."),
      },
    },
    async ({ id }) => {
      try {
        const job = await cancelJob(id);
        return ok({ job });
      } catch (err) {
        return formatError(err);
      }
    },
  );

  server.registerTool(
    "get_queue_stats",
    {
      description:
        "Return job counts grouped by status plus total for a queue.",
      inputSchema: {
        queueName: z
          .string()
          .optional()
          .describe(`Queue name (default '${DEFAULT_QUEUE_NAME}').`),
      },
    },
    async ({ queueName }) => {
      try {
        const stats = await getQueueStats(queueName);
        return ok(stats);
      } catch (err) {
        return formatError(err);
      }
    },
  );

  return server;
}
