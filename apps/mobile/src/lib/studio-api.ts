import { API_BASE_URL } from "./api";
import type { ApiResult } from "./types";

export type StudioFeedFilter = "review" | "all";
export type VideoOrientation = "vertical" | "horizontal" | "square";
export type StudioQueueJobStatus =
  | "queued"
  | "running"
  | "done"
  | "failed"
  | "cancelled";

export type StudioFeedJobSummary = {
  id: string;
  kind: string;
  status: StudioQueueJobStatus;
  title: string;
  createdAt: string;
  updatedAt: string;
  resultSummary: string | null;
  error: string | null;
};

export type StudioFeedItem = {
  id: string;
  projectSlug: string;
  projectName: string;
  title: string;
  description: string | null;
  caption: string | null;
  sourcePrompt: string | null;
  status: string;
  mediaUrl: string | null;
  thumbnailUrl: string | null;
  durationSeconds: number | null;
  scheduledFor: number | null;
  targetPlatforms: string[];
  tags: string[];
  formatSlug: string | null;
  orientation: VideoOrientation;
  openFixCount: number;
  attachmentCount: number;
  pendingJobCount: number;
  latestJob: StudioFeedJobSummary | null;
  updatedAt: number;
};

export type StudioQueueStats = {
  queueName: string;
  counts: {
    queued: number;
    running: number;
    done: number;
    failed: number;
    cancelled: number;
    total: number;
  };
};

