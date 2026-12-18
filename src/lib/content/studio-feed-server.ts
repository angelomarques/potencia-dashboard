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
  isItemInFeedFilter,
  resolveContentMediaUrl,
  resolveVideoOrientation,
  type StudioFeedFilter,
  type StudioFeedItem,
  type StudioFeedJobSummary,
} from "./studio-feed";
import { formatClipRange, type FormatOrientation } from "./types";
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
    updatedItem.status !== "scheduled" &&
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
}) {
  const changes = parseRequiredString(args.changes, "changes", MAX_TEXT_LENGTH);
  const clipStartSec = validateClipBound(args.clipStartSec, "clipStartSec");
  const clipEndSec = validateClipBound(args.clipEndSec, "clipEndSec");

  if (
    clipStartSec !== null &&
    clipEndSec !== null &&
    clipEndSec < clipStartSec
  ) {
    throw new ContentValidationError(
      "clipEndSec cannot be less than clipStartSec",
    );
  }

  const result = await addReviewMessage(
    {
      contentItemId: args.contentItemId,
      authorType: "human",
      authorName: args.authorName,
      kind: "change_request",
      body: changes,
      clipStartSec,
      clipEndSec,
      clipLabel: formatClipRange(clipStartSec, clipEndSec),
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
