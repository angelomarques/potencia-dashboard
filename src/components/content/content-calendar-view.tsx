"use client";

import React, { useCallback, useMemo, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  buildScheduleCalendar,
  getMonthRange,
  type PostingFrequencyPeriod,
  type ProjectPostingFrequency,
} from "@/lib/content/calendar";
import {
  CONTENT_STATUS_META,
  GENERATOR_TOOL_META,
  SOCIAL_PLATFORM_META,
  type ContentItemWithStats,
} from "@/lib/content/types";
import type { ContentProjectOption } from "@/lib/content/repo";
import type {
  UrgencyLevel,
  UrgentCreationCandidate,
} from "@/lib/content/urgent";
import {
  AlertTriangle,
  CalendarCheck2,
  CalendarPlus,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flame,
  Loader2,
  Plus,
  Send,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";

const WEEKDAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function toDateMiddayUtcMs(isoDate: string): number {
  const [y, m, d] = isoDate.split("-").map(Number);
  return Date.UTC(y, m - 1, d, 12, 0, 0);
}

function getMondayLeadPadding(isoDate: string): number {
  const utcDay = new Date(`${isoDate}T12:00:00Z`).getUTCDay();
  return (utcDay + 6) % 7;
}

function formatMonthTitle(year: number, month: number): string {
  return new Date(Date.UTC(year, month - 1, 15)).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

function formatIsoDateHeading(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12, 0, 0)).toLocaleDateString(
    "en-US",
    {
      weekday: "short",
      month: "short",
      day: "numeric",
      year: "numeric",
      timeZone: "UTC",
    },
  );
}

const URGENCY_BADGE_CLASSES: Record<UrgencyLevel, string> = {
  critical:
    "border-rose-500/40 bg-rose-500/15 text-rose-700 dark:text-rose-300 font-semibold",
  high: "border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300 font-medium",
  normal:
    "border-sky-500/35 bg-sky-500/10 text-sky-700 dark:text-sky-300",
};

function formatUrgencyBadgeLabel(daysUntilDue: number): string {
  if (daysUntilDue <= 0) return "Today";
  if (daysUntilDue === 1) return "Tomorrow";
  return `In ${daysUntilDue}d`;
}

interface ContentCalendarViewProps {
  items: ContentItemWithStats[];
  projects: ContentProjectOption[];
  storageConfigured: boolean;
  dailyTarget: number;
  nowMs: number;
  projectFilter?: string;
  projectFrequencies?: ProjectPostingFrequency[];
  allProjectFrequencies?: ProjectPostingFrequency[];
  onDailyTargetChange: (nextTarget: number) => void;
  onSelectItem: (itemId: string) => void;
  onScheduleItem: (itemId: string, scheduledForMs: number) => Promise<void>;
  onCreateForDate: (scheduledForMs: number) => void;
  onSaveProjectFrequency?: (input: {
    projectSlug: string;
    targetCount: number;
    period: PostingFrequencyPeriod;
  }) => Promise<void>;
  onUrgentIdeaQueued?: () => void | Promise<void>;
}

