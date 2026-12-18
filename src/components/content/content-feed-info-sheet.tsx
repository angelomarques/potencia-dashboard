"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  formatScheduledLabel,
  type StudioFeedItem,
  type VideoOrientation,
} from "@/lib/content/studio-feed";
import {
  CONTENT_STATUS_META,
  SOCIAL_PLATFORM_META,
  type ContentAttachment,
  type ContentInsight,
  type ContentItem,
  type ContentReviewMessage,
} from "@/lib/content/types";
import type { QueueJob, QueueJobStatus } from "@/lib/queue/types";
import {
  AlertCircle,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Layers,
  Loader2,
  RefreshCw,
  Tag,
} from "lucide-react";

interface ContentDetailPayload {
  item: ContentItem;
  messages: ContentReviewMessage[];
  insights: ContentInsight[];
  attachments: ContentAttachment[];
}

interface FetchState {
  key: string;
  detail: ContentDetailPayload | null;
  jobs: QueueJob[];
  error: string | null;
}

const JOB_STATUS_BADGE: Record<QueueJobStatus, string> = {
  queued:
    "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  running: "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300",
  done: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  failed: "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300",
  cancelled:
    "border-zinc-500/30 bg-zinc-500/10 text-zinc-700 dark:text-zinc-300",
};

const ORIENTATION_LABEL: Record<VideoOrientation, string> = {
  vertical: "9:16",
  horizontal: "16:9",
  square: "1:1",
};

function resolveAttachmentUrl(attachment: ContentAttachment): string | null {
  const fileUrl = attachment.fileUrl?.trim();
  if (fileUrl) return fileUrl;
  const r2Key = attachment.r2Key?.trim();
  if (r2Key) return `/api/content/media?key=${encodeURIComponent(r2Key)}`;
  return null;
}

function isJobLinkedToItem(job: QueueJob, contentItemId: string): boolean {
  const raw = job.payload?.contentItemId;
  if (typeof raw === "string" && raw.trim().length > 0) {
    return raw.trim() === contentItemId;
  }
  return true;
}

interface ContentFeedInfoSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  item: StudioFeedItem | null;
  detectedOrientation?: VideoOrientation | null;
  onOpenFullReview: (itemId: string) => void;
}

