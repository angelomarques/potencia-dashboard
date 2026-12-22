import "server-only";
import { enqueueJob, getQueueStats, listJobs } from "@/lib/queue/repo";
import {
  DEFAULT_QUEUE_NAME,
  MAX_LIST_LIMIT,
  MAX_TEXT_LENGTH,
  type QueueJob,
  type QueueStats,
} from "@/lib/queue/types";
import {
  addReviewMessage,
  contentStorageConfigured,
  getContentItemById,
  listAvailableContentProjects,
  listContentFormats,
  listContentItems,
  updateContentItem,
  type ContentProjectOption,
} from "./repo";
import {
  buildApproveJobInput,
  buildRequestChangesJobInput,
  formatClipsSummary,
  isItemInFeedFilter,
  MAX_STUDIO_CLIPS,
  resolveContentMediaUrl,
  resolveVideoOrientation,
  type NormalizedStudioClip,
  type StudioClipSelection,
  type StudioFeedFilter,
  type StudioFeedItem,
  type StudioFeedJobSummary,
} from "./studio-feed";
import {
  formatClipRange,
  formatSecondsClock,
  isScheduledStatus,
  type FormatOrientation,
} from "./types";
import { ContentValidationError, parseRequiredString } from "./validation";

export interface StudioFeedResponse {
  items: StudioFeedItem[];
  projects: ContentProjectOption[];
  queueStats: QueueStats | null;
  storageConfigured: boolean;
}

function toJobSummary(job: QueueJob): StudioFeedJobSummary {
  return {
    id: job.id,
    kind: job.kind,
    status: job.status,
    title: job.title,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
    resultSummary: job.resultSummary,
    error: job.error,
  };
}

function isNewerJob(candidate: QueueJob, current: QueueJob): boolean {
  if (candidate.updatedAt !== current.updatedAt) {
    return candidate.updatedAt > current.updatedAt;
  }
  if (candidate.createdAt !== current.createdAt) {
    return candidate.createdAt > current.createdAt;
  }
  return candidate.id > current.id;
}

function roundToTwo(val: number): number {
  return Math.round(val * 100) / 100;
}

function validateClipBound(
  val: number | null,
  fieldName: string,
): number | null {
  if (val === null) return null;
  if (typeof val !== "number" || !Number.isFinite(val) || val < 0) {
    throw new ContentValidationError(
      `${fieldName} must be null or a non-negative finite number`,
    );
  }
  return val;
}

function validateClips(rawClips: unknown): NormalizedStudioClip[] {
  if (rawClips === undefined || rawClips === null) return [];
  if (!Array.isArray(rawClips)) {
    throw new ContentValidationError("clips must be an array");
  }
  if (rawClips.length > MAX_STUDIO_CLIPS) {
    throw new ContentValidationError(
      `clips cannot contain more than ${MAX_STUDIO_CLIPS} entries`,
    );
  }

  const normalized: NormalizedStudioClip[] = rawClips.map((entry, idx) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      throw new ContentValidationError(`clips[${idx}] must be an object`);
    }
    const record = entry as Record<string, unknown>;
    const startRaw = record.startSec;
    const endRaw = record.endSec;
    if (typeof startRaw !== "number" || !Number.isFinite(startRaw) || startRaw < 0) {
      throw new ContentValidationError(
        `clips[${idx}].startSec must be a non-negative finite number`,
      );
    }
    if (typeof endRaw !== "number" || !Number.isFinite(endRaw) || endRaw < 0) {
      throw new ContentValidationError(
        `clips[${idx}].endSec must be a non-negative finite number`,
      );
    }
    if (endRaw < startRaw) {
      throw new ContentValidationError(
        `clips[${idx}].endSec cannot be less than startSec`,
      );
    }
    const startSec = roundToTwo(startRaw);
    const endSec = roundToTwo(endRaw);
    const durationSec = roundToTwo(Math.max(0, endSec - startSec));
    const customLabel =
      typeof record.label === "string" && record.label.trim().length > 0
        ? record.label.trim().slice(0, 80)
        : null;
    const label =
      customLabel ??
      formatClipRange(startSec, endSec) ??
      formatSecondsClock(startSec);

    return {
      startSec,
      endSec,
      durationSec,
      label,
    };
  });

  normalized.sort((a, b) =>
    a.startSec !== b.startSec ? a.startSec - b.startSec : a.endSec - b.endSec,
  );

  return normalized;
}

