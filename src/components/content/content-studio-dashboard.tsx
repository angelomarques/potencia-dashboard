"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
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
  computeEngagementRatePercent,
  dedupeLatestInsights,
} from "@/lib/content/insights";
import { isItemInFeedFilter } from "@/lib/content/studio-feed";
import {
  GENERATOR_TOOLS,
  GENERATOR_TOOL_META,
  isScheduledStatus,
  SOCIAL_PLATFORMS,
  SOCIAL_PLATFORM_META,
  type ContentInsight,
  type ContentItem,
  type ContentItemWithStats,
  type ContentReviewMessage,
  type ContentStatus,
  type CreateContentItemInput,
  type CreateInsightInput,
  type GeneratorTool,
  type SocialPlatform,
  type UpdateContentItemInput,
} from "@/lib/content/types";
import type {
  UrgencyLevel,
  UrgentCreationCandidate,
} from "@/lib/content/urgent";
import type { ContentProjectOption } from "@/lib/content/repo";
import { ContentBoardView } from "./content-board-view";
import { ContentCalendarView } from "./content-calendar-view";
import { ContentFeedView } from "./content-feed-view";
import { ContentInsightsView } from "./content-insights-view";
import { ContentItemDialog } from "./content-item-dialog";
import { ContentMcpDialog } from "./content-mcp-dialog";
import { ContentReviewSheet } from "./content-review-sheet";
import {
  AlertTriangle,
  BarChart3,
  Calendar,
  CalendarCheck2,
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  Clapperboard,
  FileText,
  Flame,
  FolderGit2,
  Kanban,
  Layers,
  Loader2,
  PlayCircle,
  PlaySquare,
  Plus,
  RefreshCw,
  Search,
  Send,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";

const URGENCY_BADGE_CLASSES: Record<UrgencyLevel, string> = {
  critical:
    "border-rose-500/40 bg-rose-500/15 text-rose-700 dark:text-rose-300 font-semibold",
  high: "border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300 font-medium",
  normal:
    "border-sky-500/35 bg-sky-500/10 text-sky-700 dark:text-sky-300",
};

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

function mergeItemWithStats(
  prev: ContentItemWithStats | undefined,
  next: ContentItem & Partial<ContentItemWithStats>,
): ContentItemWithStats {
  return {
    ...next,
    openFixCount: next.openFixCount ?? prev?.openFixCount ?? 0,
    messageCount: next.messageCount ?? prev?.messageCount ?? 0,
    attachmentCount: next.attachmentCount ?? prev?.attachmentCount ?? 0,
    latestViews: next.latestViews ?? prev?.latestViews ?? 0,
    latestLikes: next.latestLikes ?? prev?.latestLikes ?? 0,
    latestEngagementRate:
      next.latestEngagementRate ?? prev?.latestEngagementRate ?? 0,
  };
}

function recalculateItemInsightStats(
  item: ContentItemWithStats,
  allInsights: ContentInsight[],
): ContentItemWithStats {
  const itemInsights = allInsights.filter(
    (ins) => ins.contentItemId === item.id,
  );
  const latest = dedupeLatestInsights(itemInsights);
  let views = 0;
  let likes = 0;
  let comments = 0;
  let shares = 0;
  let saves = 0;
  for (const snap of latest) {
    views += snap.views;
    likes += snap.likes;
    comments += snap.comments;
    shares += snap.shares;
    saves += snap.saves;
  }
  return {
    ...item,
    latestViews: views,
    latestLikes: likes,
    latestEngagementRate: computeEngagementRatePercent({
      views,
      likes,
      comments,
      shares,
      saves,
    }),
  };
}

interface ContentStudioDashboardProps {
  initialStorageConfigured: boolean;
  initialR2Configured?: boolean;
  initialProjects: ContentProjectOption[];
  initialItems: ContentItemWithStats[];
  initialInsights: ContentInsight[];
  initialProjectFrequencies?: ProjectPostingFrequency[];
  initialProjectFilter?: string;
  initialTab?: "board" | "feed" | "calendar" | "insights";
}

export function ContentStudioDashboard({
  initialStorageConfigured,
  initialR2Configured = false,
  initialProjects,
  initialItems,
  initialInsights,
  initialProjectFrequencies = [],
  initialProjectFilter = "all",
  initialTab = "calendar",
}: ContentStudioDashboardProps) {
  const [items, setItems] = useState<ContentItemWithStats[]>(initialItems);
  const [insights, setInsights] = useState<ContentInsight[]>(initialInsights);
  const [projects, setProjects] =
    useState<ContentProjectOption[]>(initialProjects);
  const [projectFrequencies, setProjectFrequencies] = useState<
    ProjectPostingFrequency[]
  >(initialProjectFrequencies);
  const [nowMs] = useState<number>(() => Date.now());

  // Filters & view state
  const [projectFilter, setProjectFilter] = useState<string>(
    initialProjectFilter || "all",
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [platformFilter, setPlatformFilter] = useState<SocialPlatform | "all">(
    "all",
  );
  const [toolFilter, setToolFilter] = useState<GeneratorTool | "all">("all");
  const [activeTab, setActiveTab] = useState<
    "board" | "feed" | "calendar" | "insights"
  >(initialTab);
  const [dailyTarget, setDailyTarget] = useState<number>(1);
  const [refreshing, setRefreshing] = useState(false);

  // Dialog & review sheet state
  const [itemDialogOpen, setItemDialogOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<ContentItemWithStats | null>(
    null,
  );
  const [prefilledScheduledFor, setPrefilledScheduledFor] = useState<
    number | null
  >(null);
  const [prefilledStatus, setPrefilledStatus] = useState<ContentStatus | null>(
    null,
  );
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);

  // Urgent to Create state (mirrors mobile Studio top banner & modal)
  const [urgentOpen, setUrgentOpen] = useState(false);
  const [urgentRefreshKey, setUrgentRefreshKey] = useState(0);
  const [urgentLoadedKey, setUrgentLoadedKey] = useState<string | null>(null);
  const [urgentError, setUrgentError] = useState<string | null>(null);
  const [urgentCandidates, setUrgentCandidates] = useState<
    UrgentCreationCandidate[]
  >([]);
  const [urgentNotes, setUrgentNotes] = useState("");
  const [pushingSlug, setPushingSlug] = useState<string | null>(null);

  const todayIso = useMemo(() => {
    const d = new Date(nowMs);
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }, [nowMs]);

  const projectNameBySlug = useMemo(
    () => new Map(projects.map((p) => [p.slug, p.name])),
    [projects],
  );

  // Project-scoped items (used for KPIs, Calendar, and Insights)
  const projectScopedItems = useMemo(
    () =>
      items.filter(
        (item) =>
          projectFilter === "all" || item.projectSlug === projectFilter,
      ),
    [items, projectFilter],
  );

  const projectScopedInsights = useMemo(() => {
    const allowedIds = new Set(projectScopedItems.map((i) => i.id));
    return insights.filter((ins) => allowedIds.has(ins.contentItemId));
  }, [projectScopedItems, insights]);

  const projectScopedFrequencies = useMemo(
    () =>
      projectFilter === "all"
        ? projectFrequencies
        : projectFrequencies.filter((f) => f.projectSlug === projectFilter),
    [projectFrequencies, projectFilter],
  );

  const pendingVideosCount = useMemo(
    () =>
      projectScopedItems.filter((item) => isItemInFeedFilter(item, "review"))
        .length,
    [projectScopedItems],
  );

  const urgentRequestKey = `${todayIso}|${projectFilter}|${urgentRefreshKey}`;
  const urgentLoaded =
    !initialStorageConfigured || urgentLoadedKey === urgentRequestKey;
  const urgentLoading = initialStorageConfigured && !urgentLoaded;

  const refreshUrgentCandidates = useCallback(() => {
    setUrgentRefreshKey((k) => k + 1);
  }, []);

  useEffect(() => {
    if (!initialStorageConfigured) return;

    const controller = new AbortController();
    let cancelled = false;

    const load = async () => {
      try {
        const params = new URLSearchParams({ today: todayIso });
        if (projectFilter && projectFilter !== "all") {
          params.set("projectSlug", projectFilter);
        }
        const res = await fetch(`/api/content/urgent?${params.toString()}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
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
        setUrgentError(null);
        setUrgentLoadedKey(urgentRequestKey);
      } catch (err) {
        if (cancelled || controller.signal.aborted) return;
        setUrgentError(
          err instanceof Error
            ? err.message
            : "Failed to load urgent creations",
        );
        setUrgentLoadedKey(urgentRequestKey);
      }
    };

    void load();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [initialStorageConfigured, projectFilter, todayIso, urgentRequestKey]);

  // Fully filtered items (search + platform + tool)
  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return projectScopedItems.filter((item) => {
      if (
        platformFilter !== "all" &&
        !item.targetPlatforms.includes(platformFilter)
      ) {
        return false;
      }
      if (toolFilter !== "all" && item.generatorTool !== toolFilter) {
        return false;
      }
      if (q) {
        const haystack = [
          item.title,
          item.description,
          item.caption,
          item.sourcePrompt,
          item.projectSlug,
          item.generatorTool,
          ...item.tags,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [projectScopedItems, platformFilter, toolFilter, searchQuery]);

  // KPI metrics
  const kpis = useMemo(() => {
    const d = new Date(nowMs);
    const { startDate, endDate } = getMonthRange(
      d.getFullYear(),
      d.getMonth() + 1,
    );
    const projectNames = Object.fromEntries(projectNameBySlug);
    const monthCalendar = buildScheduleCalendar({
      items: projectScopedItems,
      startDate,
      endDate,
      dailyTarget,
      projectFrequencies: projectScopedFrequencies,
      projectNames,
    });

    let inReviewCount = 0;
    let openFixCount = 0;
    let readyUnscheduledCount = 0;
    let scheduledCount = 0;
    let postedCount = 0;

    for (const item of projectScopedItems) {
      if (item.status === "in_review" || item.status === "changes_requested") {
        inReviewCount++;
      }
      openFixCount += item.openFixCount;
      if (item.status === "ready" && item.scheduledFor == null) {
        readyUnscheduledCount++;
      }
      if (isScheduledStatus(item.status)) {
        scheduledCount++;
      }
      if (item.status === "posted") {
        postedCount++;
      }
    }

    return {
      totalItems: projectScopedItems.length,
      inReviewCount,
      openFixCount,
      readyUnscheduledCount,
      scheduledCount,
      postedCount,
      missingDaysThisMonth: monthCalendar.missingDays,
      totalDaysThisMonth: monthCalendar.totalDays,
      activeFrequencyRuleCount: monthCalendar.projectFrequencies.length,
    };
  }, [
    projectScopedItems,
    projectScopedFrequencies,
    projectNameBySlug,
    nowMs,
    dailyTarget,
  ]);

  const selectedItem = useMemo(
    () => items.find((i) => i.id === selectedItemId) ?? null,
    [items, selectedItemId],
  );

  // Handlers
  const syncContentStudio = useCallback(
    async ({ silent = false }: { silent?: boolean } = {}) => {
      if (!initialStorageConfigured) return;
      if (!silent) setRefreshing(true);
      try {
        const [contentRes, insightsRes, frequenciesRes] = await Promise.all([
          fetch("/api/content", { cache: "no-store" }),
          fetch("/api/content/insights", { cache: "no-store" }),
          fetch("/api/content/frequencies", { cache: "no-store" }),
        ]);
        const contentData = await contentRes.json().catch(() => ({}));
        if (!contentRes.ok) {
          throw new Error(contentData?.error || "Failed to refresh content");
        }
        const insightsData = await insightsRes.json().catch(() => ({}));
        const frequenciesData = await frequenciesRes.json().catch(() => ({}));
        if (Array.isArray(contentData.items)) setItems(contentData.items);
        if (Array.isArray(contentData.projects))
          setProjects(contentData.projects);
        if (insightsRes.ok && Array.isArray(insightsData.insights)) {
          setInsights(insightsData.insights);
        }
        if (frequenciesRes.ok && Array.isArray(frequenciesData.frequencies)) {
          setProjectFrequencies(
            frequenciesData.frequencies as ProjectPostingFrequency[],
          );
        }
        refreshUrgentCandidates();
        if (!silent) toast.success("Content Studio synced");
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Failed to refresh");
      } finally {
        if (!silent) setRefreshing(false);
      }
    },
    [initialStorageConfigured, refreshUrgentCandidates],
  );

  const handleRefresh = () => syncContentStudio();

  const handleUrgentOpenChange = (open: boolean) => {
    setUrgentOpen(open);
    if (open) {
      refreshUrgentCandidates();
    }
  };

  const handlePushUrgentIdea = async (candidate: UrgentCreationCandidate) => {
    if (!initialStorageConfigured || pushingSlug) return;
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
      refreshUrgentCandidates();
      await syncContentStudio({ silent: true });
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to queue video idea",
      );
    } finally {
      setPushingSlug(null);
    }
  };

  const handleCreateItem = async (input: CreateContentItemInput) => {
    const res = await fetch("/api/content", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = data?.error || "Failed to create content item";
      toast.error(msg);
      throw new Error(msg);
    }
    const created = mergeItemWithStats(undefined, data.item);
    setItems((prev) => [created, ...prev]);
    toast.success(`Added "${created.title}"`);
  };

  const handleUpdateItem = async (
    id: string,
    input: UpdateContentItemInput,
  ): Promise<ContentItem> => {
    const res = await fetch(`/api/content/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = data?.error || "Failed to update content item";
      toast.error(msg);
      throw new Error(msg);
    }
    const updated = data.item as ContentItem;
    setItems((prev) =>
      prev.map((item) =>
        item.id === id ? mergeItemWithStats(item, updated) : item,
      ),
    );
    toast.success("Content item updated");
    return updated;
  };

  const handleQuickStatusChange = async (
    id: string,
    nextStatus: ContentStatus,
  ) => {
    const existing = items.find((i) => i.id === id);
    const prevItems = items;
    setItems((curr) =>
      curr.map((item) =>
        item.id === id ? { ...item, status: nextStatus } : item,
      ),
    );

    try {
      const payload: UpdateContentItemInput = {
        status: nextStatus,
        ...(nextStatus === "posted" && !existing?.publishedAt
          ? { publishedAt: Date.now() }
          : {}),
      };
      const res = await fetch(`/api/content/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || "Failed to update status");
      }
      setItems((curr) =>
        curr.map((item) =>
          item.id === id ? mergeItemWithStats(item, data.item) : item,
        ),
      );
      const hadR2Media = Boolean(
        existing?.r2Key || existing?.mediaUrl?.startsWith("/api/content/media"),
      );
      toast.success(
        nextStatus === "scheduled_native" && hadR2Media
          ? "Scheduled (Native) — R2 media deleted"
          : "Status updated",
      );
    } catch (err) {
      setItems(prevItems);
      toast.error(
        err instanceof Error ? err.message : "Failed to update status",
      );
    }
  };

  const handleScheduleItem = async (itemId: string, scheduledFor: number) => {
    await handleUpdateItem(itemId, {
      scheduledFor,
      status: "scheduled",
    });
  };

  const handleSaveProjectFrequency = async (input: {
    projectSlug: string;
    targetCount: number;
    period: PostingFrequencyPeriod;
  }) => {
    const res = await fetch("/api/content/frequencies", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = data?.error || "Failed to update posting frequency";
      toast.error(msg);
      throw new Error(msg);
    }
    if (Array.isArray(data.frequencies)) {
      setProjectFrequencies(data.frequencies as ProjectPostingFrequency[]);
    }
    const label =
      projectNameBySlug.get(input.projectSlug) ?? input.projectSlug;
    toast.success(
      input.targetCount === 0
        ? `Removed posting target for ${label}`
        : `Updated ${label} to ${input.targetCount} / ${input.period}`,
    );
    refreshUrgentCandidates();
  };

  const handleDeleteItem = async (id: string) => {
    const res = await fetch(`/api/content/${id}`, {
      method: "DELETE",
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      const msg = data?.error || "Failed to delete content item";
      toast.error(msg);
      throw new Error(msg);
    }
    setItems((prev) => prev.filter((item) => item.id !== id));
    setInsights((prev) => prev.filter((ins) => ins.contentItemId !== id));
    if (selectedItemId === id) {
      setSelectedItemId(null);
    }
    toast.success("Content item deleted");
  };

  const handleSyncItemFromReview = (
    updatedItem: ContentItem,
    nextMessages: ContentReviewMessage[],
    nextItemInsights: ContentInsight[],
  ) => {
    const openFixCount = nextMessages.filter(
      (m) => m.kind === "change_request" && m.status === "open",
    ).length;
    const messageCount = nextMessages.length;

    setItems((prev) =>
      prev.map((item) => {
        if (item.id !== updatedItem.id) return item;
        const merged = mergeItemWithStats(item, {
          ...updatedItem,
          openFixCount,
          messageCount,
        });
        return recalculateItemInsightStats(merged, nextItemInsights);
      }),
    );
  };

  const handleItemUpdatedFromFeed = useCallback(
    (updatedItem: ContentItem, message?: ContentReviewMessage) => {
      setItems((prev) =>
        prev.map((item) => {
          if (item.id !== updatedItem.id) return item;
          const messageCount = item.messageCount + (message ? 1 : 0);
          const openFixCount =
            item.openFixCount +
            (message &&
            message.kind === "change_request" &&
            message.status === "open"
              ? 1
              : 0);
          return mergeItemWithStats(item, {
            ...updatedItem,
            messageCount,
            openFixCount,
          });
        }),
      );
    },
    [],
  );

  const handleCreateInsight = async (
    contentItemId: string,
    payload: Omit<CreateInsightInput, "contentItemId">,
  ) => {
    const res = await fetch(`/api/content/${contentItemId}/insights`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = data?.error || "Failed to log insight";
      toast.error(msg);
      throw new Error(msg);
    }
    handleInsightCreated(data.insight as ContentInsight);
    toast.success("Insight snapshot recorded");
  };

  const handleDeleteInsight = async (
    contentItemId: string,
    insightId: string,
  ) => {
    const res = await fetch(
      `/api/content/${contentItemId}/insights/${insightId}`,
      { method: "DELETE" },
    );
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      toast.error(data?.error || "Failed to delete insight");
      return;
    }
    handleInsightDeleted(contentItemId, insightId);
    toast.success("Insight snapshot deleted");
  };

  const handleInsightCreated = (created: ContentInsight) => {
    const nextInsights = [created, ...insights];
    setInsights(nextInsights);
    setItems((prev) =>
      prev.map((item) =>
        item.id === created.contentItemId
          ? recalculateItemInsightStats(item, nextInsights)
          : item,
      ),
    );
  };

  const handleInsightDeleted = (contentItemId: string, insightId: string) => {
    const nextInsights = insights.filter((ins) => ins.id !== insightId);
    setInsights(nextInsights);
    setItems((prev) =>
      prev.map((item) =>
        item.id === contentItemId
          ? recalculateItemInsightStats(item, nextInsights)
          : item,
      ),
    );
  };

  const handleAttachmentsChanged = useCallback(
    (contentItemId: string, attachmentCount: number) => {
      setItems((prev) =>
        prev.map((item) =>
          item.id === contentItemId ? { ...item, attachmentCount } : item,
        ),
      );
    },
    [],
  );

  const openNewContentDialog = (opts?: {
    scheduledFor?: number | null;
    status?: ContentStatus | null;
  }) => {
    setEditingItem(null);
    setPrefilledScheduledFor(opts?.scheduledFor ?? null);
    setPrefilledStatus(opts?.status ?? null);
    setItemDialogOpen(true);
  };

  const topUrgent = urgentCandidates[0] ?? null;
  const topUrgentIsCritical = topUrgent?.urgencyLevel === "critical";

  return (
    <div
      className="flex-1 overflow-y-auto"
      data-testid="content-studio-dashboard"
    >
      <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-5 p-6">
        {/* Top Bar */}
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="flex items-center gap-2.5 text-2xl font-bold tracking-tight">
              <Clapperboard className="h-6 w-6 text-violet-500" />
              Content Studio
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Review pending videos, close schedule calendar gaps, and queue
              urgent creations.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 gap-1.5 text-xs"
              disabled={!initialStorageConfigured || refreshing}
              onClick={handleRefresh}
              data-testid="content-refresh-button"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
              />
              Refresh
            </Button>

            <Button
              variant="outline"
              size="sm"
              className="h-9 gap-1.5 text-xs"
              asChild
              data-testid="content-cms-link"
            >
              <Link
                href={
                  projectFilter !== "all"
                    ? `/cms?project=${encodeURIComponent(projectFilter)}`
                    : "/cms"
                }
              >
                <FileText className="h-3.5 w-3.5 text-sky-500" />
                Website CMS
              </Link>
            </Button>

            <ContentMcpDialog />

            <Button
              type="button"
              size="sm"
              className="h-9 gap-1.5 text-xs"
              disabled={!initialStorageConfigured}
              onClick={() => openNewContentDialog()}
              data-testid="new-content-button"
            >
              <Plus className="h-4 w-4" />
              New Content
            </Button>
          </div>
        </div>

        {/* Missing D1 Storage Banner */}
        {!initialStorageConfigured && (
          <div
            className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-4 text-amber-900 dark:text-amber-200"
            data-testid="content-storage-warning"
          >
            <div className="flex items-start gap-3">
              <AlertTriangle className="h-5 w-5 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
              <div className="space-y-1">
                <h2 className="text-sm font-semibold">
                  Cloudflare D1 Storage Not Configured
                </h2>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Configure{" "}
                  <code className="rounded bg-background/80 px-1.5 py-0.5 font-mono">
                    CLOUDFLARE_ACCOUNT_ID
                  </code>
                  ,{" "}
                  <code className="rounded bg-background/80 px-1.5 py-0.5 font-mono">
                    D1_DATABASE_ID
                  </code>
                  , and{" "}
                  <code className="rounded bg-background/80 px-1.5 py-0.5 font-mono">
                    CLOUDFLARE_API_TOKEN
                  </code>{" "}
                  in your environment to persist content items, review clips,
                  and social insights.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Mobile-Parity Quick Action Banners: Pending Videos + Urgent to Create */}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <button
            type="button"
            onClick={() => setActiveTab("feed")}
            data-testid="studio-open-pending-videos"
            className={`group flex items-center gap-3.5 rounded-xl border bg-card p-4 text-left transition-all hover:border-primary/50 hover:shadow-sm cursor-pointer ${
              activeTab === "feed"
                ? "border-primary ring-1 ring-primary/30"
                : "border-border/70"
            }`}
          >
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <PlayCircle className="h-6 w-6" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold text-foreground">
                  Pending Videos
                </span>
                <Badge
                  variant="outline"
                  className={`h-5 px-2 text-[11px] font-semibold ${
                    pendingVideosCount > 0
                      ? "border-primary/40 bg-primary/10 text-primary"
                      : "border-border text-muted-foreground"
                  }`}
                >
                  {pendingVideosCount > 0
                    ? `${pendingVideosCount} to review`
                    : "All caught up"}
                </Badge>
              </div>
              <p className="mt-0.5 truncate text-xs text-muted-foreground">
                Review, like, edit, or inspect video info
              </p>
            </div>
            <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
          </button>

          <button
            type="button"
            onClick={() => handleUrgentOpenChange(true)}
            data-testid="studio-urgent-button"
            className={`group flex items-center gap-3.5 rounded-xl border bg-card p-4 text-left transition-all hover:shadow-sm cursor-pointer ${
              topUrgent
                ? topUrgentIsCritical
                  ? "border-rose-500/40 bg-rose-500/[0.04] hover:border-rose-500/60"
                  : "border-amber-500/40 bg-amber-500/[0.04] hover:border-amber-500/60"
                : "border-emerald-500/35 bg-emerald-500/[0.03] hover:border-emerald-500/55"
            }`}
          >
            <div
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${
                topUrgent
                  ? topUrgentIsCritical
                    ? "bg-rose-500/15 text-rose-600 dark:text-rose-400"
                    : "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                  : "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
              }`}
            >
              {topUrgent ? (
                <Flame className="h-5 w-5" />
              ) : (
                <CheckCircle2 className="h-5 w-5" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold text-foreground">
                  Urgent to Create
                </span>
                {urgentLoaded && (
                  <Badge
                    variant="outline"
                    className={`h-5 px-2 text-[11px] font-semibold ${
                      topUrgent
                        ? topUrgentIsCritical
                          ? "border-rose-500/40 bg-rose-500/15 text-rose-700 dark:text-rose-300"
                          : "border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300"
                        : "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                    }`}
                  >
                    {urgentCandidates.length > 0
                      ? `${urgentCandidates.length} ${
                          urgentCandidates.length === 1 ? "project" : "projects"
                        }`
                      : "Caught up"}
                  </Badge>
                )}
              </div>
              <p className="mt-0.5 truncate text-xs text-muted-foreground">
                {topUrgent
                  ? `#1: ${topUrgent.projectName} · ${formatUrgentDueLabel(topUrgent)}`
                  : urgentLoaded
                    ? "All posting targets covered for 14 days"
                    : "Checking upcoming posting targets..."}
              </p>
            </div>
            <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
          </button>
        </div>

        {/* 6 KPI Cards */}
        <div
          className="grid gap-3 grid-cols-2 sm:grid-cols-3 xl:grid-cols-6"
          data-testid="content-kpi-strip"
        >
          <Card className="border-border/70">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-muted-foreground">
                  Total Items
                </span>
                <Layers className="h-4 w-4 text-primary" />
              </div>
              <p
                className="mt-2 text-2xl font-bold tracking-tight tabular-nums"
                data-testid="kpi-total-items"
              >
                {kpis.totalItems}
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                Across selected project scope
              </p>
            </CardContent>
          </Card>

          <Card className="border-border/70">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-muted-foreground">
                  In Review / Open Fixes
                </span>
                <AlertTriangle className="h-4 w-4 text-rose-500" />
              </div>
              <div className="mt-2 flex items-baseline gap-2">
                <span
                  className="text-2xl font-bold tracking-tight tabular-nums"
                  data-testid="kpi-in-review"
                >
                  {kpis.inReviewCount}
                </span>
                <Badge
                  variant="outline"
                  className={`text-[10px] h-5 px-1.5 ${
                    kpis.openFixCount > 0
                      ? "border-rose-500/40 bg-rose-500/15 text-rose-700 dark:text-rose-300"
                      : "text-muted-foreground"
                  }`}
                >
                  {kpis.openFixCount}{" "}
                  {kpis.openFixCount === 1 ? "fix" : "fixes"}
                </Badge>
              </div>
              <p className="mt-1 text-[11px] text-muted-foreground">
                Active review &amp; change requests
              </p>
            </CardContent>
          </Card>

          <Card className="border-border/70">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-muted-foreground">
                  Ready (Unscheduled)
                </span>
                <CheckCircle2 className="h-4 w-4 text-emerald-500" />
              </div>
              <p
                className="mt-2 text-2xl font-bold tracking-tight tabular-nums"
                data-testid="kpi-ready-unscheduled"
              >
                {kpis.readyUnscheduledCount}
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                Approved and awaiting date slot
              </p>
            </CardContent>
          </Card>

          <Card className="border-border/70">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-muted-foreground">
                  Scheduled
                </span>
                <CalendarClock className="h-4 w-4 text-violet-500" />
              </div>
              <p
                className="mt-2 text-2xl font-bold tracking-tight tabular-nums"
                data-testid="kpi-scheduled"
              >
                {kpis.scheduledCount}
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                Assigned on publish calendar
              </p>
            </CardContent>
          </Card>

          <Card className="border-border/70">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-muted-foreground">
                  Posted
                </span>
                <CalendarCheck2 className="h-4 w-4 text-teal-500" />
              </div>
              <p
                className="mt-2 text-2xl font-bold tracking-tight tabular-nums"
                data-testid="kpi-posted"
              >
                {kpis.postedCount}
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                Published &amp; tracking metrics
              </p>
            </CardContent>
          </Card>

          <Card
            className="border-border/70 cursor-pointer hover:border-primary/40 transition-colors"
            onClick={() => setActiveTab("calendar")}
          >
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-muted-foreground">
                  Missing Days (Month)
                </span>
                <Calendar className="h-4 w-4 text-amber-500" />
              </div>
              <div className="mt-2 flex items-baseline gap-2">
                <span
                  className={`text-2xl font-bold tracking-tight tabular-nums ${
                    kpis.missingDaysThisMonth > 0
                      ? "text-amber-600 dark:text-amber-400"
                      : "text-emerald-600 dark:text-emerald-400"
                  }`}
                  data-testid="kpi-missing-days"
                >
                  {kpis.missingDaysThisMonth}
                </span>
                <span className="text-xs text-muted-foreground">
                  / {kpis.totalDaysThisMonth} days
                </span>
              </div>
              <p className="mt-1 text-[11px] text-muted-foreground">
                {kpis.activeFrequencyRuleCount > 0
                  ? `${kpis.activeFrequencyRuleCount} active ${kpis.activeFrequencyRuleCount === 1 ? "rule" : "rules"} · Click to open calendar`
                  : `Target ${dailyTarget}/day · Click to open calendar`}
              </p>
            </CardContent>
          </Card>
        </div>

        {/* Filter Bar & View Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/70 bg-card p-3">
          <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[260px]">
            {/* Search Input */}
            <div className="relative flex-1 min-w-[190px] max-w-xs">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                placeholder="Search title, prompt, tag..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="h-8 pl-8 text-xs"
                data-testid="content-search-input"
              />
            </div>

            {/* Project Filter */}
            <div className="flex items-center gap-1.5">
              <FolderGit2 className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
              <Select value={projectFilter} onValueChange={setProjectFilter}>
                <SelectTrigger
                  className="h-8 w-[155px] text-xs"
                  data-testid="content-project-filter"
                >
                  <SelectValue placeholder="All projects" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All projects</SelectItem>
                  {projects.map((p) => (
                    <SelectItem key={p.slug} value={p.slug}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Platform Filter */}
            <Select
              value={platformFilter}
              onValueChange={(v) =>
                setPlatformFilter(v as SocialPlatform | "all")
              }
            >
              <SelectTrigger
                className="h-8 w-[140px] text-xs"
                data-testid="content-platform-filter"
              >
                <SelectValue placeholder="All platforms" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All platforms</SelectItem>
                {SOCIAL_PLATFORMS.map((p) => (
                  <SelectItem key={p} value={p}>
                    {SOCIAL_PLATFORM_META[p].label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            {/* Generator Tool Filter */}
            <div className="flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
              <Select
                value={toolFilter}
                onValueChange={(v) => setToolFilter(v as GeneratorTool | "all")}
              >
                <SelectTrigger
                  className="h-8 w-[140px] text-xs"
                  data-testid="content-tool-filter"
                >
                  <SelectValue placeholder="All tools" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All tools</SelectItem>
                  {GENERATOR_TOOLS.map((gt) => (
                    <SelectItem key={gt} value={gt}>
                      {GENERATOR_TOOL_META[gt].label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* View Switcher Tabs */}
          <div className="flex items-center gap-1 rounded-md border border-border/70 bg-muted/40 p-0.5">
            <Button
              type="button"
              variant={activeTab === "calendar" ? "default" : "ghost"}
              size="sm"
              className="h-7 px-2.5 text-xs gap-1.5"
              onClick={() => setActiveTab("calendar")}
              data-testid="content-tab-calendar"
            >
              <Calendar className="h-3.5 w-3.5" />
              Schedule Calendar
            </Button>
            <Button
              type="button"
              variant={activeTab === "feed" ? "default" : "ghost"}
              size="sm"
              className="h-7 px-2.5 text-xs gap-1.5"
              onClick={() => setActiveTab("feed")}
              data-testid="content-tab-feed"
            >
              <PlaySquare className="h-3.5 w-3.5" />
              Pending Videos
              {pendingVideosCount > 0 && (
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none tabular-nums ${
                    activeTab === "feed"
                      ? "bg-primary-foreground/20 text-primary-foreground"
                      : "bg-primary/15 text-primary"
                  }`}
                >
                  {pendingVideosCount}
                </span>
              )}
            </Button>
            <Button
              type="button"
              variant={activeTab === "board" ? "default" : "ghost"}
              size="sm"
              className="h-7 px-2.5 text-xs gap-1.5"
              onClick={() => setActiveTab("board")}
              data-testid="content-tab-board"
            >
              <Kanban className="h-3.5 w-3.5" />
              Board ({filteredItems.length})
            </Button>
            <Button
              type="button"
              variant={activeTab === "insights" ? "default" : "ghost"}
              size="sm"
              className="h-7 px-2.5 text-xs gap-1.5"
              onClick={() => setActiveTab("insights")}
              data-testid="content-tab-insights"
            >
              <BarChart3 className="h-3.5 w-3.5" />
              Insights ({projectScopedInsights.length})
            </Button>
          </div>
        </div>

        {/* Active View */}
        {activeTab === "board" ? (
          <ContentBoardView
            items={filteredItems}
            projects={projects}
            storageConfigured={initialStorageConfigured}
            onSelectItem={(id) => setSelectedItemId(id)}
            onQuickStatusChange={handleQuickStatusChange}
            onNewContentForStatus={(status) => openNewContentDialog({ status })}
          />
        ) : activeTab === "feed" ? (
          <ContentFeedView
            storageConfigured={initialStorageConfigured}
            projectFilter={projectFilter}
            onBackToCalendar={() => setActiveTab("calendar")}
            onOpenFullReview={(id) => setSelectedItemId(id)}
            onItemUpdated={handleItemUpdatedFromFeed}
          />
        ) : activeTab === "calendar" ? (
          <ContentCalendarView
            items={filteredItems}
            projects={projects}
            storageConfigured={initialStorageConfigured}
            dailyTarget={dailyTarget}
            nowMs={nowMs}
            projectFilter={projectFilter}
            onProjectFilterChange={setProjectFilter}
            projectFrequencies={projectScopedFrequencies}
            allProjectFrequencies={projectFrequencies}
            onDailyTargetChange={setDailyTarget}
            onSelectItem={(id) => setSelectedItemId(id)}
            onScheduleItem={handleScheduleItem}
            onCreateForDate={(scheduledForMs) =>
              openNewContentDialog({
                scheduledFor: scheduledForMs,
                status: "scheduled",
              })
            }
            onSaveProjectFrequency={handleSaveProjectFrequency}
            onOpenUrgent={() => handleUrgentOpenChange(true)}
          />
        ) : (
          <ContentInsightsView
            items={projectScopedItems}
            insights={projectScopedInsights}
            storageConfigured={initialStorageConfigured}
            onSelectItem={(id) => setSelectedItemId(id)}
            onCreateInsight={handleCreateInsight}
            onDeleteInsight={handleDeleteInsight}
          />
        )}
      </div>

      {/* Urgent to Create Dialog (shared by top banner and calendar button) */}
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
              disabled={!initialStorageConfigured || pushingSlug !== null}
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
                  className="h-7 shrink-0 px-2.5 text-xs"
                  onClick={refreshUrgentCandidates}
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
                            {formatUrgentPillLabel(c.daysUntilDue)}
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
                        disabled={!initialStorageConfigured || pushingSlug !== null}
                        onClick={() => void handlePushUrgentIdea(c)}
                        className="h-8 shrink-0 gap-1.5 px-3 text-xs"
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

      {/* Create / Edit Content Item Dialog */}
      <ContentItemDialog
        open={itemDialogOpen}
        onOpenChange={setItemDialogOpen}
        projects={projects}
        defaultProjectSlug={projectFilter}
        prefilledScheduledFor={prefilledScheduledFor}
        prefilledStatus={prefilledStatus}
        item={editingItem}
        r2Configured={initialR2Configured}
        onCreate={handleCreateItem}
        onUpdate={async (id, input) => {
          await handleUpdateItem(id, input);
        }}
      />

      {/* Media Preview, Clip Review Chat & Item Insights Slide-Over Sheet */}
      <ContentReviewSheet
        open={Boolean(selectedItem)}
        onOpenChange={(open) => {
          if (!open) setSelectedItemId(null);
        }}
        item={selectedItem}
        projectLabel={
          selectedItem
            ? (projectNameBySlug.get(selectedItem.projectSlug) ??
              selectedItem.projectSlug)
            : ""
        }
        r2Configured={initialR2Configured}
        onEditItem={(itemToEdit) => {
          setEditingItem(itemToEdit);
          setPrefilledScheduledFor(null);
          setPrefilledStatus(null);
          setItemDialogOpen(true);
        }}
        onUpdateItem={handleUpdateItem}
        onDeleteItem={handleDeleteItem}
        onSyncItemFromReview={handleSyncItemFromReview}
        onInsightCreated={handleInsightCreated}
        onInsightDeleted={handleInsightDeleted}
        onAttachmentsChanged={handleAttachmentsChanged}
      />
    </div>
  );
}
