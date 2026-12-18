"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowDownRight,
  ArrowUp,
  ArrowUpDown,
  ArrowUpRight,
  Bot,
  Calendar,
  ExternalLink,
  FolderKanban,
  Heart,
  Layers,
  Loader2,
  MessageSquare,
  Pencil,
  Plus,
  Search,
  Share2,
  Bookmark,
  Trash2,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  InfiniteScrollSentinel,
  type PaginatedFeedStatus,
} from "@/components/ui/infinite-scroll-sentinel";
import { Input } from "@/components/ui/input";
import {
  formatCompactNumber,
  formatCtrBps,
  formatSignedCompactNumber,
  formatUsdCents,
  formatWatchTime,
  PLATFORM_META,
} from "@/lib/analytics/platforms";
import {
  ANALYTICS_CONTENT_PAGE_SIZE,
  CONTENT_TYPES,
  DATE_RANGES,
  SOCIAL_PLATFORMS,
  type AccountSummaryRow,
  type AnalyticsContentSortKey,
  type AnalyticsKpiCard,
  type AnalyticsProjectOption,
  type AnalyticsQuery,
  type AnalyticsRange,
  type AnalyticsScreen,
  type ContentType,
  type KpiMetricKey,
  type SocialAccount,
  type SocialPlatform,
  type TopContentRow,
} from "@/lib/analytics/types";
import { cn } from "@/lib/utils";
import { AccountDialog } from "./account-dialog";
import { McpSetupDialog } from "./mcp-setup-dialog";
import { SnapshotDialog } from "./snapshot-dialog";
import { StudioChart } from "./studio-chart";

interface AnalyticsDashboardProps {
  initial: AnalyticsScreen;
  hasExplicitAsOf?: boolean;
}

type StudioTab = "overview" | "content" | "accounts";

const RANGE_LABELS: Record<AnalyticsRange, string> = {
  "7d": "7D",
  "28d": "28D",
  "90d": "90D",
  "365d": "365D",
  all: "All",
};

const CONTENT_TYPE_LABELS: Record<ContentType, string> = {
  video: "Video",
  short: "Short",
  reel: "Reel",
  post: "Post",
  story: "Story",
  broadcast: "Broadcast",
  status: "Status",
  live: "Live",
  other: "Other",
};

function formatWindowDate(isoDate: string): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

function formatSyncTimestamp(ms: number | null): string {
  if (!ms) return "No sync recorded";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
    timeZoneName: "short",
  }).format(new Date(ms));
}

function audienceLabelFor(platform: SocialPlatform | "all"): string {
  if (platform === "all") return "Total Audience";
  return PLATFORM_META[platform].audienceLabel;
}

function DeltaBadge({ kpi }: { kpi: AnalyticsKpiCard }) {
  if (kpi.deltaPct === null) {
    return (
      <span className="inline-flex items-center rounded-md border border-border/70 bg-muted/50 px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
        —
      </span>
    );
  }
  const positive = kpi.deltaPct > 0;
  const negative = kpi.deltaPct < 0;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5 rounded-md border px-1.5 py-0.5 text-[11px] font-semibold tabular-nums",
        positive &&
          "border-emerald-500/25 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
        negative &&
          "border-rose-500/25 bg-rose-500/12 text-rose-700 dark:text-rose-300",
        !positive &&
          !negative &&
          "border-border/70 bg-muted/50 text-muted-foreground",
      )}
    >
      {positive ? <ArrowUpRight className="h-3 w-3" /> : null}
      {negative ? <ArrowDownRight className="h-3 w-3" /> : null}
      {kpi.formattedDelta}
    </span>
  );
}

function PlatformBadge({ platform }: { platform: SocialPlatform }) {
  const meta = PLATFORM_META[platform];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-medium",
        meta.badgeClass,
      )}
    >
      <span className={cn("h-1.5 w-1.5 rounded-full", meta.dotClass)} />
      {meta.label}
    </span>
  );
}

