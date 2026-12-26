"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  formatScheduledLabel,
  removeStudioFeedItem,
  restoreStudioFeedItem,
  type StudioFeedFilter,
  type StudioFeedItem,
  type StudioScreenMode,
  type VideoOrientation,
} from "@/lib/content/studio-feed";
import type { ContentItem, ContentReviewMessage } from "@/lib/content/types";
import type { QueueJob } from "@/lib/queue/types";
import { ContentFeedEditView } from "./content-feed-edit-view";
import { ContentFeedInfoSheet } from "./content-feed-info-sheet";
import {
  AlertCircle,
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronUp,
  Database,
  ExternalLink,
  Film,
  Heart,
  Info,
  Loader2,
  MoreVertical,
  Pencil,
  Play,
  RefreshCw,
} from "lucide-react";
import { toast } from "sonner";

interface ContentFeedViewProps {
  storageConfigured: boolean;
  projectFilter: string;
  onBackToCalendar?: () => void;
  onOpenFullReview: (itemId: string) => void;
  onItemUpdated: (item: ContentItem, message?: ContentReviewMessage) => void;
}

interface FeedFetchResponse {
  items?: StudioFeedItem[];
  storageConfigured?: boolean;
  error?: string;
}

function toJobSummary(job: QueueJob) {
  return {
    id: job.id,
    kind: job.kind,
    status: job.status,
    title: job.title,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
    resultSummary: job.resultSummary,
    error: job.error,
  };
}

const WHEEL_STEP_THRESHOLD_PX = 40;
const WHEEL_GESTURE_COOLDOWN_MS = 420;
const WHEEL_ACCUM_RESET_MS = 140;
const PROGRAMMATIC_SCROLL_SETTLE_MS = 500;
const SCROLL_SETTLE_DEBOUNCE_MS = 120;

interface FeedOverflowMenuProps {
  filter: StudioFeedFilter;
  currentItemId?: string;
  onSelectFilter: (next: StudioFeedFilter) => void;
  onRefresh: () => void;
  onOpenFullReview: (itemId: string) => void;
}