export function ContentFeedInfoSheet({
  open,
  onOpenChange,
  item,
  detectedOrientation,
  onOpenFullReview,
}: ContentFeedInfoSheetProps) {
  const [retryCount, setRetryCount] = useState(0);
  const [fetchState, setFetchState] = useState<FetchState | null>(null);

  const requestKey =
    open && item ? `${item.id}:${item.projectSlug}:${retryCount}` : null;

  useEffect(() => {
    if (!open || !item || !requestKey) return;

    const controller = new AbortController();
    let cancelled = false;

    const load = async () => {
      try {
        const [detailRes, jobsRes] = await Promise.all([
          fetch(`/api/content/${encodeURIComponent(item.id)}`, {
            cache: "no-store",
            signal: controller.signal,
          }),
          fetch(
            `/api/queue/jobs?queueName=studio&projectSlug=${encodeURIComponent(item.projectSlug)}&limit=10`,
            {
              cache: "no-store",
              signal: controller.signal,
            },
          ),
        ]);

        const detailData = (await detailRes.json().catch(() => ({}))) as
          | ContentDetailPayload
          | { error?: string };
        if (!detailRes.ok) {
          throw new Error(
            ("error" in detailData && detailData.error) ||
              "Failed to load video details",
          );
        }

        const jobsData = (await jobsRes.json().catch(() => ({}))) as {
          jobs?: QueueJob[];
        };
        const linkedJobs =
          jobsRes.ok && Array.isArray(jobsData.jobs)
            ? jobsData.jobs.filter((job) => isJobLinkedToItem(job, item.id))
            : [];

        if (!cancelled) {
          setFetchState({
            key: requestKey,
            detail: detailData as ContentDetailPayload,
            jobs: linkedJobs,
            error: null,
          });
        }
      } catch (err) {
        if (cancelled || controller.signal.aborted) return;
        setFetchState({
          key: requestKey,
          detail: null,
          jobs: [],
          error:
            err instanceof Error ? err.message : "Failed to load video details",
        });
      }
    };

    void load();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [open, item, requestKey]);

  const activeState = fetchState?.key === requestKey ? fetchState : null;
  const loading = Boolean(requestKey) && activeState === null;
  const detailItem = activeState?.detail?.item ?? null;
  const attachments = useMemo(
    () => activeState?.detail?.attachments ?? [],
    [activeState],
  );
  const jobs = activeState?.jobs ?? [];

  const effectiveStatus = detailItem?.status ?? item?.status ?? "idea";
  const statusMeta = CONTENT_STATUS_META[effectiveStatus];
  const scheduledFor = detailItem?.scheduledFor ?? item?.scheduledFor ?? null;
  const title = detailItem?.title ?? item?.title ?? "Video details";
  const description = detailItem?.description ?? item?.description ?? null;
  const caption = detailItem?.caption ?? item?.caption ?? null;
  const sourcePrompt = detailItem?.sourcePrompt ?? item?.sourcePrompt ?? null;
  const targetPlatforms =
    detailItem?.targetPlatforms ?? item?.targetPlatforms ?? [];
  const tags = detailItem?.tags ?? item?.tags ?? [];
  const orientation = detectedOrientation ?? item?.orientation ?? "vertical";

  const thumbnailEntries = useMemo(() => {
    const seen = new Set<string>();
    const entries: Array<{ id: string; url: string; label: string }> = [];

    const primaryThumb =
      detailItem?.thumbnailUrl?.trim() || item?.thumbnailUrl?.trim() || null;
    if (primaryThumb && !seen.has(primaryThumb)) {
      seen.add(primaryThumb);
      entries.push({
        id: "primary-thumb",
        url: primaryThumb,
        label: "Primary thumbnail",
      });
    }

    for (const att of attachments) {
      const isImage =
        att.role === "image" ||
        Boolean(att.contentType?.toLowerCase().startsWith("image/"));
      if (!isImage) continue;
      const url = resolveAttachmentUrl(att);
      if (!url || seen.has(url)) continue;
      seen.add(url);
      entries.push({
        id: att.id,
        url,
        label: att.title || att.fileName || "Image attachment",
      });
    }

    return entries;
  }, [attachments, detailItem, item]);

  const scriptAttachments = useMemo(
    () => attachments.filter((att) => att.role === "script"),
    [attachments],
  );

  return (
    <Sheet open={open && Boolean(item)} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="flex w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-lg"
        data-testid="feed-info-sheet"
      >
        <SheetHeader className="border-b border-border/70 px-6 py-5 pr-12 text-left">
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              variant="outline"
              className={`text-[11px] font-medium ${statusMeta.badgeClass}`}
            >
              {statusMeta.label}
            </Badge>
            <Badge variant="outline" className="font-mono text-[11px]">
              {ORIENTATION_LABEL[orientation]}
            </Badge>
            {item && (
              <span className="text-xs font-medium text-muted-foreground">
                @{item.projectSlug}
              </span>
            )}
          </div>
          <SheetTitle className="mt-1 text-lg leading-snug">{title}</SheetTitle>
          <SheetDescription className="text-xs">
            {formatScheduledLabel(scheduledFor, effectiveStatus)}
            {item?.projectName && item.projectName !== item.projectSlug
              ? ` · ${item.projectName}`
              : ""}
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
          {activeState?.error && (
            <div className="flex items-start justify-between gap-3 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300">
              <div className="flex items-start gap-2">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{activeState.error}</span>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 shrink-0 gap-1 px-2 text-xs"
                onClick={() => setRetryCount((c) => c + 1)}
              >
                <RefreshCw className="h-3 w-3" />
                Retry
              </Button>
            </div>
          )}

          {(targetPlatforms.length > 0 || tags.length > 0) && (
            <section className="space-y-2">
              {targetPlatforms.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {targetPlatforms.map((platform) => {
                    const meta = SOCIAL_PLATFORM_META[platform];
                    return (
                      <Badge
                        key={platform}
                        variant="outline"
                        className={`text-[11px] ${meta.badgeClass}`}
                      >
                        {meta.label}
                      </Badge>
                    );
                  })}
                </div>
              )}
              {tags.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {tags.map((tag) => (
                    <Badge
                      key={tag}
                      variant="secondary"
                      className="gap-1 text-[11px] font-normal"
                    >
                      <Tag className="h-2.5 w-2.5" />
                      {tag}
                    </Badge>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* Thumbnails */}
          <section className="space-y-2.5">
            <h4 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              <ImageIcon className="h-3.5 w-3.5" />
              Thumbnails
            </h4>
            {loading && thumbnailEntries.length === 0 ? (
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Loading thumbnails...
              </div>
            ) : thumbnailEntries.length > 0 ? (
              <div className="grid grid-cols-2 gap-2.5">
                {thumbnailEntries.map((thumb) => (
                  <a
                    key={thumb.id}
                    href={thumb.url}
                    target="_blank"
                    rel="noreferrer"
                    className="group relative overflow-hidden rounded-lg border border-border/70 bg-muted"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={thumb.url}
                      alt={thumb.label}
                      className="aspect-video w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                      loading="lazy"
                    />
                    <span className="absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/80 to-transparent px-2 py-1.5 text-[10px] font-medium text-white">
                      {thumb.label}
                    </span>
                  </a>
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">—</p>
            )}
          </section>

          {/* Description */}
          <section className="space-y-1.5">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Description
            </h4>
            <p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground/90">
              {description?.trim() ? description : "—"}
            </p>
          </section>

          {/* Caption */}
          <section className="space-y-1.5">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Caption
            </h4>
            <p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground/90">
              {caption?.trim() ? caption : "—"}
            </p>
          </section>

          {/* Script */}
          <section className="space-y-2.5">
            <h4 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              <FileText className="h-3.5 w-3.5" />
              Script
            </h4>
            {loading && scriptAttachments.length === 0 && !sourcePrompt ? (
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Loading script...
              </div>
            ) : scriptAttachments.length === 0 && !sourcePrompt?.trim() ? (
              <p className="text-sm text-muted-foreground">—</p>
            ) : (
              <div className="space-y-3">
                {scriptAttachments.map((att) => {
                  const downloadUrl = resolveAttachmentUrl(att);
                  return (
                    <div
                      key={att.id}
                      className="space-y-2 rounded-lg border border-border/70 bg-muted/40 p-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-semibold text-foreground">
                          {att.title || att.fileName || "Script"}
                        </span>
                        {downloadUrl && (
                          <a
                            href={downloadUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-primary hover:underline"
                          >
                            Open
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>
                      {att.textContent?.trim() && (
                        <pre className="max-h-52 overflow-y-auto whitespace-pre-wrap rounded-md bg-background/80 p-2.5 font-mono text-xs leading-relaxed text-foreground/90">
                          {att.textContent}
                        </pre>
                      )}
                      {att.notes?.trim() && (
                        <p className="text-xs text-muted-foreground">
                          {att.notes}
                        </p>
                      )}
                    </div>
                  );
                })}
                {sourcePrompt?.trim() && (
                  <div className="space-y-1.5 rounded-lg border border-border/70 bg-muted/30 p-3">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                      Source Prompt
                    </p>
                    <p className="whitespace-pre-wrap text-xs leading-relaxed text-foreground/90">
                      {sourcePrompt}
                    </p>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Studio Queue Jobs */}
          <section className="space-y-2.5">
            <h4 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              <Layers className="h-3.5 w-3.5" />
              Studio Queue Jobs
            </h4>
            {loading ? (
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Loading queue jobs...
              </div>
            ) : jobs.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                No studio queue jobs linked yet.
              </p>
            ) : (
              <div className="space-y-2">
                {jobs.map((job) => (
                  <div
                    key={job.id}
                    className="space-y-1.5 rounded-lg border border-border/70 bg-card p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <Badge
                        variant="outline"
                        className={`text-[10px] capitalize ${JOB_STATUS_BADGE[job.status]}`}
                      >
                        {job.status}
                      </Badge>
                      <span className="font-mono text-[10px] text-muted-foreground">
                        {job.kind}
                      </span>
                    </div>
                    <p className="text-xs font-medium text-foreground">
                      {job.title}
                    </p>
                    {job.error && (
                      <p className="rounded bg-rose-500/10 px-2 py-1 text-[11px] text-rose-700 dark:text-rose-300">
                        {job.error}
                      </p>
                    )}
                    {!job.error && job.resultSummary && (
                      <p className="text-[11px] text-muted-foreground">
                        {job.resultSummary}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        <SheetFooter className="border-t border-border/70 px-6 py-4">
          <Button
            type="button"
            className="w-full gap-2"
            onClick={() => {
              if (!item) return;
              onOpenChange(false);
              onOpenFullReview(item.id);
            }}
          >
            <ExternalLink className="h-4 w-4" />
            Open full review sheet
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
