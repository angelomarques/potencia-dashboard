"use client";

import React, { useCallback, useRef, useState } from "react";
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
  Play,
  Send,
  X,
} from "lucide-react";
import { toast } from "sonner";

const ORIENTATION_LABEL: Record<VideoOrientation, string> = {
  vertical: "9:16",
  horizontal: "16:9",
  square: "1:1",
};

const FILMSTRIP_TICKS = Array.from({ length: 12 }, (_, idx) => idx);

function roundToTwo(val: number): number {
  return Math.round(val * 100) / 100;
}

function formatScrubTime(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds >= 0 ? seconds : 0;
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const tenths = Math.floor((safe - Math.floor(safe)) * 10);
  return `${mins}:${String(secs).padStart(2, "0")}.${tenths}`;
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
  const draggingRef = useRef(false);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [detectedDuration, setDetectedDuration] = useState<number | null>(null);
  const [orientation, setOrientation] =
    useState<VideoOrientation>(initialOrientation);
  const [clipStartSec, setClipStartSec] = useState<number | null>(null);
  const [clipEndSec, setClipEndSec] = useState<number | null>(null);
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
  const clipLabel = formatClipRange(clipStartSec, clipEndSec);
  const playheadPct = Math.min(100, Math.max(0, (currentTime / duration) * 100));

  const rangeStartPct =
    clipStartSec !== null
      ? Math.min(100, Math.max(0, (clipStartSec / duration) * 100))
      : null;
  const rangeEndPct =
    clipEndSec !== null
      ? Math.min(100, Math.max(0, (clipEndSec / duration) * 100))
      : null;

  const seekToSeconds = useCallback(
    (targetSeconds: number) => {
      const clamped = Math.min(duration, Math.max(0, targetSeconds));
      setCurrentTime(clamped);
      const video = videoRef.current;
      if (video && Number.isFinite(video.duration) && video.duration > 0) {
        video.currentTime = Math.min(video.duration, clamped);
      }
    },
    [duration],
  );

  const seekFromClientX = useCallback(
    (clientX: number) => {
      const track = timelineRef.current;
      if (!track) return;
      const rect = track.getBoundingClientRect();
      if (rect.width <= 0) return;
      const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
      seekToSeconds(ratio * duration);
    },
    [duration, seekToSeconds],
  );

  const handleTimelinePointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
  ) => {
    draggingRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    seekFromClientX(e.clientX);
  };

  const handleTimelinePointerMove = (
    e: React.PointerEvent<HTMLDivElement>,
  ) => {
    if (!draggingRef.current) return;
    seekFromClientX(e.clientX);
  };

  const handleTimelinePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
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
    if (video.paused) {
      video.play().catch(() => {
        setIsPlaying(false);
      });
    } else {
      video.pause();
    }
  };

  const handleFullscreen = () => {
    const video = videoRef.current;
    if (!video?.requestFullscreen) return;
    void video.requestFullscreen().catch(() => {});
  };

  const handleSetIn = () => {
    const nextIn = roundToTwo(currentTime);
    setClipStartSec(nextIn);
    if (clipEndSec !== null && clipEndSec < nextIn) {
      setClipEndSec(null);
    }
  };

  const handleSetOut = () => {
    const nextOut = roundToTwo(currentTime);
    if (clipStartSec !== null && nextOut < clipStartSec) {
      setClipEndSec(clipStartSec);
      setClipStartSec(nextOut);
    } else {
      setClipEndSec(nextOut);
    }
  };

  const handleClearRange = () => {
    setClipStartSec(null);
    setClipEndSec(null);
  };

  const handleSubmit = async () => {
    const trimmed = changes.trim();
    if (!trimmed || submitting) return;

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
      toast.success("Edit request sent to studio queue");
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
      className="mx-auto flex w-full max-w-[520px] flex-col overflow-hidden rounded-2xl border border-white/10 bg-zinc-950 text-white shadow-2xl"
      data-testid="content-feed-edit-view"
    >
      {/* Top Bar */}
      <div className="flex items-center gap-3 border-b border-white/10 px-4 py-3">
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

      <div className="space-y-5 p-4 sm:p-5">
        {/* Video Preview */}
        <div className="relative flex max-h-[40vh] min-h-[200px] items-center justify-center overflow-hidden rounded-xl border border-white/10 bg-black">
          {item.mediaUrl ? (
            <>
              <video
                ref={videoRef}
                src={item.mediaUrl}
                poster={item.thumbnailUrl ?? undefined}
                playsInline
                preload="metadata"
                className="max-h-[40vh] w-full cursor-pointer object-contain"
                onClick={togglePlay}
                onPlay={() => setIsPlaying(true)}
                onPause={() => setIsPlaying(false)}
                onEnded={() => setIsPlaying(false)}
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
                  if (!draggingRef.current) {
                    setCurrentTime(e.currentTarget.currentTime);
                  }
                }}
              />
              {!isPlaying && (
                <button
                  type="button"
                  onClick={togglePlay}
                  aria-label="Play video"
                  className="absolute flex h-14 w-14 items-center justify-center rounded-full border border-white/25 bg-black/55 text-white backdrop-blur-md transition-transform hover:scale-105 hover:bg-black/70"
                >
                  <Play className="ml-0.5 h-6 w-6 fill-current" />
                </button>
              )}
              <button
                type="button"
                onClick={handleFullscreen}
                aria-label="Fullscreen preview"
                data-testid="edit-fullscreen-button"
                className="absolute bottom-2.5 right-2.5 flex h-8 w-8 items-center justify-center rounded-full border border-white/20 bg-black/60 text-white/90 backdrop-blur-sm transition-colors hover:bg-black/80 hover:text-white"
              >
                <Maximize2 className="h-3.5 w-3.5" />
              </button>
            </>
          ) : item.thumbnailUrl ? (
            <div className="relative flex max-h-[40vh] w-full items-center justify-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={item.thumbnailUrl}
                alt={item.title}
                className="max-h-[40vh] w-full object-contain opacity-80"
              />
              <span className="absolute bottom-2.5 left-1/2 -translate-x-1/2 rounded-full border border-white/15 bg-black/75 px-3 py-1 text-[11px] text-white/80">
                No render attached yet
              </span>
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center gap-2 py-12 text-white/50">
              <Film className="h-8 w-8" />
              <span className="text-xs">No render attached yet</span>
            </div>
          )}
        </div>

        {/* Filmstrip Timeline Scrubber */}
        <div className="space-y-2.5">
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
              className="relative h-12 w-full cursor-ew-resize select-none touch-none rounded-lg border border-white/15 bg-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
            >
              {/* Filmstrip ticks & sprockets */}
              <div className="pointer-events-none grid h-full w-full grid-cols-12 overflow-hidden rounded-lg">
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

              {/* Selected Clip Range */}
              {rangeStartPct !== null &&
                rangeEndPct !== null &&
                rangeEndPct > rangeStartPct && (
                  <div
                    className="pointer-events-none absolute inset-y-0 border-x-2 border-amber-400 bg-amber-400/25"
                    style={{
                      left: `${rangeStartPct}%`,
                      width: `${Math.max(1, rangeEndPct - rangeStartPct)}%`,
                    }}
                  />
                )}
              {rangeStartPct !== null &&
                (rangeEndPct === null || rangeEndPct <= rangeStartPct) && (
                  <div
                    className="pointer-events-none absolute inset-y-0 w-0.5 bg-amber-400"
                    style={{ left: `${rangeStartPct}%` }}
                  />
                )}
              {rangeStartPct === null && rangeEndPct !== null && (
                <div
                  className="pointer-events-none absolute inset-y-0 w-0.5 bg-amber-400"
                  style={{ left: `${rangeEndPct}%` }}
                />
              )}

              {/* Playhead + Top Triangle Marker */}
              <div
                className="pointer-events-none absolute -top-2.5 bottom-0 z-10 flex flex-col items-center"
                style={{ left: `${playheadPct}%`, transform: "translateX(-50%)" }}
              >
                <div className="h-0 w-0 border-x-[6px] border-t-[8px] border-x-transparent border-t-rose-500 drop-shadow" />
                <div className="w-[2px] flex-1 bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.8)]" />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs tabular-nums text-white/80">
                {formatScrubTime(currentTime)} / {formatScrubTime(duration)}
              </span>
              {clipLabel && (
                <Badge
                  variant="outline"
                  className="border-amber-400/40 bg-amber-400/15 font-mono text-[10px] text-amber-200"
                >
                  {clipLabel}
                </Badge>
              )}
            </div>
            <div className="flex items-center gap-1.5">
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
              {(clipStartSec !== null || clipEndSec !== null) && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 gap-1 px-2 text-xs text-white/70 hover:bg-white/10 hover:text-white"
                  onClick={handleClearRange}
                >
                  <X className="h-3 w-3" />
                  Clear
                </Button>
              )}
            </div>
          </div>
        </div>

        {/* Changes! Form */}
        <div className="space-y-3">
          <h3 className="text-base font-semibold text-white">Changes!</h3>
          <Textarea
            rows={4}
            value={changes}
            onChange={(e) => {
              setChanges(e.target.value);
              if (submitError) setSubmitError(null);
            }}
            placeholder="Describe the changes you want at this moment..."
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
              Send to queue
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