export type StudioQueueJob = {
  id: string;
  queueName: string;
  kind: string;
  status: StudioQueueJobStatus;
  priority: string;
  title: string;
  projectSlug: string | null;
  source: string;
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

export type StudioAttachment = {
  id: string;
  kind: string;
  role: string;
  title: string;
  notes: string | null;
  textContent: string | null;
  fileUrl: string | null;
  r2Key: string | null;
  fileName: string | null;
  contentType: string | null;
  sizeBytes: number | null;
  createdAt: number;
};

export type StudioContentItemDetail = {
  id: string;
  projectSlug: string;
  title: string;
  description: string | null;
  mediaType: string;
  status: string;
  generatorTool: string;
  mediaUrl: string | null;
  r2Key: string | null;
  thumbnailUrl: string | null;
  durationSeconds: number | null;
  targetPlatforms: string[];
  caption: string | null;
  tags: string[];
  scheduledFor: number | null;
  publishedAt: number | null;
  publishedUrl: string | null;
  sourcePrompt: string | null;
  formatSlug: string | null;
  createdAt: number;
  updatedAt: number;
};

export type StudioReviewMessage = {
  id: string;
  contentItemId: string;
  authorType: string;
  authorName: string;
  kind: string;
  body: string;
  clipStartSec: number | null;
  clipEndSec: number | null;
  clipLabel: string | null;
  status: string;
  createdAt: number;
};

export type StudioContentDetail = {
  item: StudioContentItemDetail;
  messages: StudioReviewMessage[];
  insights: unknown[];
  attachments: StudioAttachment[];
};

export type StudioFeedResponse = {
  items: StudioFeedItem[];
  projects: { slug: string; name: string }[];
  queueStats: StudioQueueStats | null;
  storageConfigured: boolean;
};

export type StudioQueueJobsResponse = {
  jobs: StudioQueueJob[];
  totalMatched: number;
  stats: StudioQueueStats | null;
  storageConfigured: boolean;
};

export type StudioActionResponse = {
  item: StudioContentItemDetail;
  message: StudioReviewMessage;
  job: StudioQueueJob;
};

export type StudioCalendarDayState = "covered" | "partial" | "missing";

export type PostingFrequencyPeriod = "day" | "week";

export type ProjectPostingFrequency = {
  projectSlug: string;
  targetCount: number;
  period: PostingFrequencyPeriod;
  updatedAt?: number;
};

export type ScheduleProjectGap = {
  projectSlug: string;
  projectName: string;
  period: PostingFrequencyPeriod;
  targetCount: number;
  actualCount: number;
  missingCount: number;
  state: StudioCalendarDayState;
};

export type StudioFrequenciesResponse = {
  frequencies: ProjectPostingFrequency[];
  projects: { slug: string; name: string; tagline?: string }[];
  storageConfigured: boolean;
};

export type StudioCalendarDay = {
  date: string;
  scheduledItems: StudioContentItemDetail[];
  scheduledCount: number;
  postedCount: number;
  targetCount: number;
  missingCount: number;
  state: StudioCalendarDayState;
  projectGaps?: ScheduleProjectGap[];
};

export type StudioCalendarResult = {
  startDate: string;
  endDate: string;
  dailyTarget: number;
  projectFrequencies?: ProjectPostingFrequency[];
  days: StudioCalendarDay[];
  totalDays: number;
  coveredDays: number;
  missingDays: number;
  partialDays: number;
  totalScheduled: number;
  totalPosted: number;
  readyUnscheduledCount: number;
};

export type StudioCalendarResponse = {
  calendar: StudioCalendarResult;
  frequencies?: ProjectPostingFrequency[];
  storageConfigured: boolean;
};

export type StudioContentListResponse = {
  items: StudioContentItemDetail[];
  projects: { slug: string; name: string }[];
  storageConfigured: boolean;
};

export type UrgencyLevel = "critical" | "high" | "normal";

export type UrgentCreationCandidate = {
  projectSlug: string;
  projectName: string;
  period: PostingFrequencyPeriod;
  targetCount: number;
  nextDueDate: string;
  daysUntilDue: number;
  missingSlotsInHorizon: number;
  missingOnDueDate: number;
  scheduledForPeriod: number;
  inFlightCount: number;
  urgencyLevel: UrgencyLevel;
  reason: string;
};

export type StudioUrgentResponse = {
  candidates: UrgentCreationCandidate[];
  storageConfigured: boolean;
  todayIso: string;
};

export type StudioPushUrgentResponse = {
  item: StudioContentItemDetail;
  job: StudioQueueJob;
};

export type StudioScreenMode =
  | { kind: "feed" }
  | { kind: "info"; itemId: string };

const STATUS_LABELS: Record<string, string> = {
  idea: "Idea",
  generating: "Generating",
  in_review: "In Review",
  changes_requested: "Changes Requested",
  ready: "Ready",
  scheduled: "Scheduled (Dashboard)",
  scheduled_native: "Scheduled (Native)",
  posted: "Posted",
  archived: "Archived",
};

export function formatStudioStatus(status: string): string {
  const known = STATUS_LABELS[status];
  if (known) return known;
  return status
    .split("_")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export function resolveStudioMediaUrl(
  url: string | null | undefined,
  r2Key?: string | null,
): string | null {
  const trimmedUrl = url?.trim();
  if (trimmedUrl) {
    if (trimmedUrl.startsWith("http://") || trimmedUrl.startsWith("https://")) {
      return trimmedUrl;
    }
    if (trimmedUrl.startsWith("/")) {
      return `${API_BASE_URL}${trimmedUrl}`;
    }
  }
  const trimmedKey = r2Key?.trim();
  if (trimmedKey) {
    return `${API_BASE_URL}/api/content/media?key=${encodeURIComponent(trimmedKey)}`;
  }
  return null;
}

export function formatScheduledLabel(
  scheduledFor: number | null | undefined,
  status: string,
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
  return formatStudioStatus(status);
}

export function formatClock(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export function formatClipRange(
  start: number | null,
  end: number | null,
): string | null {
  const validStart =
    typeof start === "number" && Number.isFinite(start) && start >= 0
      ? start
      : null;
  const validEnd =
    typeof end === "number" && Number.isFinite(end) && end >= 0 ? end : null;

  if (validStart === null && validEnd === null) return null;
  if (validStart === null && validEnd !== null) return formatClock(validEnd);
  if (validStart !== null && (validEnd === null || validEnd <= validStart)) {
    return formatClock(validStart);
  }
  return `${formatClock(validStart!)} - ${formatClock(validEnd!)}`;
}

async function parseError(response: Response): Promise<string> {
  try {
    const body: unknown = await response.json();
    if (
      body &&
      typeof body === "object" &&
      "error" in body &&
      typeof body.error === "string"
    ) {
      return body.error;
    }
    if (
      body &&
      typeof body === "object" &&
      "message" in body &&
      typeof body.message === "string"
    ) {
      return body.message;
    }
  } catch {
    // ignore invalid JSON body
  }
  return `Request failed (${response.status})`;
}

async function studioRequest<T>(
  path: string,
  cookieHeader: string,
  init: RequestInit = {},
): Promise<ApiResult<T>> {
  const headers = new Headers(init.headers);
  headers.set("Accept", "application/json");
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  headers.set("Origin", API_BASE_URL);
  if (cookieHeader) {
    headers.set("Cookie", cookieHeader);
  }

  try {
    const response = await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      headers,
      credentials: "include",
    });
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        error: await parseError(response),
      };
    }
    const data = (await response.json()) as T;
    return { ok: true, data };
  } catch (error: unknown) {
    return {
      ok: false,
      status: 0,
      error:
        error instanceof Error
          ? error.message
          : `Could not reach ${API_BASE_URL}`,
    };
  }
}

export function fetchStudioFeed(
  cookieHeader: string,
  filter: StudioFeedFilter = "review",
): Promise<ApiResult<StudioFeedResponse>> {
  return studioRequest(
    `/api/content/studio-feed?filter=${encodeURIComponent(filter)}`,
    cookieHeader,
  );
}

export function fetchStudioContentDetail(
  cookieHeader: string,
  id: string,
): Promise<ApiResult<StudioContentDetail>> {
  return studioRequest(`/api/content/${encodeURIComponent(id)}`, cookieHeader);
}

export function fetchStudioProjectJobs(
  cookieHeader: string,
  projectSlug: string,
): Promise<ApiResult<StudioQueueJobsResponse>> {
  return studioRequest(
    `/api/queue/jobs?queueName=studio&projectSlug=${encodeURIComponent(projectSlug)}&limit=10`,
    cookieHeader,
  );
}