export function ContentCalendarView({
  items,
  projects,
  storageConfigured,
  dailyTarget,
  nowMs,
  projectFilter,
  projectFrequencies = [],
  allProjectFrequencies,
  onDailyTargetChange,
  onSelectItem,
  onScheduleItem,
  onCreateForDate,
  onSaveProjectFrequency,
  onUrgentIdeaQueued,
}: ContentCalendarViewProps) {
  const initialDate = useMemo(() => new Date(nowMs), [nowMs]);
  const [viewYear, setViewYear] = useState(() => initialDate.getFullYear());
  const [viewMonth, setViewMonth] = useState(() => initialDate.getMonth() + 1);
  const [schedulingId, setSchedulingId] = useState<string | null>(null);
  const [frequenciesOpen, setFrequenciesOpen] = useState(false);
  const [savingFrequencySlug, setSavingFrequencySlug] = useState<string | null>(
    null,
  );
  const [frequencyDrafts, setFrequencyDrafts] = useState<
    Record<string, { targetCount: string; period: PostingFrequencyPeriod }>
  >({});
  const [urgentOpen, setUrgentOpen] = useState(false);
  const [urgentLoading, setUrgentLoading] = useState(false);
  const [urgentError, setUrgentError] = useState<string | null>(null);
  const [urgentCandidates, setUrgentCandidates] = useState<
    UrgentCreationCandidate[]
  >([]);
  const [urgentNotes, setUrgentNotes] = useState("");
  const [pushingSlug, setPushingSlug] = useState<string | null>(null);
  const urgentRequestIdRef = useRef(0);

  const todayIso = useMemo(() => {
    const d = new Date(nowMs);
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }, [nowMs]);

  const projectNameBySlug = useMemo(
    () => new Map(projects.map((p) => [p.slug, p.name])),
    [projects],
  );

  const projectNames = useMemo(
    () => Object.fromEntries(projectNameBySlug),
    [projectNameBySlug],
  );

  const { startDate, endDate } = useMemo(
    () => getMonthRange(viewYear, viewMonth),
    [viewYear, viewMonth],
  );

  const [selectedDate, setSelectedDate] = useState<string>(() =>
    todayIso >= startDate && todayIso <= endDate ? todayIso : startDate,
  );

  const calendar = useMemo(
    () =>
      buildScheduleCalendar({
        items,
        startDate,
        endDate,
        dailyTarget,
        projectFrequencies,
        projectNames,
      }),
    [items, startDate, endDate, dailyTarget, projectFrequencies, projectNames],
  );

  const hasActiveFrequencyRules = calendar.projectFrequencies.length > 0;
  const effectiveAllFrequencies = allProjectFrequencies ?? projectFrequencies;

  const savedFrequencyBySlug = useMemo(
    () => new Map(effectiveAllFrequencies.map((f) => [f.projectSlug, f])),
    [effectiveAllFrequencies],
  );

  const frequencyProjectSlugs = useMemo(() => {
    const slugs = new Set<string>(projects.map((p) => p.slug));
    for (const freq of effectiveAllFrequencies) {
      slugs.add(freq.projectSlug);
    }
    return Array.from(slugs).sort((a, b) => {
      const nameA = projectNameBySlug.get(a) ?? a;
      const nameB = projectNameBySlug.get(b) ?? b;
      return nameA.localeCompare(nameB);
    });
  }, [projects, effectiveAllFrequencies, projectNameBySlug]);

  const activeFrequencyCount = useMemo(
    () => effectiveAllFrequencies.filter((f) => f.targetCount > 0).length,
    [effectiveAllFrequencies],
  );

  const selectedDay = useMemo(
    () =>
      calendar.days.find((d) => d.date === selectedDate) ??
      calendar.days.find((d) => d.date === todayIso) ??
      calendar.days[0] ??
      null,
    [calendar.days, selectedDate, todayIso],
  );

  const leadingBlanks = useMemo(
    () => getMondayLeadPadding(startDate),
    [startDate],
  );

  const readyUnscheduledItems = useMemo(
    () =>
      items.filter(
        (item) => item.status === "ready" && item.scheduledFor == null,
      ),
    [items],
  );

  const nextMissingDate = useMemo(() => {
    const upcomingGap = calendar.days.find(
      (day) =>
        day.date >= todayIso &&
        (day.state === "missing" || day.state === "partial"),
    );
    if (upcomingGap) return upcomingGap.date;

    const anyGap = calendar.days.find(
      (day) => day.state === "missing" || day.state === "partial",
    );
    if (anyGap) return anyGap.date;

    return todayIso;
  }, [calendar.days, todayIso]);

  const goPrevMonth = () => {
    if (viewMonth === 1) {
      setViewYear((y) => y - 1);
      setViewMonth(12);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const goNextMonth = () => {
    if (viewMonth === 12) {
      setViewYear((y) => y + 1);
      setViewMonth(1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const goToday = () => {
    const d = new Date(nowMs);
    setViewYear(d.getFullYear());
    setViewMonth(d.getMonth() + 1);
    setSelectedDate(todayIso);
  };

  const handleAssignItemToDate = async (itemId: string, isoDate: string) => {
    setSchedulingId(itemId);
    try {
      await onScheduleItem(itemId, toDateMiddayUtcMs(isoDate));
    } finally {
      setSchedulingId(null);
    }
  };

  const getFrequencyDraft = (projectSlug: string) => {
    const draft = frequencyDrafts[projectSlug];
    if (draft) return draft;
    const saved = savedFrequencyBySlug.get(projectSlug);
    return {
      targetCount: String(saved?.targetCount ?? 0),
      period: (saved?.period ?? "day") as PostingFrequencyPeriod,
    };
  };

  const updateFrequencyDraft = (
    projectSlug: string,
    patch: Partial<{ targetCount: string; period: PostingFrequencyPeriod }>,
  ) => {
    setFrequencyDrafts((prev) => {
      const current = prev[projectSlug] ?? getFrequencyDraft(projectSlug);
      return {
        ...prev,
        [projectSlug]: { ...current, ...patch },
      };
    });
  };

  const handleSaveFrequency = async (projectSlug: string) => {
    if (!onSaveProjectFrequency) return;
    const draft = getFrequencyDraft(projectSlug);
    const parsedTarget = Number(draft.targetCount);
    if (
      !Number.isInteger(parsedTarget) ||
      parsedTarget < 0 ||
      parsedTarget > 21
    ) {
      return;
    }

    setSavingFrequencySlug(projectSlug);
    try {
      await onSaveProjectFrequency({
        projectSlug,
        targetCount: parsedTarget,
        period: draft.period,
      });
      setFrequencyDrafts((prev) => {
        const next = { ...prev };
        delete next[projectSlug];
        return next;
      });
    } catch {
      // Toast error is handled by parent caller.
    } finally {
      setSavingFrequencySlug(null);
    }
  };

  const fetchUrgentCandidates = useCallback(async () => {
    const requestId = ++urgentRequestIdRef.current;
    setUrgentLoading(true);
    setUrgentError(null);
    try {
      const params = new URLSearchParams({ today: todayIso });
      if (projectFilter && projectFilter !== "all") {
        params.set("projectSlug", projectFilter);
      }
      const res = await fetch(`/api/content/urgent?${params.toString()}`, {
        cache: "no-store",
      });
      const data = await res.json().catch(() => ({}));
      if (requestId !== urgentRequestIdRef.current) return;
      if (!res.ok) {
        throw new Error(
          typeof data?.error === "string"
            ? data.error
            : "Failed to load urgent creations",
        );
      }
      setUrgentCandidates(
        Array.isArray(data?.candidates)
          ? (data.candidates as UrgentCreationCandidate[])
          : [],
      );
    } catch (err) {
      if (requestId !== urgentRequestIdRef.current) return;
      const msg =
        err instanceof Error ? err.message : "Failed to load urgent creations";
      setUrgentError(msg);
    } finally {
      if (requestId === urgentRequestIdRef.current) {
        setUrgentLoading(false);
      }
    }
  }, [todayIso, projectFilter]);

  const handleUrgentOpenChange = (open: boolean) => {
    setUrgentOpen(open);
    if (open) {
      void fetchUrgentCandidates();
    } else {
      urgentRequestIdRef.current += 1;
    }
  };

  const handlePushUrgentIdea = async (candidate: UrgentCreationCandidate) => {
    if (!storageConfigured) return;
    setPushingSlug(candidate.projectSlug);
    try {
      const trimmedNotes = urgentNotes.trim();
      const res = await fetch("/api/content/urgent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectSlug: candidate.projectSlug,
          dueDate: candidate.nextDueDate,
          ...(trimmedNotes ? { notes: trimmedNotes } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(
          typeof data?.error === "string"
            ? data.error
            : "Failed to queue video idea",
        );
      }
      toast.success(
        `Queued video idea for ${candidate.projectName} (${candidate.nextDueDate})`,
      );
      setUrgentNotes("");
      await fetchUrgentCandidates();
      await onUrgentIdeaQueued?.();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to queue video idea",
      );
    } finally {
      setPushingSlug(null);
    }
  };

  return (
    <div className="space-y-4" data-testid="content-calendar-view">
      {/* Top Controls & Summary Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/70 bg-card p-3.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 px-2.5 text-xs"
              onClick={goPrevMonth}
              data-testid="calendar-prev-month"
            >
              <ChevronLeft className="h-4 w-4" />
              Prev
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 px-2.5 text-xs"
              onClick={goToday}
              data-testid="calendar-today"
            >
              Today
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 px-2.5 text-xs"
              onClick={goNextMonth}
              data-testid="calendar-next-month"
            >
              Next
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>

          <h2
            className="text-base font-semibold tracking-tight px-2"
            data-testid="calendar-month-title"
          >
            {formatMonthTitle(viewYear, viewMonth)}
          </h2>
        </div>

        {/* Summary Counters + Daily Target */}
        <div className="flex flex-wrap items-center gap-2.5">
          <Badge
            variant="outline"
            className="h-7 gap-1.5 px-2.5 text-xs border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
          >
            <CalendarCheck2 className="h-3.5 w-3.5" />
            Covered: {calendar.coveredDays}
          </Badge>
          <Badge
            variant="outline"
            className="h-7 gap-1.5 px-2.5 text-xs border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300"
          >
            <Clock className="h-3.5 w-3.5" />
            Partial: {calendar.partialDays}
          </Badge>
          <Badge
            variant="outline"
            className={`h-7 gap-1.5 px-2.5 text-xs ${
              calendar.missingDays > 0
                ? "border-rose-500/40 bg-rose-500/15 text-rose-700 dark:text-rose-300 font-semibold"
                : "border-border text-muted-foreground"
            }`}
            data-testid="calendar-missing-days-badge"
          >
            <AlertTriangle className="h-3.5 w-3.5" />
            Missing days: {calendar.missingDays}
          </Badge>

          <div
            className={`flex items-center gap-1.5 pl-1 ${
              hasActiveFrequencyRules ? "opacity-60" : ""
            }`}
            title={
              hasActiveFrequencyRules
                ? "Fallback target used only when no project posting frequency rules are active"
                : undefined
            }
          >
            <span className="text-xs text-muted-foreground">
              {hasActiveFrequencyRules ? "Fallback target:" : "Daily target:"}
            </span>
            <Select
              value={String(dailyTarget)}
              onValueChange={(val) => onDailyTargetChange(Number(val) || 1)}
            >
              <SelectTrigger
                className="h-8 w-[90px] text-xs"
                data-testid="calendar-daily-target"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="1">1 / day</SelectItem>
                <SelectItem value="2">2 / day</SelectItem>
                <SelectItem value="3">3 / day</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 gap-1.5 px-2.5 text-xs border-rose-500/40 bg-rose-500/10 text-rose-700 hover:bg-rose-500/20 hover:text-rose-800 dark:text-rose-300 dark:hover:text-rose-200"
            onClick={() => handleUrgentOpenChange(true)}
            data-testid="calendar-urgent-button"
          >
            <Flame className="h-3.5 w-3.5" />
            Urgent to Create
          </Button>
        </div>
      </div>

      {/* Main Layout: 7-col Calendar Grid + Ready Queue Side Panel */}
      <div className="grid grid-cols-1 xl:grid-cols-4 gap-4 items-start">
        {/* 7-column Mon-Sun Calendar Grid */}
        <div className="xl:col-span-3 rounded-xl border border-border/70 bg-card overflow-hidden">
          <div className="grid grid-cols-7 border-b border-border/60 bg-muted/40">
            {WEEKDAY_LABELS.map((dayLabel) => (
              <div
                key={dayLabel}
                className="py-2 px-2.5 text-center text-xs font-semibold text-muted-foreground"
              >
                {dayLabel}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 auto-rows-[minmax(124px,auto)]">
            {Array.from({ length: leadingBlanks }).map((_, idx) => (
              <div
                key={`blank-${idx}`}
                className="border-b border-r border-border/40 bg-muted/15 p-2"
              />
            ))}

            {calendar.days.map((day) => {
              const dayNumber = Number(day.date.slice(8, 10));
              const isToday = day.date === todayIso;
              const isSelected = selectedDay?.date === day.date;
              const isMissing = day.state === "missing";
              const isPartial = day.state === "partial";
              const isCovered = day.state === "covered";

              const cellClass = isMissing
                ? "border-b border-r border-dashed border-rose-500/35 bg-rose-500/[0.03]"
                : isPartial
                  ? "border-b border-r border-amber-500/35 bg-amber-500/[0.03]"
                  : "border-b border-r border-border/50 bg-card";

              return (
                <div
                  key={day.date}
                  onClick={() => setSelectedDate(day.date)}
                  className={`p-2 flex flex-col gap-1.5 min-w-0 cursor-pointer transition-shadow ${cellClass} ${
                    isSelected
                      ? "ring-2 ring-inset ring-primary"
                      : isToday
                        ? "ring-1 ring-inset ring-primary/50"
                        : "hover:bg-accent/20"
                  }`}
                  data-selected={isSelected ? "true" : "false"}
                  data-testid={`calendar-day-${day.date}`}
                >
                  {/* Day Header */}
                  <div className="flex items-center justify-between gap-1">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedDate(day.date);
                        }}
                        aria-label={`Select ${day.date}`}
                        aria-pressed={isSelected}
                        className={`text-xs font-semibold tabular-nums cursor-pointer ${
                          isToday
                            ? "rounded-full bg-primary px-1.5 py-0.5 text-primary-foreground"
                            : "text-foreground"
                        }`}
                      >
                        {dayNumber}
                      </button>
                    </div>

                    {isCovered ? (
                      <Badge
                        variant="outline"
                        className="h-4 px-1 text-[9px] border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                      >
                        Covered
                      </Badge>
                    ) : isPartial ? (
                      <Badge
                        variant="outline"
                        className="h-4 px-1 text-[9px] border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                      >
                        Needs {day.missingCount}
                      </Badge>
                    ) : (
                      <Badge
                        variant="outline"
                        className="h-4 px-1 text-[9px] border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                      >
                        Needs {day.missingCount}{" "}
                        {day.missingCount === 1 ? "post" : "posts"}
                      </Badge>
                    )}
                  </div>

                  {/* Scheduled / Posted Items */}
                  <div className="space-y-1 flex-1 min-w-0">
                    {day.scheduledItems.map((item) => {
                      const statusMeta = CONTENT_STATUS_META[item.status];
                      return (
                        <button
                          key={item.id}
                          type="button"
                          title={`${item.title} · ${statusMeta.label}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectItem(item.id);
                          }}
                          className="w-full text-left rounded border border-border/70 bg-background/90 hover:border-primary/50 px-1.5 py-1 text-[11px] transition-colors flex items-center gap-1.5 min-w-0 cursor-pointer"
                        >
                          <span
                            className="h-1.5 w-1.5 rounded-full shrink-0"
                            style={{ backgroundColor: statusMeta.dotColor }}
                          />
                          <span className="truncate font-medium text-foreground">
                            {item.title}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Quick Schedule Action */}
                  {storageConfigured && (
                    <div className="pt-0.5" onClick={(e) => e.stopPropagation()}>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            type="button"
                            variant={isMissing || isPartial ? "outline" : "ghost"}
                            size="sm"
                            className={`h-6 w-full px-1.5 text-[10px] gap-1 ${
                              isMissing || isPartial
                                ? "border-dashed border-border hover:border-primary/50"
                                : "text-muted-foreground opacity-80 hover:opacity-100"
                            }`}
                            data-testid={`calendar-schedule-btn-${day.date}`}
                          >
                            <Plus className="h-3 w-3" />
                            Schedule
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="start" className="w-64">
                          {readyUnscheduledItems.length > 0 && (
                            <>
                              <DropdownMenuLabel className="text-[11px]">
                                Assign Ready Content ({readyUnscheduledItems.length})
                              </DropdownMenuLabel>
                              {readyUnscheduledItems.slice(0, 6).map((ready) => (
                                <DropdownMenuItem
                                  key={ready.id}
                                  disabled={schedulingId === ready.id}
                                  onClick={() =>
                                    handleAssignItemToDate(ready.id, day.date)
                                  }
                                  className="cursor-pointer text-xs flex items-center justify-between gap-2"
                                >
                                  <span className="truncate font-medium">
                                    {ready.title}
                                  </span>
                                  <span className="text-[10px] text-muted-foreground uppercase shrink-0">
                                    {ready.projectSlug}
                                  </span>
                                </DropdownMenuItem>
                              ))}
                              <DropdownMenuSeparator />
                            </>
                          )}
                          <DropdownMenuItem
                            onClick={() =>
                              onCreateForDate(toDateMiddayUtcMs(day.date))
                            }
                            className="cursor-pointer text-xs gap-1.5"
                          >
                            <CalendarPlus className="h-3.5 w-3.5 text-primary" />
                            New Content for {day.date}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Right Column: Selected Day Breakdown, Ready Queue & Posting Frequencies */}
        <div className="space-y-4">
          {/* Selected Day Missing Breakdown Panel */}
          {selectedDay && (
            <Card
              className="border-border/70"
              data-testid="calendar-selected-day-panel"
            >
              <CardContent className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold">
                      {selectedDay.date}
                    </h3>
                    <p className="text-[11px] text-muted-foreground">
                      {formatIsoDateHeading(selectedDay.date)}
                    </p>
                  </div>
                  <Badge
                    variant="outline"
                    className={`text-[11px] shrink-0 ${
                      selectedDay.state === "covered"
                        ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                        : selectedDay.state === "partial"
                          ? "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                          : "border-rose-500/40 bg-rose-500/15 text-rose-700 dark:text-rose-300 font-semibold"
                    }`}
                    data-testid="calendar-selected-day-state"
                  >
                    {selectedDay.state === "covered"
                      ? "Covered"
                      : selectedDay.state === "partial"
                        ? "Partial"
                        : "Missing"}
                  </Badge>
                </div>

                {selectedDay.projectGaps.length > 0 ? (
                  <div className="space-y-2">
                    {selectedDay.projectGaps.map((gap) => (
                      <div
                        key={gap.projectSlug}
                        className="flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-muted/20 px-2.5 py-2"
                        data-testid={`calendar-selected-day-gap-${gap.projectSlug}`}
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-foreground truncate">
                            {gap.projectName}
                          </p>
                          <p className="text-[11px] text-muted-foreground tabular-nums">
                            {gap.actualCount} / {gap.targetCount}{" "}
                            {gap.period === "week" ? "this week" : "today"}
                          </p>
                        </div>
                        <Badge
                          variant="outline"
                          className={`text-[10px] h-5 px-1.5 shrink-0 ${
                            gap.missingCount === 0
                              ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                              : gap.actualCount > 0
                                ? "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                                : "border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                          }`}
                        >
                          {gap.missingCount === 0
                            ? "Covered"
                            : `Missing ${gap.missingCount}`}
                        </Badge>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-muted/20 px-2.5 py-2">
                      <span className="text-xs text-muted-foreground tabular-nums">
                        {selectedDay.scheduledCount + selectedDay.postedCount} /{" "}
                        {selectedDay.targetCount} today
                      </span>
                      <Badge
                        variant="outline"
                        className={`text-[10px] h-5 px-1.5 shrink-0 ${
                          selectedDay.missingCount === 0
                            ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                            : selectedDay.state === "partial"
                              ? "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                              : "border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                        }`}
                      >
                        {selectedDay.missingCount === 0
                          ? "Covered"
                          : `Missing ${selectedDay.missingCount}`}
                      </Badge>
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      Configure per-project targets in Posting Frequencies to
                      track daily and weekly gaps.
                    </p>
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {/* Ready-but-Unscheduled Side Panel */}
          <Card
            className="border-border/70"
            data-testid="calendar-ready-unscheduled-panel"
          >
            <CardContent className="p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold">Ready Queue</h3>
                  <p className="text-[11px] text-muted-foreground">
                    Approved assets waiting for a calendar slot
                  </p>
                </div>
                <Badge variant="secondary" className="text-xs">
                  {readyUnscheduledItems.length}
                </Badge>
              </div>

              {readyUnscheduledItems.length === 0 ? (
                <div className="rounded-lg border border-dashed border-border/80 px-3 py-6 text-center text-xs text-muted-foreground">
                  All ready items have schedule dates assigned.
                </div>
              ) : (
                <div className="space-y-2.5 max-h-[540px] overflow-y-auto pr-0.5">
                  {readyUnscheduledItems.map((item) => {
                    const projectLabel =
                      projectNameBySlug.get(item.projectSlug) ??
                      item.projectSlug;
                    const toolLabel =
                      GENERATOR_TOOL_META[item.generatorTool]?.label ??
                      item.generatorTool;
                    return (
                      <div
                        key={item.id}
                        className="rounded-lg border border-border/70 bg-muted/20 p-2.5 space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => onSelectItem(item.id)}
                            className="text-left text-xs font-semibold text-foreground hover:text-primary transition-colors line-clamp-2 cursor-pointer"
                          >
                            {item.title}
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center gap-1">
                          <Badge
                            variant="secondary"
                            className="text-[10px] h-4 px-1.5 font-mono uppercase"
                          >
                            {projectLabel}
                          </Badge>
                          <Badge
                            variant="outline"
                            className="text-[10px] h-4 px-1.5 gap-1"
                          >
                            <Sparkles className="h-2.5 w-2.5 text-violet-500" />
                            {toolLabel}
                          </Badge>
                          {item.targetPlatforms.slice(0, 2).map((p) => (
                            <Badge
                              key={p}
                              variant="outline"
                              className={`text-[10px] h-4 px-1 ${SOCIAL_PLATFORM_META[p].badgeClass}`}
                            >
                              {SOCIAL_PLATFORM_META[p].label}
                            </Badge>
                          ))}
                        </div>

                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={
                            !storageConfigured || schedulingId === item.id
                          }
                          className="h-7 w-full text-[11px] gap-1.5"
                          onClick={() =>
                            handleAssignItemToDate(item.id, nextMissingDate)
                          }
                          data-testid={`schedule-next-missing-${item.id}`}
                        >
                          <CalendarPlus className="h-3 w-3 text-violet-500" />
                          Schedule for {nextMissingDate}
                        </Button>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Compact Collapsible Posting Frequencies Editor */}
          {onSaveProjectFrequency && frequencyProjectSlugs.length > 0 && (
            <Card
              className="border-border/70"
              data-testid="calendar-frequencies-panel"
            >
              <CardContent className="p-3">
                <button
                  type="button"
                  onClick={() => setFrequenciesOpen((open) => !open)}
                  aria-expanded={frequenciesOpen}
                  className="flex w-full items-center justify-between gap-2 text-left cursor-pointer"
                  data-testid="calendar-frequencies-toggle"
                >
                  <span className="flex items-center gap-2 text-sm font-semibold">
                    <SlidersHorizontal className="h-3.5 w-3.5 text-muted-foreground" />
                    Posting Frequencies
                  </span>
                  <span className="flex items-center gap-1.5">
                    <Badge variant="secondary" className="text-[11px]">
                      {activeFrequencyCount}
                    </Badge>
                    <ChevronDown
                      className={`h-4 w-4 text-muted-foreground transition-transform ${
                        frequenciesOpen ? "rotate-180" : ""
                      }`}
                    />
                  </span>
                </button>

                {frequenciesOpen && (
                  <div className="mt-3 space-y-2.5 border-t border-border/60 pt-3">
                    {frequencyProjectSlugs.map((slug) => {
                      const label = projectNameBySlug.get(slug) ?? slug;
                      const saved = savedFrequencyBySlug.get(slug);
                      const draft = getFrequencyDraft(slug);
                      const parsedTarget = Number(draft.targetCount);
                      const isValid =
                        draft.targetCount.trim() !== "" &&
                        Number.isInteger(parsedTarget) &&
                        parsedTarget >= 0 &&
                        parsedTarget <= 21;
                      const isDirty =
                        parsedTarget !== (saved?.targetCount ?? 0) ||
                        draft.period !== (saved?.period ?? "day");
                      const isSaving = savingFrequencySlug === slug;

                      return (
                        <div
                          key={slug}
                          className="space-y-1.5 rounded-lg border border-border/70 bg-muted/20 p-2"
                          data-testid={`frequency-row-${slug}`}
                        >
                          <p className="text-xs font-medium text-foreground truncate">
                            {label}
                          </p>
                          <div className="flex items-center gap-1.5">
                            <Input
                              type="number"
                              min={0}
                              max={21}
                              step={1}
                              value={draft.targetCount}
                              disabled={!storageConfigured || isSaving}
                              onChange={(e) =>
                                updateFrequencyDraft(slug, {
                                  targetCount: e.target.value,
                                })
                              }
                              aria-label={`${label} target count`}
                              className="h-7 w-16 px-2 text-xs tabular-nums"
                              data-testid={`frequency-target-${slug}`}
                            />
                            <Select
                              value={draft.period}
                              disabled={!storageConfigured || isSaving}
                              onValueChange={(val) =>
                                updateFrequencyDraft(slug, {
                                  period: val as PostingFrequencyPeriod,
                                })
                              }
                            >
                              <SelectTrigger
                                className="h-7 flex-1 text-xs"
                                aria-label={`${label} period`}
                                data-testid={`frequency-period-${slug}`}
                              >
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="day">/ day</SelectItem>
                                <SelectItem value="week">/ week</SelectItem>
                              </SelectContent>
                            </Select>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={
                                !storageConfigured ||
                                isSaving ||
                                !isValid ||
                                !isDirty
                              }
                              onClick={() => handleSaveFrequency(slug)}
                              className="h-7 px-2.5 text-[11px]"
                              data-testid={`frequency-save-${slug}`}
                            >
                              {isSaving ? "..." : "Save"}
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                    <p className="text-[11px] text-muted-foreground">
                      Set target to 0 to remove a project&apos;s rule.
                    </p>
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </div>
      </div>

      <Dialog open={urgentOpen} onOpenChange={handleUrgentOpenChange}>
        <DialogContent
          className="sm:max-w-xl"
          data-testid="calendar-urgent-dialog"
        >
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Flame className="h-4 w-4 text-rose-500" />
              Urgent to Create
            </DialogTitle>
            <DialogDescription>
              Most urgent uncovered publish dates per project
              {projectFilter && projectFilter !== "all"
                ? ` for ${projectNameBySlug.get(projectFilter) ?? projectFilter}`
                : ""}
              . Push an idea directly to the studio queue.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <Input
              value={urgentNotes}
              onChange={(e) => setUrgentNotes(e.target.value)}
              placeholder="Optional idea angle or topic..."
              maxLength={2000}
              disabled={!storageConfigured || pushingSlug !== null}
              className="h-9 text-xs"
              data-testid="calendar-urgent-notes"
            />

            {urgentLoading && urgentCandidates.length === 0 ? (
              <div className="flex items-center justify-center gap-2 rounded-lg border border-dashed border-border/80 py-8 text-xs text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                Checking upcoming publish gaps...
              </div>
            ) : urgentError ? (
              <div className="flex items-center justify-between gap-3 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300">
                <span>{urgentError}</span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 px-2.5 text-xs shrink-0"
                  onClick={() => void fetchUrgentCandidates()}
                >
                  Retry
                </Button>
              </div>
            ) : urgentCandidates.length === 0 ? (
              <div className="rounded-lg border border-dashed border-border/80 px-4 py-8 text-center text-xs text-muted-foreground">
                All tracked projects are covered for the next 14 days.
              </div>
            ) : (
              <div className="max-h-[60vh] space-y-2 overflow-y-auto pr-0.5">
                {urgentCandidates.map((c) => {
                  const isPushing = pushingSlug === c.projectSlug;
                  return (
                    <div
                      key={c.projectSlug}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/70 bg-muted/20 p-3"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate text-sm font-semibold text-foreground">
                            {c.projectName}
                          </span>
                          <Badge
                            variant="outline"
                            className={`h-5 px-1.5 text-[10px] ${URGENCY_BADGE_CLASSES[c.urgencyLevel]}`}
                          >
                            {formatUrgencyBadgeLabel(c.daysUntilDue)}
                          </Badge>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          {c.reason}
                          {c.inFlightCount > 0
                            ? ` · ${c.inFlightCount} in flight`
                            : ""}
                        </p>
                      </div>

                      <Button
                        type="button"
                        size="sm"
                        disabled={!storageConfigured || pushingSlug !== null}
                        onClick={() => void handlePushUrgentIdea(c)}
                        className="h-8 gap-1.5 px-3 text-xs shrink-0"
                        data-testid={`calendar-urgent-push-${c.projectSlug}`}
                      >
                        {isPushing ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Send className="h-3.5 w-3.5" />
                        )}
                        {isPushing ? "Pushing..." : "Push idea to queue"}
                      </Button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