export async function getStudioFeed(options?: {
  filter?: StudioFeedFilter;
  projectSlug?: string | null;
}): Promise<StudioFeedResponse> {
  const filter = options?.filter ?? "review";
  const rawSlug = options?.projectSlug?.trim();
  const projectSlug = rawSlug && rawSlug !== "all" ? rawSlug : undefined;
  const projects = await listAvailableContentProjects();

  if (!contentStorageConfigured()) {
    return {
      items: [],
      projects,
      queueStats: null,
      storageConfigured: false,
    };
  }

  const [rawItems, formats, jobsResult, queueStats] = await Promise.all([
    listContentItems({ mediaType: "video", projectSlug }),
    listContentFormats(),
    listJobs({ queueName: DEFAULT_QUEUE_NAME, limit: MAX_LIST_LIMIT }),
    getQueueStats(DEFAULT_QUEUE_NAME),
  ]);

  const projectNameBySlug = new Map<string, string>();
  for (const project of projects) {
    projectNameBySlug.set(project.slug, project.name);
  }

  const orientationByFormatSlug = new Map<string, FormatOrientation>();
  for (const format of formats) {
    orientationByFormatSlug.set(format.slug, format.defaultOrientation);
  }

  const items: StudioFeedItem[] = rawItems
    .filter((item) => isItemInFeedFilter(item, filter))
    .map((item) => {
      let pendingJobCount = 0;
      let latestJob: QueueJob | null = null;

      for (const job of jobsResult.jobs) {
        const jobItemId =
          typeof job.payload.contentItemId === "string"
            ? job.payload.contentItemId
            : null;
        const matches =
          jobItemId === item.id ||
          (!jobItemId && job.projectSlug === item.projectSlug);
        if (!matches) continue;

        if (job.status === "queued" || job.status === "running") {
          pendingJobCount += 1;
        }
        if (!latestJob || isNewerJob(job, latestJob)) {
          latestJob = job;
        }
      }

      const defaultOrientation = item.formatSlug
        ? orientationByFormatSlug.get(item.formatSlug)
        : null;

      return {
        id: item.id,
        projectSlug: item.projectSlug,
        projectName: projectNameBySlug.get(item.projectSlug) ?? item.projectSlug,
        title: item.title,
        description: item.description,
        caption: item.caption,
        sourcePrompt: item.sourcePrompt,
        status: item.status,
        mediaUrl: resolveContentMediaUrl(item),
        thumbnailUrl: item.thumbnailUrl,
        durationSeconds: item.durationSeconds,
        scheduledFor: item.scheduledFor,
        targetPlatforms: item.targetPlatforms,
        tags: item.tags,
        formatSlug: item.formatSlug,
        orientation: resolveVideoOrientation(defaultOrientation),
        openFixCount: item.openFixCount,
        attachmentCount: item.attachmentCount,
        pendingJobCount,
        latestJob: latestJob ? toJobSummary(latestJob) : null,
        updatedAt: item.updatedAt,
      };
    });

  return {
    items,
    projects,
    queueStats,
    storageConfigured: true,
  };
}

export async function approveStudioVideo(args: {
  contentItemId: string;
  userId: string;
  authorName: string;
}) {
  const existing = await getContentItemById(args.contentItemId);
  if (!existing) {
    throw new Error("Content item not found");
  }

  const result = await addReviewMessage(
    {
      contentItemId: args.contentItemId,
      authorType: "human",
      authorName: args.authorName,
      kind: "approval",
      body: "Approved from Content Studio feed.",
      autoTransitionStatus: true,
    },
    args.userId,
  );

  let updatedItem = result.item;
  if (
    updatedItem.status !== "ready" &&
    !isScheduledStatus(updatedItem.status) &&
    updatedItem.status !== "posted"
  ) {
    updatedItem = await updateContentItem(args.contentItemId, {
      status: "ready",
    });
  }

  const job = await enqueueJob(
    buildApproveJobInput({
      item: updatedItem,
      reviewMessageId: result.message.id,
      approvedBy: args.authorName,
    }),
  );

  return {
    item: updatedItem,
    message: result.message,
    job,
  };
}

export async function requestStudioVideoChanges(args: {
  contentItemId: string;
  userId: string;
  authorName: string;
  changes: string;
  clipStartSec: number | null;
  clipEndSec: number | null;
  clips?: StudioClipSelection[] | null;
}) {
  const changes = parseRequiredString(args.changes, "changes", MAX_TEXT_LENGTH);
  const rawClipStartSec = validateClipBound(args.clipStartSec, "clipStartSec");
  const rawClipEndSec = validateClipBound(args.clipEndSec, "clipEndSec");

  if (
    rawClipStartSec !== null &&
    rawClipEndSec !== null &&
    rawClipEndSec < rawClipStartSec
  ) {
    throw new ContentValidationError(
      "clipEndSec cannot be less than clipStartSec",
    );
  }

  let clips = validateClips(args.clips);

  if (clips.length === 0 && (rawClipStartSec !== null || rawClipEndSec !== null)) {
    const startSec = roundToTwo(rawClipStartSec ?? rawClipEndSec!);
    const endSec = roundToTwo(rawClipEndSec ?? rawClipStartSec!);
    clips = [
      {
        startSec,
        endSec,
        durationSec: roundToTwo(Math.max(0, endSec - startSec)),
        label:
          formatClipRange(startSec, endSec) ?? formatSecondsClock(startSec),
      },
    ];
  }

  const clipStartSec =
    rawClipStartSec !== null
      ? rawClipStartSec
      : clips.length > 0
        ? clips[0].startSec
        : null;
  const clipEndSec =
    rawClipEndSec !== null
      ? rawClipEndSec
      : clips.length > 0
        ? Math.max(...clips.map((clip) => clip.endSec))
        : null;
  const clipLabel =
    formatClipsSummary(clips) ?? formatClipRange(clipStartSec, clipEndSec);

  const result = await addReviewMessage(
    {
      contentItemId: args.contentItemId,
      authorType: "human",
      authorName: args.authorName,
      kind: "change_request",
      body: changes,
      clipStartSec,
      clipEndSec,
      clipLabel,
      autoTransitionStatus: true,
    },
    args.userId,
  );

  let updatedItem = result.item;
  if (updatedItem.status !== "changes_requested") {
    updatedItem = await updateContentItem(args.contentItemId, {
      status: "changes_requested",
    });
  }

  const job = await enqueueJob(
    buildRequestChangesJobInput({
      item: updatedItem,
      changes,
      clipStartSec,
      clipEndSec,
      clips,
      reviewMessageId: result.message.id,
      requestedBy: args.authorName,
    }),
  );

  return {
    item: updatedItem,
    message: result.message,
    job,
  };
}
