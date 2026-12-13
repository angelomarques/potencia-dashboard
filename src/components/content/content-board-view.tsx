"use client";

import React, { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  CONTENT_BOARD_COLUMNS,
  CONTENT_STATUSES,
  CONTENT_STATUS_META,
  formatClipRange,
  GENERATOR_TOOL_META,
  MEDIA_TYPE_META,
  SOCIAL_PLATFORM_META,
  type ContentItemWithStats,
  type ContentStatus,
} from "@/lib/content/types";
import type { ContentProjectOption } from "@/lib/content/repo";
import {
  AlertCircle,
  Archive,
  CalendarClock,
  Eye,
  Film,
  Image as ImageIcon,
  Layers,
  MessageSquare,
  Paperclip,
  Play,
  Plus,
  Sparkles,
} from "lucide-react";

function formatScheduledShort(ms: number): string {
  try {
    return new Date(ms).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
    });
  } catch {
    return "Scheduled";
  }
}

function MediaTypeIcon({
  mediaType,
  className = "h-4 w-4",
}: {
  mediaType: ContentItemWithStats["mediaType"];
  className?: string;
}) {
  if (mediaType === "image") return <ImageIcon className={className} />;
  if (mediaType === "carousel") return <Layers className={className} />;
  return <Film className={className} />;
}

interface ContentBoardViewProps {
  items: ContentItemWithStats[];
  projects: ContentProjectOption[];
  storageConfigured: boolean;
  onSelectItem: (itemId: string) => void;
  onQuickStatusChange: (itemId: string, status: ContentStatus) => Promise<void>;
  onNewContentForStatus: (status: ContentStatus) => void;
}

