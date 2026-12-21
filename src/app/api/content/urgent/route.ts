import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth/server";
import { contentErrorResponse } from "@/lib/content/api-helpers";
import {
  contentStorageConfigured,
  createContentItem,
  listAvailableContentProjects,
  listContentItems,
  listProjectPostingFrequencies,
} from "@/lib/content/repo";
import {
  computeUrgentCreations,
  getTodayIsoUtc,
  isValidIsoDateKey,
  parseIsoDateKeyUtcMs,
  toDateMiddayUtcMs,
} from "@/lib/content/urgent";
import {
  ContentValidationError,
  parseJsonObject,
} from "@/lib/content/validation";
import { enqueueJob, listJobs } from "@/lib/queue/repo";
import { DEFAULT_QUEUE_NAME, MAX_LIST_LIMIT } from "@/lib/queue/types";

export const dynamic = "force-dynamic";

const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_HORIZON_DAYS = 14;
const MIN_HORIZON_DAYS = 1;
const MAX_HORIZON_DAYS = 60;
const MAX_PROJECT_SLUG_LENGTH = 64;
const MAX_TITLE_LENGTH = 240;
const MAX_NOTES_LENGTH = 2000;

function parseHorizonDays(raw: string | null): number {
  if (raw == null) return DEFAULT_HORIZON_DAYS;
  const trimmed = raw.trim();
  if (!trimmed) return DEFAULT_HORIZON_DAYS;
  if (!/^\d+$/.test(trimmed)) {
    throw new ContentValidationError(
      `horizonDays must be an integer between ${MIN_HORIZON_DAYS} and ${MAX_HORIZON_DAYS}`,
    );
  }
  const parsed = Number(trimmed);
  if (
    !Number.isInteger(parsed) ||
    parsed < MIN_HORIZON_DAYS ||
    parsed > MAX_HORIZON_DAYS
  ) {
    throw new ContentValidationError(
      `horizonDays must be an integer between ${MIN_HORIZON_DAYS} and ${MAX_HORIZON_DAYS}`,
    );
  }
  return parsed;
}

function parseOptionalTodayIso(raw: string | null): string {
  if (raw == null) return getTodayIsoUtc();
  const trimmed = raw.trim();
  if (!trimmed) return getTodayIsoUtc();
  if (!isValidIsoDateKey(trimmed)) {
    throw new ContentValidationError(
      `Invalid today date '${trimmed}'. Expected YYYY-MM-DD`,
    );
  }
  return trimmed;
}

function validateCreateUrgentIdeaBody(body: Record<string, unknown>): {
  projectSlug: string;
  dueDate: string;
  title?: string;
  notes?: string;
} {
  if (typeof body.projectSlug !== "string") {
    throw new ContentValidationError("projectSlug is required");
  }
  const projectSlug = body.projectSlug.trim();
  if (!projectSlug) {
    throw new ContentValidationError("projectSlug is required");
  }
  if (projectSlug.length > MAX_PROJECT_SLUG_LENGTH) {
    throw new ContentValidationError(
      `projectSlug must be ${MAX_PROJECT_SLUG_LENGTH} characters or fewer`,
    );
  }

  if (typeof body.dueDate !== "string" || !isValidIsoDateKey(body.dueDate)) {
    throw new ContentValidationError(
      "dueDate is required and must be a valid YYYY-MM-DD calendar date",
    );
  }
  const dueDate = body.dueDate.trim();

  let title: string | undefined;
  if (body.title !== undefined && body.title !== null) {
    if (typeof body.title !== "string") {
      throw new ContentValidationError("title must be a string");
    }
    const trimmed = body.title.trim();
    if (trimmed.length > MAX_TITLE_LENGTH) {
      throw new ContentValidationError(
        `title must be ${MAX_TITLE_LENGTH} characters or fewer`,
      );
    }
    if (trimmed.length > 0) {
      title = trimmed;
    }
  }

  let notes: string | undefined;
  if (body.notes !== undefined && body.notes !== null) {
    if (typeof body.notes !== "string") {
      throw new ContentValidationError("notes must be a string");
    }
    const trimmed = body.notes.trim();
    if (trimmed.length > MAX_NOTES_LENGTH) {
      throw new ContentValidationError(
        `notes must be ${MAX_NOTES_LENGTH} characters or fewer`,
      );
    }
    if (trimmed.length > 0) {
      notes = trimmed;
    }
  }

  return { projectSlug, dueDate, title, notes };
}

export async function GET(request: NextRequest) {
  try {
    const session = await getSession();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = request.nextUrl;
    const rawProjectSlug = searchParams.get("projectSlug")?.trim();
    const projectSlug =
      rawProjectSlug && rawProjectSlug !== "all" ? rawProjectSlug : undefined;
    const horizonDays = parseHorizonDays(searchParams.get("horizonDays"));
    const todayIso = parseOptionalTodayIso(searchParams.get("today"));

    const storageConfigured = contentStorageConfigured();
    const [projects, projectFrequencies, items, jobsResult] = await Promise.all([
      listAvailableContentProjects(),
      listProjectPostingFrequencies(projectSlug),
      storageConfigured ? listContentItems({ projectSlug }) : Promise.resolve([]),
      storageConfigured
        ? listJobs({
            queueName: DEFAULT_QUEUE_NAME,
            projectSlug,
            limit: MAX_LIST_LIMIT,
          })
        : Promise.resolve({ jobs: [], totalMatched: 0 }),
    ]);

    const projectNames: Record<string, string> = {};
    for (const project of projects) {
      projectNames[project.slug] = project.name;
    }

    const candidates = computeUrgentCreations({
      items,
      projectFrequencies,
      projectNames,
      queuedJobs: jobsResult.jobs,
      todayIso,
      horizonDays,
    });

    return NextResponse.json({
      candidates,
      storageConfigured,
      todayIso,
    });
  } catch (error: unknown) {
    return contentErrorResponse(error, "Failed to compute urgent creations");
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
    const input = validateCreateUrgentIdeaBody(body);

    const projects = await listAvailableContentProjects();
    const matchedProject = projects.find((p) => p.slug === input.projectSlug);
    const projectName = matchedProject?.name || input.projectSlug;

    const title =
      input.title ??
      `New ${projectName} video (${input.dueDate})`.slice(0, MAX_TITLE_LENGTH);
    const todayMs = parseIsoDateKeyUtcMs(getTodayIsoUtc());
    const dueMs = parseIsoDateKeyUtcMs(input.dueDate);
    const daysUntilDue = Math.round((dueMs - todayMs) / DAY_MS);
    const priority = daysUntilDue <= 1 ? "urgent" : "high";

    const item = await createContentItem(
      {
        projectSlug: input.projectSlug,
        title,
        description: input.notes ?? null,
        mediaType: "video",
        status: "idea",
        generatorTool: "other",
        scheduledFor: toDateMiddayUtcMs(input.dueDate),
      },
      session.user.id,
    );

    const job = await enqueueJob({
      queueName: DEFAULT_QUEUE_NAME,
      kind: "create_video_idea",
      priority,
      projectSlug: input.projectSlug,
      source: "vercel",
      title,
      payload: {
        contentItemId: item.id,
        projectSlug: input.projectSlug,
        projectName,
        dueDate: input.dueDate,
        notes: input.notes ?? null,
        requestedBy: session.user.name || session.user.email,
      },
    });

    return NextResponse.json({ item, job }, { status: 201 });
  } catch (error: unknown) {
    return contentErrorResponse(error, "Failed to enqueue urgent video idea");
  }
}
