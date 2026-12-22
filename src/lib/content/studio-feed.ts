import {
  DEFAULT_QUEUE_NAME,
  MAX_TITLE_LENGTH,
  type EnqueueJobInput,
  type QueueJobStatus,
} from "@/lib/queue/types";
import {
  CONTENT_STATUS_META,
  formatClipRange,
  type ContentItem,
  type ContentStatus,
  type FormatOrientation,
  type SocialPlatform,
} from "./types";

export const STUDIO_FEED_FILTERS = ["review", "all"] as const;
export type StudioFeedFilter = (typeof STUDIO_FEED_FILTERS)[number];

export const VIDEO_ORIENTATIONS = ["vertical", "horizontal", "square"] as const;
export type VideoOrientation = (typeof VIDEO_ORIENTATIONS)[number];

export const REVIEW_FEED_STATUSES = [
  "in_review",
  "changes_requested",
] as const satisfies readonly ContentStatus[];

export const MAX_STUDIO_CLIPS = 50;

export interface StudioClipSelection {
  startSec: number;
  endSec: number;
  label?: string | null;
}

export interface NormalizedStudioClip {
  startSec: number;
  endSec: number;
  durationSec: number;
  label: string;
}

export function formatClipsSummary(
  clips: readonly Pick<NormalizedStudioClip, "startSec" | "endSec" | "label">[],
): string | null {
  if (!clips.length) return null;
  const parts = clips
    .map((clip) => formatClipRange(clip.startSec, clip.endSec) ?? clip.label)
    .filter((part): part is string => Boolean(part));
  return parts.length > 0 ? parts.join(", ") : null;
}

export interface StudioFeedJobSummary {
  id: string;
  kind: string;
  status: QueueJobStatus;
  title: string;
  createdAt: string;
  updatedAt: string;
  resultSummary: string | null;
  error: string | null;
}

export interface StudioFeedItem {
  id: string;
  projectSlug: string;
  projectName: string;
  title: string;
  description: string | null;
  caption: string | null;
  sourcePrompt: string | null;
  status: ContentStatus;
  mediaUrl: string | null;
  thumbnailUrl: string | null;
  durationSeconds: number | null;
  scheduledFor: number | null;
  targetPlatforms: SocialPlatform[];
  tags: string[];
  formatSlug: string | null;
  orientation: VideoOrientation;
  openFixCount: number;
  attachmentCount: number;
  pendingJobCount: number;
  latestJob: StudioFeedJobSummary | null;
  updatedAt: number;
}

export type StudioScreenMode =
  | { kind: "feed" }
  | { kind: "info"; itemId: string }
  | { kind: "edit"; itemId: string };

export function isValidStudioFeedFilter(val: unknown): val is StudioFeedFilter {
  return (
    typeof val === "string" &&
    (STUDIO_FEED_FILTERS as readonly string[]).includes(val)
  );
}

export function resolveVideoOrientation(
  defaultOrientation?: FormatOrientation | null,
): VideoOrientation {
  if (defaultOrientation === "9:16") return "vertical";
  if (defaultOrientation === "16:9") return "horizontal";
  if (defaultOrientation === "1:1") return "square";
  return "vertical";
}

export function isItemInFeedFilter(
  item: Pick<ContentItem, "mediaType" | "status">,
  filter: StudioFeedFilter,
): boolean {
  if (item.mediaType !== "video") return false;
  if (filter === "review") {
    return (REVIEW_FEED_STATUSES as readonly ContentStatus[]).includes(
      item.status,
    );
  }
  return item.status !== "archived";
}

export function removeStudioFeedItem<T extends { id: string }>(
  items: readonly T[],
  itemId: string,
  activeIndex: number,
): { items: T[]; activeIndex: number; removedIndex: number } {
  const removedIndex = items.findIndex((entry) => entry.id === itemId);
  if (removedIndex === -1) {
    const clamped =
      items.length === 0 ? 0 : Math.max(0, Math.min(activeIndex, items.length - 1));
    return { items: [...items], activeIndex: clamped, removedIndex: -1 };
  }

  const nextItems = items.filter((entry) => entry.id !== itemId);
  const nextActiveIndex =
    nextItems.length === 0
      ? 0
      : Math.max(0, Math.min(activeIndex, nextItems.length - 1));

  return {
    items: nextItems,
    activeIndex: nextActiveIndex,
    removedIndex,
  };
}