export function ContentBoardView({
  items,
  projects,
  storageConfigured,
  onSelectItem,
  onQuickStatusChange,
  onNewContentForStatus,
}: ContentBoardViewProps) {
  const [showArchived, setShowArchived] = useState(false);

  const projectNameBySlug = useMemo(
    () => new Map(projects.map((p) => [p.slug, p.name])),
    [projects],
  );

  const archivedCount = useMemo(
    () => items.filter((item) => item.status === "archived").length,
    [items],
  );

  const columnsToRender: ContentStatus[] = useMemo(
    () =>
      showArchived
        ? [...CONTENT_BOARD_COLUMNS, "archived"]
        : [...CONTENT_BOARD_COLUMNS],
    [showArchived],
  );

  const itemsByStatus = useMemo(() => {
    const map = new Map<ContentStatus, ContentItemWithStats[]>();
    for (const status of CONTENT_STATUSES) {
      map.set(status, []);
    }
    for (const item of items) {
      const list = map.get(item.status);
      if (list) {
        list.push(item);
      }
    }
    return map;
  }, [items]);

  return (
    <div className="space-y-3" data-testid="content-board-view">
      {/* Board Sub-bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          Click any card to watch/preview, post timestamped clip fix requests,
          or sync AI agent updates.
        </p>

        <Button
          type="button"
          variant={showArchived ? "secondary" : "outline"}
          size="sm"
          className="h-7 gap-1.5 text-xs"
          onClick={() => setShowArchived((prev) => !prev)}
          data-testid="toggle-archived-column"
        >
          <Archive className="h-3.5 w-3.5" />
          {showArchived ? "Hide Archived" : `Show Archived (${archivedCount})`}
        </Button>
      </div>

      {/* Horizontal Scrollable Pipeline Columns */}
      <div className="flex gap-4 overflow-x-auto pb-4 items-start">
        {columnsToRender.map((status) => {
          const meta = CONTENT_STATUS_META[status];
          const columnItems = itemsByStatus.get(status) ?? [];

          return (
            <div
              key={status}
              className="flex flex-col flex-shrink-0 w-80 rounded-xl bg-muted/40 border border-border/70 shadow-sm overflow-hidden"
              data-testid={`content-column-${status}`}
            >
              {/* Column Header */}
              <div className="flex items-center justify-between p-3.5 border-b border-border/50 bg-background/60">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="h-2.5 w-2.5 rounded-full shrink-0 ring-2 ring-background"
                    style={{ backgroundColor: meta.dotColor }}
                  />
                  <h3 className="font-semibold text-sm tracking-tight text-foreground truncate">
                    {meta.label}
                  </h3>
                  <Badge
                    variant="secondary"
                    className="h-5 px-1.5 text-[11px] font-medium rounded-full bg-background/80"
                  >
                    {columnItems.length}
                  </Badge>
                </div>

                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  disabled={!storageConfigured}
                  className="h-7 w-7 text-muted-foreground hover:text-foreground shrink-0"
                  onClick={() => onNewContentForStatus(status)}
                  title={`New content in ${meta.label}`}
                >
                  <Plus className="h-4 w-4" />
                  <span className="sr-only">Add to {meta.label}</span>
                </Button>
              </div>

              {/* Cards Container */}
              <div className="p-2.5 space-y-2.5 min-h-[180px] max-h-[68vh] overflow-y-auto">
                {columnItems.length === 0 ? (
                  <div
                    onClick={() => {
                      if (storageConfigured) onNewContentForStatus(status);
                    }}
                    className={`flex flex-col items-center justify-center p-6 border border-dashed border-border/70 rounded-lg text-center ${
                      storageConfigured
                        ? "cursor-pointer hover:border-primary/40 hover:bg-background/40 transition-colors"
                        : ""
                    }`}
                  >
                    <p className="text-xs text-muted-foreground">
                      No items in {meta.label}
                    </p>
                    {storageConfigured && (
                      <span className="text-[11px] text-primary/80 mt-1 flex items-center gap-1 font-medium">
                        <Plus className="h-3 w-3" /> Add content
                      </span>
                    )}
                  </div>
                ) : (
                  columnItems.map((item) => {
                    const projectLabel =
                      projectNameBySlug.get(item.projectSlug) ??
                      item.projectSlug;
                    const toolMeta =
                      GENERATOR_TOOL_META[item.generatorTool] ??
                      GENERATOR_TOOL_META.other;
                    const durationLabel = formatClipRange(
                      item.durationSeconds,
                      null,
                    );
                    const previewImage =
                      item.thumbnailUrl ||
                      (item.mediaType === "image" ? item.mediaUrl : null);

                    return (
                      <Card
                        key={item.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => onSelectItem(item.id)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            onSelectItem(item.id);
                          }
                        }}
                        className="group p-3 bg-card/95 hover:bg-card border-border/80 hover:border-primary/40 transition-all shadow-sm hover:shadow-md rounded-lg cursor-pointer space-y-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        data-testid="content-card"
                      >
                        {/* Media Thumbnail or Stylized Preview */}
                        {previewImage ? (
                          <div className="relative overflow-hidden rounded-md border border-border/60 bg-muted">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={previewImage}
                              alt={item.title}
                              className="h-28 w-full object-cover"
                              loading="lazy"
                            />
                            <div className="absolute bottom-1.5 left-1.5 flex items-center gap-1">
                              <Badge
                                variant="secondary"
                                className="h-5 px-1.5 text-[10px] bg-black/70 text-white border-0 gap-1"
                              >
                                <MediaTypeIcon
                                  mediaType={item.mediaType}
                                  className="h-2.5 w-2.5"
                                />
                                {MEDIA_TYPE_META[item.mediaType].label}
                              </Badge>
                            </div>
                            {durationLabel && (
                              <span className="absolute bottom-1.5 right-1.5 rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-mono text-white">
                                {durationLabel}
                              </span>
                            )}
                          </div>
                        ) : (
                          <div className="relative flex h-16 items-center justify-between rounded-md border border-border/60 bg-gradient-to-br from-muted/80 to-muted/30 px-3">
                            <div className="flex items-center gap-2 text-muted-foreground">
                              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-background/80 border border-border/60">
                                {item.mediaType === "video" && item.mediaUrl ? (
                                  <Play className="h-3.5 w-3.5 text-violet-500" />
                                ) : (
                                  <MediaTypeIcon
                                    mediaType={item.mediaType}
                                    className="h-4 w-4 text-violet-500"
                                  />
                                )}
                              </div>
                              <div className="flex flex-col">
                                <span className="text-[11px] font-medium text-foreground">
                                  {MEDIA_TYPE_META[item.mediaType].label}
                                </span>
                                <span className="text-[10px] text-muted-foreground">
                                  {item.mediaUrl
                                    ? "Media attached"
                                    : "No media URL yet"}
                                </span>
                              </div>
                            </div>
                            {durationLabel && (
                              <span className="rounded bg-background/85 px-1.5 py-0.5 text-[10px] font-mono text-muted-foreground border border-border/60">
                                {durationLabel}
                              </span>
                            )}
                          </div>
                        )}

                        {/* Title */}
                        <h4 className="text-sm font-semibold leading-snug text-foreground line-clamp-2">
                          {item.title}
                        </h4>

                        {/* Project + Generator Tool */}
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge
                            variant="secondary"
                            className="text-[10px] h-5 px-1.5 font-mono uppercase"
                          >
                            {projectLabel}
                          </Badge>
                          <Badge
                            variant="outline"
                            className="text-[10px] h-5 px-1.5 gap-1"
                          >
                            <Sparkles className="h-2.5 w-2.5 text-violet-500" />
                            {toolMeta.label}
                          </Badge>
                        </div>

                        {/* Target Platforms */}
                        {item.targetPlatforms.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1">
                            {item.targetPlatforms.map((platform) => {
                              const pMeta = SOCIAL_PLATFORM_META[platform];
                              return (
                                <Badge
                                  key={platform}
                                  variant="outline"
                                  className={`text-[10px] h-4 px-1.5 ${pMeta.badgeClass}`}
                                >
                                  {pMeta.label}
                                </Badge>
                              );
                            })}
                          </div>
                        )}

                        {/* Schedule / Ready Unscheduled / Fix Requests / Chat Count */}
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          {item.scheduledFor != null ? (
                            <Badge
                              variant="outline"
                              className="text-[10px] h-5 px-1.5 gap-1 border-violet-500/30 bg-violet-500/10 text-violet-700 dark:text-violet-300"
                            >
                              <CalendarClock className="h-2.5 w-2.5" />
                              {formatScheduledShort(item.scheduledFor)}
                            </Badge>
                          ) : item.status === "ready" ? (
                            <Badge
                              variant="outline"
                              className="text-[10px] h-5 px-1.5 border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                            >
                              Ready — not scheduled
                            </Badge>
                          ) : null}

                          {item.openFixCount > 0 && (
                            <Badge
                              variant="outline"
                              className="text-[10px] h-5 px-1.5 gap-1 border-rose-500/40 bg-rose-500/15 text-rose-700 dark:text-rose-300 font-medium"
                              data-testid="card-open-fixes-badge"
                            >
                              <AlertCircle className="h-2.5 w-2.5" />
                              {item.openFixCount}{" "}
                              {item.openFixCount === 1 ? "fix" : "fixes"}
                            </Badge>
                          )}

                          {item.attachmentCount > 0 && (
                            <Badge
                              variant="outline"
                              className="text-[10px] h-5 px-1.5 gap-1 border-border/80 bg-muted/60 text-muted-foreground font-medium"
                              title={`${item.attachmentCount} ${item.attachmentCount === 1 ? "attachment" : "attachments"}`}
                              data-testid="card-attachments-badge"
                            >
                              <Paperclip className="h-2.5 w-2.5" />
                              {item.attachmentCount}
                            </Badge>
                          )}

                          <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground ml-auto">
                            <MessageSquare className="h-3 w-3" />
                            {item.messageCount}
                            {item.latestViews > 0 && (
                              <span className="inline-flex items-center gap-0.5 ml-1.5">
                                <Eye className="h-3 w-3" />
                                {item.latestViews.toLocaleString()}
                              </span>
                            )}
                          </span>
                        </div>

                        {/* Quick 1-click Status Move */}
                        <div
                          className="pt-1 border-t border-border/50"
                          onClick={(e) => e.stopPropagation()}
                          onKeyDown={(e) => e.stopPropagation()}
                        >
                          <Select
                            value={item.status}
                            onValueChange={(val) =>
                              onQuickStatusChange(
                                item.id,
                                val as ContentStatus,
                              )
                            }
                          >
                            <SelectTrigger
                              className="h-7 w-full text-[11px]"
                              data-testid={`card-status-select-${item.id}`}
                            >
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {CONTENT_STATUSES.map((st) => (
                                <SelectItem
                                  key={st}
                                  value={st}
                                  className="text-xs"
                                >
                                  <span className="flex items-center gap-2">
                                    <span
                                      className="h-2 w-2 rounded-full"
                                      style={{
                                        backgroundColor:
                                          CONTENT_STATUS_META[st].dotColor,
                                      }}
                                    />
                                    {CONTENT_STATUS_META[st].label}
                                  </span>
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      </Card>
                    );
                  })
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