const FeedOverflowMenu = React.memo(function FeedOverflowMenu({
  filter,
  currentItemId,
  onSelectFilter,
  onRefresh,
  onOpenFullReview,
}: FeedOverflowMenuProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label="Feed options"
          data-testid="feed-menu-button"
          className="flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-black/45 text-white backdrop-blur-md transition-colors hover:bg-black/65"
        >
          <MoreVertical className="h-4 w-4" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuItem
          onSelect={() => {
            if (filter !== "review") onSelectFilter("review");
          }}
        >
          <Check
            className={`mr-2 h-4 w-4 ${
              filter === "review" ? "opacity-100" : "opacity-0"
            }`}
          />
          To review
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={() => {
            if (filter !== "all") onSelectFilter("all");
          }}
        >
          <Check
            className={`mr-2 h-4 w-4 ${
              filter === "all" ? "opacity-100" : "opacity-0"
            }`}
          />
          All videos
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={onRefresh}>
          <RefreshCw className="mr-2 h-4 w-4" />
          Refresh feed
        </DropdownMenuItem>
        {currentItemId && (
          <DropdownMenuItem onSelect={() => onOpenFullReview(currentItemId)}>
            <ExternalLink className="mr-2 h-4 w-4" />
            Open full review sheet
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
});

interface ContentFeedSlideProps {
  item: StudioFeedItem;
  filter: StudioFeedFilter;
  orientation: VideoOrientation;
  isActive: boolean;
  shouldMountVideo: boolean;
  isPlaying: boolean;
  isApproving: boolean;
  setSlideRef: (id: string, el: HTMLDivElement | null) => void;
  setVideoRef: (id: string, el: HTMLVideoElement | null) => void;
  onSelectFilter: (next: StudioFeedFilter) => void;
  onRefresh: () => void;
  onOpenFullReview: (itemId: string) => void;
  onTogglePlay: (itemId: string) => void;
  onVideoPlay: (itemId: string) => void;
  onVideoPause: (itemId: string) => void;
  onOrientationDetected: (itemId: string, orientation: VideoOrientation) => void;
  onOpenInfo: (itemId: string) => void;
  onOpenEdit: (itemId: string) => void;
  onApprove: (item: StudioFeedItem) => void;
}

const ContentFeedSlide = React.memo(function ContentFeedSlide({
  item,
  filter,
  orientation,
  isActive,
  shouldMountVideo,
  isPlaying,
  isApproving,
  setSlideRef,
  setVideoRef,
  onSelectFilter,
  onRefresh,
  onOpenFullReview,
  onTogglePlay,
  onVideoPlay,
  onVideoPause,
  onOrientationDetected,
  onOpenInfo,
  onOpenEdit,
  onApprove,
}: ContentFeedSlideProps) {
  const isLiked =
    item.status === "ready" ||
    item.status === "scheduled" ||
    item.status === "scheduled_native" ||
    item.status === "posted";

  return (
    <div
      data-item-id={item.id}
      data-testid="feed-slide"
      ref={(el) => setSlideRef(item.id, el)}
      className="relative h-full w-full shrink-0 snap-start snap-always overflow-hidden bg-zinc-950 text-white"
    >
      {item.mediaUrl && shouldMountVideo ? (
        <div className="relative flex h-full w-full items-center justify-center bg-black">
          <video
            ref={(el) => setVideoRef(item.id, el)}
            src={item.mediaUrl}
            poster={item.thumbnailUrl ?? undefined}
            playsInline
            loop
            preload={isActive ? "auto" : "metadata"}
            onClick={() => onTogglePlay(item.id)}
            onPlay={() => onVideoPlay(item.id)}
            onPause={() => onVideoPause(item.id)}
            onLoadedMetadata={(e) => {
              const video = e.currentTarget;
              if (video.videoWidth > 0 && video.videoHeight > 0) {
                const detected: VideoOrientation =
                  video.videoWidth > video.videoHeight
                    ? "horizontal"
                    : video.videoWidth === video.videoHeight
                      ? "square"
                      : "vertical";
                onOrientationDetected(item.id, detected);
              }
            }}
            className={`h-full w-full cursor-pointer ${
              orientation === "vertical" ? "object-cover" : "object-contain"
            }`}
          />
          {!isPlaying && (
            <button
              type="button"
              aria-label="Play video"
              onClick={() => onTogglePlay(item.id)}
              className="absolute flex h-16 w-16 items-center justify-center rounded-full border border-white/25 bg-black/45 text-white backdrop-blur-md transition-transform hover:scale-105 hover:bg-black/65"
            >
              <Play className="ml-1 h-7 w-7 fill-current" />
            </button>
          )}
        </div>
      ) : item.thumbnailUrl ? (
        <div className="relative flex h-full w-full items-center justify-center bg-zinc-950">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={item.thumbnailUrl}
            alt={item.title}
            className={`h-full w-full ${
              orientation === "vertical" ? "object-cover" : "object-contain"
            } ${item.mediaUrl ? "" : "opacity-85"}`}
          />
          {!item.mediaUrl && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <span className="rounded-full border border-white/15 bg-black/65 px-3.5 py-1.5 text-xs font-medium text-white/85 backdrop-blur-md">
                No render attached yet
              </span>
            </div>
          )}
        </div>
      ) : (
        <div className="flex h-full w-full flex-col items-center justify-center gap-3 bg-gradient-to-b from-zinc-900 via-zinc-950 to-black text-white/50">
          <div className="flex h-14 w-14 items-center justify-center rounded-full border border-white/10 bg-white/5">
            <Film className="h-6 w-6" />
          </div>
          <span className="text-xs font-medium text-white/60">
            {item.mediaUrl ? "Loading preview..." : "No render attached yet"}
          </span>
        </div>
      )}

      <div className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-black/65 to-transparent" />

      <div className="absolute left-3.5 top-3.5 flex flex-wrap items-center gap-1.5">
        {item.pendingJobCount > 0 && (
          <Badge
            variant="outline"
            className="gap-1.5 rounded-full border-amber-400/35 bg-black/55 px-2.5 py-0.5 text-[11px] font-medium text-amber-100 backdrop-blur-md"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
            {item.pendingJobCount} queued
          </Badge>
        )}
        {orientation === "horizontal" && (
          <Badge
            variant="outline"
            className="rounded-full border-white/20 bg-black/55 px-2 py-0.5 font-mono text-[10px] font-medium text-white/90 backdrop-blur-md"
          >
            16:9
          </Badge>
        )}
        {orientation === "square" && (
          <Badge
            variant="outline"
            className="rounded-full border-white/20 bg-black/55 px-2 py-0.5 font-mono text-[10px] font-medium text-white/90 backdrop-blur-md"
          >
            1:1
          </Badge>
        )}
      </div>

      <div className="absolute right-3.5 top-3.5">
        <FeedOverflowMenu
          filter={filter}
          currentItemId={item.id}
          onSelectFilter={onSelectFilter}
          onRefresh={onRefresh}
          onOpenFullReview={onOpenFullReview}
        />
      </div>

      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-56 bg-gradient-to-t from-black/90 via-black/50 to-transparent" />

      <div className="pointer-events-none absolute bottom-24 left-4 right-4 space-y-0.5">
        <p className="text-sm font-bold text-white drop-shadow-sm">
          @{item.projectSlug}
        </p>
        <p className="text-xs font-medium text-white/85 drop-shadow-sm">
          {formatScheduledLabel(item.scheduledFor, item.status)}
        </p>
        <p className="truncate text-xs text-white/70">{item.title}</p>
      </div>

      <div className="absolute inset-x-0 bottom-5 flex items-center justify-center gap-6">
        <button
          type="button"
          aria-label="Video info"
          data-testid="feed-info-button"
          onClick={() => onOpenInfo(item.id)}
          className="flex h-12 w-12 items-center justify-center rounded-full border border-white/20 bg-white/10 text-white shadow-lg backdrop-blur-md transition-all hover:scale-105 hover:bg-white/20 active:scale-95"
        >
          <Info className="h-5 w-5" />
        </button>
        <button
          type="button"
          aria-label="Request edits"
          data-testid="feed-edit-button"
          onClick={() => onOpenEdit(item.id)}
          className="flex h-12 w-12 items-center justify-center rounded-full border border-white/20 bg-white/10 text-white shadow-lg backdrop-blur-md transition-all hover:scale-105 hover:bg-white/20 active:scale-95"
        >
          <Pencil className="h-5 w-5" />
        </button>
        <button
          type="button"
          aria-label="Approve video"
          data-testid="feed-like-button"
          disabled={isApproving}
          onClick={() => onApprove(item)}
          className={`flex h-12 w-12 items-center justify-center rounded-full border shadow-lg backdrop-blur-md transition-all hover:scale-105 active:scale-95 disabled:pointer-events-none disabled:opacity-50 ${
            isLiked
              ? "border-rose-400/60 bg-rose-500/35 text-rose-200 hover:bg-rose-500/45"
              : "border-white/20 bg-white/10 text-white hover:border-rose-400/50 hover:bg-rose-500/25 hover:text-rose-200"
          }`}
        >
          {isApproving ? (
            <Loader2 className="h-5 w-5 animate-spin" />
          ) : (
            <Heart className={`h-5 w-5 ${isLiked ? "fill-current" : ""}`} />
          )}
        </button>
      </div>
    </div>
  );
});

export function ContentFeedView({
  storageConfigured,
  projectFilter,
  onBackToCalendar,
  onOpenFullReview,
  onItemUpdated,
}: ContentFeedViewProps) {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const slideRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const videoRefs = useRef<Map<string, HTMLVideoElement>>(new Map());
  const modeRef = useRef<StudioScreenMode>({ kind: "feed" });
  const activeIndexRef = useRef(0);
  const itemsRef = useRef<StudioFeedItem[]>([]);
  const programmaticScrollUntilRef = useRef(0);
  const wheelAccumRef = useRef(0);
  const wheelLockUntilRef = useRef(0);
  const wheelResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [mode, setMode] = useState<StudioScreenMode>({ kind: "feed" });
  const [filter, setFilter] = useState<StudioFeedFilter>("review");
  const [refreshKey, setRefreshKey] = useState(0);

  const [items, setItems] = useState<StudioFeedItem[]>([]);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [remoteStorageConfigured, setRemoteStorageConfigured] =
    useState(storageConfigured);

  const [activeIndex, setActiveIndex] = useState(0);
  const [playingItemId, setPlayingItemId] = useState<string | null>(null);
  const [detectedOrientations, setDetectedOrientations] = useState<
    Record<string, VideoOrientation>
  >({});
  const [approvingIds, setApprovingIds] = useState<Set<string>>(
    () => new Set(),
  );

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  const requestKey = `${filter}|${projectFilter}|${refreshKey}`;
  const isLoading =
    storageConfigured && remoteStorageConfigured && loadedKey !== requestKey;

  useEffect(() => {
    if (!storageConfigured) return;

    const controller = new AbortController();
    let cancelled = false;

    const load = async () => {
      try {
        const params = new URLSearchParams({ filter });
        if (projectFilter && projectFilter !== "all") {
          params.set("projectSlug", projectFilter);
        }

        const res = await fetch(`/api/content/studio-feed?${params.toString()}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const data = (await res.json().catch(() => ({}))) as FeedFetchResponse;
        if (!res.ok) {
          throw new Error(data.error || "Failed to load studio feed");
        }
        if (cancelled) return;

        setRemoteStorageConfigured(data.storageConfigured !== false);
        setItems(Array.isArray(data.items) ? data.items : []);
        setError(null);
        setActiveIndex(0);
        setLoadedKey(requestKey);
        if (scrollContainerRef.current) {
          scrollContainerRef.current.scrollTo({ top: 0 });
        }
      } catch (err) {
        if (cancelled || controller.signal.aborted) return;
        setError(
          err instanceof Error ? err.message : "Failed to load studio feed",
        );
        setLoadedKey(requestKey);
      }
    };

    void load();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [storageConfigured, filter, projectFilter, requestKey]);

  const clampedActiveIndex = useMemo(() => {
    if (items.length === 0) return 0;
    return Math.min(activeIndex, items.length - 1);
  }, [activeIndex, items.length]);

  useEffect(() => {
    activeIndexRef.current = clampedActiveIndex;
    itemsRef.current = items;
  }, [clampedActiveIndex, items]);

  const activeItem = items[clampedActiveIndex] ?? null;

  const infoItem = useMemo(
    () =>
      mode.kind === "info"
        ? (items.find((entry) => entry.id === mode.itemId) ?? null)
        : null,
    [items, mode],
  );

  const editItem = useMemo(
    () =>
      mode.kind === "edit"
        ? (items.find((entry) => entry.id === mode.itemId) ?? null)
        : null,
    [items, mode],
  );

  const setSlideRef = useCallback((id: string, el: HTMLDivElement | null) => {
    if (el) {
      slideRefs.current.set(id, el);
    } else {
      slideRefs.current.delete(id);
    }
  }, []);

  const setVideoRef = useCallback((id: string, el: HTMLVideoElement | null) => {
    if (el) {
      videoRefs.current.set(id, el);
    } else {
      videoRefs.current.delete(id);
    }
  }, []);

  const scrollToIndex = useCallback(
    (nextIndex: number) => {
      const container = scrollContainerRef.current;
      const bounded = Math.min(Math.max(0, nextIndex), items.length - 1);
      const target = items[bounded];
      if (!target) return;
      programmaticScrollUntilRef.current =
        Date.now() + PROGRAMMATIC_SCROLL_SETTLE_MS;
      activeIndexRef.current = bounded;
      setActiveIndex(bounded);
      if (container) {
        container.scrollTo({
          top: bounded * container.clientHeight,
          behavior: "smooth",
        });
      }
    },
    [items],
  );

  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container || items.length === 0) return;

    let settleTimer: ReturnType<typeof setTimeout> | null = null;

    const syncActiveFromScroll = () => {
      if (modeRef.current.kind !== "feed") return;
      if (Date.now() < programmaticScrollUntilRef.current) return;
      const height = container.clientHeight;
      if (height <= 0) return;
      const nextIdx = Math.max(
        0,
        Math.min(itemsRef.current.length - 1, Math.round(container.scrollTop / height)),
      );
      setActiveIndex((prev) => (prev === nextIdx ? prev : nextIdx));
    };

    const handleScroll = () => {
      if (settleTimer) clearTimeout(settleTimer);
      settleTimer = setTimeout(syncActiveFromScroll, SCROLL_SETTLE_DEBOUNCE_MS);
    };

    const handleScrollEnd = () => {
      if (settleTimer) {
        clearTimeout(settleTimer);
        settleTimer = null;
      }
      syncActiveFromScroll();
    };

    container.addEventListener("scroll", handleScroll, { passive: true });
    container.addEventListener("scrollend", handleScrollEnd, { passive: true });

    return () => {
      if (settleTimer) clearTimeout(settleTimer);
      container.removeEventListener("scroll", handleScroll);
      container.removeEventListener("scrollend", handleScrollEnd);
    };
  }, [items.length]);

  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container || mode.kind !== "feed" || items.length <= 1) return;

    const handleWheel = (e: WheelEvent) => {
      if (document.querySelector('[role="menu"], [role="dialog"]')) {
        return;
      }
      if (Math.abs(e.deltaY) < Math.abs(e.deltaX)) return;
      e.preventDefault();

      if (wheelResetTimerRef.current) {
        clearTimeout(wheelResetTimerRef.current);
      }
      wheelResetTimerRef.current = setTimeout(() => {
        wheelAccumRef.current = 0;
        wheelResetTimerRef.current = null;
      }, WHEEL_ACCUM_RESET_MS);

      if (Date.now() < wheelLockUntilRef.current) return;

      wheelAccumRef.current += e.deltaY;
      if (Math.abs(wheelAccumRef.current) < WHEEL_STEP_THRESHOLD_PX) return;

      const direction = wheelAccumRef.current > 0 ? 1 : -1;
      wheelAccumRef.current = 0;

      const nextIndex = Math.min(
        Math.max(0, activeIndexRef.current + direction),
        itemsRef.current.length - 1,
      );
      if (nextIndex !== activeIndexRef.current) {
        wheelLockUntilRef.current = Date.now() + WHEEL_GESTURE_COOLDOWN_MS;
        scrollToIndex(nextIndex);
      }
    };

    container.addEventListener("wheel", handleWheel, { passive: false });
    return () => {
      if (wheelResetTimerRef.current) {
        clearTimeout(wheelResetTimerRef.current);
        wheelResetTimerRef.current = null;
      }
      wheelAccumRef.current = 0;
      container.removeEventListener("wheel", handleWheel);
    };
  }, [mode.kind, items.length, scrollToIndex]);

  useEffect(() => {
    const feedVisible = mode.kind === "feed";
    videoRefs.current.forEach((video, id) => {
      if (!feedVisible || !activeItem || id !== activeItem.id) {
        if (!video.paused) {
          video.pause();
        }
      }
    });
  }, [mode.kind, activeItem]);

  // Keyboard navigation in feed mode.
  useEffect(() => {
    if (mode.kind !== "feed" || items.length <= 1) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (document.querySelector('[role="menu"], [role="dialog"]')) {
        return;
      }
      e.preventDefault();
      if (e.key === "ArrowDown") {
        scrollToIndex(clampedActiveIndex + 1);
      } else {
        scrollToIndex(clampedActiveIndex - 1);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [mode.kind, items.length, clampedActiveIndex, scrollToIndex]);

  const handleRefresh = useCallback(() => {
    setError(null);
    setRefreshKey((k) => k + 1);
  }, []);

  const handleTogglePlay = useCallback((itemId: string) => {
    const video = videoRefs.current.get(itemId);
    if (!video) return;
    if (video.paused) {
      video.play().catch(() => {
        setPlayingItemId((curr) => (curr === itemId ? null : curr));
      });
    } else {
      video.pause();
    }
  }, []);

  const handleOrientationDetected = useCallback(
    (itemId: string, orientation: VideoOrientation) => {
      setDetectedOrientations((prev) =>
        prev[itemId] === orientation ? prev : { ...prev, [itemId]: orientation },
      );
    },
    [],
  );

  const handleVideoPlay = useCallback((itemId: string) => {
    setPlayingItemId(itemId);
  }, []);

  const handleVideoPause = useCallback((itemId: string) => {
    setPlayingItemId((curr) => (curr === itemId ? null : curr));
  }, []);

  const handleOpenInfo = useCallback((itemId: string) => {
    setMode({ kind: "info", itemId });
  }, []);

  const handleOpenEdit = useCallback((itemId: string) => {
    setMode({ kind: "edit", itemId });
  }, []);

  const handleApprove = useCallback(
    async (item: StudioFeedItem) => {
      if (approvingIds.has(item.id)) return;

      const prevIndex = activeIndexRef.current;
      const removal = removeStudioFeedItem(itemsRef.current, item.id, prevIndex);

      const video = videoRefs.current.get(item.id);
      if (video && !video.paused) {
        video.pause();
      }
      setPlayingItemId((curr) => (curr === item.id ? null : curr));

      setApprovingIds((prev) => {
        const next = new Set(prev);
        next.add(item.id);
        return next;
      });

      activeIndexRef.current = removal.activeIndex;
      setItems((curr) => removeStudioFeedItem(curr, item.id, activeIndexRef.current).items);
      setActiveIndex(removal.activeIndex);
      if (
        removal.items.length > 0 &&
        removal.activeIndex !== prevIndex &&
        scrollContainerRef.current &&
        scrollContainerRef.current.clientHeight > 0
      ) {
        programmaticScrollUntilRef.current =
          Date.now() + PROGRAMMATIC_SCROLL_SETTLE_MS;
        scrollContainerRef.current.scrollTo({
          top: removal.activeIndex * scrollContainerRef.current.clientHeight,
          behavior: "auto",
        });
      }

      try {
        const res = await fetch(
          `/api/content/${encodeURIComponent(item.id)}/approve`,
          { method: "POST" },
        );
        const data = (await res.json().catch(() => ({}))) as {
          item?: ContentItem;
          message?: ContentReviewMessage;
          job?: QueueJob;
          error?: string;
        };
        if (!res.ok || !data.item) {
          throw new Error(data.error || "Failed to approve video");
        }

        toast.success("Approved and queued for pipeline");
        onItemUpdated(data.item, data.message);
      } catch (err) {
        if (removal.removedIndex !== -1) {
          setItems((curr) =>
            restoreStudioFeedItem(curr, item, removal.removedIndex),
          );
          setActiveIndex(prevIndex);
        }
        toast.error(
          err instanceof Error ? err.message : "Failed to approve video",
        );
      } finally {
        setApprovingIds((prev) => {
          const next = new Set(prev);
          next.delete(item.id);
          return next;
        });
      }
    },
    [approvingIds, onItemUpdated],
  );

  const handleEditSubmitted = useCallback(
    (
      updatedItem: ContentItem,
      job: QueueJob,
      message?: ContentReviewMessage,
    ) => {
      setItems((curr) =>
        curr.map((entry) =>
          entry.id === updatedItem.id
            ? {
                ...entry,
                status: updatedItem.status,
                openFixCount: entry.openFixCount + 1,
                pendingJobCount: entry.pendingJobCount + 1,
                latestJob: toJobSummary(job),
                updatedAt: updatedItem.updatedAt,
              }
            : entry,
        ),
      );
      onItemUpdated(updatedItem, message);
      setMode({ kind: "feed" });
    },
    [onItemUpdated],
  );

  const handleSelectFilter = useCallback((next: StudioFeedFilter) => {
    setFilter(next);
  }, []);

  const renderOverflowMenu = (currentItemId?: string) => (
    <FeedOverflowMenu
      filter={filter}
      currentItemId={currentItemId}
      onSelectFilter={handleSelectFilter}
      onRefresh={handleRefresh}
      onOpenFullReview={onOpenFullReview}
    />
  );

  if (!storageConfigured || !remoteStorageConfigured) {
    return (
      <div
        className="mx-auto flex h-[calc(100vh-220px)] min-h-[420px] max-h-[640px] w-full max-w-[430px] flex-col items-center justify-center gap-3 rounded-2xl border border-white/10 bg-zinc-950 p-8 text-center text-white shadow-2xl"
        data-testid="feed-unconfigured-state"
      >
        <div className="flex h-12 w-12 items-center justify-center rounded-full border border-white/15 bg-white/5">
          <Database className="h-5 w-5 text-white/70" />
        </div>
        <h3 className="text-base font-semibold">D1 storage not configured</h3>
        <p className="max-w-xs text-xs leading-relaxed text-white/60">
          Connect D1 storage to load the Content Studio review feed and dispatch
          approval or edit jobs to the studio queue.
        </p>
      </div>
    );
  }

  return (
    <div className="py-1" data-testid="content-feed-view">
      {mode.kind === "edit" && editItem && (
        <ContentFeedEditView
          item={editItem}
          initialOrientation={
            detectedOrientations[editItem.id] ?? editItem.orientation
          }
          onOrientationDetected={handleOrientationDetected}
          onBack={() => setMode({ kind: "feed" })}
          onSubmitted={handleEditSubmitted}
        />
      )}

      <div className={mode.kind === "edit" && editItem ? "hidden" : "block"}>
        {onBackToCalendar && (
          <div className="mx-auto mb-3 flex w-full max-w-[430px] items-center justify-between">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 gap-1.5 px-2 text-xs text-muted-foreground hover:text-foreground"
              onClick={onBackToCalendar}
              data-testid="feed-back-to-calendar"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Calendar
            </Button>
            <span className="text-xs font-medium text-muted-foreground">
              {filter === "review" ? "Pending Videos" : "All Videos"}
            </span>
          </div>
        )}
        <div className="relative mx-auto flex w-full max-w-[520px] items-center justify-center gap-3">
          {/* Phone-Ratio Dark Cinema Stage */}
          <div className="relative w-full max-w-[430px]">
            {isLoading && items.length === 0 ? (
              <div className="flex h-[calc(100vh-220px)] min-h-[560px] max-h-[820px] w-full flex-col items-center justify-center gap-3 rounded-2xl border border-white/10 bg-zinc-950 text-white shadow-2xl">
                <Loader2 className="h-6 w-6 animate-spin text-white/70" />
                <p className="text-xs text-white/60">Loading studio feed...</p>
              </div>
            ) : error && items.length === 0 ? (
              <div className="relative flex h-[calc(100vh-220px)] min-h-[560px] max-h-[820px] w-full flex-col items-center justify-center gap-4 rounded-2xl border border-white/10 bg-zinc-950 p-8 text-center text-white shadow-2xl">
                <div className="absolute right-4 top-4">{renderOverflowMenu()}</div>
                <div className="flex h-12 w-12 items-center justify-center rounded-full border border-rose-500/30 bg-rose-500/10">
                  <AlertCircle className="h-5 w-5 text-rose-400" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-base font-semibold">
                    Could not load feed
                  </h3>
                  <p className="max-w-xs text-xs text-white/60">{error}</p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="gap-1.5 border-white/20 bg-white/5 text-white hover:bg-white/15 hover:text-white"
                  onClick={handleRefresh}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Try again
                </Button>
              </div>
            ) : items.length === 0 ? (
              <div
                className="relative flex h-[calc(100vh-220px)] min-h-[560px] max-h-[820px] w-full flex-col items-center justify-center gap-4 rounded-2xl border border-white/10 bg-gradient-to-b from-zinc-900 via-zinc-950 to-black p-8 text-center text-white shadow-2xl"
                data-testid="feed-empty-state"
              >
                <div className="absolute right-4 top-4">{renderOverflowMenu()}</div>
                <div className="flex h-14 w-14 items-center justify-center rounded-full border border-white/15 bg-white/5">
                  {filter === "review" ? (
                    <Check className="h-6 w-6 text-emerald-400" />
                  ) : (
                    <Film className="h-6 w-6 text-white/60" />
                  )}
                </div>
                <div className="space-y-1">
                  <h3 className="text-lg font-semibold tracking-tight">
                    {filter === "review" ? "All videos reviewed" : "No videos yet"}
                  </h3>
                  <p className="max-w-xs text-xs leading-relaxed text-white/60">
                    {filter === "review"
                      ? "Every video in the review queue has been processed. Switch to All videos to browse the full catalog."
                      : "Create or upload a video item in Content Studio to preview and review it here."}
                  </p>
                </div>
                <div className="flex items-center gap-2 pt-1">
                  {filter === "review" && (
                    <Button
                      type="button"
                      size="sm"
                      className="bg-white text-zinc-950 hover:bg-white/90"
                      onClick={() => setFilter("all")}
                    >
                      All videos
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="gap-1.5 border-white/20 bg-white/5 text-white hover:bg-white/15 hover:text-white"
                    onClick={handleRefresh}
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Refresh
                  </Button>
                </div>
              </div>
            ) : (
              <div
                ref={scrollContainerRef}
                data-testid="feed-scroll-container"
                className="h-[calc(100vh-220px)] min-h-[560px] max-h-[820px] w-full snap-y snap-mandatory overflow-y-auto overscroll-contain rounded-2xl border border-white/10 bg-zinc-950 shadow-2xl [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
              >
                {items.map((item, idx) => (
                  <ContentFeedSlide
                    key={item.id}
                    item={item}
                    filter={filter}
                    orientation={detectedOrientations[item.id] ?? item.orientation}
                    isActive={idx === clampedActiveIndex}
                    shouldMountVideo={Math.abs(idx - clampedActiveIndex) <= 1}
                    isPlaying={playingItemId === item.id}
                    isApproving={approvingIds.has(item.id)}
                    setSlideRef={setSlideRef}
                    setVideoRef={setVideoRef}
                    onSelectFilter={handleSelectFilter}
                    onRefresh={handleRefresh}
                    onOpenFullReview={onOpenFullReview}
                    onTogglePlay={handleTogglePlay}
                    onVideoPlay={handleVideoPlay}
                    onVideoPause={handleVideoPause}
                    onOrientationDetected={handleOrientationDetected}
                    onOpenInfo={handleOpenInfo}
                    onOpenEdit={handleOpenEdit}
                    onApprove={handleApprove}
                  />
                ))}
              </div>
            )}
          </div>

          {/* Subtle Up/Down Navigation on Desktop */}
          {items.length > 1 && (
            <div className="hidden flex-col items-center gap-2 md:flex">
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="h-9 w-9 rounded-full"
                aria-label="Previous video"
                disabled={clampedActiveIndex <= 0}
                onClick={() => scrollToIndex(clampedActiveIndex - 1)}
              >
                <ChevronUp className="h-4 w-4" />
              </Button>
              <span className="font-mono text-[10px] tabular-nums text-muted-foreground">
                {clampedActiveIndex + 1}/{items.length}
              </span>
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="h-9 w-9 rounded-full"
                aria-label="Next video"
                disabled={clampedActiveIndex >= items.length - 1}
                onClick={() => scrollToIndex(clampedActiveIndex + 1)}
              >
                <ChevronDown className="h-4 w-4" />
              </Button>
            </div>
          )}
        </div>
      </div>

      {/* Info Sheet */}
      <ContentFeedInfoSheet
        open={mode.kind === "info" && Boolean(infoItem)}
        onOpenChange={(open) => {
          if (!open) setMode({ kind: "feed" });
        }}
        item={infoItem}
        detectedOrientation={
          infoItem ? (detectedOrientations[infoItem.id] ?? null) : null
        }
        onOpenFullReview={(itemId) => {
          setMode({ kind: "feed" });
          onOpenFullReview(itemId);
        }}
      />
    </div>
  );
}