export function restoreStudioFeedItem<T extends { id: string }>(
  items: readonly T[],
  item: T,
  index: number,
): T[] {
  if (items.some((entry) => entry.id === item.id)) {
    return [...items];
  }
  const boundedIndex = Math.max(0, Math.min(index, items.length));
  const next = [...items];
  next.splice(boundedIndex, 0, item);
  return next;
}

export function formatScheduledLabel(
  scheduledFor: number | null | undefined,
  status: ContentStatus,
): string {
  if (typeof scheduledFor === "number" && Number.isFinite(scheduledFor)) {
    const date = new Date(scheduledFor);
    if (Number.isFinite(date.getTime())) {
      const dateStr = `${date.getUTCMonth() + 1}/${date.getUTCDate()}`;
      if (status === "scheduled_native") {
        return `Scheduled (Native) · ${dateStr}`;
      }
      return `Scheduled for ${dateStr}`;
    }
  }
  return CONTENT_STATUS_META[status].label;
}

export function resolveContentMediaUrl(
  item: Pick<ContentItem, "mediaUrl" | "r2Key">,
): string | null {
  const mediaUrl = item.mediaUrl?.trim();
  if (mediaUrl) return mediaUrl;
  const r2Key = item.r2Key?.trim();
  if (r2Key) return `/api/content/media?key=${encodeURIComponent(r2Key)}`;
  return null;
}

function truncateJobTitle(title: string): string {
  return title.length > MAX_TITLE_LENGTH
    ? title.slice(0, MAX_TITLE_LENGTH)
    : title;
}

export function buildApproveJobInput(args: {
  item: ContentItem;
  reviewMessageId: string;
  approvedBy: string;
}): EnqueueJobInput {
  const { item, reviewMessageId, approvedBy } = args;
  return {
    queueName: DEFAULT_QUEUE_NAME,
    kind: "agent_task",
    priority: "medium",
    projectSlug: item.projectSlug,
    source: "vercel",
    title: truncateJobTitle(`Approve & advance: ${item.title}`),
    payload: {
      kind: "agent_task",
      prompt: `Video "${item.title}" (contentItemId: ${item.id}, project: ${item.projectSlug}) was approved by ${approvedBy}. Advance it to the next pipeline stage.`,
      action: "approve",
      contentItemId: item.id,
      reviewMessageId,
      scheduledFor: item.scheduledFor,
      targetPlatforms: item.targetPlatforms,
    },
  };
}

export function buildRequestChangesJobInput(args: {
  item: ContentItem;
  changes: string;
  clipStartSec: number | null;
  clipEndSec: number | null;
  clips?: NormalizedStudioClip[];
  reviewMessageId: string;
  requestedBy: string;
}): EnqueueJobInput {
  const {
    item,
    changes,
    clipStartSec,
    clipEndSec,
    reviewMessageId,
    requestedBy,
  } = args;
  const clips = args.clips ?? [];
  const trimmedChanges = changes.trim();
  const clipsSummary =
    formatClipsSummary(clips) ?? formatClipRange(clipStartSec, clipEndSec);
  const titlePrefix =
    clips.length > 1 && clipsSummary
      ? `Edit (${clips.length} clips: ${clipsSummary}): `
      : clipsSummary
        ? `Edit (${clipsSummary}): `
        : "Edit: ";

  const agentPrompt =
    clips.length > 0
      ? `Apply requested changes to "${item.title}" (contentItemId: ${item.id}, project: ${item.projectSlug}) on selected clips [${clips
          .map(
            (clip, idx) =>
              `Clip ${idx + 1}: ${clip.label} (${clip.startSec}s-${clip.endSec}s)`,
          )
          .join("; ")}]: ${trimmedChanges}`
      : `Apply requested changes to "${item.title}" (contentItemId: ${item.id}, project: ${item.projectSlug})${clipsSummary ? ` at ${clipsSummary}` : ""}: ${trimmedChanges}`;

  return {
    queueName: DEFAULT_QUEUE_NAME,
    kind: "prompt_edit",
    priority: "high",
    projectSlug: item.projectSlug,
    source: "vercel",
    title: truncateJobTitle(`${titlePrefix}${item.title}`),
    payload: {
      kind: "prompt_edit",
      scope: clips.length > 0 || clipsSummary ? "beat" : "project",
      targetId: item.id,
      targetLabel: clipsSummary ? `${item.title} (${clipsSummary})` : item.title,
      prompt: trimmedChanges,
      agentPrompt,
      syncToMcp: true,
      editRequestId: reviewMessageId,
      contentItemId: item.id,
      clipStartSec,
      clipEndSec,
      clips,
      requestedBy,
    },
  };
}
