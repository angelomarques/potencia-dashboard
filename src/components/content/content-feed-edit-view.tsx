"use client";

import React, { useCallback, useMemo, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type {
  StudioFeedItem,
  VideoOrientation,
} from "@/lib/content/studio-feed";
import {
  CONTENT_STATUS_META,
  formatClipRange,
  parseTimestampSeconds,
  type ContentItem,
  type ContentReviewMessage,
} from "@/lib/content/types";
import type { QueueJob } from "@/lib/queue/types";
import {
  AlertCircle,
  ArrowLeft,
  Film,
  Loader2,
  Maximize2,
  Pause,
  Play,
  Plus,
  Scissors,
  Send,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";

const ORIENTATION_LABEL: Record<VideoOrientation, string> = {
  vertical: "9:16",
  horizontal: "16:9",
  square: "1:1",
};

const FILMSTRIP_TICKS = Array.from({ length: 16 }, (_, idx) => idx);
const MIN_CLIP_DURATION_SEC = 0.2;

interface TimelineClip {
  id: string;
  startSec: number;
  endSec: number;
}

type DragInteraction =
  | { kind: "scrub" }
  | { kind: "create"; clipId: string; anchorSec: number }
  | { kind: "resize-start"; clipId: string }
  | { kind: "resize-end"; clipId: string };

function roundToTwo(val: number): number {
  return Math.round(val * 100) / 100;
}

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

function formatScrubTime(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds >= 0 ? seconds : 0;
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const tenths = Math.floor((safe - Math.floor(safe)) * 10);
  return `${mins}:${String(secs).padStart(2, "0")}.${tenths}`;
}

function createClipId(): string {
  return `clip_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

interface ClipTimeInputProps {
  value: number;
  maxDuration: number;
  ariaLabel: string;
  testId: string;
  onCommit: (nextSeconds: number) => void;
}

function ClipTimeInput({
  value,
  maxDuration,
  ariaLabel,
  testId,
  onCommit,
}: ClipTimeInputProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const displayed = draft ?? formatScrubTime(value);

  const commit = () => {
    if (draft === null) return;
    const parsed = parseTimestampSeconds(draft);
    setDraft(null);
    if (parsed !== null) {
      onCommit(roundToTwo(clamp(parsed, 0, maxDuration)));
    }
  };

  return (
    <input
      type="text"
      inputMode="decimal"
      aria-label={ariaLabel}
      data-testid={testId}
      value={displayed}
      onFocus={(e) => {
        setDraft(formatScrubTime(value));
        e.currentTarget.select();
      }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          commit();
          e.currentTarget.blur();
        } else if (e.key === "Escape") {
          setDraft(null);
          e.currentTarget.blur();
        }
      }}
      className="h-7 w-[72px] rounded-md border border-white/15 bg-zinc-950 px-2 text-center font-mono text-xs tabular-nums text-white focus:border-amber-400/70 focus:outline-none"
    />
  );
}

interface ContentFeedEditViewProps {
  item: StudioFeedItem;
  initialOrientation: VideoOrientation;
  onOrientationDetected?: (itemId: string, orientation: VideoOrientation) => void;
  onBack: () => void;
  onSubmitted: (
    updatedItem: ContentItem,
    job: QueueJob,
    message?: ContentReviewMessage,
  ) => void;
}

export function ContentFeedEditView({
  item,
  initialOrientation,
  onOrientationDetected,
  onBack,
  onSubmitted,
}: ContentFeedEditViewProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const timelineRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<DragInteraction | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [detectedDuration, setDetectedDuration] = useState<number | null>(null);
  const [orientation, setOrientation] =
    useState<VideoOrientation>(initialOrientation);
  const [clips, setClips] = useState<TimelineClip[]>([]);
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
  const [previewingClipId, setPreviewingClipId] = useState<string | null>(null);
  const [selectClipMode, setSelectClipMode] = useState(false);
  const [changes, setChanges] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const duration =
    detectedDuration && detectedDuration > 0
      ? detectedDuration
      : item.durationSeconds && item.durationSeconds > 0
        ? item.durationSeconds
        : 30;

  const statusMeta = CONTENT_STATUS_META[item.status];
  const playheadPct = clamp((currentTime / duration) * 100, 0, 100);

  const sortedClips = useMemo(
    () =>
      [...clips].sort((a, b) =>
        a.startSec !== b.startSec
          ? a.startSec - b.startSec
          : a.endSec - b.endSec,
      ),
    [clips],
  );

  const selectedClip = useMemo(
    () => clips.find((clip) => clip.id === selectedClipId) ?? null,
    [clips, selectedClipId],
  );

  const rulerMarks = useMemo(() => {
    return [0, 0.25, 0.5, 0.75, 1].map((ratio) => ({
      ratio,
      label: formatScrubTime(duration * ratio),
    }));
  }, [duration]);

  const seekToSeconds = useCallback(
    (targetSeconds: number) => {
      const clamped = clamp(targetSeconds, 0, duration);
      setCurrentTime(clamped);
      const video = videoRef.current;
      if (video && Number.isFinite(video.duration) && video.duration > 0) {
        video.currentTime = Math.min(video.duration, clamped);
      }
    },
    [duration],
  );

  const getSecondsFromClientX = useCallback(
    (clientX: number): number | null => {
      const track = timelineRef.current;
      if (!track) return null;
      const rect = track.getBoundingClientRect();
      if (rect.width <= 0) return null;
      const ratio = clamp((clientX - rect.left) / rect.width, 0, 1);
      return roundToTwo(ratio * duration);
    },
    [duration],
  );

  const updateClipBounds = useCallback(
    (clipId: string, nextStart: number, nextEnd: number) => {
      const clampedStart = roundToTwo(clamp(nextStart, 0, duration));
      const clampedEnd = roundToTwo(clamp(nextEnd, 0, duration));
      const orderedStart = Math.min(clampedStart, clampedEnd);
      const orderedEnd = Math.max(clampedStart, clampedEnd);
      setClips((prev) =>
        prev.map((clip) =>
          clip.id === clipId
            ? { ...clip, startSec: orderedStart, endSec: orderedEnd }
            : clip,
        ),
      );
    },
    [duration],
  );

  const handleTimelinePointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
  ) => {
    const sec = getSecondsFromClientX(e.clientX);
    if (sec === null) return;
    setPreviewingClipId(null);

    if (selectClipMode || e.shiftKey) {
      const clipId = createClipId();
      const initialEnd = roundToTwo(
        Math.min(duration, sec + Math.min(MIN_CLIP_DURATION_SEC, duration)),
      );
      setClips((prev) => [...prev, { id: clipId, startSec: sec, endSec: initialEnd }]);
      setSelectedClipId(clipId);
      dragRef.current = { kind: "create", clipId, anchorSec: sec };
    } else {
      dragRef.current = { kind: "scrub" };
    }

    e.currentTarget.setPointerCapture(e.pointerId);
    seekToSeconds(sec);
  };

  const handleTimelinePointerMove = (
    e: React.PointerEvent<HTMLDivElement>,
  ) => {
    const interaction = dragRef.current;
    if (!interaction) return;
    const sec = getSecondsFromClientX(e.clientX);
    if (sec === null) return;

    if (interaction.kind === "scrub") {
      seekToSeconds(sec);
      return;
    }

    if (interaction.kind === "create") {
      const startSec = Math.min(interaction.anchorSec, sec);
      const endSec = Math.max(interaction.anchorSec, sec);
      const ensuredEnd =
        endSec - startSec < MIN_CLIP_DURATION_SEC
          ? Math.min(duration, startSec + MIN_CLIP_DURATION_SEC)
          : endSec;
      updateClipBounds(interaction.clipId, startSec, ensuredEnd);
      seekToSeconds(sec);
      return;
    }

    if (interaction.kind === "resize-start") {
      setClips((prev) =>
        prev.map((clip) => {
          if (clip.id !== interaction.clipId) return clip;
          const maxStart = Math.max(0, clip.endSec - MIN_CLIP_DURATION_SEC);
          const nextStart = roundToTwo(clamp(sec, 0, maxStart));
          return { ...clip, startSec: nextStart };
        }),
      );
      seekToSeconds(sec);
      return;
    }

    if (interaction.kind === "resize-end") {
      setClips((prev) =>
        prev.map((clip) => {
          if (clip.id !== interaction.clipId) return clip;
          const minEnd = Math.min(duration, clip.startSec + MIN_CLIP_DURATION_SEC);
          const nextEnd = roundToTwo(clamp(sec, minEnd, duration));
          return { ...clip, endSec: nextEnd };
        }),
      );
      seekToSeconds(sec);
    }
  };

  const handleTimelinePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    const finished = dragRef.current;
    dragRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (finished.kind === "create") {
      setSelectClipMode(false);
    }
  };

  const startHandleDrag = (
    e: React.PointerEvent<HTMLButtonElement>,
    clipId: string,
    edge: "resize-start" | "resize-end",
  ) => {
    e.stopPropagation();
    setPreviewingClipId(null);
    setSelectedClipId(clipId);
    dragRef.current = { kind: edge, clipId };
    timelineRef.current?.setPointerCapture(e.pointerId);
  };

  const handleTimelineKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 5 : 1;
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      seekToSeconds(currentTime - step);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      seekToSeconds(currentTime + step);
    } else if (e.key === "Home") {
      e.preventDefault();
      seekToSeconds(0);
    } else if (e.key === "End") {
      e.preventDefault();
      seekToSeconds(duration);
    }
  };

  const togglePlay = () => {
    const video = videoRef.current;
    if (!video) return;
    setPreviewingClipId(null);
    if (video.paused) {
      video.play().catch(() => {
        setIsPlaying(false);
      });
    } else {
      video.pause();
    }
  };

  const handlePreviewClip = (clip: TimelineClip) => {
    const video = videoRef.current;
    setSelectedClipId(clip.id);
    if (!video) {
      seekToSeconds(clip.startSec);
      return;
    }
    if (previewingClipId === clip.id && !video.paused) {
      video.pause();
      setPreviewingClipId(null);
      return;
    }
    seekToSeconds(clip.startSec);
    setPreviewingClipId(clip.id);
    video.play().catch(() => {
      setPreviewingClipId(null);
      setIsPlaying(false);
    });
  };

  const handleFullscreen = () => {
    const video = videoRef.current;
    if (!video?.requestFullscreen) return;
    void video.requestFullscreen().catch(() => {});
  };

  const handleAddClipAtPlayhead = () => {
    const defaultSpan = Math.min(5, Math.max(1, roundToTwo(duration * 0.15)));
    let startSec = roundToTwo(currentTime);
    let endSec = roundToTwo(Math.min(duration, startSec + defaultSpan));
    if (endSec - startSec < MIN_CLIP_DURATION_SEC) {
      startSec = roundToTwo(Math.max(0, duration - defaultSpan));
      endSec = roundToTwo(duration);
    }
    const id = createClipId();
    setClips((prev) => [...prev, { id, startSec, endSec }]);
    setSelectedClipId(id);
  };

  const handleSetIn = () => {
    const nextIn = roundToTwo(currentTime);
    if (selectedClip) {
      const nextEnd =
        selectedClip.endSec <= nextIn
          ? roundToTwo(Math.min(duration, nextIn + Math.min(3, duration)))
          : selectedClip.endSec;
      updateClipBounds(selectedClip.id, nextIn, nextEnd);
      return;
    }
    const defaultSpan = Math.min(5, Math.max(1, roundToTwo(duration * 0.15)));
    const nextEnd = roundToTwo(Math.min(duration, nextIn + defaultSpan));
    const id = createClipId();
    setClips((prev) => [...prev, { id, startSec: nextIn, endSec: nextEnd }]);
    setSelectedClipId(id);
  };

  const handleSetOut = () => {
    const nextOut = roundToTwo(currentTime);
    if (selectedClip) {
      updateClipBounds(selectedClip.id, selectedClip.startSec, nextOut);
      return;
    }
    const defaultSpan = Math.min(5, Math.max(1, roundToTwo(duration * 0.15)));
    const nextStart = roundToTwo(Math.max(0, nextOut - defaultSpan));
    const id = createClipId();
    setClips((prev) => [...prev, { id, startSec: nextStart, endSec: nextOut }]);
    setSelectedClipId(id);
  };

  const handleRemoveClip = (clipId: string) => {
    setClips((prev) => {
      const next = prev.filter((clip) => clip.id !== clipId);
      if (selectedClipId === clipId) {
        setSelectedClipId(next[next.length - 1]?.id ?? null);
      }
      return next;
    });
    if (previewingClipId === clipId) {
      setPreviewingClipId(null);
    }
  };

  const handleClearClips = () => {
    setClips([]);
    setSelectedClipId(null);
    setPreviewingClipId(null);
  };

  const handleSubmit = async () => {
    const trimmed = changes.trim();
    if (!trimmed || submitting) return;

    const clipPayload = sortedClips.map((clip) => ({
      startSec: clip.startSec,
      endSec: clip.endSec,
      label: formatClipRange(clip.startSec, clip.endSec),
    }));
    const clipStartSec =
      clipPayload.length > 0 ? clipPayload[0].startSec : null;
    const clipEndSec =
      clipPayload.length > 0
        ? Math.max(...clipPayload.map((clip) => clip.endSec))
        : null;

    setSubmitting(true);
    setSubmitError(null);
    try {
      const res = await fetch(
        `/api/content/${encodeURIComponent(item.id)}/request-changes`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            changes: trimmed,
            clipStartSec,
            clipEndSec,
            clips: clipPayload,
          }),
        },
      );
      const data = (await res.json().catch(() => ({}))) as {
        item?: ContentItem;
        job?: QueueJob;
        message?: ContentReviewMessage;
        error?: string;
      };
      if (!res.ok || !data.item || !data.job) {
        throw new Error(data.error || "Failed to send edit request to queue");
      }
      toast.success(
        clipPayload.length > 0
          ? `Edit request (${clipPayload.length} ${clipPayload.length === 1 ? "clip" : "clips"}) sent to studio queue`
          : "Edit request sent to studio queue",
      );
      onSubmitted(data.item, data.job, data.message);
    } catch (err) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : "Failed to send edit request to queue",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="mx-auto flex w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-zinc-950 text-white shadow-2xl"
      data-testid="content-feed-edit-view"
    >
      {/* Top Bar */}
      <div className="flex items-center gap-3 border-b border-white/10 px-4 py-3 sm:px-5">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-8 w-8 shrink-0 rounded-full text-white/80 hover:bg-white/10 hover:text-white"
          onClick={onBack}
          aria-label="Back to feed"
          data-testid="edit-back-button"
        >
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-white">
            {item.title}
          </p>
          <p className="truncate text-[11px] text-white/55">
            @{item.projectSlug}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <Badge
            variant="outline"
            className="border-white/15 bg-white/5 font-mono text-[10px] text-white/80"
          >
            {ORIENTATION_LABEL[orientation]}
          </Badge>
          <Badge
            variant="outline"
            className={`text-[10px] ${statusMeta.badgeClass}`}
          >
            {statusMeta.label}
          </Badge>
        </div>
      </div>

      <div className="space-y-5 p-4 sm:p-6">
        {/* Expanded Video Preview */}
        <div
          className="relative flex h-[56vh] min-h-[340px] max-h-[680px] items-center justify-center overflow-hidden rounded-xl border border-white/10 bg-black"
          data-testid="edit-video-stage"
        >
          {item.mediaUrl ? (
            <>
              <video
                ref={videoRef}
                src={item.mediaUrl}
                poster={item.thumbnailUrl ?? undefined}
                playsInline
                preload="metadata"
                className="h-full w-full cursor-pointer object-contain"
                onClick={togglePlay}
                onPlay={() => setIsPlaying(true)}
                onPause={() => setIsPlaying(false)}
                onEnded={() => {
                  setIsPlaying(false);
                  setPreviewingClipId(null);
                }}
                onLoadedMetadata={(e) => {
                  const video = e.currentTarget;
                  if (Number.isFinite(video.duration) && video.duration > 0) {
                    setDetectedDuration(video.duration);
                  }
                  if (video.videoWidth > 0 && video.videoHeight > 0) {
                    const nextOrientation: VideoOrientation =
                      video.videoWidth > video.videoHeight
                        ? "horizontal"
                        : video.videoWidth === video.videoHeight
                          ? "square"
                          : "vertical";
                    setOrientation(nextOrientation);
                    onOrientationDetected?.(item.id, nextOrientation);
                  }
                }}
                onTimeUpdate={(e) => {
                  if (dragRef.current) return;
                  const now = e.currentTarget.currentTime;
                  setCurrentTime(now);
                  if (previewingClipId) {
                    const active = clips.find((c) => c.id === previewingClipId);
                    if (active && now >= active.endSec) {
                      e.currentTarget.pause();
                      e.currentTarget.currentTime = active.endSec;
                      setCurrentTime(active.endSec);
                      setPreviewingClipId(null);
                    }
                  }
                }}
              />
              {!isPlaying && (
                <button
                  type="button"
                  onClick={togglePlay}
                  aria-label="Play video"
                  className="absolute flex h-16 w-16 items-center justify-center rounded-full border border-white/25 bg-black/55 text-white backdrop-blur-md transition-transform hover:scale-105 hover:bg-black/70"
                >
                  <Play className="ml-0.5 h-7 w-7 fill-current" />
                </button>
              )}
              <div className="pointer-events-none absolute left-3 top-3 flex items-center gap-2">
                <span className="rounded-full border border-white/15 bg-black/65 px-2.5 py-1 font-mono text-xs tabular-nums text-white/90 backdrop-blur-sm">
                  {formatScrubTime(currentTime)} / {formatScrubTime(duration)}
                </span>
                {selectedClip && (
                  <span className="rounded-full border border-amber-400/40 bg-amber-500/20 px-2.5 py-1 font-mono text-xs text-amber-200 backdrop-blur-sm">
                    {formatClipRange(selectedClip.startSec, selectedClip.endSec)}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={handleFullscreen}
                aria-label="Fullscreen preview"
                data-testid="edit-fullscreen-button"
                className="absolute bottom-3 right-3 flex h-9 w-9 items-center justify-center rounded-full border border-white/20 bg-black/60 text-white/90 backdrop-blur-sm transition-colors hover:bg-black/80 hover:text-white"
              >
                <Maximize2 className="h-4 w-4" />
              </button>
            </>
          ) : item.thumbnailUrl ? (
            <div className="relative flex h-full w-full items-center justify-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={item.thumbnailUrl}
                alt={item.title}
                className="h-full w-full object-contain opacity-80"
              />
              <span className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full border border-white/15 bg-black/75 px-3 py-1 text-xs text-white/80">
                No render attached yet
              </span>
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center gap-2 py-12 text-white/50">
              <Film className="h-10 w-10" />
              <span className="text-xs">No render attached yet</span>
            </div>
          )}
        </div>

        {/* Interactive Multi-Clip Timeline */}
        <div className="space-y-3 rounded-xl border border-white/10 bg-zinc-900/50 p-3.5 sm:p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-white/90">
                Timeline Clips
              </span>
              <span className="font-mono text-xs tabular-nums text-white/60">
                {formatScrubTime(currentTime)} / {formatScrubTime(duration)}
              </span>
              {sortedClips.length > 0 && (
                <Badge
                  variant="outline"
                  className="border-amber-400/40 bg-amber-400/15 font-mono text-[10px] text-amber-200"
                  data-testid="edit-clips-count"
                >
                  {sortedClips.length}{" "}
                  {sortedClips.length === 1 ? "clip" : "clips"}
                </Badge>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className={`h-7 gap-1 px-2.5 text-xs ${
                  selectClipMode
                    ? "border-amber-400 bg-amber-400/20 text-amber-100 hover:bg-amber-400/30 hover:text-amber-50"
                    : "border-white/15 bg-white/5 text-white hover:bg-white/15 hover:text-white"
                }`}
                onClick={() => setSelectClipMode((prev) => !prev)}
                data-testid="edit-drag-select-toggle"
              >
                <Scissors className="h-3 w-3" />
                {selectClipMode ? "Dragging clip..." : "Drag to select"}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 gap-1 border-amber-400/35 bg-amber-400/10 px-2.5 text-xs text-amber-100 hover:bg-amber-400/20 hover:text-white"
                onClick={handleAddClipAtPlayhead}
                data-testid="edit-add-clip"
              >
                <Plus className="h-3 w-3" />
                Add clip
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 border-white/15 bg-white/5 px-2.5 text-xs text-white hover:bg-white/15 hover:text-white"
                onClick={handleSetIn}
                data-testid="edit-set-in"
              >
                Set In
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 border-white/15 bg-white/5 px-2.5 text-xs text-white hover:bg-white/15 hover:text-white"
                onClick={handleSetOut}
                data-testid="edit-set-out"
              >
                Set Out
              </Button>
              {sortedClips.length > 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 gap-1 px-2 text-xs text-white/70 hover:bg-white/10 hover:text-white"
                  onClick={handleClearClips}
                  data-testid="edit-clear-clips"
                >
                  <X className="h-3 w-3" />
                  Clear all
                </Button>
              )}
            </div>
          </div>

          {/* Filmstrip Track */}
          <div className="pt-2.5">
            <div
              ref={timelineRef}
              role="slider"
              tabIndex={0}
              aria-label="Video timeline scrubber"
              aria-valuemin={0}
              aria-valuemax={roundToTwo(duration)}
              aria-valuenow={roundToTwo(currentTime)}
              data-testid="edit-timeline"
              onPointerDown={handleTimelinePointerDown}
              onPointerMove={handleTimelinePointerMove}
              onPointerUp={handleTimelinePointerUp}
              onPointerCancel={handleTimelinePointerUp}
              onKeyDown={handleTimelineKeyDown}
              className={`relative h-16 w-full select-none touch-none rounded-lg border bg-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 ${
                selectClipMode
                  ? "cursor-crosshair border-amber-400/60"
                  : "cursor-ew-resize border-white/15"
              }`}
            >
              {/* Filmstrip ticks & sprockets */}
              <div className="pointer-events-none grid h-full w-full grid-cols-[repeat(16,minmax(0,1fr))] overflow-hidden rounded-lg">
                {FILMSTRIP_TICKS.map((idx) => (
                  <div
                    key={idx}
                    className={`relative h-full border-r border-white/10 last:border-r-0 ${
                      idx % 2 === 0 ? "bg-zinc-900" : "bg-zinc-800/70"
                    }`}
                  >
                    <span className="absolute left-1/2 top-1 h-1 w-1.5 -translate-x-1/2 rounded-[1px] bg-white/15" />
                    <span className="absolute bottom-1 left-1/2 h-1 w-1.5 -translate-x-1/2 rounded-[1px] bg-white/15" />
                  </div>
                ))}
              </div>

              {/* Selected Clips on Timeline */}
              {sortedClips.map((clip, idx) => {
                const startPct = clamp((clip.startSec / duration) * 100, 0, 100);
                const endPct = clamp((clip.endSec / duration) * 100, 0, 100);
                const widthPct = Math.max(1.2, endPct - startPct);
                const isSelected = clip.id === selectedClipId;

                return (
                  <div
                    key={clip.id}
                    data-testid={`timeline-clip-${idx}`}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      setSelectedClipId(clip.id);
                      seekToSeconds(clip.startSec);
                    }}
                    className={`absolute inset-y-0.5 rounded-md border-2 transition-colors ${
                      isSelected
                        ? "z-10 border-amber-400 bg-amber-400/30 shadow-[0_0_12px_rgba(251,191,36,0.35)]"
                        : "z-[5] border-amber-400/60 bg-amber-400/20 hover:bg-amber-400/25"
                    }`}
                    style={{
                      left: `${startPct}%`,
                      width: `${widthPct}%`,
                    }}
                  >
                    {/* Clip number pill inside wide-enough clips */}
                    {widthPct >= 6 && (
                      <span className="pointer-events-none absolute left-1.5 top-1 rounded bg-black/70 px-1 py-0.5 font-mono text-[9px] font-semibold text-amber-200">
                        #{idx + 1}
                      </span>
                    )}

                    {/* Left trim handle */}
                    <button
                      type="button"
                      aria-label={`Adjust clip ${idx + 1} start`}
                      data-testid={`timeline-clip-${idx}-start-handle`}
                      onPointerDown={(e) =>
                        startHandleDrag(e, clip.id, "resize-start")
                      }
                      className="absolute -left-1.5 inset-y-0 flex w-3 cursor-col-resize items-center justify-center rounded-l bg-amber-400/90 text-zinc-950 hover:bg-amber-300"
                    >
                      <span className="h-4 w-0.5 rounded-full bg-zinc-950/75" />
                    </button>

                    {/* Right trim handle */}
                    <button
                      type="button"
                      aria-label={`Adjust clip ${idx + 1} end`}
                      data-testid={`timeline-clip-${idx}-end-handle`}
                      onPointerDown={(e) =>
                        startHandleDrag(e, clip.id, "resize-end")
                      }
                      className="absolute -right-1.5 inset-y-0 flex w-3 cursor-col-resize items-center justify-center rounded-r bg-amber-400/90 text-zinc-950 hover:bg-amber-300"
                    >
                      <span className="h-4 w-0.5 rounded-full bg-zinc-950/75" />
                    </button>
                  </div>
                );
              })}

              {/* Playhead + Top Triangle Marker */}
              <div
                className="pointer-events-none absolute -top-2.5 bottom-0 z-20 flex flex-col items-center"
                style={{ left: `${playheadPct}%`, transform: "translateX(-50%)" }}
              >
                <div className="h-0 w-0 border-x-[6px] border-t-[8px] border-x-transparent border-t-rose-500 drop-shadow" />
                <div className="w-[2px] flex-1 bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.8)]" />
              </div>
            </div>

            {/* Ruler labels */}
            <div className="mt-1.5 flex items-center justify-between font-mono text-[10px] tabular-nums text-white/40">
              {rulerMarks.map((mark) => (
                <span key={mark.ratio}>{mark.label}</span>
              ))}
            </div>
          </div>

          {/* Selected Clips List with Exact Timeframe Controls */}
          {sortedClips.length > 0 ? (
            <div className="space-y-1.5 pt-1" data-testid="edit-clips-list">
              {sortedClips.map((clip, idx) => {
                const isSelected = clip.id === selectedClipId;
                const isClipPreviewing = previewingClipId === clip.id && isPlaying;
                const clipDuration = roundToTwo(Math.max(0, clip.endSec - clip.startSec));

                return (
                  <div
                    key={clip.id}
                    data-testid={`edit-clip-row-${idx}`}
                    onClick={() => {
                      setSelectedClipId(clip.id);
                      seekToSeconds(clip.startSec);
                    }}
                    className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-2.5 py-2 transition-colors ${
                      isSelected
                        ? "border-amber-400/50 bg-amber-400/10"
                        : "border-white/10 bg-zinc-950/70 hover:border-white/20"
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge
                        variant="outline"
                        className="border-amber-400/40 bg-amber-400/15 font-mono text-[10px] text-amber-200"
                      >
                        Clip {idx + 1}
                      </Badge>
                      <div
                        className="flex items-center gap-1.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <ClipTimeInput
                          value={clip.startSec}
                          maxDuration={duration}
                          ariaLabel={`Clip ${idx + 1} start time`}
                          testId={`edit-clip-${idx}-start-input`}
                          onCommit={(nextStart) => {
                            const nextEnd = Math.max(nextStart, clip.endSec);
                            updateClipBounds(clip.id, nextStart, nextEnd);
                            seekToSeconds(nextStart);
                          }}
                        />
                        <span className="text-xs text-white/45">to</span>
                        <ClipTimeInput
                          value={clip.endSec}
                          maxDuration={duration}
                          ariaLabel={`Clip ${idx + 1} end time`}
                          testId={`edit-clip-${idx}-end-input`}
                          onCommit={(nextEnd) => {
                            const nextStart = Math.min(clip.startSec, nextEnd);
                            updateClipBounds(clip.id, nextStart, nextEnd);
                            seekToSeconds(nextEnd);
                          }}
                        />
                      </div>
                      <span className="font-mono text-[11px] tabular-nums text-white/50">
                        ({clipDuration.toFixed(1)}s)
                      </span>
                    </div>

                    <div
                      className="flex items-center gap-1"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-7 gap-1 px-2 text-xs text-white/80 hover:bg-white/10 hover:text-white"
                        onClick={() => handlePreviewClip(clip)}
                        data-testid={`edit-clip-${idx}-preview`}
                      >
                        {isClipPreviewing ? (
                          <Pause className="h-3 w-3" />
                        ) : (
                          <Play className="h-3 w-3" />
                        )}
                        {isClipPreviewing ? "Pause" : "Play"}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-white/60 hover:bg-rose-500/15 hover:text-rose-300"
                        aria-label={`Remove clip ${idx + 1}`}
                        onClick={() => handleRemoveClip(clip.id)}
                        data-testid={`edit-clip-${idx}-remove`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-[11px] text-white/45">
              Tip: Click <span className="text-white/75">Add clip</span>,{" "}
              <span className="text-white/75">Drag to select</span> (or hold{" "}
              <span className="font-mono text-white/75">Shift</span> + drag on the
              timeline) to mark one or more specific timeframes to send to the
              queue.
            </p>
          )}
        </div>

        {/* Changes! Form */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-semibold text-white">Changes!</h3>
            {sortedClips.length > 0 && (
              <span className="text-xs text-amber-200/85">
                {sortedClips.length}{" "}
                {sortedClips.length === 1 ? "clip timeframe" : "clip timeframes"}{" "}
                will be sent to the studio queue
              </span>
            )}
          </div>
          <Textarea
            rows={4}
            value={changes}
            onChange={(e) => {
              setChanges(e.target.value);
              if (submitError) setSubmitError(null);
            }}
            placeholder={
              sortedClips.length > 0
                ? "Describe the changes you want for the selected clip timeframes..."
                : "Describe the changes you want at this moment or across the video..."
            }
            className="resize-none border-white/15 bg-zinc-900/90 text-sm text-white placeholder:text-white/40 focus-visible:ring-white/30"
            data-testid="edit-changes-textarea"
          />

          {submitError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs text-rose-200"
            >
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{submitError}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="text-white/75 hover:bg-white/10 hover:text-white"
              onClick={onBack}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              className="gap-1.5 bg-white text-zinc-950 hover:bg-white/90"
              disabled={changes.trim().length === 0 || submitting}
              onClick={() => void handleSubmit()}
              data-testid="edit-submit-button"
            >
              {submitting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              {sortedClips.length > 0
                ? `Send to queue (${sortedClips.length} ${sortedClips.length === 1 ? "clip" : "clips"})`
                : "Send to queue"}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
