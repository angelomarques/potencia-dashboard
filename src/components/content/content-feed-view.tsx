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

export function ContentFeedView({
  storageConfigured,
  projectFilter,
  onOpenFullReview,
  onItemUpdated,
}: ContentFeedViewProps) {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const slideRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const videoRefs = useRef<Map<string, HTMLVideoElement>>(new Map());
  const modeRef = useRef<StudioScreenMode>({ kind: "feed" });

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

  // Track which slide is currently visible inside the snap-scroll viewport.
  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container || items.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (modeRef.current.kind !== "feed") return;
        let bestId: string | null = null;
        let bestRatio = 0;
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio > bestRatio) {
            bestRatio = entry.intersectionRatio;
            bestId = (entry.target as HTMLElement).dataset.itemId ?? null;
          }
        }
        if (bestId && bestRatio >= 0.5) {
          const nextIdx = items.findIndex((item) => item.id === bestId);
          if (nextIdx !== -1) {
            setActiveIndex(nextIdx);
          }
        }
      },
      { root: container, threshold: [0.5, 0.75, 0.95] },
    );

    for (const item of items) {
      const el = slideRefs.current.get(item.id);
      if (el) observer.observe(el);
    }

    return () => {
      observer.disconnect();
    };
  }, [items]);

  // Pause non-active videos (and all feed videos when in info/edit mode).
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

  const scrollToIndex = useCallback(
    (nextIndex: number) => {
      const bounded = Math.min(Math.max(0, nextIndex), items.length - 1);
      const target = items[bounded];
      if (!target) return;
      setActiveIndex(bounded);
      const slideEl = slideRefs.current.get(target.id);
      if (slideEl) {
        slideEl.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    },
    [items],
  );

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

  const handleApprove = useCallback(
    async (item: StudioFeedItem) => {
      if (approvingIds.has(item.id)) return;

      const prevItems = items;
      const prevIndex = clampedActiveIndex;

      setApprovingIds((prev) => {
        const next = new Set(prev);
        next.add(item.id);
        return next;
      });

      if (filter === "review") {
        const nextItems = prevItems.filter((entry) => entry.id !== item.id);
        setItems(nextItems);
        setActiveIndex(
          Math.min(prevIndex, Math.max(0, nextItems.length - 1)),
        );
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

        if (filter === "all") {
          setItems((curr) =>
            curr.map((entry) =>
              entry.id === item.id
                ? {
                    ...entry,
                    status: data.item!.status,
                    pendingJobCount: entry.pendingJobCount + 1,
                    latestJob: data.job ? toJobSummary(data.job) : entry.latestJob,
                    updatedAt: data.item!.updatedAt,
                  }
                : entry,
            ),
          );
        }

        toast.success("Approved and queued for pipeline");
        onItemUpdated(data.item, data.message);
      } catch (err) {
        if (filter === "review") {
          setItems(prevItems);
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
    [approvingIds, clampedActiveIndex, filter, items, onItemUpdated],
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

  const renderOverflowMenu = (currentItemId?: string) => (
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
            if (filter !== "review") setFilter("review");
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
            if (filter !== "all") setFilter("all");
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
        <DropdownMenuItem onSelect={handleRefresh}>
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
                className="h-[calc(100vh-220px)] min-h-[560px] max-h-[820px] w-full snap-y snap-mandatory overflow-y-auto scroll-smooth rounded-2xl border border-white/10 bg-zinc-950 shadow-2xl [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
              >
                {items.map((item, idx) => {
                  const orientation =
                    detectedOrientations[item.id] ?? item.orientation;
                  const isPlaying = playingItemId === item.id;
                  const isApproving = approvingIds.has(item.id);
                  const isActive = idx === clampedActiveIndex;

                  return (
                    <div
                      key={item.id}
                      data-item-id={item.id}
                      data-testid="feed-slide"
                      ref={(el) => {
                        if (el) {
                          slideRefs.current.set(item.id, el);
                        } else {
                          slideRefs.current.delete(item.id);
                        }
                      }}
                      className="relative h-full w-full shrink-0 snap-start snap-always overflow-hidden bg-zinc-950 text-white"
                    >
                      {/* Media Stage */}
                      {item.mediaUrl ? (
                        <div className="relative flex h-full w-full items-center justify-center bg-black">
                          <video
                            ref={(el) => {
                              if (el) {
                                videoRefs.current.set(item.id, el);
                              } else {
                                videoRefs.current.delete(item.id);
                              }
                            }}
                            src={item.mediaUrl}
                            poster={item.thumbnailUrl ?? undefined}
                            playsInline
                            loop
                            preload={isActive ? "auto" : "metadata"}
                            onClick={() => handleTogglePlay(item.id)}
                            onPlay={() => setPlayingItemId(item.id)}
                            onPause={() =>
                              setPlayingItemId((curr) =>
                                curr === item.id ? null : curr,
                              )
                            }
                            onLoadedMetadata={(e) => {
                              const video = e.currentTarget;
                              if (
                                video.videoWidth > 0 &&
                                video.videoHeight > 0
                              ) {
                                const detected: VideoOrientation =
                                  video.videoWidth > video.videoHeight
                                    ? "horizontal"
                                    : video.videoWidth === video.videoHeight
                                      ? "square"
                                      : "vertical";
                                handleOrientationDetected(item.id, detected);
                              }
                            }}
                            className={`h-full w-full cursor-pointer ${
                              orientation === "vertical"
                                ? "object-cover"
                                : "object-contain"
                            }`}
                          />
                          {!isPlaying && (
                            <button
                              type="button"
                              aria-label="Play video"
                              onClick={() => handleTogglePlay(item.id)}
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
                              orientation === "vertical"
                                ? "object-cover"
                                : "object-contain"
                            } opacity-85`}
                          />
                          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                            <span className="rounded-full border border-white/15 bg-black/65 px-3.5 py-1.5 text-xs font-medium text-white/85 backdrop-blur-md">
                              No render attached yet
                            </span>
                          </div>
                        </div>
                      ) : (
                        <div className="flex h-full w-full flex-col items-center justify-center gap-3 bg-gradient-to-b from-zinc-900 via-zinc-950 to-black text-white/50">
                          <div className="flex h-14 w-14 items-center justify-center rounded-full border border-white/10 bg-white/5">
                            <Film className="h-6 w-6" />
                          </div>
                          <span className="text-xs font-medium text-white/60">
                            No render attached yet
                          </span>
                        </div>
                      )}

                      {/* Top Gradient Scrim */}
                      <div className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-black/65 to-transparent" />

                      {/* Top-Left Status Badges */}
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

                      {/* Top-Right Overflow Menu */}
                      <div className="absolute right-3.5 top-3.5">
                        {renderOverflowMenu(item.id)}
                      </div>

                      {/* Bottom Gradient Scrim */}
                      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-56 bg-gradient-to-t from-black/90 via-black/50 to-transparent" />

                      {/* Bottom-Left Overlay Metadata */}
                      <div className="pointer-events-none absolute bottom-24 left-4 right-4 space-y-0.5">
                        <p className="text-sm font-bold text-white drop-shadow-sm">
                          @{item.projectSlug}
                        </p>
                        <p className="text-xs font-medium text-white/85 drop-shadow-sm">
                          {formatScheduledLabel(item.scheduledFor, item.status)}
                        </p>
                        <p className="truncate text-xs text-white/70">
                          {item.title}
                        </p>
                      </div>

                      {/* Bottom Action Bar */}
                      <div className="absolute inset-x-0 bottom-5 flex items-center justify-center gap-6">
                        <button
                          type="button"
                          aria-label="Video info"
                          data-testid="feed-info-button"
                          onClick={() =>
                            setMode({ kind: "info", itemId: item.id })
                          }
                          className="flex h-12 w-12 items-center justify-center rounded-full border border-white/20 bg-white/10 text-white shadow-lg backdrop-blur-md transition-all hover:scale-105 hover:bg-white/20 active:scale-95"
                        >
                          <Info className="h-5 w-5" />
                        </button>
                        <button
                          type="button"
                          aria-label="Request edits"
                          data-testid="feed-edit-button"
                          onClick={() =>
                            setMode({ kind: "edit", itemId: item.id })
                          }
                          className="flex h-12 w-12 items-center justify-center rounded-full border border-white/20 bg-white/10 text-white shadow-lg backdrop-blur-md transition-all hover:scale-105 hover:bg-white/20 active:scale-95"
                        >
                          <Pencil className="h-5 w-5" />
                        </button>
                        <button
                          type="button"
                          aria-label="Approve video"
                          data-testid="feed-like-button"
                          disabled={isApproving}
                          onClick={() => void handleApprove(item)}
                          className="flex h-12 w-12 items-center justify-center rounded-full border border-white/20 bg-white/10 text-white shadow-lg backdrop-blur-md transition-all hover:scale-105 hover:border-rose-400/50 hover:bg-rose-500/25 hover:text-rose-200 active:scale-95 disabled:pointer-events-none disabled:opacity-50"
                        >
                          {isApproving ? (
                            <Loader2 className="h-5 w-5 animate-spin" />
                          ) : (
                            <Heart className="h-5 w-5" />
                          )}
                        </button>
                      </div>
                    </div>
                  );
                })}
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
