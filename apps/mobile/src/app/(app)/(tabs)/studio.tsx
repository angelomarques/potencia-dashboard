import Ionicons from "@expo/vector-icons/Ionicons";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Card, ErrorBanner, Screen } from "../../../components/ui";
import { useAuthenticatedSession } from "../../../lib/session-context";
import {
  fetchStudioCalendar,
  fetchStudioFeed,
  fetchStudioReadyItems,
  fetchStudioUrgentCreations,
  formatCalendarMonthTitle,
  formatLocalIsoDate,
  formatStudioStatus,
  getCalendarMondayLeadPadding,
  getCalendarMonthRange,
  pushUrgentIdeaToQueue,
  scheduleStudioContentItem,
  toCalendarDateMiddayUtcMs,
  type StudioCalendarDay,
  type StudioCalendarResult,
  type StudioContentItemDetail,
  type UrgentCreationCandidate,
} from "../../../lib/studio-api";
import { colors, radius, space } from "../../../lib/theme";

const WEEKDAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const DAILY_TARGETS = [1, 2, 3] as const;

function statusDotColor(status: string): string {
  switch (status) {
    case "posted":
      return "#10b981";
    case "scheduled":
      return "#8b5cf6";
    case "scheduled_native":
      return "#06b6d4";
    case "ready":
      return "#0ea5e9";
    case "in_review":
      return "#f59e0b";
    case "changes_requested":
      return "#f43f5e";
    default:
      return colors.muted;
  }
}

function formatUrgentDueLabel(candidate: UrgentCreationCandidate): string {
  if (candidate.daysUntilDue <= 0) return "Due today";
  if (candidate.daysUntilDue === 1) return "Due tomorrow";
  return `Due ${candidate.nextDueDate}`;
}

function formatUrgentPillLabel(daysUntilDue: number): string {
  if (daysUntilDue <= 0) return "Today";
  if (daysUntilDue === 1) return "Tomorrow";
  return `In ${daysUntilDue}d`;
}

