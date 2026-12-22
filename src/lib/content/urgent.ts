import type { QueueJob } from "@/lib/queue/types";
import type { PostingFrequencyPeriod, ProjectPostingFrequency } from "./calendar";
import { isScheduledStatus, type ContentItem, type ContentStatus } from "./types";

export type UrgencyLevel = "critical" | "high" | "normal";

export interface UrgentCreationCandidate {
  projectSlug: string;
  projectName: string;
  period: PostingFrequencyPeriod;
  targetCount: number;
  nextDueDate: string; // YYYY-MM-DD
  daysUntilDue: number; // 0 = today, 1 = tomorrow, ...
  missingSlotsInHorizon: number;
  missingOnDueDate: number;
  scheduledForPeriod: number;
  /**
   * Unscheduled in-flight buffer for this project:
   * active in-production items (idea, generating, in_review, changes_requested, ready)
   * without `scheduledFor`, plus active (queued/running) `create_video_idea` jobs
   * without `payload.dueDate` (and not already linked to an existing content item).
   */
  inFlightCount: number;
  urgencyLevel: UrgencyLevel;
  reason: string;
}

export interface ComputeUrgentCreationsInput {
  items: ContentItem[];
  projectFrequencies: ProjectPostingFrequency[];
  projectNames?: Record<string, string>;
  queuedJobs?: Pick<QueueJob, "projectSlug" | "kind" | "status" | "payload">[];
  todayIso?: string; // defaults to UTC YYYY-MM-DD of Date.now()
  horizonDays?: number; // default 14
}

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_HORIZON_DAYS = 14;

const IN_FLIGHT_STATUSES: ReadonlySet<ContentStatus> = new Set([
  "idea",
  "generating",
  "in_review",
  "changes_requested",
  "ready",
]);

interface PendingSlot {
  dueDate: string;
  daysUntilDue: number;
  scheduledForPeriod: number;
}