function ProjectBadge({
  slug,
  projectNameBySlug,
}: {
  slug: string | null;
  projectNameBySlug: Map<string, string>;
}) {
  if (!slug) {
    return (
      <span className="inline-flex items-center rounded-md border border-border/70 bg-muted/40 px-2 py-0.5 text-[11px] text-muted-foreground">
        General
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-md border border-border/80 bg-secondary/70 px-2 py-0.5 text-[11px] font-medium text-secondary-foreground">
      <FolderKanban className="h-3 w-3 text-muted-foreground" />
      {projectNameBySlug.get(slug) ?? slug}
    </span>
  );
}

export function AnalyticsDashboard({
  initial,
  hasExplicitAsOf = false,
}: AnalyticsDashboardProps) {
  const router = useRouter();
  const [overrideState, setOverrideState] = useState<{
    base: AnalyticsScreen;
    current: AnalyticsScreen;
  } | null>(null);
  const [activeTab, setActiveTab] = useState<StudioTab>("overview");
  const [selectedMetric, setSelectedMetric] = useState<KpiMetricKey>(
    initial.report.kpis[0]?.key ?? "views",
  );
  const [loading, setLoading] = useState(false);

  // Dialog states
  const [accountDialogOpen, setAccountDialogOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<SocialAccount | null>(null);
  const [snapshotDialogOpen, setSnapshotDialogOpen] = useState(false);
  const [snapshotAccountId, setSnapshotAccountId] = useState<string | null>(null);
  const [mcpDialogOpen, setMcpDialogOpen] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Content tab filter/sort & paginated feed states
  const [contentSearch, setContentSearch] = useState("");
  const [debouncedContentSearch, setDebouncedContentSearch] = useState("");
  const [contentTypeFilter, setContentTypeFilter] = useState<ContentType | "all">("all");
  const [contentSortKey, setContentSortKey] = useState<AnalyticsContentSortKey>("views");
  const [contentSortDir, setContentSortDir] = useState<"asc" | "desc">("desc");
  const [contentFeed, setContentFeed] = useState<{
    baseScreen: AnalyticsScreen;
    rows: TopContentRow[];
    total: number;
    hasMore: boolean;
    status: PaginatedFeedStatus;
  } | null>(null);

  const requestSeqRef = useRef(0);
  const contentAbortRef = useRef<AbortController | null>(null);
  const contentRequestSeqRef = useRef(0);
  const failedContentFetchModeRef = useRef<"reload" | "load-more">("load-more");

  const screen = overrideState?.base === initial ? overrideState.current : initial;
  const { report, accounts, projects, storageConfigured } = screen;
  const { query, window: reportWindow, overview } = report;

  const hasLocalContentFilters =
    debouncedContentSearch.trim().length > 0 ||
    contentTypeFilter !== "all" ||
    contentSortKey !== "views" ||
    contentSortDir !== "desc";

  const activeFeed =
    contentFeed && (contentFeed.baseScreen === screen || hasLocalContentFilters)
      ? contentFeed
      : null;
  const contentRows = activeFeed ? activeFeed.rows : report.topContent;
  const contentTotal = activeFeed ? activeFeed.total : screen.contentTotal;
  const contentHasMore = activeFeed ? activeFeed.hasMore : screen.contentHasMore;
  const contentStatus: PaginatedFeedStatus = activeFeed
    ? activeFeed.status
    : { kind: "idle" };

  const activeMetric = report.kpis.some((kpi) => kpi.key === selectedMetric)
    ? selectedMetric
    : (report.kpis[0]?.key ?? "views");

  const activeAccentHex =
    query.platform === "all" ? "#16a34a" : PLATFORM_META[query.platform].accentHex;

  const projectOptions = useMemo<AnalyticsProjectOption[]>(() => {
    const map = new Map<string, AnalyticsProjectOption>();
    for (const proj of projects) {
      map.set(proj.slug, proj);
    }
    for (const acc of accounts) {
      if (acc.projectSlug && !map.has(acc.projectSlug)) {
        map.set(acc.projectSlug, { slug: acc.projectSlug, name: acc.projectSlug });
      }
    }
    return Array.from(map.values());
  }, [projects, accounts]);

  const projectNameBySlug = useMemo(() => {
    const map = new Map<string, string>();
    for (const proj of projectOptions) {
      map.set(proj.slug, proj.name);
    }
    return map;
  }, [projectOptions]);

  const accountsForProject = useMemo(
    () =>
      query.projectSlug
        ? accounts.filter((acc) => acc.projectSlug === query.projectSlug)
        : accounts,
    [accounts, query.projectSlug],
  );

  const platformCounts = useMemo(() => {
    const counts = new Map<SocialPlatform, number>();
    for (const p of SOCIAL_PLATFORMS) {
      counts.set(p, 0);
    }
    for (const acc of accountsForProject) {
      counts.set(acc.platform, (counts.get(acc.platform) ?? 0) + 1);
    }
    return counts;
  }, [accountsForProject]);

  const accountFilterOptions = useMemo(
    () =>
      accountsForProject.filter(
        (acc) => query.platform === "all" || acc.platform === query.platform,
      ),
    [accountsForProject, query.platform],
  );

  const accountById = useMemo(
    () => new Map(accounts.map((acc) => [acc.id, acc])),
    [accounts],
  );

  const buildSearchParams = useCallback(
    (next: AnalyticsQuery, includeAllForApi: boolean) => {
      const params = new URLSearchParams();
      if (includeAllForApi || next.platform !== "all") {
        params.set("platform", next.platform);
      }
      if (next.projectSlug) {
        params.set("project", next.projectSlug);
      }
      if (next.accountId) {
        params.set("account", next.accountId);
      }
      if (includeAllForApi || next.range !== "28d") {
        params.set("range", next.range);
      }
      if (includeAllForApi || hasExplicitAsOf) {
        params.set("asOf", next.asOf);
      }
      return params;
    },
    [hasExplicitAsOf],
  );

  const beginContentFeedStatus = useCallback(
    (
      baseScreen: AnalyticsScreen,
      mode: "reload" | "load-more",
      preserveExistingRows = false,
    ) => {
      setContentFeed((prev) => {
        const usePrev =
          prev !== null && (prev.baseScreen === baseScreen || preserveExistingRows);
        return {
          baseScreen,
          rows: usePrev ? prev.rows : baseScreen.report.topContent,
          total: usePrev ? prev.total : baseScreen.contentTotal,
          hasMore: usePrev ? prev.hasMore : baseScreen.contentHasMore,
          status: { kind: mode === "reload" ? "reloading" : "loading-more" },
        };
      });
    },
    [],
  );

  const fetchContentPage = useCallback(
    async ({
      targetQuery,
      baseScreen,
      search,
      contentType,
      sortBy,
      sortDir,
      offset,
      mode,
    }: {
      targetQuery: AnalyticsQuery;
      baseScreen: AnalyticsScreen;
      search: string;
      contentType: ContentType | "all";
      sortBy: AnalyticsContentSortKey;
      sortDir: "asc" | "desc";
      offset: number;
      mode: "reload" | "load-more";
    }) => {
      if (!storageConfigured) return;
      contentAbortRef.current?.abort();
      const controller = new AbortController();
      contentAbortRef.current = controller;
      const seq = ++contentRequestSeqRef.current;

      try {
        const params = new URLSearchParams();
        params.set("paginated", "1");
        params.set("limit", String(ANALYTICS_CONTENT_PAGE_SIZE));
        params.set("offset", String(offset));
        if (targetQuery.platform !== "all") {
          params.set("platform", targetQuery.platform);
        }
        if (targetQuery.projectSlug) {
          params.set("projectSlug", targetQuery.projectSlug);
        }
        if (targetQuery.accountId) {
          params.set("accountId", targetQuery.accountId);
        }
        params.set("asOf", targetQuery.asOf);
        if (contentType !== "all") {
          params.set("contentType", contentType);
        }
        const trimmedSearch = search.trim();
        if (trimmedSearch) {
          params.set("q", trimmedSearch);
        }
        params.set("sortBy", sortBy);
        params.set("sortDir", sortDir);

        const res = await fetch(`/api/analytics/content?${params.toString()}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data?.error || "Failed to load content items");
        }
        if (seq !== contentRequestSeqRef.current || controller.signal.aborted) {
          return;
        }

        const fetchedRows = Array.isArray(data?.rows)
          ? (data.rows as TopContentRow[])
          : [];
        const nextTotal =
          typeof data?.total === "number" ? data.total : fetchedRows.length;
        const nextHasMore = Boolean(data?.hasMore);

        setContentFeed((prev) => {
          const prevRows = prev ? prev.rows : baseScreen.report.topContent;
          let nextRows: TopContentRow[];
          if (mode === "reload") {
            nextRows = fetchedRows;
          } else {
            const seen = new Set(prevRows.map((row) => row.id));
            nextRows = [...prevRows];
            for (const row of fetchedRows) {
              if (!seen.has(row.id)) {
                seen.add(row.id);
                nextRows.push(row);
              }
            }
          }
          return {
            baseScreen,
            rows: nextRows,
            total: nextTotal,
            hasMore: nextHasMore,
            status: { kind: "idle" },
          };
        });
      } catch (err) {
        if (
          controller.signal.aborted ||
          (err instanceof DOMException && err.name === "AbortError")
        ) {
          return;
        }
        if (seq === contentRequestSeqRef.current) {
          failedContentFetchModeRef.current = mode;
          setContentFeed((prev) => ({
            baseScreen,
            rows: prev ? prev.rows : baseScreen.report.topContent,
            total: prev ? prev.total : baseScreen.contentTotal,
            hasMore: prev ? prev.hasMore : baseScreen.contentHasMore,
            status: {
              kind: "error",
              message:
                err instanceof Error ? err.message : "Failed to load content items",
            },
          }));
        }
      }
    },
    [storageConfigured],
  );

  const latestContentParamsRef = useRef({
    screen,
    contentSearch,
    debouncedContentSearch,
    contentTypeFilter,
    contentSortKey,
    contentSortDir,
  });

  useEffect(() => {
    latestContentParamsRef.current = {
      screen,
      contentSearch,
      debouncedContentSearch,
      contentTypeFilter,
      contentSortKey,
      contentSortDir,
    };
  }, [
    screen,
    contentSearch,
    debouncedContentSearch,
    contentTypeFilter,
    contentSortKey,
    contentSortDir,
  ]);

  useEffect(() => {
    if (contentSearch === debouncedContentSearch) return;
    const timer = window.setTimeout(() => {
      setDebouncedContentSearch(contentSearch);
      const latest = latestContentParamsRef.current;
      if (!storageConfigured) return;
      beginContentFeedStatus(latest.screen, "reload");
      void fetchContentPage({
        targetQuery: latest.screen.report.query,
        baseScreen: latest.screen,
        search: contentSearch,
        contentType: latest.contentTypeFilter,
        sortBy: latest.contentSortKey,
        sortDir: latest.contentSortDir,
        offset: 0,
        mode: "reload",
      });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [
    contentSearch,
    debouncedContentSearch,
    storageConfigured,
    beginContentFeedStatus,
    fetchContentPage,
  ]);

  useEffect(() => {
    return () => {
      contentAbortRef.current?.abort();
    };
  }, []);

  const prevInitialRef = useRef(initial);
  useEffect(() => {
    if (prevInitialRef.current === initial) return;
    prevInitialRef.current = initial;
    if (!storageConfigured) return;
    const latest = latestContentParamsRef.current;
    const hasLocal =
      latest.debouncedContentSearch.trim().length > 0 ||
      latest.contentTypeFilter !== "all" ||
      latest.contentSortKey !== "views" ||
      latest.contentSortDir !== "desc";
    if (!hasLocal) return;
    void fetchContentPage({
      targetQuery: initial.report.query,
      baseScreen: initial,
      search: latest.debouncedContentSearch,
      contentType: latest.contentTypeFilter,
      sortBy: latest.contentSortKey,
      sortDir: latest.contentSortDir,
      offset: 0,
      mode: "reload",
    });
  }, [initial, storageConfigured, fetchContentPage]);

  const fetchOverview = useCallback(
    async (targetQuery: AnalyticsQuery) => {
      if (!storageConfigured) return;
      const seq = ++requestSeqRef.current;
      setLoading(true);
      try {
        const apiParams = buildSearchParams(targetQuery, true);
        const res = await fetch(`/api/analytics/overview?${apiParams.toString()}`, {
          cache: "no-store",
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data?.error || "Failed to refresh analytics");
        }
        if (seq === requestSeqRef.current) {
          const nextScreen = data as AnalyticsScreen;
          setOverrideState({ base: initial, current: nextScreen });
          const latest = latestContentParamsRef.current;
          const hasLocal =
            latest.debouncedContentSearch.trim().length > 0 ||
            latest.contentTypeFilter !== "all" ||
            latest.contentSortKey !== "views" ||
            latest.contentSortDir !== "desc";
          if (hasLocal) {
            beginContentFeedStatus(nextScreen, "reload", true);
            void fetchContentPage({
              targetQuery: nextScreen.report.query,
              baseScreen: nextScreen,
              search: latest.debouncedContentSearch,
              contentType: latest.contentTypeFilter,
              sortBy: latest.contentSortKey,
              sortDir: latest.contentSortDir,
              offset: 0,
              mode: "reload",
            });
          } else {
            contentAbortRef.current?.abort();
            contentRequestSeqRef.current += 1;
            setContentFeed(null);
          }
        }
      } catch (err) {
        if (seq === requestSeqRef.current) {
          toast.error(err instanceof Error ? err.message : "Failed to load analytics");
        }
      } finally {
        if (seq === requestSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [storageConfigured, buildSearchParams, initial, beginContentFeedStatus, fetchContentPage],
  );

  const applyFilters = useCallback(
    (patch: Partial<AnalyticsQuery>) => {
      const next: AnalyticsQuery = {
        ...query,
        ...patch,
      };

      // Clear selected account if it no longer matches the newly selected platform/project
      if (next.accountId) {
        const currentAcc = accountById.get(next.accountId);
        if (
          !currentAcc ||
          (next.platform !== "all" && currentAcc.platform !== next.platform) ||
          (next.projectSlug !== null && currentAcc.projectSlug !== next.projectSlug)
        ) {
          next.accountId = null;
        }
      }

      // Reset KPI focus cleanly when platform changes
      if (patch.platform && patch.platform !== query.platform) {
        const nextOrder =
          patch.platform === "all"
            ? "views"
            : PLATFORM_META[patch.platform].kpiOrder[0];
        setSelectedMetric(nextOrder);
      }

      const urlParams = buildSearchParams(next, false);
      const qs = urlParams.toString();
      router.replace(qs ? `/analytics?${qs}` : "/analytics", { scroll: false });

      if (!storageConfigured) {
        setOverrideState((prev) => {
          const baseScreen = prev?.base === initial ? prev.current : initial;
          return {
            base: initial,
            current: {
              ...baseScreen,
              report: {
                ...baseScreen.report,
                query: next,
              },
            },
          };
        });
        return;
      }

      void fetchOverview(next);
    },
    [query, accountById, buildSearchParams, router, storageConfigured, fetchOverview, initial],
  );

  const refreshCurrent = useCallback(async () => {
    await fetchOverview(query);
    router.refresh();
  }, [fetchOverview, query, router]);

  const latestSyncInfo = useMemo(() => {
    let best: AccountSummaryRow | null = null;
    for (const row of report.accountSummaries) {
      if (row.lastRecordedAt === null && row.lastSnapshotDate === null) continue;
      if (!best) {
        best = row;
        continue;
      }
      const bestTime = best.lastRecordedAt ?? 0;
      const rowTime = row.lastRecordedAt ?? 0;
      if (rowTime > bestTime) {
        best = row;
      }
    }
    return best;
  }, [report.accountSummaries]);

  const engagementBreakdown = useMemo(() => {
    const items = [
      { key: "likes", label: "Likes", value: overview.likes, icon: Heart },
      { key: "comments", label: "Comments", value: overview.comments, icon: MessageSquare },
      { key: "shares", label: "Shares", value: overview.shares, icon: Share2 },
      { key: "saves", label: "Saves", value: overview.saves, icon: Bookmark },
    ];
    const maxVal = Math.max(1, ...items.map((item) => item.value));
    return { items, maxVal };
  }, [overview]);

  const availableContentTypes = useMemo(() => {
    const found = new Set<ContentType>();
    for (const item of report.topContent) {
      found.add(item.contentType);
    }
    for (const item of contentRows) {
      found.add(item.contentType);
    }
    if (contentTypeFilter !== "all") {
      found.add(contentTypeFilter);
    }
    if (query.platform !== "all") {
      for (const ct of PLATFORM_META[query.platform].defaultContentTypes) {
        found.add(ct);
      }
    }
    return CONTENT_TYPES.filter((ct) => found.has(ct));
  }, [report.topContent, contentRows, contentTypeFilter, query.platform]);

  const handleContentTypeChange = (nextType: ContentType | "all") => {
    if (nextType === contentTypeFilter) return;
    setContentTypeFilter(nextType);
    if (contentSearch !== debouncedContentSearch) {
      setDebouncedContentSearch(contentSearch);
    }
    if (!storageConfigured) return;
    beginContentFeedStatus(screen, "reload");
    void fetchContentPage({
      targetQuery: query,
      baseScreen: screen,
      search: contentSearch,
      contentType: nextType,
      sortBy: contentSortKey,
      sortDir: contentSortDir,
      offset: 0,
      mode: "reload",
    });
  };

  const loadMoreContent = useCallback(() => {
    if (!storageConfigured) return;
    if (contentStatus.kind === "loading-more" || contentStatus.kind === "reloading") {
      return;
    }
    if (
      contentStatus.kind === "error" &&
      failedContentFetchModeRef.current === "reload"
    ) {
      beginContentFeedStatus(screen, "reload");
      void fetchContentPage({
        targetQuery: query,
        baseScreen: screen,
        search: debouncedContentSearch,
        contentType: contentTypeFilter,
        sortBy: contentSortKey,
        sortDir: contentSortDir,
        offset: 0,
        mode: "reload",
      });
      return;
    }
    if (!contentHasMore) return;
    beginContentFeedStatus(screen, "load-more");
    void fetchContentPage({
      targetQuery: query,
      baseScreen: screen,
      search: debouncedContentSearch,
      contentType: contentTypeFilter,
      sortBy: contentSortKey,
      sortDir: contentSortDir,
      offset: contentRows.length,
      mode: "load-more",
    });
  }, [
    storageConfigured,
    contentStatus.kind,
    contentHasMore,
    beginContentFeedStatus,
    fetchContentPage,
    screen,
    query,
    debouncedContentSearch,
    contentTypeFilter,
    contentSortKey,
    contentSortDir,
    contentRows.length,
  ]);

  const toggleContentSort = (key: AnalyticsContentSortKey) => {
    const nextKey = key;
    const nextDir: "asc" | "desc" =
      contentSortKey === key ? (contentSortDir === "desc" ? "asc" : "desc") : "desc";
    setContentSortKey(nextKey);
    setContentSortDir(nextDir);
    if (contentSearch !== debouncedContentSearch) {
      setDebouncedContentSearch(contentSearch);
    }
    if (!storageConfigured) return;
    beginContentFeedStatus(screen, "reload");
    void fetchContentPage({
      targetQuery: query,
      baseScreen: screen,
      search: contentSearch,
      contentType: contentTypeFilter,
      sortBy: nextKey,
      sortDir: nextDir,
      offset: 0,
      mode: "reload",
    });
  };

  const handleDeleteAccount = async (account: AccountSummaryRow) => {
    setDeletingId(account.accountId);
    try {
      const res = await fetch(`/api/analytics/accounts/${account.accountId}`, {
        method: "DELETE",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || "Failed to delete account");
      }
      toast.success(`Removed ${account.displayName}`);
      setConfirmDeleteId(null);
      if (query.accountId === account.accountId) {
        applyFilters({ accountId: null });
      } else {
        await refreshCurrent();
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete account");
    } finally {
      setDeletingId(null);
    }
  };

  const openCreateAccount = () => {
    setEditingAccount(null);
    setAccountDialogOpen(true);
  };

  const openEditAccount = (accountId: string) => {
    const found = accountById.get(accountId);
    if (!found) return;
    setEditingAccount(found);
    setAccountDialogOpen(true);
  };

  const openLogSnapshot = (accountId?: string) => {
    setSnapshotAccountId(accountId ?? query.accountId ?? accountsForProject[0]?.id ?? null);
    setSnapshotDialogOpen(true);
  };

  return (
    <div
      data-testid="analytics-dashboard"
      className="mx-auto flex w-full max-w-[1380px] flex-col gap-6 px-4 py-6 sm:px-6"
    >
      {/* D1 Storage Unconfigured Banner */}
      {!storageConfigured ? (
        <div className="flex flex-col gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-sm text-amber-900 dark:text-amber-200 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <div>
              <p className="font-medium">Cloudflare D1 storage is not configured locally</p>
              <p className="text-xs opacity-90">
                Set <code className="font-mono">CLOUDFLARE_ACCOUNT_ID</code>,{" "}
                <code className="font-mono">D1_DATABASE_ID</code>, and{" "}
                <code className="font-mono">CLOUDFLARE_API_TOKEN</code>, then run{" "}
                <code className="font-mono">pnpm db:migrate:analytics</code> to enable live persistence.
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setMcpDialogOpen(true)}
            className="shrink-0"
          >
            <Bot className="h-3.5 w-3.5" />
            View MCP Setup
          </Button>
        </div>
      ) : null}

      {/* Studio Header */}
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-foreground">
              Channel &amp; Social Analytics
            </h1>
            {loading ? (
              <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
            ) : null}
          </div>
          <p className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1 font-medium text-foreground/80">
              <Calendar className="h-3.5 w-3.5" />
              {formatWindowDate(reportWindow.startDate)} – {formatWindowDate(reportWindow.endDate)}
            </span>
            <span>·</span>
            <span className="tabular-nums">
              {formatCompactNumber(overview.followersTotal)}{" "}
              {audienceLabelFor(query.platform).toLowerCase()}
            </span>
            <span>·</span>
            <span>
              {overview.activeAccountsCount} active{" "}
              {overview.activeAccountsCount === 1 ? "channel" : "channels"}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setMcpDialogOpen(true)}
          >
            <Bot className="h-4 w-4 text-violet-500" />
            MCP Setup
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => openLogSnapshot()}
          >
            <Plus className="h-4 w-4" />
            Log Snapshot
          </Button>
          <Button type="button" size="sm" onClick={openCreateAccount}>
            <Plus className="h-4 w-4" />
            Add Account
          </Button>
        </div>
      </div>

      {/* Platform Switcher & Filters */}
      <div className="flex flex-col gap-3 rounded-xl border bg-card/80 p-3 shadow-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="analytics-platform-tab-all"
            onClick={() => applyFilters({ platform: "all" })}
            className={cn(
              "inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium transition-all",
              query.platform === "all"
                ? "border-emerald-600/40 bg-emerald-600/10 text-foreground shadow-xs"
                : "border-transparent bg-muted/40 text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            <span className="h-2 w-2 rounded-full bg-emerald-600" />
            <span>All Platforms</span>
            <span className="rounded bg-background/80 px-1.5 py-0.2 text-[11px] tabular-nums text-muted-foreground">
              {accountsForProject.length}
            </span>
          </button>

          {SOCIAL_PLATFORMS.map((platform) => {
            const meta = PLATFORM_META[platform];
            const active = query.platform === platform;
            const count = platformCounts.get(platform) ?? 0;
            return (
              <button
                key={platform}
                type="button"
                data-testid={`analytics-platform-tab-${platform}`}
                onClick={() => applyFilters({ platform })}
                className={cn(
                  "inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium transition-all",
                  active
                    ? "border-foreground/25 bg-background text-foreground shadow-xs"
                    : "border-transparent bg-muted/40 text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <span className={cn("h-2 w-2 rounded-full", meta.dotClass)} />
                <span>{meta.label}</span>
                <span className="rounded bg-muted/80 px-1.5 py-0.2 text-[11px] tabular-nums text-muted-foreground">
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-col gap-2.5 border-t border-border/70 pt-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
              <span>Project</span>
              <select
                data-testid="analytics-project-select"
                aria-label="Filter by Dashboard Project"
                value={query.projectSlug ?? ""}
                onChange={(e) =>
                  applyFilters({ projectSlug: e.target.value ? e.target.value : null })
                }
                className="h-8 rounded-md border border-input bg-background px-2.5 text-xs font-medium text-foreground shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              >
                <option value="">All Projects</option>
                {projectOptions.map((project) => (
                  <option key={project.slug} value={project.slug}>
                    {project.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
              <span>Channel</span>
              <select
                data-testid="analytics-account-select"
                aria-label="Filter by Social Channel"
                value={query.accountId ?? ""}
                onChange={(e) =>
                  applyFilters({ accountId: e.target.value ? e.target.value : null })
                }
                className="h-8 max-w-[240px] rounded-md border border-input bg-background px-2.5 text-xs font-medium text-foreground shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              >
                <option value="">All Accounts</option>
                {accountFilterOptions.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.displayName} ({account.handle})
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-border/80 bg-muted/40 p-0.5 self-start lg:self-auto">
            {DATE_RANGES.map((range) => {
              const active = query.range === range;
              return (
                <button
                  key={range}
                  type="button"
                  data-testid={`analytics-range-${range}`}
                  onClick={() => applyFilters({ range })}
                  className={cn(
                    "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                    active
                      ? "bg-background text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {RANGE_LABELS[range]}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Studio View Tabs */}
      <div className="flex items-center justify-between border-b border-border/80">
        <div className="flex items-center gap-1" role="tablist" aria-label="Studio sections">
          {(
            [
              { id: "overview", label: "Overview" },
              {
                id: "content",
                label: `Content (${contentTotal})`,
              },
              {
                id: "accounts",
                label: `Accounts (${report.accountSummaries.length})`,
              },
            ] as const
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`analytics-view-tab-${tab.id}`}
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  "relative px-4 py-2.5 text-sm font-medium transition-colors",
                  active
                    ? "text-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {tab.label}
                {active ? (
                  <span
                    className="absolute inset-x-0 bottom-0 h-0.5 rounded-full"
                    style={{ backgroundColor: activeAccentHex }}
                  />
                ) : null}
              </button>
            );
          })}
        </div>
      </div>

      {/* OVERVIEW TAB */}
      {activeTab === "overview" ? (
        <div className="flex flex-col gap-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Main Studio KPI + Chart Card (8 cols) */}
            <Card className="overflow-hidden lg:col-span-8">
              {/* 4 Selectable Studio KPI Tabs */}
              <div className="grid grid-cols-2 divide-y divide-border/70 border-b border-border/80 sm:grid-cols-4 sm:divide-x sm:divide-y-0">
                {report.kpis.map((kpi) => {
                  const active = activeMetric === kpi.key;
                  return (
                    <button
                      key={kpi.key}
                      type="button"
                      data-testid="analytics-kpi-card"
                      aria-pressed={active}
                      onClick={() => setSelectedMetric(kpi.key)}
                      className={cn(
                        "relative flex flex-col justify-between gap-2 px-4 py-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                        active
                          ? "bg-card"
                          : "bg-muted/25 hover:bg-muted/50",
                      )}
                    >
                      {active ? (
                        <span
                          className="absolute inset-x-0 top-0 h-[3px]"
                          style={{ backgroundColor: activeAccentHex }}
                        />
                      ) : null}
                      <span className="text-xs font-medium text-muted-foreground">
                        {kpi.label}
                      </span>
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-2xl font-bold tracking-tight tabular-nums text-foreground">
                          {kpi.formattedValue}
                        </span>
                        <DeltaBadge kpi={kpi} />
                      </div>
                      <span className="text-[11px] text-muted-foreground">
                        {kpi.previousValue !== null
                          ? "vs previous period"
                          : "All-time window"}
                      </span>
                    </button>
                  );
                })}
              </div>

              <CardContent className="p-4 sm:p-5">
                <StudioChart
                  series={report.series}
                  selectedMetric={activeMetric}
                  accentHex={activeAccentHex}
                />
              </CardContent>
            </Card>

            {/* Right-hand Studio Side Rail (4 cols) */}
            <div className="flex flex-col gap-4 lg:col-span-4">
              {/* Audience & Sync Status Card */}
              <Card>
                <CardHeader className="pb-3">
                  <div className="flex items-center justify-between">
                    <CardTitle className="text-sm font-semibold">
                      Audience &amp; Sync Status
                    </CardTitle>
                    <Users className="h-4 w-4 text-muted-foreground" />
                  </div>
                  <CardDescription className="text-xs">
                    Live audience snapshot &amp; routine agent freshness
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="flex items-baseline justify-between border-b border-border/70 pb-3">
                    <div>
                      <div className="text-2xl font-bold tracking-tight tabular-nums">
                        {formatCompactNumber(overview.followersTotal)}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {audienceLabelFor(query.platform)}
                      </div>
                    </div>
                    <div className="text-right">
                      <div
                        className={cn(
                          "text-sm font-semibold tabular-nums",
                          overview.followersDelta > 0 && "text-emerald-600 dark:text-emerald-400",
                          overview.followersDelta < 0 && "text-rose-600 dark:text-rose-400",
                          overview.followersDelta === 0 && "text-muted-foreground",
                        )}
                      >
                        {formatSignedCompactNumber(overview.followersDelta)}
                      </div>
                      <div className="text-[11px] text-muted-foreground">net in period</div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div className="rounded-lg bg-muted/35 p-2.5">
                      <div className="text-muted-foreground">Active channels</div>
                      <div className="mt-0.5 text-sm font-semibold tabular-nums">
                        {overview.activeAccountsCount} / {overview.totalAccountsCount}
                      </div>
                    </div>
                    <div className="rounded-lg bg-muted/35 p-2.5">
                      <div className="text-muted-foreground">
                        {overview.estimatedRevenueCents > 0 ? "Est. revenue" : "Eng. rate"}
                      </div>
                      <div className="mt-0.5 text-sm font-semibold tabular-nums">
                        {overview.estimatedRevenueCents > 0
                          ? formatUsdCents(overview.estimatedRevenueCents)
                          : `${overview.engagementRatePct.toFixed(1)}%`}
                      </div>
                    </div>
                  </div>

                  <div className="rounded-lg border border-border/70 bg-muted/20 p-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 font-medium text-foreground">
                        <Activity className="h-3.5 w-3.5 text-emerald-500" />
                        Latest Sync
                      </span>
                      {latestSyncInfo?.sourceAgent ? (
                        <Badge variant="secondary" className="font-mono text-[10px]">
                          {latestSyncInfo.sourceAgent}
                        </Badge>
                      ) : null}
                    </div>
                    <p className="mt-1 text-muted-foreground">
                      {latestSyncInfo
                        ? `${latestSyncInfo.displayName} · ${latestSyncInfo.lastSnapshotDate ?? "—"} (${formatSyncTimestamp(latestSyncInfo.lastRecordedAt)})`
                        : "No agent or manual snapshots synced yet."}
                    </p>
                  </div>
                </CardContent>
              </Card>

              {/* Platform Breakdown (all) OR Engagement Breakdown (single platform) */}
              {query.platform === "all" ? (
                <Card>
                  <CardHeader className="pb-3">
                    <div className="flex items-center justify-between">
                      <CardTitle className="text-sm font-semibold">
                        Platform Breakdown
                      </CardTitle>
                      <Layers className="h-4 w-4 text-muted-foreground" />
                    </div>
                    <CardDescription className="text-xs">
                      Share of period views across connected platforms
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    {report.platformBreakdown.map((row) => {
                      const meta = PLATFORM_META[row.platform];
                      const sharePct =
                        overview.views > 0
                          ? row.viewsSharePct
                          : overview.reach > 0
                            ? row.reachSharePct
                            : 0;
                      const primaryValue =
                        row.platform === "whatsapp" && row.views === 0
                          ? `${formatCompactNumber(row.messagesReceived)} msgs`
                          : `${formatCompactNumber(row.views)} views`;
                      return (
                        <button
                          key={row.platform}
                          type="button"
                          onClick={() => applyFilters({ platform: row.platform })}
                          className="group block w-full rounded-lg p-1.5 text-left transition-colors hover:bg-muted/45"
                        >
                          <div className="flex items-center justify-between text-xs">
                            <span className="flex items-center gap-2 font-medium text-foreground">
                              <span className={cn("h-2 w-2 rounded-full", meta.dotClass)} />
                              {meta.label}
                              <span className="text-[11px] font-normal text-muted-foreground">
                                ({row.accountCount})
                              </span>
                            </span>
                            <span className="tabular-nums text-muted-foreground group-hover:text-foreground">
                              {primaryValue} · {sharePct.toFixed(1)}%
                            </span>
                          </div>
                          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                            <div
                              className="h-full rounded-full transition-all"
                              style={{
                                width: `${Math.min(100, Math.max(sharePct > 0 ? 3 : 0, sharePct))}%`,
                                backgroundColor: meta.accentHex,
                              }}
                            />
                          </div>
                        </button>
                      );
                    })}
                  </CardContent>
                </Card>
              ) : (
                <Card>
                  <CardHeader className="pb-3">
                    <div className="flex items-center justify-between">
                      <CardTitle className="text-sm font-semibold">
                        Engagement Breakdown
                      </CardTitle>
                      <Badge variant="outline" className="tabular-nums text-[11px]">
                        {overview.engagementRatePct.toFixed(2)}% rate
                      </Badge>
                    </div>
                    <CardDescription className="text-xs">
                      Interactions across {PLATFORM_META[query.platform].label} in this window
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    {engagementBreakdown.items.map((item) => {
                      const Icon = item.icon;
                      const pct =
                        item.value > 0
                          ? Math.round((item.value / engagementBreakdown.maxVal) * 100)
                          : 0;
                      return (
                        <div key={item.key} className="space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="flex items-center gap-1.5 font-medium text-foreground">
                              <Icon className="h-3.5 w-3.5 text-muted-foreground" />
                              {item.label}
                            </span>
                            <span className="font-semibold tabular-nums">
                              {formatCompactNumber(item.value)}
                            </span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                            <div
                              className="h-full rounded-full transition-all"
                              style={{
                                width: `${Math.min(100, Math.max(item.value > 0 ? 4 : 0, pct))}%`,
                                backgroundColor: activeAccentHex,
                              }}
                            />
                          </div>
                        </div>
                      );
                    })}
                    <div className="flex items-center justify-between border-t border-border/70 pt-2.5 text-xs text-muted-foreground">
                      <span>
                        {query.platform === "whatsapp" ? "Messages sent" : "Impressions"}
                      </span>
                      <span className="font-semibold tabular-nums text-foreground">
                        {query.platform === "whatsapp"
                          ? formatCompactNumber(overview.messagesSent)
                          : formatCompactNumber(overview.impressions)}
                      </span>
                    </div>
                  </CardContent>
                </Card>
              )}
            </div>
          </div>

          {/* Top Content in This Period */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-4 pb-3">
              <div>
                <CardTitle className="text-base font-semibold">
                  Top Content in This Period
                </CardTitle>
                <CardDescription className="text-xs">
                  Highest-performing posts, videos, reels, shorts, and broadcasts
                </CardDescription>
              </div>
              {report.topContent.length > 0 ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setActiveTab("content")}
                  className="text-xs"
                >
                  View all content
                </Button>
              ) : null}
            </CardHeader>
            <CardContent>
              {report.topContent.length === 0 ? (
                <div className="rounded-lg border border-dashed border-border/80 bg-muted/20 px-4 py-8 text-center text-sm text-muted-foreground">
                  No content items synced for the selected filter yet. Agents can push items via{" "}
                  <code className="font-mono text-xs">upsert_content_item</code> or{" "}
                  <code className="font-mono text-xs">POST /api/analytics/content</code>.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-border/80 text-xs text-muted-foreground">
                      <tr>
                        <th className="py-2 pr-3 font-medium">Content</th>
                        <th className="py-2 pr-3 font-medium">Platform</th>
                        <th className="py-2 pr-3 font-medium">Project</th>
                        <th className="py-2 pr-3 font-medium">Type</th>
                        <th className="py-2 pr-3 text-right font-medium">Views</th>
                        <th className="py-2 pr-3 text-right font-medium">Eng. Rate</th>
                        <th className="py-2 text-right font-medium">Published</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                      {report.topContent.slice(0, 8).map((item) => (
                        <tr key={item.id} className="hover:bg-muted/35">
                          <td className="py-2.5 pr-3">
                            <div className="flex items-center gap-2">
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 font-medium text-foreground">
                                  <span className="truncate max-w-[320px]">{item.title}</span>
                                  {item.url ? (
                                    <a
                                      href={item.url}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="text-muted-foreground hover:text-foreground"
                                      aria-label={`Open ${item.title}`}
                                    >
                                      <ExternalLink className="h-3.5 w-3.5" />
                                    </a>
                                  ) : null}
                                </div>
                                <div className="text-[11px] text-muted-foreground">
                                  {item.accountDisplayName} ({item.accountHandle})
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="py-2.5 pr-3 whitespace-nowrap">
                            <PlatformBadge platform={item.platform} />
                          </td>
                          <td className="py-2.5 pr-3 whitespace-nowrap">
                            <ProjectBadge
                              slug={item.projectSlug}
                              projectNameBySlug={projectNameBySlug}
                            />
                          </td>
                          <td className="py-2.5 pr-3 whitespace-nowrap">
                            <Badge variant="outline" className="text-[11px] font-normal">
                              {CONTENT_TYPE_LABELS[item.contentType]}
                            </Badge>
                          </td>
                          <td className="py-2.5 pr-3 text-right font-semibold tabular-nums">
                            {formatCompactNumber(item.views)}
                          </td>
                          <td className="py-2.5 pr-3 text-right tabular-nums text-muted-foreground">
                            {item.engagementRatePct.toFixed(1)}%
                          </td>
                          <td className="py-2.5 text-right text-xs tabular-nums text-muted-foreground whitespace-nowrap">
                            {item.publishedOn}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      ) : null}

      {/* CONTENT TAB */}
      {activeTab === "content" ? (
        <Card>
          <CardHeader className="gap-4 pb-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <CardTitle className="text-base font-semibold">Content Library</CardTitle>
                  {contentStatus.kind === "reloading" ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />
                  ) : null}
                </div>
                <CardDescription className="text-xs">
                  Compare views, engagement, watch time, and CTR across synced content items
                </CardDescription>
              </div>
              <div className="relative w-full sm:w-72">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  value={contentSearch}
                  onChange={(e) => setContentSearch(e.target.value)}
                  placeholder="Search title, channel, or ID..."
                  className="pl-8 text-sm"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleContentTypeChange("all")}
                className={cn(
                  "rounded-md border px-2.5 py-1 text-xs font-medium transition-colors",
                  contentTypeFilter === "all"
                    ? "border-foreground/30 bg-background text-foreground shadow-xs"
                    : "border-transparent bg-muted/50 text-muted-foreground hover:text-foreground",
                )}
              >
                All Types
              </button>
              {availableContentTypes.map((ct) => (
                <button
                  key={ct}
                  type="button"
                  onClick={() => handleContentTypeChange(ct)}
                  className={cn(
                    "rounded-md border px-2.5 py-1 text-xs font-medium transition-colors",
                    contentTypeFilter === ct
                      ? "border-foreground/30 bg-background text-foreground shadow-xs"
                      : "border-transparent bg-muted/50 text-muted-foreground hover:text-foreground",
                  )}
                >
                  {CONTENT_TYPE_LABELS[ct]}
                </button>
              ))}
            </div>
          </CardHeader>
          <CardContent>
            {contentRows.length === 0 ? (
              <div className="rounded-lg border border-dashed border-border/80 bg-muted/20 px-4 py-10 text-center text-sm text-muted-foreground">
                {contentStatus.kind === "reloading"
                  ? "Loading content items..."
                  : "No matching content items found."}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-border/80 text-xs text-muted-foreground">
                    <tr>
                      <th className="py-2 pr-3 font-medium">Content</th>
                      <th className="py-2 pr-3 font-medium">Platform &amp; Project</th>
                      <th className="py-2 pr-3 font-medium">Type</th>
                      {(
                        [
                          ["views", "Views"],
                          ["likes", "Likes"],
                          ["comments", "Comments"],
                          ["shares", "Shares"],
                          ["watchTimeMinutes", "Watch Time"],
                        ] as const
                      ).map(([key, label]) => (
                        <th key={key} className="py-2 pr-3 text-right font-medium">
                          <button
                            type="button"
                            onClick={() => toggleContentSort(key)}
                            className="inline-flex items-center gap-1 hover:text-foreground"
                          >
                            {label}
                            {contentSortKey === key ? (
                              contentSortDir === "desc" ? (
                                <ArrowDown className="h-3 w-3" />
                              ) : (
                                <ArrowUp className="h-3 w-3" />
                              )
                            ) : (
                              <ArrowUpDown className="h-3 w-3 opacity-40" />
                            )}
                          </button>
                        </th>
                      ))}
                      <th className="py-2 pr-3 text-right font-medium">CTR</th>
                      <th className="py-2 pr-3 text-right font-medium">Eng.</th>
                      <th className="py-2 text-right font-medium">
                        <button
                          type="button"
                          onClick={() => toggleContentSort("publishedOn")}
                          className="inline-flex items-center gap-1 hover:text-foreground"
                        >
                          Published
                          {contentSortKey === "publishedOn" ? (
                            contentSortDir === "desc" ? (
                              <ArrowDown className="h-3 w-3" />
                            ) : (
                              <ArrowUp className="h-3 w-3" />
                            )
                          ) : (
                            <ArrowUpDown className="h-3 w-3 opacity-40" />
                          )}
                        </button>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {contentRows.map((item: TopContentRow) => (
                      <tr key={item.id} className="hover:bg-muted/35">
                        <td className="py-2.5 pr-3">
                          <div className="flex items-center gap-1.5 font-medium text-foreground">
                            <span className="max-w-[260px] truncate">{item.title}</span>
                            {item.url ? (
                              <a
                                href={item.url}
                                target="_blank"
                                rel="noreferrer"
                                className="text-muted-foreground hover:text-foreground"
                                aria-label={`Open ${item.title}`}
                              >
                                <ExternalLink className="h-3.5 w-3.5" />
                              </a>
                            ) : null}
                          </div>
                          <div className="text-[11px] text-muted-foreground">
                            {item.accountDisplayName} ({item.accountHandle})
                          </div>
                        </td>
                        <td className="py-2.5 pr-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <PlatformBadge platform={item.platform} />
                            <ProjectBadge
                              slug={item.projectSlug}
                              projectNameBySlug={projectNameBySlug}
                            />
                          </div>
                        </td>
                        <td className="py-2.5 pr-3 whitespace-nowrap">
                          <Badge variant="outline" className="text-[11px] font-normal">
                            {CONTENT_TYPE_LABELS[item.contentType]}
                          </Badge>
                        </td>
                        <td className="py-2.5 pr-3 text-right font-semibold tabular-nums">
                          {formatCompactNumber(item.views)}
                        </td>
                        <td className="py-2.5 pr-3 text-right tabular-nums">
                          {formatCompactNumber(item.likes)}
                        </td>
                        <td className="py-2.5 pr-3 text-right tabular-nums">
                          {formatCompactNumber(item.comments)}
                        </td>
                        <td className="py-2.5 pr-3 text-right tabular-nums">
                          {formatCompactNumber(item.shares)}
                        </td>
                        <td className="py-2.5 pr-3 text-right tabular-nums text-muted-foreground">
                          {formatWatchTime(item.watchTimeMinutes)}
                        </td>
                        <td className="py-2.5 pr-3 text-right tabular-nums text-muted-foreground">
                          {formatCtrBps(item.ctrBps)}
                        </td>
                        <td className="py-2.5 pr-3 text-right tabular-nums text-muted-foreground">
                          {item.engagementRatePct.toFixed(1)}%
                        </td>
                        <td className="py-2.5 text-right text-xs tabular-nums text-muted-foreground whitespace-nowrap">
                          {item.publishedOn}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <InfiniteScrollSentinel
              hasMore={contentHasMore}
              status={contentStatus}
              loadedCount={contentRows.length}
              totalCount={contentTotal}
              itemLabel="items"
              onLoadMore={loadMoreContent}
              testIdPrefix="analytics-content"
            />
          </CardContent>
        </Card>
      ) : null}

      {/* ACCOUNTS TAB */}
      {activeTab === "accounts" ? (
        <div className="flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <p className="text-sm text-muted-foreground">
              Showing {report.accountSummaries.length}{" "}
              {report.accountSummaries.length === 1 ? "channel" : "channels"} for current
              filters
            </p>
            <Button type="button" size="sm" onClick={openCreateAccount}>
              <Plus className="h-4 w-4" />
              Add Account
            </Button>
          </div>

          {report.accountSummaries.length === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-center justify-center py-12 text-center">
                <p className="text-sm font-medium text-foreground">
                  No social accounts match the current filters
                </p>
                <p className="mt-1 max-w-md text-xs text-muted-foreground">
                  Connect YouTube, TikTok, Instagram, Facebook, or WhatsApp channels and link
                  them to Dashboard Projects.
                </p>
                <Button type="button" size="sm" className="mt-4" onClick={openCreateAccount}>
                  <Plus className="h-4 w-4" />
                  Add First Account
                </Button>
              </CardContent>
            </Card>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {report.accountSummaries.map((summary) => {
                const full = accountById.get(summary.accountId);
                const meta = PLATFORM_META[summary.platform];
                const isConfirming = confirmDeleteId === summary.accountId;
                const isDeleting = deletingId === summary.accountId;

                return (
                  <Card key={summary.accountId} className="flex flex-col justify-between">
                    <CardHeader className="pb-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <PlatformBadge platform={summary.platform} />
                          <ProjectBadge
                            slug={summary.projectSlug}
                            projectNameBySlug={projectNameBySlug}
                          />
                        </div>
                        <Badge
                          variant={summary.isActive ? "secondary" : "outline"}
                          className="text-[10px]"
                        >
                          {summary.isActive ? "Active" : "Paused"}
                        </Badge>
                      </div>

                      <div className="pt-2">
                        <div className="flex items-center gap-1.5">
                          <CardTitle className="text-base font-semibold">
                            {summary.displayName}
                          </CardTitle>
                          {full?.profileUrl ? (
                            <a
                              href={full.profileUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="text-muted-foreground hover:text-foreground"
                              aria-label={`Open ${summary.displayName}`}
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                            </a>
                          ) : null}
                        </div>
                        <CardDescription className="font-mono text-xs">
                          {summary.handle}
                        </CardDescription>
                      </div>
                    </CardHeader>

                    <CardContent className="space-y-4">
                      <div className="grid grid-cols-3 gap-2 rounded-lg bg-muted/35 p-2.5 text-xs">
                        <div>
                          <div className="text-muted-foreground">{meta.audienceLabel}</div>
                          <div className="mt-0.5 font-semibold tabular-nums">
                            {formatCompactNumber(summary.followersTotal)}
                          </div>
                        </div>
                        <div>
                          <div className="text-muted-foreground">
                            {summary.platform === "whatsapp" ? "Messages" : "Views"}
                          </div>
                          <div className="mt-0.5 font-semibold tabular-nums">
                            {summary.platform === "whatsapp"
                              ? formatCompactNumber(summary.messagesReceived)
                              : formatCompactNumber(summary.views)}
                          </div>
                        </div>
                        <div>
                          <div className="text-muted-foreground">Reach</div>
                          <div className="mt-0.5 font-semibold tabular-nums">
                            {formatCompactNumber(summary.reach)}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                        <span>
                          Last sync:{" "}
                          <strong className="font-medium text-foreground">
                            {summary.lastSnapshotDate ?? "Never"}
                          </strong>
                        </span>
                        {summary.sourceAgent ? (
                          <Badge variant="outline" className="font-mono text-[10px]">
                            {summary.sourceAgent}
                          </Badge>
                        ) : null}
                      </div>

                      {isConfirming ? (
                        <div className="flex items-center justify-between gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-2.5 py-2 text-xs">
                          <span className="font-medium text-destructive">
                            Delete channel &amp; snapshots?
                          </span>
                          <div className="flex items-center gap-1.5">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="h-7 px-2 text-xs"
                              disabled={isDeleting}
                              onClick={() => setConfirmDeleteId(null)}
                            >
                              Cancel
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="destructive"
                              className="h-7 px-2 text-xs"
                              disabled={isDeleting}
                              onClick={() => void handleDeleteAccount(summary)}
                            >
                              {isDeleting ? "Deleting..." : "Confirm"}
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center justify-between gap-2 border-t border-border/70 pt-3">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-8 flex-1 text-xs"
                            onClick={() => openLogSnapshot(summary.accountId)}
                          >
                            <Plus className="h-3.5 w-3.5" />
                            Log Snapshot
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-8 px-2.5 text-xs"
                            onClick={() => openEditAccount(summary.accountId)}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            Edit
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-8 px-2 text-xs text-muted-foreground hover:text-destructive"
                            aria-label={`Delete ${summary.displayName}`}
                            onClick={() => setConfirmDeleteId(summary.accountId)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      ) : null}

      {/* Dialogs */}
      <AccountDialog
        open={accountDialogOpen}
        onOpenChange={setAccountDialogOpen}
        projects={projectOptions}
        account={editingAccount}
        defaultPlatform={query.platform === "all" ? "youtube" : query.platform}
        defaultProjectSlug={query.projectSlug}
        onSaved={refreshCurrent}
      />

      <SnapshotDialog
        open={snapshotDialogOpen}
        onOpenChange={setSnapshotDialogOpen}
        accounts={accounts}
        defaultAccountId={snapshotAccountId}
        defaultDate={query.asOf}
        onSaved={refreshCurrent}
      />

      <McpSetupDialog open={mcpDialogOpen} onOpenChange={setMcpDialogOpen} />
    </div>
  );
}
