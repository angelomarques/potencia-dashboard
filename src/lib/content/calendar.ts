import type { ContentItem } from "./types";

export type ScheduleDayState = "covered" | "partial" | "missing";

export interface ScheduleDaySummary {
  date: string;
  scheduledItems: ContentItem[];
  scheduledCount: number;
  postedCount: number;
  targetCount: number;
  missingCount: number;
  state: ScheduleDayState;
}

export interface BuildScheduleCalendarInput {
  items: ContentItem[];
  startDate: string;
  endDate: string;
  dailyTarget?: number;
}

export interface ScheduleCalendarResult {
  startDate: string;
  endDate: string;
  dailyTarget: number;
  days: ScheduleDaySummary[];
  totalDays: number;
  coveredDays: number;
  missingDays: number;
  partialDays: number;
  totalScheduled: number;
  totalPosted: number;
  readyUnscheduledCount: number;
}

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function parseIsoDateUtcMs(dateKey: string): number {
  const match = ISO_DATE_RE.exec(dateKey.trim());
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

function toIsoDateKeyUtc(epochMs: number): string {
  return new Date(epochMs).toISOString().slice(0, 10);
}

function resolveCalendarTimestamp(item: ContentItem): number | null {
  if (item.status === "posted") {
    return item.publishedAt ?? item.scheduledFor ?? null;
  }
  if (item.status === "scheduled") {
    return item.scheduledFor ?? item.publishedAt ?? null;
  }
  return null;
}

export function getMonthRange(
  year: number,
  month: number,
): { startDate: string; endDate: string } {
  if (!Number.isInteger(year) || year < 1970 || year > 9999) {
    throw new Error(`Invalid year '${year}'`);
  }
  if (!Number.isInteger(month) || month < 1 || month > 12) {
    throw new Error(`Invalid month '${month}'. Expected 1-12`);
  }
  const mm = String(month).padStart(2, "0");
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return {
    startDate: `${year}-${mm}-01`,
    endDate: `${year}-${mm}-${String(lastDay).padStart(2, "0")}`,
  };
}

export function buildScheduleCalendar(
  input: BuildScheduleCalendarInput,
): ScheduleCalendarResult {
  const startUtcMs = parseIsoDateUtcMs(input.startDate);
  const endUtcMs = parseIsoDateUtcMs(input.endDate);
  const targetCount =
    typeof input.dailyTarget === "number" && Number.isFinite(input.dailyTarget)
      ? Math.max(0, Math.floor(input.dailyTarget))
      : 1;

  const readyUnscheduledCount = input.items.filter(
    (item) => item.status === "ready" && item.scheduledFor == null,
  ).length;

  const itemsByDate = new Map<string, ContentItem[]>();
  for (const item of input.items) {
    const ts = resolveCalendarTimestamp(item);
    if (ts == null || !Number.isFinite(ts)) continue;
    const key = toIsoDateKeyUtc(ts);
    const list = itemsByDate.get(key);
    if (list) {
      list.push(item);
    } else {
      itemsByDate.set(key, [item]);
    }
  }

  const days: ScheduleDaySummary[] = [];
  let coveredDays = 0;
  let missingDays = 0;
  let partialDays = 0;
  let totalScheduled = 0;
  let totalPosted = 0;

  if (endUtcMs >= startUtcMs) {
    const dayMs = 24 * 60 * 60 * 1000;
    for (let cur = startUtcMs; cur <= endUtcMs; cur += dayMs) {
      const date = toIsoDateKeyUtc(cur);
      const dayItems = [...(itemsByDate.get(date) ?? [])].sort((a, b) => {
        const tsA = resolveCalendarTimestamp(a) ?? a.createdAt;
        const tsB = resolveCalendarTimestamp(b) ?? b.createdAt;
        return tsA - tsB;
      });

      let scheduledCount = 0;
      let postedCount = 0;
      for (const item of dayItems) {
        if (item.status === "posted") {
          postedCount++;
        } else if (item.status === "scheduled") {
          scheduledCount++;
        }
      }

      const totalCount = scheduledCount + postedCount;
      const missingCount = Math.max(0, targetCount - totalCount);
      let state: ScheduleDayState;
      if (totalCount >= targetCount) {
        state = "covered";
        coveredDays++;
      } else if (totalCount > 0) {
        state = "partial";
        partialDays++;
      } else {
        state = "missing";
        missingDays++;
      }

      totalScheduled += scheduledCount;
      totalPosted += postedCount;

      days.push({
        date,
        scheduledItems: dayItems,
        scheduledCount,
        postedCount,
        targetCount,
        missingCount,
        state,
      });
    }
  }

  return {
    startDate: input.startDate,
    endDate: input.endDate,
    dailyTarget: targetCount,
    days,
    totalDays: days.length,
    coveredDays,
    missingDays,
    partialDays,
    totalScheduled,
    totalPosted,
    readyUnscheduledCount,
  };
}