export function isValidIsoDateKey(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  const match = ISO_DATE_RE.exec(trimmed);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utcMs = Date.UTC(year, month - 1, day);
  const parsed = new Date(utcMs);
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

export function parseIsoDateKeyUtcMs(dateKey: string): number {
  const trimmed = dateKey.trim();
  const match = ISO_DATE_RE.exec(trimmed);
  if (!match) {
    throw new Error(`Invalid ISO date '${dateKey}'. Expected YYYY-MM-DD`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utcMs = Date.UTC(year, month - 1, day);
  const parsed = new Date(utcMs);
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    throw new Error(`Invalid calendar date '${dateKey}'`);
  }
  return utcMs;
}

export function toIsoDateKeyUtc(epochMs: number): string {
  return new Date(epochMs).toISOString().slice(0, 10);
}

export function getTodayIsoUtc(nowMs: number = Date.now()): string {
  return toIsoDateKeyUtc(nowMs);
}

export function toDateMiddayUtcMs(dateKey: string): number {
  return parseIsoDateKeyUtcMs(dateKey) + 12 * 60 * 60 * 1000;
}

function getIsoWeekMondayUtcMs(utcMs: number): number {
  const daysSinceMonday = (new Date(utcMs).getUTCDay() + 6) % 7;
  return utcMs - daysSinceMonday * DAY_MS;
}

function getIsoWeekMondayKeyUtc(utcMs: number): string {
  return toIsoDateKeyUtc(getIsoWeekMondayUtcMs(utcMs));
}

function incrementNestedCount(
  map: Map<string, Map<string, number>>,
  projectSlug: string,
  periodKey: string,
): void {
  let inner = map.get(projectSlug);
  if (!inner) {
    inner = new Map<string, number>();
    map.set(projectSlug, inner);
  }
  inner.set(periodKey, (inner.get(periodKey) ?? 0) + 1);
}

function resolveCoverageTimestamp(item: ContentItem): number | null {
  if (item.status === "posted") {
    return item.publishedAt ?? item.scheduledFor ?? null;
  }
  if (isScheduledStatus(item.status)) {
    return item.scheduledFor ?? item.publishedAt ?? null;
  }
  if (IN_FLIGHT_STATUSES.has(item.status) && item.scheduledFor != null) {
    return item.scheduledFor;
  }
  return null;
}

export function getWeeklyPublishDayOffsets(targetCount: number): number[] {
  if (targetCount <= 0) return [];
  if (targetCount === 1) return [3]; // Thu
  if (targetCount === 2) return [1, 4]; // Tue, Fri
  if (targetCount === 3) return [0, 2, 4]; // Mon, Wed, Fri
  if (targetCount <= 7) {
    const offsets: number[] = [];
    for (let i = 0; i < targetCount; i++) {
      offsets.push(Math.round((i * 6) / (targetCount - 1)));
    }
    return offsets;
  }
  const offsets: number[] = [];
  for (let i = 0; i < targetCount; i++) {
    offsets.push(Math.min(6, Math.floor((i * 7) / targetCount)));
  }
  return offsets;
}

function resolveUrgencyLevel(daysUntilDue: number): UrgencyLevel {
  if (daysUntilDue <= 1) return "critical";
  if (daysUntilDue <= 3) return "high";
  return "normal";
}

function formatReason(
  period: PostingFrequencyPeriod,
  daysUntilDue: number,
  nextDueDate: string,
  missingOnDueDate: number,
  scheduledForPeriod: number,
  targetCount: number,
): string {
  if (period === "day") {
    if (daysUntilDue === 0) {
      return `Needs ${missingOnDueDate} today (${scheduledForPeriod}/${targetCount} scheduled)`;
    }
    if (daysUntilDue === 1) {
      return `Needs ${missingOnDueDate} tomorrow (${scheduledForPeriod}/${targetCount} scheduled)`;
    }
    return `Needs ${missingOnDueDate} on ${nextDueDate} (${scheduledForPeriod}/${targetCount} scheduled)`;
  }

  if (daysUntilDue === 0) {
    return `Weekly slot due today (${scheduledForPeriod}/${targetCount} this week)`;
  }
  if (daysUntilDue === 1) {
    return `Weekly slot due tomorrow (${scheduledForPeriod}/${targetCount} this week)`;
  }
  return `Weekly slot on ${nextDueDate} (${scheduledForPeriod}/${targetCount} this week)`;
}

function selectUncoveredWeeklyDates(
  mondayMs: number,
  targetCount: number,
  coveredInWeek: number,
  dayCounts: Map<string, number> | undefined,
  todayIso: string,
  todayMs: number,
): string[] {
  const missingInWeek = Math.max(0, targetCount - coveredInWeek);
  if (missingInWeek === 0) return [];

  const candidateDates = getWeeklyPublishDayOffsets(targetCount).map((offset) => {
    const rawMs = mondayMs + offset * DAY_MS;
    return rawMs < todayMs ? todayIso : toIsoDateKeyUtc(rawMs);
  });

  // Match scheduled/posted coverage on exact (or clamped-today) publish days first,
  // then consume any remaining off-schedule coverage from the earliest open slots.
  const availableDayCounts = new Map<string, number>();
  if (dayCounts) {
    for (const [dateKey, count] of dayCounts) {
      availableDayCounts.set(dateKey, count);
    }
  }

  let matchedCount = 0;
  const unmatched: string[] = [];
  for (const slotDate of candidateDates) {
    const available = availableDayCounts.get(slotDate) ?? 0;
    if (available > 0) {
      availableDayCounts.set(slotDate, available - 1);
      matchedCount++;
    } else {
      unmatched.push(slotDate);
    }
  }

  const remainingOffSchedule = Math.max(0, coveredInWeek - matchedCount);
  return unmatched.slice(remainingOffSchedule, remainingOffSchedule + missingInWeek);
}

export function computeUrgentCreations(
  input: ComputeUrgentCreationsInput,
): UrgentCreationCandidate[] {
  const todayIso = input.todayIso ? input.todayIso.trim() : getTodayIsoUtc();
  const todayMs = parseIsoDateKeyUtcMs(todayIso);
  const horizonDays =
    input.horizonDays !== undefined && Number.isFinite(input.horizonDays)
      ? Math.floor(input.horizonDays)
      : DEFAULT_HORIZON_DAYS;
  if (horizonDays <= 0) return [];

  const activeFrequencies = input.projectFrequencies
    .filter((freq) => Number.isFinite(freq.targetCount) && Math.floor(freq.targetCount) > 0)
    .map((freq) => ({
      projectSlug: freq.projectSlug,
      period: freq.period,
      targetCount: Math.floor(freq.targetCount),
    }));

  if (activeFrequencies.length === 0) return [];

  const endMs = todayMs + (horizonDays - 1) * DAY_MS;
  const endIso = toIsoDateKeyUtc(endMs);
  const projectNames = input.projectNames ?? {};

  const dayCountsByProject = new Map<string, Map<string, number>>();
  const weekCountsByProject = new Map<string, Map<string, number>>();
  const unscheduledBufferByProject = new Map<string, number>();
  const itemIds = new Set<string>();

  for (const item of input.items) {
    itemIds.add(item.id);
    const coverageTs = resolveCoverageTimestamp(item);
    if (coverageTs != null && Number.isFinite(coverageTs)) {
      const dateKey = toIsoDateKeyUtc(coverageTs);
      const weekKey = getIsoWeekMondayKeyUtc(coverageTs);
      incrementNestedCount(dayCountsByProject, item.projectSlug, dateKey);
      incrementNestedCount(weekCountsByProject, item.projectSlug, weekKey);
      continue;
    }

    if (IN_FLIGHT_STATUSES.has(item.status) && item.scheduledFor == null) {
      unscheduledBufferByProject.set(
        item.projectSlug,
        (unscheduledBufferByProject.get(item.projectSlug) ?? 0) + 1,
      );
    }
  }

  for (const job of input.queuedJobs ?? []) {
    if (job.kind !== "create_video_idea") continue;
    if (job.status !== "queued" && job.status !== "running") continue;
    if (!job.projectSlug) continue;

    // Skip jobs linked to a content item already present above so one pushed idea
    // is never double-counted as two covered slots or two buffer items.
    const linkedItemId = job.payload?.contentItemId;
    if (typeof linkedItemId === "string" && itemIds.has(linkedItemId)) {
      continue;
    }

    const rawDueDate = job.payload?.dueDate;
    if (isValidIsoDateKey(rawDueDate)) {
      const dueDate = rawDueDate.trim();
      const dueMs = parseIsoDateKeyUtcMs(dueDate);
      const weekKey = getIsoWeekMondayKeyUtc(dueMs);
      incrementNestedCount(dayCountsByProject, job.projectSlug, dueDate);
      incrementNestedCount(weekCountsByProject, job.projectSlug, weekKey);
    } else {
      unscheduledBufferByProject.set(
        job.projectSlug,
        (unscheduledBufferByProject.get(job.projectSlug) ?? 0) + 1,
      );
    }
  }

  const candidates: UrgentCreationCandidate[] = [];

  for (const rule of activeFrequencies) {
    const projectName = projectNames[rule.projectSlug] || rule.projectSlug;
    const dayCounts = dayCountsByProject.get(rule.projectSlug);
    const weekCounts = weekCountsByProject.get(rule.projectSlug);
    const unscheduledBuffer = unscheduledBufferByProject.get(rule.projectSlug) ?? 0;

    const missingSlots: PendingSlot[] = [];

    if (rule.period === "day") {
      for (let offset = 0; offset < horizonDays; offset++) {
        const dateKey = toIsoDateKeyUtc(todayMs + offset * DAY_MS);
        const covered = dayCounts?.get(dateKey) ?? 0;
        const missing = Math.max(0, rule.targetCount - covered);
        for (let i = 0; i < missing; i++) {
          missingSlots.push({
            dueDate: dateKey,
            daysUntilDue: offset,
            scheduledForPeriod: covered,
          });
        }
      }
    } else {
      const firstMondayMs = getIsoWeekMondayUtcMs(todayMs);
      for (
        let mondayMs = firstMondayMs;
        mondayMs <= endMs;
        mondayMs += 7 * DAY_MS
      ) {
        const weekKey = toIsoDateKeyUtc(mondayMs);
        const coveredInWeek = weekCounts?.get(weekKey) ?? 0;
        const slotDates = selectUncoveredWeeklyDates(
          mondayMs,
          rule.targetCount,
          coveredInWeek,
          dayCounts,
          todayIso,
          todayMs,
        );
        for (const dueDate of slotDates) {
          if (dueDate > endIso) continue;
          const dueMs = parseIsoDateKeyUtcMs(dueDate);
          const daysUntilDue = Math.max(0, Math.round((dueMs - todayMs) / DAY_MS));
          missingSlots.push({
            dueDate,
            daysUntilDue,
            scheduledForPeriod: coveredInWeek,
          });
        }
      }
    }

    const remainingSlots = missingSlots.slice(unscheduledBuffer);
    if (remainingSlots.length === 0) continue;

    const firstSlot = remainingSlots[0];
    let missingOnDueDate = 0;
    for (const slot of remainingSlots) {
      if (slot.dueDate === firstSlot.dueDate) {
        missingOnDueDate++;
      }
    }

    candidates.push({
      projectSlug: rule.projectSlug,
      projectName,
      period: rule.period,
      targetCount: rule.targetCount,
      nextDueDate: firstSlot.dueDate,
      daysUntilDue: firstSlot.daysUntilDue,
      missingSlotsInHorizon: remainingSlots.length,
      missingOnDueDate,
      scheduledForPeriod: firstSlot.scheduledForPeriod,
      inFlightCount: unscheduledBuffer,
      urgencyLevel: resolveUrgencyLevel(firstSlot.daysUntilDue),
      reason: formatReason(
        rule.period,
        firstSlot.daysUntilDue,
        firstSlot.dueDate,
        missingOnDueDate,
        firstSlot.scheduledForPeriod,
        rule.targetCount,
      ),
    });
  }

  candidates.sort((a, b) => {
    if (a.daysUntilDue !== b.daysUntilDue) {
      return a.daysUntilDue - b.daysUntilDue;
    }
    if (a.missingOnDueDate !== b.missingOnDueDate) {
      return b.missingOnDueDate - a.missingOnDueDate;
    }
    return a.projectName.localeCompare(b.projectName);
  });

  return candidates;
}
