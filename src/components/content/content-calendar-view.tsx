"use client";

import React, { useMemo, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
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
import {
  AlertTriangle,
  CalendarCheck2,
  CalendarPlus,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flame,
  Plus,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";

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

interface ContentCalendarViewProps {
  items: ContentItemWithStats[];
  projects: ContentProjectOption[];
  storageConfigured: boolean;
  dailyTarget: number;
  nowMs: number;
  projectFilter?: string;
  onProjectFilterChange?: (nextProjectSlug: string) => void;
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
  onOpenUrgent?: () => void;
}

export function ContentCalendarView({
  items,
  projects,
  storageConfigured,
  dailyTarget,
  nowMs,
  projectFilter = "all",
  onProjectFilterChange,
  projectFrequencies = [],
  allProjectFrequencies,
  onDailyTargetChange,
  onSelectItem,
  onScheduleItem,
  onCreateForDate,
  onSaveProjectFrequency,
  onOpenUrgent,
}: ContentCalendarViewProps) {
  const initialDate = useMemo(() => new Date(nowMs), [nowMs]);
  const [viewYear, setViewYear] = useState(() => initialDate.getFullYear());
  const [viewMonth, setViewMonth] = useState(() => initialDate.getMonth() + 1);
  const [schedulingId, setSchedulingId] = useState<string | null>(null);
  const [assignPickerOpen, setAssignPickerOpen] = useState(false);
  const [frequenciesOpen, setFrequenciesOpen] = useState(false);
  const [savingFrequencySlug, setSavingFrequencySlug] = useState<string | null>(
    null,
  );
  const [frequencyDrafts, setFrequencyDrafts] = useState<
    Record<string, { targetCount: string; period: PostingFrequencyPeriod }>
  >({});
  const frequenciesPanelRef = useRef<HTMLDivElement | null>(null);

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
      setAssignPickerOpen(false);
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

  return (
    <div className="space-y-4" data-testid="content-calendar-view">
      {/* Top Controls & Summary Strip */}
      <div className="space-y-3 rounded-lg border border-border/70 bg-card p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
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
              className="px-2 text-base font-semibold tracking-tight"
              data-testid="calendar-month-title"
            >
              {formatMonthTitle(viewYear, viewMonth)}
            </h2>
          </div>

          {/* Summary Counters + Daily Target */}
          <div className="flex flex-wrap items-center gap-2.5">
            <Badge
              variant="outline"
              className="h-7 gap-1.5 border-emerald-500/35 bg-emerald-500/10 px-2.5 text-xs text-emerald-700 dark:text-emerald-300"
            >
              <CalendarCheck2 className="h-3.5 w-3.5" />
              Covered: {calendar.coveredDays}
            </Badge>
            <Badge
              variant="outline"
              className="h-7 gap-1.5 border-amber-500/35 bg-amber-500/10 px-2.5 text-xs text-amber-700 dark:text-amber-300"
            >
              <Clock className="h-3.5 w-3.5" />
              Partial: {calendar.partialDays}
            </Badge>
            <Badge
              variant="outline"
              className={`h-7 gap-1.5 px-2.5 text-xs ${
                calendar.missingDays > 0
                  ? "border-rose-500/40 bg-rose-500/15 font-semibold text-rose-700 dark:text-rose-300"
                  : "border-border text-muted-foreground"
              }`}
              data-testid="calendar-missing-days-badge"
            >
              <AlertTriangle className="h-3.5 w-3.5" />
              Missing days: {calendar.missingDays}
            </Badge>

            {!hasActiveFrequencyRules && (
              <div className="flex items-center gap-1.5 pl-1">
                <span className="text-xs text-muted-foreground">
                  Daily target:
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
            )}

            {onOpenUrgent && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 gap-1.5 border-rose-500/40 bg-rose-500/10 px-2.5 text-xs text-rose-700 hover:bg-rose-500/20 hover:text-rose-800 dark:text-rose-300 dark:hover:text-rose-200"
                onClick={onOpenUrgent}
                data-testid="calendar-urgent-button"
              >
                <Flame className="h-3.5 w-3.5" />
                Urgent to Create
              </Button>
            )}
          </div>
        </div>

        {/* Mobile-parity Posting Goals strip */}
        {hasActiveFrequencyRules && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/50 pt-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-xs font-medium text-muted-foreground">
                Posting goals:
              </span>
              {calendar.projectFrequencies.map((freq) => {
                const label =
                  projectNameBySlug.get(freq.projectSlug) ?? freq.projectSlug;
                return (
                  <Badge
                    key={freq.projectSlug}
                    variant="secondary"
                    className="h-6 px-2 text-[11px] font-medium"
                  >
                    {label}: {freq.targetCount}/
                    {freq.period === "week" ? "wk" : "day"}
                  </Badge>
                );
              })}
            </div>
            {onSaveProjectFrequency && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-6 px-2 text-[11px] text-primary hover:text-primary"
                onClick={() => {
                  setFrequenciesOpen(true);
                  frequenciesPanelRef.current?.scrollIntoView({
                    behavior: "smooth",
                    block: "nearest",
                  });
                }}
              >
                Edit goals
              </Button>
            )}
          </div>
        )}

        {/* Mobile-parity Quick Project Filter Pills */}
        {projects.length > 0 && onProjectFilterChange && (
          <div className="flex flex-wrap items-center gap-1.5 border-t border-border/50 pt-2.5">
            <button
              type="button"
              onClick={() => onProjectFilterChange("all")}
              className={`rounded-full px-3 py-1 text-xs font-medium transition-colors cursor-pointer ${
                projectFilter === "all"
                  ? "bg-primary text-primary-foreground"
                  : "border border-border/70 bg-muted/40 text-muted-foreground hover:bg-muted hover:text-foreground"
              }`}
            >
              All projects
            </button>
            {projects.map((project) => {
              const active = projectFilter === project.slug;
              return (
                <button
                  key={project.slug}
                  type="button"
                  onClick={() => onProjectFilterChange(project.slug)}
                  className={`rounded-full px-3 py-1 text-xs font-medium transition-colors cursor-pointer ${
                    active
                      ? "bg-primary text-primary-foreground"
                      : "border border-border/70 bg-muted/40 text-muted-foreground hover:bg-muted hover:text-foreground"
                  }`}
                >
                  {project.name}
                </button>
              );
            })}
          </div>
        )}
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
                  onClick={() => {
                    setSelectedDate(day.date);
                    setAssignPickerOpen(false);
                  }}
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

                {/* Mobile-parity Selected Day Scheduled Items */}
                <div className="space-y-2 border-t border-border/60 pt-3">
                  {selectedDay.scheduledItems.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-border/80 px-3 py-3 text-center text-xs text-muted-foreground">
                      No videos scheduled or posted for this day.
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {selectedDay.scheduledItems.map((item) => {
                        const statusMeta = CONTENT_STATUS_META[item.status];
                        const projectLabel =
                          projectNameBySlug.get(item.projectSlug) ??
                          item.projectSlug;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => onSelectItem(item.id)}
                            className="flex w-full items-center gap-2.5 rounded-lg border border-border/70 bg-muted/20 px-2.5 py-2 text-left transition-colors hover:border-primary/50 hover:bg-muted/40 cursor-pointer"
                          >
                            <span
                              className="h-2 w-2 shrink-0 rounded-full"
                              style={{ backgroundColor: statusMeta.dotColor }}
                            />
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs font-semibold text-foreground">
                                {item.title}
                              </p>
                              <p className="truncate text-[11px] text-muted-foreground">
                                {projectLabel} · {statusMeta.label}
                              </p>
                            </div>
                            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {storageConfigured && readyUnscheduledItems.length > 0 && (
                    <div className="space-y-2 pt-1">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 w-full gap-1.5 text-xs"
                        onClick={() => setAssignPickerOpen((open) => !open)}
                      >
                        {assignPickerOpen ? (
                          <X className="h-3.5 w-3.5" />
                        ) : (
                          <CalendarPlus className="h-3.5 w-3.5 text-primary" />
                        )}
                        {assignPickerOpen
                          ? "Hide ready videos"
                          : `Schedule ready video for ${selectedDay.date}`}
                      </Button>

                      {assignPickerOpen && (
                        <div className="space-y-1.5 rounded-lg border border-border/70 bg-muted/15 p-2">
                          {readyUnscheduledItems.slice(0, 6).map((ready) => (
                            <button
                              key={ready.id}
                              type="button"
                              disabled={schedulingId === ready.id}
                              onClick={() =>
                                void handleAssignItemToDate(
                                  ready.id,
                                  selectedDay.date,
                                )
                              }
                              className="flex w-full items-center justify-between gap-2 rounded-md border border-border/60 bg-background px-2.5 py-1.5 text-left transition-colors hover:border-primary/50 disabled:opacity-50 cursor-pointer"
                            >
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-xs font-medium text-foreground">
                                  {ready.title}
                                </p>
                                <p className="truncate text-[10px] text-muted-foreground">
                                  {projectNameBySlug.get(ready.projectSlug) ??
                                    ready.projectSlug}
                                </p>
                              </div>
                              <span className="shrink-0 text-[11px] font-semibold text-primary">
                                {schedulingId === ready.id ? "..." : "Assign"}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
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
            <div ref={frequenciesPanelRef}>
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
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