function formatReadableDay(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  if (!y || !m || !d) return isoDate;
  return new Date(Date.UTC(y, m - 1, d, 12, 0, 0)).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

export default function StudioCalendarScreen() {
  const { cookieHeader, signOut } = useAuthenticatedSession();

  const todayIso = useMemo(() => formatLocalIsoDate(), []);
  const initialDate = useMemo(() => new Date(), []);

  const [viewYear, setViewYear] = useState(() => initialDate.getFullYear());
  const [viewMonth, setViewMonth] = useState(() => initialDate.getMonth() + 1);
  const [dailyTarget, setDailyTarget] = useState<number>(1);
  const [projectFilter, setProjectFilter] = useState<string>("all");
  const [selectedDate, setSelectedDate] = useState<string>(todayIso);

  const [calendar, setCalendar] = useState<StudioCalendarResult | null>(null);
  const [storageConfigured, setStorageConfigured] = useState(true);
  const [urgentStorageConfigured, setUrgentStorageConfigured] = useState(true);
  const [projects, setProjects] = useState<{ slug: string; name: string }[]>(
    [],
  );
  const [readyItems, setReadyItems] = useState<StudioContentItemDetail[]>([]);
  const [pendingCount, setPendingCount] = useState<number | null>(null);
  const [urgentCandidates, setUrgentCandidates] = useState<
    UrgentCreationCandidate[]
  >([]);
  const [urgentLoaded, setUrgentLoaded] = useState(false);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [urgentError, setUrgentError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [schedulingId, setSchedulingId] = useState<string | null>(null);
  const [assignPickerOpen, setAssignPickerOpen] = useState(false);
  const [urgentModalOpen, setUrgentModalOpen] = useState(false);
  const [urgentNotes, setUrgentNotes] = useState("");
  const [pushingSlug, setPushingSlug] = useState<string | null>(null);

  const fetchSeqRef = useRef(0);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((message: string) => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    setToast(message);
    toastTimerRef.current = setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 2600);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const { startDate, endDate } = useMemo(
    () => getCalendarMonthRange(viewYear, viewMonth),
    [viewYear, viewMonth],
  );

  const leadingBlanks = useMemo(
    () => getCalendarMondayLeadPadding(startDate),
    [startDate],
  );

  const loadData = useCallback(
    async (mode: "initial" | "refresh" = "initial") => {
      const seq = ++fetchSeqRef.current;
      if (mode === "refresh") {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);
      setUrgentError(null);

      const [calResult, readyResult, feedResult, urgentResult] =
        await Promise.all([
          fetchStudioCalendar(cookieHeader, {
            startDate,
            endDate,
            dailyTarget,
            projectSlug: projectFilter,
          }),
          fetchStudioReadyItems(cookieHeader, projectFilter),
          fetchStudioFeed(cookieHeader, "review"),
          fetchStudioUrgentCreations(cookieHeader, {
            projectSlug: projectFilter,
            today: todayIso,
          }),
        ]);

      if (seq !== fetchSeqRef.current) return;

      if (
        (!calResult.ok && calResult.status === 401) ||
        (!readyResult.ok && readyResult.status === 401) ||
        (!feedResult.ok && feedResult.status === 401) ||
        (!urgentResult.ok && urgentResult.status === 401)
      ) {
        setLoading(false);
        setRefreshing(false);
        signOut();
        return;
      }

      if (calResult.ok) {
        setCalendar(calResult.data.calendar);
        setStorageConfigured(calResult.data.storageConfigured);
      } else {
        setError(calResult.error);
      }

      if (readyResult.ok) {
        setProjects(readyResult.data.projects);
        setReadyItems(
          readyResult.data.items.filter(
            (item) => item.status === "ready" && item.scheduledFor == null,
          ),
        );
      }

      if (feedResult.ok) {
        setPendingCount(feedResult.data.items.length);
        if (!readyResult.ok && feedResult.data.projects.length > 0) {
          setProjects(feedResult.data.projects);
        }
      }

      if (urgentResult.ok) {
        setUrgentCandidates(urgentResult.data.candidates);
        setUrgentStorageConfigured(urgentResult.data.storageConfigured);
        setUrgentLoaded(true);
      } else {
        setUrgentError(urgentResult.error);
      }

      setLoading(false);
      setRefreshing(false);
    },
    [
      cookieHeader,
      dailyTarget,
      endDate,
      projectFilter,
      signOut,
      startDate,
      todayIso,
    ],
  );

  useFocusEffect(
    useCallback(() => {
      void loadData("initial");
    }, [loadData]),
  );

  useEffect(() => {
    setAssignPickerOpen(false);
    if (selectedDate < startDate || selectedDate > endDate) {
      if (todayIso >= startDate && todayIso <= endDate) {
        setSelectedDate(todayIso);
      } else {
        setSelectedDate(startDate);
      }
    }
  }, [endDate, selectedDate, startDate, todayIso]);

  const projectNameBySlug = useMemo(
    () => new Map(projects.map((p) => [p.slug, p.name])),
    [projects],
  );

  const selectedDay: StudioCalendarDay | null = useMemo(() => {
    if (!calendar) return null;
    return (
      calendar.days.find((day) => day.date === selectedDate) ??
      calendar.days[0] ??
      null
    );
  }, [calendar, selectedDate]);

  const nextMissingDate = useMemo(() => {
    if (!calendar) return todayIso;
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
  }, [calendar, todayIso]);

  const calendarRows = useMemo(() => {
    const cells: Array<StudioCalendarDay | null> = [
      ...Array.from({ length: leadingBlanks }, () => null),
      ...(calendar?.days ?? []),
    ];
    while (cells.length % 7 !== 0) {
      cells.push(null);
    }
    const rows: Array<Array<StudioCalendarDay | null>> = [];
    for (let i = 0; i < cells.length; i += 7) {
      rows.push(cells.slice(i, i + 7));
    }
    return rows;
  }, [calendar?.days, leadingBlanks]);

  const goPrevMonth = useCallback(() => {
    setViewMonth((m) => {
      if (m === 1) {
        setViewYear((y) => y - 1);
        return 12;
      }
      return m - 1;
    });
  }, []);

  const goNextMonth = useCallback(() => {
    setViewMonth((m) => {
      if (m === 12) {
        setViewYear((y) => y + 1);
        return 1;
      }
      return m + 1;
    });
  }, []);

  const goToday = useCallback(() => {
    const now = new Date();
    setViewYear(now.getFullYear());
    setViewMonth(now.getMonth() + 1);
    setSelectedDate(formatLocalIsoDate(now));
  }, []);

  const handleScheduleItem = useCallback(
    async (itemId: string, isoDate: string) => {
      if (schedulingId) return;
      setSchedulingId(itemId);
      setError(null);

      const result = await scheduleStudioContentItem(
        cookieHeader,
        itemId,
        toCalendarDateMiddayUtcMs(isoDate),
      );
      setSchedulingId(null);

      if (!result.ok) {
        if (result.status === 401) {
          signOut();
          return;
        }
        setError(result.error);
        return;
      }

      setAssignPickerOpen(false);
      showToast(`Scheduled for ${isoDate}`);
      void loadData("refresh");
    },
    [cookieHeader, loadData, schedulingId, showToast, signOut],
  );

  const handlePushUrgentIdea = useCallback(
    async (candidate: UrgentCreationCandidate) => {
      if (pushingSlug || !urgentStorageConfigured) return;
      setPushingSlug(candidate.projectSlug);
      setUrgentError(null);

      const trimmedNotes = urgentNotes.trim();
      const result = await pushUrgentIdeaToQueue(cookieHeader, {
        projectSlug: candidate.projectSlug,
        dueDate: candidate.nextDueDate,
        ...(trimmedNotes ? { notes: trimmedNotes } : {}),
      });
      setPushingSlug(null);

      if (!result.ok) {
        if (result.status === 401) {
          setUrgentModalOpen(false);
          signOut();
          return;
        }
        setUrgentError(result.error);
        return;
      }

      setUrgentNotes("");
      showToast(`Idea queued for ${candidate.projectName}`);
      void loadData("refresh");
    },
    [
      cookieHeader,
      loadData,
      pushingSlug,
      showToast,
      signOut,
      urgentNotes,
      urgentStorageConfigured,
    ],
  );

  const topUrgent = urgentCandidates[0] ?? null;
  const topUrgentIsCritical = topUrgent?.urgencyLevel === "critical";

  return (
    <Screen style={styles.screen}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void loadData("refresh")}
            tintColor={colors.primary}
          />
        }
      >
        {/* Pending Videos Navigation Card */}
        <Pressable
          testID="studio-open-pending-videos"
          accessibilityRole="button"
          accessibilityLabel="Open pending videos"
          onPress={() => router.push("/studio-feed")}
          style={({ pressed }) => [
            styles.pendingBanner,
            pressed && styles.pressed,
          ]}
        >
          <View style={styles.pendingIconWrap}>
            <Ionicons name="play-circle" size={24} color={colors.primary} />
          </View>
          <View style={styles.pendingCopy}>
            <View style={styles.pendingTitleRow}>
              <Text style={styles.pendingTitle}>Pending Videos</Text>
              {pendingCount !== null ? (
                <View
                  style={[
                    styles.pendingCountPill,
                    pendingCount > 0 && styles.pendingCountPillActive,
                  ]}
                >
                  <Text
                    style={[
                      styles.pendingCountText,
                      pendingCount > 0 && styles.pendingCountTextActive,
                    ]}
                  >
                    {pendingCount > 0 ? `${pendingCount} to review` : "All caught up"}
                  </Text>
                </View>
              ) : null}
            </View>
            <Text style={styles.pendingSubtitle}>
              Review, like, edit, or inspect video info
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={20} color={colors.muted} />
        </Pressable>

        {/* Urgent to Create Card */}
        <Pressable
          testID="studio-urgent-button"
          accessibilityRole="button"
          accessibilityLabel="Open urgent videos to create"
          onPress={() => {
            setUrgentError(null);
            setUrgentModalOpen(true);
          }}
          style={({ pressed }) => [
            styles.urgentBanner,
            topUrgent
              ? topUrgentIsCritical
                ? styles.urgentBannerCritical
                : styles.urgentBannerHigh
              : styles.urgentBannerClear,
            pressed && styles.pressed,
          ]}
        >
          <View
            style={[
              styles.urgentIconWrap,
              topUrgent
                ? topUrgentIsCritical
                  ? styles.urgentIconCritical
                  : styles.urgentIconHigh
                : styles.urgentIconClear,
            ]}
          >
            <Ionicons
              name={topUrgent ? "flame" : "checkmark-circle"}
              size={22}
              color={
                topUrgent
                  ? topUrgentIsCritical
                    ? "#be123c"
                    : "#b45309"
                  : "#047857"
              }
            />
          </View>
          <View style={styles.pendingCopy}>
            <View style={styles.pendingTitleRow}>
              <Text style={styles.pendingTitle}>Urgent to Create</Text>
              {urgentLoaded ? (
                <View
                  style={[
                    styles.pendingCountPill,
                    topUrgent
                      ? topUrgentIsCritical
                        ? styles.statMissing
                        : styles.statPartial
                      : styles.statCovered,
                  ]}
                >
                  <Text
                    style={[
                      styles.pendingCountText,
                      topUrgent
                        ? topUrgentIsCritical
                          ? styles.statMissingText
                          : styles.statPartialText
                        : styles.statCoveredText,
                    ]}
                  >
                    {urgentCandidates.length > 0
                      ? `${urgentCandidates.length} ${
                          urgentCandidates.length === 1 ? "project" : "projects"
                        }`
                      : "Caught up"}
                  </Text>
                </View>
              ) : null}
            </View>
            <Text numberOfLines={1} style={styles.pendingSubtitle}>
              {topUrgent
                ? `#1: ${topUrgent.projectName} · ${formatUrgentDueLabel(topUrgent)}`
                : urgentLoaded
                  ? "All posting targets covered for 14 days"
                  : "Checking upcoming posting targets..."}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={20} color={colors.muted} />
        </Pressable>

        {toast ? (
          <View style={styles.toast}>
            <Ionicons
              name="checkmark-circle"
              size={16}
              color={colors.primary}
            />
            <Text style={styles.toastText}>{toast}</Text>
          </View>
        ) : null}

        <ErrorBanner message={error} />

        {/* Calendar Controls & Summary */}
        <Card>
          <View style={styles.monthBar}>
            <Pressable
              testID="studio-calendar-prev"
              accessibilityLabel="Previous month"
              onPress={goPrevMonth}
              style={styles.navIconBtn}
            >
              <Ionicons
                name="chevron-back"
                size={18}
                color={colors.foreground}
              />
            </Pressable>

            <Text
              testID="studio-calendar-month-title"
              style={styles.monthTitle}
            >
              {formatCalendarMonthTitle(viewYear, viewMonth)}
            </Text>

            <View style={styles.monthRightControls}>
              <Pressable
                testID="studio-calendar-today"
                onPress={goToday}
                style={styles.todayBtn}
              >
                <Text style={styles.todayBtnText}>Today</Text>
              </Pressable>
              <Pressable
                testID="studio-calendar-next"
                accessibilityLabel="Next month"
                onPress={goNextMonth}
                style={styles.navIconBtn}
              >
                <Ionicons
                  name="chevron-forward"
                  size={18}
                  color={colors.foreground}
                />
              </Pressable>
            </View>
          </View>

          {calendar ? (
            <View style={styles.summaryRow}>
              <View style={[styles.statPill, styles.statCovered]}>
                <Text style={styles.statCoveredText}>
                  Covered: {calendar.coveredDays}
                </Text>
              </View>
              <View style={[styles.statPill, styles.statPartial]}>
                <Text style={styles.statPartialText}>
                  Partial: {calendar.partialDays}
                </Text>
              </View>
              <View
                testID="studio-calendar-missing-badge"
                style={[
                  styles.statPill,
                  calendar.missingDays > 0
                    ? styles.statMissing
                    : styles.statNeutral,
                ]}
              >
                <Text
                  style={
                    calendar.missingDays > 0
                      ? styles.statMissingText
                      : styles.statNeutralText
                  }
                >
                  Missing: {calendar.missingDays}
                </Text>
              </View>
            </View>
          ) : null}

          {calendar?.projectFrequencies &&
          calendar.projectFrequencies.length > 0 ? (
            <View style={styles.goalsSection}>
              <View style={styles.goalsHeaderRow}>
                <Text style={styles.targetLabel}>Posting goals</Text>
                <Pressable
                  testID="studio-edit-frequencies-link"
                  accessibilityRole="button"
                  onPress={() => router.push("/(tabs)/account")}
                  style={({ pressed }) => [
                    styles.editGoalsBtn,
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={styles.editGoalsText}>Edit in Account</Text>
                  <Ionicons
                    name="chevron-forward"
                    size={13}
                    color={colors.primary}
                  />
                </Pressable>
              </View>
              <View style={styles.goalsChipsRow}>
                {calendar.projectFrequencies.map((freq) => {
                  const label =
                    projectNameBySlug.get(freq.projectSlug) ??
                    selectedDay?.projectGaps?.find(
                      (gap) => gap.projectSlug === freq.projectSlug,
                    )?.projectName ??
                    freq.projectSlug;
                  return (
                    <View key={freq.projectSlug} style={styles.goalChip}>
                      <Text style={styles.goalChipText}>
                        {label}: {freq.targetCount}/
                        {freq.period === "week" ? "wk" : "day"}
                      </Text>
                    </View>
                  );
                })}
              </View>
            </View>
          ) : (
            <View style={styles.targetRow}>
              <Text style={styles.targetLabel}>Daily target</Text>
              <View style={styles.targetGroup}>
                {DAILY_TARGETS.map((target) => {
                  const active = dailyTarget === target;
                  return (
                    <Pressable
                      key={target}
                      testID={`studio-calendar-target-${target}`}
                      onPress={() => setDailyTarget(target)}
                      style={[
                        styles.targetPill,
                        active && styles.targetPillActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.targetPillText,
                          active && styles.targetPillTextActive,
                        ]}
                      >
                        {target}/day
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          )}

          {projects.length > 0 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.projectRow}
            >
              <Pressable
                onPress={() => setProjectFilter("all")}
                style={[
                  styles.projectPill,
                  projectFilter === "all" && styles.projectPillActive,
                ]}
              >
                <Text
                  style={[
                    styles.projectPillText,
                    projectFilter === "all" && styles.projectPillTextActive,
                  ]}
                >
                  All projects
                </Text>
              </Pressable>
              {projects.map((project) => {
                const active = projectFilter === project.slug;
                return (
                  <Pressable
                    key={project.slug}
                    onPress={() => setProjectFilter(project.slug)}
                    style={[
                      styles.projectPill,
                      active && styles.projectPillActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.projectPillText,
                        active && styles.projectPillTextActive,
                      ]}
                    >
                      {project.name}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          ) : null}
        </Card>

        {/* 7-Column Calendar Grid */}
        <View style={styles.calendarCard} testID="studio-calendar-grid">
          <View style={styles.weekdayHeader}>
            {WEEKDAY_LABELS.map((label) => (
              <Text key={label} style={styles.weekdayLabel}>
                {label}
              </Text>
            ))}
          </View>

          {loading && !calendar ? (
            <View style={styles.loadingBox}>
              <ActivityIndicator color={colors.primary} />
            </View>
          ) : (
            <View style={styles.gridBody}>
              {calendarRows.map((row, rowIdx) => (
                <View key={`row-${rowIdx}`} style={styles.gridRow}>
                  {row.map((day, colIdx) => {
                    if (!day) {
                      return (
                        <View
                          key={`blank-${rowIdx}-${colIdx}`}
                          style={[styles.dayCell, styles.dayCellBlank]}
                        />
                      );
                    }

                    const dayNumber = Number(day.date.slice(8, 10));
                    const isToday = day.date === todayIso;
                    const isSelected = day.date === selectedDay?.date;
                    const isCovered = day.state === "covered";
                    const isPartial = day.state === "partial";
                    const totalItems = day.scheduledItems.length;

                    return (
                      <Pressable
                        key={day.date}
                        testID={`studio-calendar-day-${day.date}`}
                        onPress={() => {
                          setSelectedDate(day.date);
                          setAssignPickerOpen(false);
                        }}
                        style={[
                          styles.dayCell,
                          isCovered
                            ? styles.dayCellCovered
                            : isPartial
                              ? styles.dayCellPartial
                              : styles.dayCellMissing,
                          isSelected && styles.dayCellSelected,
                        ]}
                      >
                        <View
                          style={[
                            styles.dayNumWrap,
                            isToday && styles.dayNumToday,
                          ]}
                        >
                          <Text
                            style={[
                              styles.dayNumText,
                              isToday && styles.dayNumTodayText,
                            ]}
                          >
                            {dayNumber}
                          </Text>
                        </View>

                        <View style={styles.dayDotsRow}>
                          {totalItems > 0 ? (
                            <>
                              {day.scheduledItems.slice(0, 3).map((item) => (
                                <View
                                  key={item.id}
                                  style={[
                                    styles.itemDot,
                                    {
                                      backgroundColor: statusDotColor(
                                        item.status,
                                      ),
                                    },
                                  ]}
                                />
                              ))}
                              {totalItems > 3 ? (
                                <Text style={styles.moreCount}>
                                  +{totalItems - 3}
                                </Text>
                              ) : null}
                            </>
                          ) : (
                            <View style={styles.missingDot} />
                          )}
                        </View>
                      </Pressable>
                    );
                  })}
                </View>
              ))}
            </View>
          )}
        </View>

        {/* Selected Day Details */}
        {selectedDay ? (
          <Card>
            <View
              testID="studio-calendar-selected-day"
              style={styles.selectedDayHeader}
            >
              <View>
                <Text style={styles.selectedDayTitle}>
                  {formatReadableDay(selectedDay.date)}
                </Text>
                <Text style={styles.selectedDayDate}>{selectedDay.date}</Text>
              </View>

              <View
                style={[
                  styles.statPill,
                  selectedDay.state === "covered"
                    ? styles.statCovered
                    : selectedDay.state === "partial"
                      ? styles.statPartial
                      : styles.statMissing,
                ]}
              >
                <Text
                  style={
                    selectedDay.state === "covered"
                      ? styles.statCoveredText
                      : selectedDay.state === "partial"
                        ? styles.statPartialText
                        : styles.statMissingText
                  }
                >
                  {selectedDay.state === "covered"
                    ? "Covered"
                    : `Needs ${selectedDay.missingCount} ${
                        selectedDay.missingCount === 1 ? "post" : "posts"
                      }`}
                </Text>
              </View>
            </View>

            {selectedDay.projectGaps && selectedDay.projectGaps.length > 0 ? (
              <View
                testID="studio-calendar-day-gaps"
                style={styles.gapsSection}
              >
                <Text style={styles.gapsHeading}>What&apos;s missing</Text>
                <View style={styles.gapsList}>
                  {selectedDay.projectGaps.map((gap) => {
                    const isCovered = gap.missingCount === 0;
                    const isPartial = !isCovered && gap.state === "partial";
                    const cadenceLabel = `${gap.actualCount}/${gap.targetCount} ${
                      gap.period === "week" ? "this week" : "today"
                    }`;
                    const badgeLabel = isCovered
                      ? "Covered"
                      : gap.period === "week"
                        ? `Missing ${gap.missingCount}/wk`
                        : `Missing ${gap.missingCount}`;
                    return (
                      <View key={gap.projectSlug} style={styles.gapRow}>
                        <View style={styles.gapMeta}>
                          <Text numberOfLines={1} style={styles.gapProjectName}>
                            {gap.projectName}
                          </Text>
                          <Text style={styles.gapCadence}>{cadenceLabel}</Text>
                        </View>
                        <View
                          style={[
                            styles.statPill,
                            isCovered
                              ? styles.statCovered
                              : isPartial
                                ? styles.statPartial
                                : styles.statMissing,
                          ]}
                        >
                          <Text
                            style={
                              isCovered
                                ? styles.statCoveredText
                                : isPartial
                                  ? styles.statPartialText
                                  : styles.statMissingText
                            }
                          >
                            {badgeLabel}
                          </Text>
                        </View>
                      </View>
                    );
                  })}
                </View>
              </View>
            ) : null}

            {selectedDay.scheduledItems.length === 0 ? (
              <View style={styles.emptyDayBox}>
                <Text style={styles.emptyDayText}>
                  No videos scheduled or posted for this day.
                </Text>
              </View>
            ) : (
              <View style={styles.dayItemsList}>
                {selectedDay.scheduledItems.map((item) => {
                  const projectLabel =
                    projectNameBySlug.get(item.projectSlug) ?? item.projectSlug;
                  return (
                    <Pressable
                      key={item.id}
                      onPress={() =>
                        router.push({
                          pathname: "/studio-edit/[id]",
                          params: { id: item.id },
                        })
                      }
                      style={({ pressed }) => [
                        styles.dayItemRow,
                        pressed && styles.pressed,
                      ]}
                    >
                      <View
                        style={[
                          styles.dayItemDot,
                          { backgroundColor: statusDotColor(item.status) },
                        ]}
                      />
                      <View style={styles.dayItemMeta}>
                        <Text numberOfLines={1} style={styles.dayItemTitle}>
                          {item.title}
                        </Text>
                        <Text style={styles.dayItemSub}>
                          {projectLabel} · {formatStudioStatus(item.status)}
                        </Text>
                      </View>
                      <Ionicons
                        name="chevron-forward"
                        size={16}
                        color={colors.muted}
                      />
                    </Pressable>
                  );
                })}
              </View>
            )}

            {storageConfigured && readyItems.length > 0 ? (
              <View style={styles.assignWrap}>
                <Pressable
                  onPress={() => setAssignPickerOpen((open) => !open)}
                  style={styles.assignToggleBtn}
                >
                  <Ionicons
                    name={assignPickerOpen ? "close" : "calendar-outline"}
                    size={15}
                    color={colors.primary}
                  />
                  <Text style={styles.assignToggleText}>
                    {assignPickerOpen
                      ? "Hide ready videos"
                      : `Schedule ready video for ${selectedDay.date}`}
                  </Text>
                </Pressable>

                {assignPickerOpen ? (
                  <View style={styles.assignList}>
                    {readyItems.slice(0, 6).map((ready) => (
                      <Pressable
                        key={ready.id}
                        disabled={schedulingId === ready.id}
                        onPress={() =>
                          void handleScheduleItem(ready.id, selectedDay.date)
                        }
                        style={styles.assignOption}
                      >
                        <View style={styles.dayItemMeta}>
                          <Text numberOfLines={1} style={styles.dayItemTitle}>
                            {ready.title}
                          </Text>
                          <Text style={styles.dayItemSub}>
                            {projectNameBySlug.get(ready.projectSlug) ??
                              ready.projectSlug}
                          </Text>
                        </View>
                        {schedulingId === ready.id ? (
                          <ActivityIndicator
                            size="small"
                            color={colors.primary}
                          />
                        ) : (
                          <Text style={styles.assignActionLabel}>Assign</Text>
                        )}
                      </Pressable>
                    ))}
                  </View>
                ) : null}
              </View>
            ) : null}
          </Card>
        ) : null}

        {/* Ready Queue Panel */}
        <Card>
          <View
            testID="studio-calendar-ready-queue"
            style={styles.readyHeader}
          >
            <View style={styles.readyHeaderCopy}>
              <Text style={styles.readyTitle}>Ready Queue</Text>
              <Text style={styles.readySub}>
                Approved assets waiting for a calendar slot
              </Text>
            </View>
            <View style={styles.readyCountBadge}>
              <Text style={styles.readyCountText}>{readyItems.length}</Text>
            </View>
          </View>

          {readyItems.length === 0 ? (
            <View style={styles.emptyDayBox}>
              <Text style={styles.emptyDayText}>
                All ready items have schedule dates assigned.
              </Text>
            </View>
          ) : (
            <View style={styles.readyList}>
              {readyItems.map((item) => {
                const projectLabel =
                  projectNameBySlug.get(item.projectSlug) ?? item.projectSlug;
                const isBusy = schedulingId === item.id;
                return (
                  <View key={item.id} style={styles.readyCard}>
                    <Pressable
                      onPress={() =>
                        router.push({
                          pathname: "/studio-edit/[id]",
                          params: { id: item.id },
                        })
                      }
                    >
                      <Text numberOfLines={2} style={styles.readyItemTitle}>
                        {item.title}
                      </Text>
                    </Pressable>

                    <View style={styles.readyTagsRow}>
                      <View style={styles.readyTag}>
                        <Text style={styles.readyTagText}>{projectLabel}</Text>
                      </View>
                      {item.targetPlatforms.slice(0, 2).map((platform) => (
                        <View key={platform} style={styles.readyPlatformTag}>
                          <Text style={styles.readyPlatformText}>
                            {platform}
                          </Text>
                        </View>
                      ))}
                    </View>

                    {storageConfigured ? (
                      <Pressable
                        disabled={isBusy}
                        onPress={() =>
                          void handleScheduleItem(item.id, nextMissingDate)
                        }
                        style={[
                          styles.scheduleNextBtn,
                          isBusy && styles.disabled,
                        ]}
                      >
                        {isBusy ? (
                          <ActivityIndicator
                            size="small"
                            color={colors.primary}
                          />
                        ) : (
                          <>
                            <Ionicons
                              name="calendar-outline"
                              size={14}
                              color={colors.primary}
                            />
                            <Text style={styles.scheduleNextText}>
                              Schedule for {nextMissingDate}
                            </Text>
                          </>
                        )}
                      </Pressable>
                    ) : null}
                  </View>
                );
              })}
            </View>
          )}
        </Card>
      </ScrollView>

      {/* Urgent to Create Modal */}
      <Modal
        visible={urgentModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setUrgentModalOpen(false)}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Dismiss urgent creations modal"
            style={[StyleSheet.absoluteFill, styles.modalBackdrop]}
            onPress={() => setUrgentModalOpen(false)}
          />
          <View testID="studio-urgent-modal" style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <View style={styles.modalHeaderCopy}>
                <Text style={styles.modalTitle}>Urgent to Create</Text>
                <Text style={styles.modalSubtitle}>
                  Closest uncovered publish slots per project
                </Text>
              </View>
              <Pressable
                testID="studio-urgent-close"
                accessibilityRole="button"
                accessibilityLabel="Close urgent to create"
                onPress={() => setUrgentModalOpen(false)}
                style={styles.modalCloseBtn}
              >
                <Ionicons name="close" size={20} color={colors.foreground} />
              </Pressable>
            </View>

            {toast ? (
              <View style={styles.toast}>
                <Ionicons
                  name="checkmark-circle"
                  size={16}
                  color={colors.primary}
                />
                <Text style={styles.toastText}>{toast}</Text>
              </View>
            ) : null}

            <ErrorBanner message={urgentError} />

            {!urgentStorageConfigured ? (
              <View style={styles.modalNotice}>
                <Ionicons
                  name="alert-circle-outline"
                  size={16}
                  color="#b45309"
                />
                <Text style={styles.modalNoticeText}>
                  Database storage is not configured. Pushing ideas is disabled.
                </Text>
              </View>
            ) : null}

            <TextInput
              testID="studio-urgent-notes"
              value={urgentNotes}
              onChangeText={setUrgentNotes}
              placeholder="Optional idea angle or topic..."
              placeholderTextColor={colors.muted}
              editable={!pushingSlug}
              returnKeyType="done"
              style={styles.urgentNotesInput}
            />

            <ScrollView
              contentContainerStyle={styles.urgentList}
              keyboardShouldPersistTaps="handled"
            >
              {urgentCandidates.length === 0 ? (
                <View style={styles.urgentEmptyBox}>
                  <Ionicons
                    name="checkmark-circle"
                    size={28}
                    color="#047857"
                  />
                  <Text style={styles.urgentEmptyTitle}>All caught up</Text>
                  <Text style={styles.emptyDayText}>
                    All posting targets covered for 14 days.
                  </Text>
                </View>
              ) : (
                urgentCandidates.map((candidate) => {
                  const isPushing = pushingSlug === candidate.projectSlug;
                  const isDisabled =
                    Boolean(pushingSlug) || !urgentStorageConfigured;
                  const isCritical = candidate.urgencyLevel === "critical";
                  const isHigh = candidate.urgencyLevel === "high";
                  return (
                    <View
                      key={candidate.projectSlug}
                      testID={`studio-urgent-item-${candidate.projectSlug}`}
                      style={styles.urgentCard}
                    >
                      <View style={styles.urgentCardTop}>
                        <Text
                          numberOfLines={1}
                          style={styles.urgentProjectName}
                        >
                          {candidate.projectName}
                        </Text>
                        <View
                          style={[
                            styles.statPill,
                            isCritical
                              ? styles.statMissing
                              : isHigh
                                ? styles.statPartial
                                : styles.statNeutral,
                          ]}
                        >
                          <Text
                            style={
                              isCritical
                                ? styles.statMissingText
                                : isHigh
                                  ? styles.statPartialText
                                  : styles.statNeutralText
                            }
                          >
                            {formatUrgentPillLabel(candidate.daysUntilDue)}
                          </Text>
                        </View>
                      </View>

                      <Text style={styles.urgentReason}>
                        {candidate.reason}
                      </Text>

                      {candidate.inFlightCount > 0 ? (
                        <View style={styles.urgentMetaRow}>
                          <View style={styles.inFlightPill}>
                            <Text style={styles.inFlightText}>
                              {candidate.inFlightCount} in flight
                            </Text>
                          </View>
                        </View>
                      ) : null}

                      <Pressable
                        testID={`studio-urgent-push-${candidate.projectSlug}`}
                        accessibilityRole="button"
                        disabled={isDisabled}
                        onPress={() => void handlePushUrgentIdea(candidate)}
                        style={({ pressed }) => [
                          styles.urgentPushBtn,
                          isDisabled && styles.disabled,
                          pressed && !isDisabled && styles.pressed,
                        ]}
                      >
                        {isPushing ? (
                          <ActivityIndicator
                            size="small"
                            color={colors.primaryForeground}
                          />
                        ) : (
                          <>
                            <Ionicons
                              name="add-circle-outline"
                              size={16}
                              color={colors.primaryForeground}
                            />
                            <Text style={styles.urgentPushBtnText}>
                              Push idea to queue
                            </Text>
                          </>
                        )}
                      </Pressable>
                    </View>
                  );
                })
              )}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  screen: {
    padding: 0,
  },
  content: {
    padding: space.md,
    paddingBottom: 36,
    gap: space.md,
  },
  pressed: {
    opacity: 0.78,
  },
  disabled: {
    opacity: 0.55,
  },
  pendingBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.primary,
    padding: space.md,
  },
  pendingIconWrap: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: colors.primaryMuted,
    alignItems: "center",
    justifyContent: "center",
  },
  pendingCopy: {
    flex: 1,
    gap: 3,
  },
  pendingTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
  },
  pendingTitle: {
    fontSize: 16,
    fontWeight: "700",
    color: colors.foreground,
  },
  pendingSubtitle: {
    fontSize: 13,
    color: colors.muted,
  },
  pendingCountPill: {
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
  },
  pendingCountPillActive: {
    backgroundColor: colors.primaryMuted,
    borderColor: "#b7dfc4",
  },
  pendingCountText: {
    fontSize: 11,
    fontWeight: "700",
    color: colors.muted,
  },
  pendingCountTextActive: {
    color: colors.primary,
  },
  urgentBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: space.md,
  },
  urgentBannerCritical: {
    borderColor: "#fecdd3",
  },
  urgentBannerHigh: {
    borderColor: "#fde68a",
  },
  urgentBannerClear: {
    borderColor: colors.border,
  },
  urgentIconWrap: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: "center",
    justifyContent: "center",
  },
  urgentIconCritical: {
    backgroundColor: "#fff1f2",
  },
  urgentIconHigh: {
    backgroundColor: "#fffbeb",
  },
  urgentIconClear: {
    backgroundColor: "#ecfdf5",
  },
  modalOverlay: {
    flex: 1,
    justifyContent: "flex-end",
  },
  modalBackdrop: {
    backgroundColor: "rgba(20, 20, 20, 0.45)",
  },
  modalSheet: {
    backgroundColor: colors.card,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: space.md,
    paddingBottom: space.lg,
    gap: space.sm,
    maxHeight: "85%",
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.sm,
  },
  modalHeaderCopy: {
    flex: 1,
    gap: 2,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: "700",
    color: colors.foreground,
  },
  modalSubtitle: {
    fontSize: 12,
    color: colors.muted,
  },
  modalCloseBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
    alignItems: "center",
    justifyContent: "center",
  },
  modalNotice: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#fffbeb",
    borderWidth: 1,
    borderColor: "#fde68a",
    borderRadius: radius.md,
    paddingHorizontal: space.sm,
    paddingVertical: 8,
  },
  modalNoticeText: {
    flex: 1,
    fontSize: 12,
    color: "#b45309",
    fontWeight: "600",
  },
  urgentNotesInput: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    backgroundColor: colors.background,
    paddingHorizontal: space.sm,
    paddingVertical: 10,
    fontSize: 14,
    color: colors.foreground,
  },
  urgentList: {
    gap: space.sm,
    paddingBottom: space.xs,
  },
  urgentEmptyBox: {
    borderRadius: radius.md,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: "#a7f3d0",
    backgroundColor: "#ecfdf5",
    padding: space.lg,
    alignItems: "center",
    gap: 6,
  },
  urgentEmptyTitle: {
    fontSize: 15,
    fontWeight: "700",
    color: "#047857",
  },
  urgentCard: {
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
    padding: 12,
    gap: 8,
  },
  urgentCardTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  urgentProjectName: {
    flex: 1,
    fontSize: 15,
    fontWeight: "700",
    color: colors.foreground,
  },
  urgentReason: {
    fontSize: 13,
    color: colors.muted,
    lineHeight: 18,
  },
  urgentMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  inFlightPill: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  inFlightText: {
    fontSize: 11,
    fontWeight: "600",
    color: colors.muted,
  },
  urgentPushBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderRadius: radius.sm,
    backgroundColor: colors.primary,
    paddingVertical: 10,
    paddingHorizontal: 12,
    minHeight: 40,
  },
  urgentPushBtnText: {
    fontSize: 13,
    fontWeight: "700",
    color: colors.primaryForeground,
  },
  toast: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: colors.primaryMuted,
    borderRadius: radius.md,
    paddingHorizontal: space.sm,
    paddingVertical: 10,
  },
  toastText: {
    color: colors.primary,
    fontSize: 13,
    fontWeight: "700",
  },
  monthBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  monthTitle: {
    flex: 1,
    fontSize: 17,
    fontWeight: "700",
    color: colors.foreground,
  },
  monthRightControls: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  navIconBtn: {
    width: 34,
    height: 34,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
    alignItems: "center",
    justifyContent: "center",
  },
  todayBtn: {
    height: 34,
    paddingHorizontal: 10,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
    alignItems: "center",
    justifyContent: "center",
  },
  todayBtnText: {
    fontSize: 12,
    fontWeight: "700",
    color: colors.foreground,
  },
  summaryRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  statPill: {
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  statCovered: {
    backgroundColor: "#ecfdf5",
    borderColor: "#a7f3d0",
  },
  statCoveredText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#047857",
  },
  statPartial: {
    backgroundColor: "#fffbeb",
    borderColor: "#fde68a",
  },
  statPartialText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#b45309",
  },
  statMissing: {
    backgroundColor: "#fff1f2",
    borderColor: "#fecdd3",
  },
  statMissingText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#be123c",
  },
  statNeutral: {
    backgroundColor: colors.background,
    borderColor: colors.border,
  },
  statNeutralText: {
    fontSize: 11,
    fontWeight: "600",
    color: colors.muted,
  },
  targetRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  goalsSection: {
    gap: 6,
  },
  goalsHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  editGoalsBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.sm,
    backgroundColor: colors.primaryMuted,
  },
  editGoalsText: {
    fontSize: 11,
    fontWeight: "700",
    color: colors.primary,
  },
  goalsChipsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  goalChip: {
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  goalChipText: {
    fontSize: 11,
    fontWeight: "600",
    color: colors.foreground,
  },
  targetLabel: {
    fontSize: 12,
    fontWeight: "600",
    color: colors.muted,
  },
  targetGroup: {
    flexDirection: "row",
    gap: 6,
  },
  targetPill: {
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  targetPillActive: {
    backgroundColor: colors.primaryMuted,
    borderColor: colors.primary,
  },
  targetPillText: {
    fontSize: 12,
    fontWeight: "600",
    color: colors.muted,
  },
  targetPillTextActive: {
    color: colors.primary,
    fontWeight: "700",
  },
  projectRow: {
    flexDirection: "row",
    gap: 6,
    paddingTop: 2,
  },
  projectPill: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
    paddingHorizontal: 11,
    paddingVertical: 5,
  },
  projectPillActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  projectPillText: {
    fontSize: 12,
    fontWeight: "600",
    color: colors.foreground,
  },
  projectPillTextActive: {
    color: colors.primaryForeground,
    fontWeight: "700",
  },
  calendarCard: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: "hidden",
  },
  weekdayHeader: {
    flexDirection: "row",
    backgroundColor: colors.background,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingVertical: 8,
  },
  weekdayLabel: {
    flex: 1,
    textAlign: "center",
    fontSize: 11,
    fontWeight: "700",
    color: colors.muted,
  },
  loadingBox: {
    paddingVertical: 40,
    alignItems: "center",
    justifyContent: "center",
  },
  gridBody: {
    padding: 6,
    gap: 4,
  },
  gridRow: {
    flexDirection: "row",
    gap: 4,
  },
  dayCell: {
    flex: 1,
    minHeight: 54,
    borderRadius: radius.sm,
    borderWidth: 1,
    padding: 4,
    alignItems: "center",
    justifyContent: "space-between",
  },
  dayCellBlank: {
    backgroundColor: "transparent",
    borderColor: "transparent",
  },
  dayCellCovered: {
    backgroundColor: "#ecfdf5",
    borderColor: "#bbf7d0",
  },
  dayCellPartial: {
    backgroundColor: "#fffbeb",
    borderColor: "#fde68a",
  },
  dayCellMissing: {
    backgroundColor: "#fff1f2",
    borderColor: "#fecdd3",
    borderStyle: "dashed",
  },
  dayCellSelected: {
    borderColor: colors.primary,
    borderWidth: 2,
    borderStyle: "solid",
  },
  dayNumWrap: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 4,
  },
  dayNumToday: {
    backgroundColor: colors.primary,
  },
  dayNumText: {
    fontSize: 12,
    fontWeight: "700",
    color: colors.foreground,
  },
  dayNumTodayText: {
    color: colors.primaryForeground,
  },
  dayDotsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
    minHeight: 12,
  },
  itemDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  missingDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: "#fda4af",
  },
  moreCount: {
    fontSize: 9,
    fontWeight: "700",
    color: colors.muted,
  },
  selectedDayHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  selectedDayTitle: {
    fontSize: 16,
    fontWeight: "700",
    color: colors.foreground,
  },
  selectedDayDate: {
    fontSize: 12,
    color: colors.muted,
  },
  gapsSection: {
    gap: 6,
  },
  gapsHeading: {
    fontSize: 12,
    fontWeight: "700",
    color: colors.muted,
    textTransform: "uppercase",
    letterSpacing: 0.4,
  },
  gapsList: {
    gap: 6,
  },
  gapRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  gapMeta: {
    flex: 1,
    gap: 1,
  },
  gapProjectName: {
    fontSize: 13,
    fontWeight: "600",
    color: colors.foreground,
  },
  gapCadence: {
    fontSize: 11,
    color: colors.muted,
  },
  emptyDayBox: {
    borderRadius: radius.md,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: colors.border,
    padding: space.md,
    alignItems: "center",
  },
  emptyDayText: {
    fontSize: 13,
    color: colors.muted,
    textAlign: "center",
  },
  dayItemsList: {
    gap: 8,
  },
  dayItemRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  dayItemDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  dayItemMeta: {
    flex: 1,
    gap: 2,
  },
  dayItemTitle: {
    fontSize: 14,
    fontWeight: "600",
    color: colors.foreground,
  },
  dayItemSub: {
    fontSize: 12,
    color: colors.muted,
  },
  assignWrap: {
    gap: 8,
    paddingTop: 2,
  },
  assignToggleBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderRadius: radius.md,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: colors.primary,
    backgroundColor: colors.primaryMuted,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  assignToggleText: {
    fontSize: 13,
    fontWeight: "700",
    color: colors.primary,
  },
  assignList: {
    gap: 6,
  },
  assignOption: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  assignActionLabel: {
    fontSize: 12,
    fontWeight: "700",
    color: colors.primary,
  },
  readyHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  readyHeaderCopy: {
    flex: 1,
    gap: 2,
  },
  readyTitle: {
    fontSize: 16,
    fontWeight: "700",
    color: colors.foreground,
  },
  readySub: {
    fontSize: 12,
    color: colors.muted,
  },
  readyCountBadge: {
    minWidth: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 8,
  },
  readyCountText: {
    fontSize: 12,
    fontWeight: "700",
    color: colors.foreground,
  },
  readyList: {
    gap: 10,
  },
  readyCard: {
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
    padding: 12,
    gap: 8,
  },
  readyItemTitle: {
    fontSize: 14,
    fontWeight: "700",
    color: colors.foreground,
  },
  readyTagsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  readyTag: {
    borderRadius: 999,
    backgroundColor: colors.border,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  readyTagText: {
    fontSize: 10,
    fontWeight: "700",
    color: colors.foreground,
    textTransform: "uppercase",
  },
  readyPlatformTag: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  readyPlatformText: {
    fontSize: 10,
    fontWeight: "600",
    color: colors.muted,
    textTransform: "uppercase",
  },
  scheduleNextBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.primary,
    backgroundColor: colors.card,
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  scheduleNextText: {
    fontSize: 12,
    fontWeight: "700",
    color: colors.primary,
  },
});
