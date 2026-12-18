import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth/server";
import { contentStorageConfigured } from "@/lib/content/repo";
import {
  ContentValidationError,
  parseJsonObject,
} from "@/lib/content/validation";
import { enqueueJob, getQueueStats, listJobs } from "@/lib/queue/repo";
import {
  QueueError,
  type QueueJobPriority,
  type QueueJobSource,
  type QueueJobStatus,
  type QueueListOrder,
} from "@/lib/queue/types";

export const dynamic = "force-dynamic";

function queueErrorResponse(error: unknown, context: string): NextResponse {
  if (error instanceof QueueError) {
    const status =
      error.code === "VALIDATION_ERROR"
        ? 400
        : error.code === "NOT_FOUND"
          ? 404
          : 409;
    return NextResponse.json(
      { error: error.message, code: error.code },
      { status },
    );
  }
  if (error instanceof ContentValidationError) {
    return NextResponse.json(
      { error: error.message },
      { status: error.status },
    );
  }
  const message =
    error instanceof Error ? error.message : "Internal server error";
  console.error(`${context}:`, error);
  return NextResponse.json({ error: message }, { status: 500 });
}

function parseOptionalIntParam(raw: string | null): number | undefined {
  if (raw === null) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (!/^-?\d+$/.test(trimmed)) {
    throw new QueueError("VALIDATION_ERROR", "limit must be an integer");
  }
  return Number.parseInt(trimmed, 10);
}

export async function GET(request: NextRequest) {
  try {
    const session = await getSession();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (!contentStorageConfigured()) {
      return NextResponse.json({
        jobs: [],
        totalMatched: 0,
        stats: null,
        storageConfigured: false,
      });
    }

    const { searchParams } = request.nextUrl;
    const queueName = searchParams.get("queueName")?.trim() || undefined;
    const rawStatus = searchParams.get("status")?.trim();
    const status =
      rawStatus && rawStatus !== "all"
        ? (rawStatus as QueueJobStatus)
        : undefined;
    const kind = searchParams.get("kind")?.trim() || undefined;
    const rawProjectSlug = searchParams.get("projectSlug")?.trim();
    const projectSlug =
      rawProjectSlug && rawProjectSlug !== "all" ? rawProjectSlug : undefined;
    const limit = parseOptionalIntParam(searchParams.get("limit"));
    const rawOrder = searchParams.get("order")?.trim();
    const order = rawOrder ? (rawOrder as QueueListOrder) : undefined;
    const rawIncludeStats = searchParams
      .get("includeStats")
      ?.trim()
      .toLowerCase();
    const includeStats = rawIncludeStats === "1" || rawIncludeStats === "true";

    const result = await listJobs({
      queueName,
      status,
      kind,
      projectSlug,
      limit,
      order,
    });
    const stats = includeStats ? await getQueueStats(queueName) : null;

    return NextResponse.json({
      jobs: result.jobs,
      totalMatched: result.totalMatched,
      stats,
      storageConfigured: true,
    });
  } catch (error: unknown) {
    return queueErrorResponse(error, "Failed to list queue jobs");
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await getSession();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (!contentStorageConfigured()) {
      return NextResponse.json(
        { error: "Database storage is not configured" },
        { status: 503 },
      );
    }

    const body = await parseJsonObject(request);
    const job = await enqueueJob({
      queueName: body.queueName as string | undefined,
      kind: body.kind as string,
      title: body.title as string,
      priority: body.priority as QueueJobPriority | undefined,
      projectSlug: body.projectSlug as string | null | undefined,
      source: body.source as QueueJobSource | undefined,
      payload: body.payload as Record<string, unknown>,
    });

    return NextResponse.json({ job }, { status: 201 });
  } catch (error: unknown) {
    return queueErrorResponse(error, "Failed to enqueue job");
  }
}