export function approveStudioVideo(
  cookieHeader: string,
  id: string,
): Promise<ApiResult<StudioActionResponse>> {
  return studioRequest(
    `/api/content/${encodeURIComponent(id)}/approve`,
    cookieHeader,
    {
      method: "POST",
      body: JSON.stringify({}),
    },
  );
}

export type StudioClipSelection = {
  startSec: number;
  endSec: number;
  label?: string | null;
};

export function requestStudioChanges(
  cookieHeader: string,
  id: string,
  input: {
    changes: string;
    clipStartSec: number | null;
    clipEndSec: number | null;
    clips?: StudioClipSelection[];
  },
): Promise<ApiResult<StudioActionResponse>> {
  return studioRequest(
    `/api/content/${encodeURIComponent(id)}/request-changes`,
    cookieHeader,
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
}

export function getCalendarMonthRange(
  year: number,
  month: number,
): { startDate: string; endDate: string } {
  const mm = String(month).padStart(2, "0");
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return {
    startDate: `${year}-${mm}-01`,
    endDate: `${year}-${mm}-${String(lastDay).padStart(2, "0")}`,
  };
}

export function getCalendarMondayLeadPadding(isoDate: string): number {
  const utcDay = new Date(`${isoDate}T12:00:00Z`).getUTCDay();
  return (utcDay + 6) % 7;
}

export function toCalendarDateMiddayUtcMs(isoDate: string): number {
  const [y, m, d] = isoDate.split("-").map(Number);
  return Date.UTC(y, m - 1, d, 12, 0, 0);
}

export function formatCalendarMonthTitle(year: number, month: number): string {
  return new Date(Date.UTC(year, month - 1, 15)).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function formatLocalIsoDate(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function fetchStudioCalendar(
  cookieHeader: string,
  params: {
    startDate: string;
    endDate: string;
    dailyTarget: number;
    projectSlug?: string;
  },
): Promise<ApiResult<StudioCalendarResponse>> {
  const query = new URLSearchParams({
    startDate: params.startDate,
    endDate: params.endDate,
    dailyTarget: String(params.dailyTarget),
  });
  if (params.projectSlug && params.projectSlug !== "all") {
    query.set("projectSlug", params.projectSlug);
  }
  return studioRequest(`/api/content/calendar?${query.toString()}`, cookieHeader);
}

export function fetchStudioReadyItems(
  cookieHeader: string,
  projectSlug?: string,
): Promise<ApiResult<StudioContentListResponse>> {
  const query = new URLSearchParams({ status: "ready" });
  if (projectSlug && projectSlug !== "all") {
    query.set("projectSlug", projectSlug);
  }
  return studioRequest(`/api/content?${query.toString()}`, cookieHeader);
}

export function scheduleStudioContentItem(
  cookieHeader: string,
  id: string,
  scheduledForMs: number,
): Promise<ApiResult<{ item: StudioContentItemDetail }>> {
  return studioRequest(`/api/content/${encodeURIComponent(id)}`, cookieHeader, {
    method: "PATCH",
    body: JSON.stringify({
      scheduledFor: scheduledForMs,
      status: "scheduled",
    }),
  });
}

export function fetchStudioFrequencies(
  cookieHeader: string,
): Promise<ApiResult<StudioFrequenciesResponse>> {
  return studioRequest("/api/content/frequencies", cookieHeader);
}

export function upsertStudioFrequency(
  cookieHeader: string,
  input: {
    projectSlug: string;
    targetCount: number;
    period: PostingFrequencyPeriod;
  },
): Promise<
  ApiResult<{
    frequency: ProjectPostingFrequency | null;
    frequencies: ProjectPostingFrequency[];
  }>
> {
  return studioRequest("/api/content/frequencies", cookieHeader, {
    method: "PUT",
    body: JSON.stringify(input),
  });
}

export function fetchStudioUrgentCreations(
  cookieHeader: string,
  params?: {
    projectSlug?: string;
    today?: string;
    horizonDays?: number;
  },
): Promise<ApiResult<StudioUrgentResponse>> {
  const query = new URLSearchParams();
  if (params?.projectSlug && params.projectSlug !== "all") {
    query.set("projectSlug", params.projectSlug);
  }
  if (params?.today) {
    query.set("today", params.today);
  }
  if (params?.horizonDays !== undefined) {
    query.set("horizonDays", String(params.horizonDays));
  }
  const suffix = query.toString();
  return studioRequest(
    `/api/content/urgent${suffix ? `?${suffix}` : ""}`,
    cookieHeader,
  );
}

export function pushUrgentIdeaToQueue(
  cookieHeader: string,
  input: {
    projectSlug: string;
    dueDate: string;
    title?: string;
    notes?: string;
  },
): Promise<ApiResult<StudioPushUrgentResponse>> {
  return studioRequest("/api/content/urgent", cookieHeader, {
    method: "POST",
    body: JSON.stringify(input),
  });
}
