import { isScheduledStatus, type ContentItem } from "./types";

export type ScheduleDayState = "covered" | "partial" | "missing";

export type PostingFrequencyPeriod = "day" | "week";

export interface ProjectPostingFrequency {
  projectSlug: string;
  targetCount: number;
  period: PostingFrequencyPeriod;
  updatedAt?: number;
}

export interface ScheduleProjectGap {
  projectSlug: string;
  projectName: string;
  period: PostingFrequencyPeriod;
  targetCount: number;
  actualCount: number;
  missingCount: number;
  state: ScheduleDayState;
}

export const DEFAULT_PROJECT_POSTING_FREQUENCIES: readonly ProjectPostingFrequency[] =
  [
    { projectSlug: "empire-oddities", targetCount: 2, period: "day" },
    { projectSlug: "fashion-kingdom", targetCount: 2, period: "day" },
    { projectSlug: "beyond-maps", targetCount: 2, period: "week" },
  ];

export interface ScheduleDaySummary {
  date: string;
  scheduledItems: ContentItem[];
  scheduledCount: number;
  postedCount: number;
  targetCount: number;
  missingCount: number;
  state: ScheduleDayState;
  projectGaps: ScheduleProjectGap[];
}

export interface BuildScheduleCalendarInput {
  items: ContentItem[];
  startDate: string;
  endDate: string;
  dailyTarget?: number;
  projectFrequencies?: readonly ProjectPostingFrequency[];
  projectNames?: Record<string, string>;
}

export interface ScheduleCalendarResult {
  startDate: string;
  endDate: string;
  dailyTarget: number;
  projectFrequencies: ProjectPostingFrequency[];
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
const DAY_MS = 24 * 60 * 60 * 1000;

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

function getIsoWeekMondayKeyUtc(utcMs: number): string {
  const daysSinceMonday = (new Date(utcMs).getUTCDay() + 6) % 7;
  return toIsoDateKeyUtc(utcMs - daysSinceMonday * DAY_MS);
}

function incrementNestedCount(
  map: Map<string, Map<string, number>>,
  outerKey: string,
  innerKey: string,
): void {
  let inner = map.get(outerKey);
  if (!inner) {
    inner = new Map<string, number>();
    map.set(outerKey, inner);
  }
  inner.set(innerKey, (inner.get(innerKey) ?? 0) + 1);
}

function normalizeActiveFrequencies(
  frequencies: readonly ProjectPostingFrequency[] | undefined,
): ProjectPostingFrequency[] {
  if (!frequencies || frequencies.length === 0) return [];
  const active: ProjectPostingFrequency[] = [];
  for (const freq of frequencies) {
    if (!Number.isFinite(freq.targetCount)) continue;
    const targetCount = Math.floor(freq.targetCount);
    if (targetCount <= 0) continue;
    active.push({
      projectSlug: freq.projectSlug,
      targetCount,
      period: freq.period,
      ...(freq.updatedAt !== undefined ? { updatedAt: freq.updatedAt } : {}),
    });
  }
  return active;
}

function resolveCalendarTimestamp(item: ContentItem): number | null {
  if (item.status === "posted") {
    return item.publishedAt ?? item.scheduledFor ?? null;
  }
  if (isScheduledStatus(item.status)) {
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
  const fallbackTargetCount =
    typeof input.dailyTarget === "number" && Number.isFinite(input.dailyTarget)
      ? Math.max(0, Math.floor(input.dailyTarget))
      : 1;
  const activeFrequencies = normalizeActiveFrequencies(
    input.projectFrequencies,
  );
  const projectNames = input.projectNames ?? {};

  const readyUnscheduledCount = input.items.filter(
    (item) => item.status === "ready" && item.scheduledFor == null,
  ).length;

  const itemsByDate = new Map<string, ContentItem[]>();
  const dayCountsByProject = new Map<string, Map<string, number>>();
  const weekCountsByProject = new Map<string, Map<string, number>>();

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

    if (activeFrequencies.length > 0) {
      const weekKey = getIsoWeekMondayKeyUtc(ts);
      incrementNestedCount(dayCountsByProject, key, item.projectSlug);
      incrementNestedCount(weekCountsByProject, weekKey, item.projectSlug);
    }
  }

  const days: ScheduleDaySummary[] = [];
  let coveredDays = 0;
  let missingDays = 0;
  let partialDays = 0;
  let totalScheduled = 0;
  let totalPosted = 0;

  if (endUtcMs >= startUtcMs) {
    for (let cur = startUtcMs; cur <= endUtcMs; cur += DAY_MS) {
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
        } else if (isScheduledStatus(item.status)) {
          scheduledCount++;
        }
      }

      let targetCount: number;
      let missingCount: number;
      let state: ScheduleDayState;
      let projectGaps: ScheduleProjectGap[];

      if (activeFrequencies.length > 0) {
        const weekKey = getIsoWeekMondayKeyUtc(cur);
        const dayProjectCounts = dayCountsByProject.get(date);
        const weekProjectCounts = weekCountsByProject.get(weekKey);

        projectGaps = activeFrequencies.map((rule) => {
          const actualCount =
            rule.period === "week"
              ? (weekProjectCounts?.get(rule.projectSlug) ?? 0)
              : (dayProjectCounts?.get(rule.projectSlug) ?? 0);
          const gapMissingCount = Math.max(0, rule.targetCount - actualCount);
          const gapState: ScheduleDayState =
            gapMissingCount === 0
              ? "covered"
              : actualCount > 0
                ? "partial"
                : "missing";

          return {
            projectSlug: rule.projectSlug,
            projectName: projectNames[rule.projectSlug] || rule.projectSlug,
            period: rule.period,
            targetCount: rule.targetCount,
            actualCount,
            missingCount: gapMissingCount,
            state: gapState,
          };
        });

        targetCount = projectGaps.reduce((sum, gap) => sum + gap.targetCount, 0);
        missingCount = projectGaps.reduce(
          (sum, gap) => sum + gap.missingCount,
          0,
        );

        if (projectGaps.every((gap) => gap.missingCount === 0)) {
          state = "covered";
          coveredDays++;
        } else if (
          projectGaps.every((gap) => gap.actualCount === 0) &&
          missingCount > 0
        ) {
          state = "missing";
          missingDays++;
        } else {
          state = "partial";
          partialDays++;
        }
      } else {
        targetCount = fallbackTargetCount;
        const totalCount = scheduledCount + postedCount;
        missingCount = Math.max(0, targetCount - totalCount);
        projectGaps = [];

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
        projectGaps,
      });
    }
  }

  return {
    startDate: input.startDate,
    endDate: input.endDate,
    dailyTarget: fallbackTargetCount,
    projectFrequencies: activeFrequencies,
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
