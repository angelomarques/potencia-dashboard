"use client";

import React, { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import type {
  CardAttachmentStage,
  KanbanCardAttachmentCounts,
  KanbanCardAttachmentData,
} from "@/types/kanban";
import {
  Bot,
  Bug,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Film,
  Image as ImageIcon,
  Loader2,
  Maximize2,
  Pencil,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { toast } from "sonner";

const DIRECT_UPLOAD_LIMIT_BYTES = 4 * 1024 * 1024;
const ACCEPTED_MEDIA =
  "image/png,image/jpeg,image/webp,image/gif,image/avif,video/mp4,video/webm,video/quicktime,video/x-matroska,video/ogg";

export interface StagedAttachment {
  localId: string;
  file: File;
  stage: CardAttachmentStage;
  caption: string;
  previewUrl: string;
  mediaType: "image" | "video";
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function inferMediaKind(file: File): "image" | "video" | null {
  if (file.type.startsWith("image/")) return "image";
  if (file.type.startsWith("video/")) return "video";
  const lower = file.name.toLowerCase();
  if (/\.(png|jpe?g|webp|gif|avif)$/.test(lower)) return "image";
  if (/\.(mp4|m4v|webm|mov|mkv|ogv)$/.test(lower)) return "video";
  return null;
}

export async function uploadAttachmentFile(
  cardId: string,
  staged: Pick<StagedAttachment, "file" | "stage" | "caption">,
): Promise<KanbanCardAttachmentData> {
  const { file, stage, caption } = staged;

  if (file.size <= DIRECT_UPLOAD_LIMIT_BYTES) {
    const form = new FormData();
    form.append("file", file);
    form.append("stage", stage);
    if (caption.trim()) {
      form.append("caption", caption.trim());
    }

    const res = await fetch(`/api/cards/${encodeURIComponent(cardId)}/attachments`, {
      method: "POST",
      body: form,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error || `Failed to upload ${file.name}`);
    }
    return data.attachment as KanbanCardAttachmentData;
  }

  // Larger video/media: request presigned R2 PUT URL, upload directly, then register
  const urlRes = await fetch(
    `/api/cards/${encodeURIComponent(cardId)}/attachments/upload-url`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        filename: file.name,
        mimeType: file.type || undefined,
      }),
    },
  );
  const urlData = await urlRes.json().catch(() => ({}));
  if (!urlRes.ok) {
    throw new Error(urlData?.error || `Failed to prepare upload for ${file.name}`);
  }

  const putRes = await fetch(urlData.uploadUrl, {
    method: "PUT",
    headers: urlData.headers ?? { "Content-Type": urlData.mimeType },
    body: file,
  });
  if (!putRes.ok) {
    throw new Error(`Direct storage upload failed for ${file.name} (HTTP ${putRes.status})`);
  }

  const regRes = await fetch(`/api/cards/${encodeURIComponent(cardId)}/attachments`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      uploadKey: urlData.uploadKey,
      filename: file.name,
      mimeType: urlData.mimeType,
      stage,
      caption: caption.trim() || null,
    }),
  });
  const regData = await regRes.json().catch(() => ({}));
  if (!regRes.ok) {
    throw new Error(regData?.error || `Failed to register ${file.name}`);
  }
  return regData.attachment as KanbanCardAttachmentData;
}

function computeCounts(
  items: KanbanCardAttachmentData[],
): KanbanCardAttachmentCounts {
  let report = 0;
  let resolution = 0;
  for (const item of items) {
    if (item.stage === "resolution") resolution += 1;
    else report += 1;
  }
  return { report, resolution, total: report + resolution };
}

interface CardAttachmentsSectionProps {
  cardId?: string;
  stagedFiles: StagedAttachment[];
  onStagedFilesChange: React.Dispatch<React.SetStateAction<StagedAttachment[]>>;
  onCountsChange?: (cardId: string, counts: KanbanCardAttachmentCounts) => void;
  disabled?: boolean;
}

export function CardAttachmentsSection({
  cardId,
  stagedFiles,
  onStagedFilesChange,
  onCountsChange,
  disabled = false,
}: CardAttachmentsSectionProps) {
  const [activeStage, setActiveStage] = useState<CardAttachmentStage>("report");
  const [attachments, setAttachments] = useState<KanbanCardAttachmentData[]>([]);
  const [isLoading, setIsLoading] = useState(Boolean(cardId));
  const [isUploading, setIsUploading] = useState(false);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [editingCaptionId, setEditingCaptionId] = useState<string | null>(null);
  const [editingCaptionValue, setEditingCaptionValue] = useState("");
  const [savingCaptionId, setSavingCaptionId] = useState<string | null>(null);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!cardId) return;

    let cancelled = false;

    fetch(`/api/cards/${encodeURIComponent(cardId)}/attachments`, {
      cache: "no-store",
    })
      .then(async (res) => {
        if (!res.ok) throw new Error("Failed to load attachments");
        const data = await res.json();
        if (!cancelled) {
          const list = (data.attachments || []) as KanbanCardAttachmentData[];
          setAttachments(list);
          onCountsChange?.(cardId, computeCounts(list));
        }
      })
      .catch(() => {
        if (!cancelled) {
          toast.error("Could not load card attachments");
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [cardId, onCountsChange]);

  const reportItems = attachments.filter((a) => a.stage === "report");
  const resolutionItems = attachments.filter((a) => a.stage === "resolution");
  const stagedForStage = stagedFiles.filter((s) => s.stage === activeStage);
  const stageItems = activeStage === "report" ? reportItems : resolutionItems;

  const totalReportCount =
    reportItems.length + stagedFiles.filter((s) => s.stage === "report").length;
  const totalResolutionCount =
    resolutionItems.length +
    stagedFiles.filter((s) => s.stage === "resolution").length;

  const addFilesToStage = (fileList: FileList | File[]) => {
    const incoming = Array.from(fileList);
    if (incoming.length === 0) return;

    const accepted: StagedAttachment[] = [];
    for (const file of incoming) {
      const mediaType = inferMediaKind(file);
      if (!mediaType) {
        toast.error(`Unsupported file type: ${file.name}. Use PNG, JPEG, WebP, GIF, MP4, WebM, or MOV.`);
        continue;
      }
      accepted.push({
        localId: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
        file,
        stage: activeStage,
        caption: "",
        previewUrl: URL.createObjectURL(file),
        mediaType,
      });
    }

    if (accepted.length > 0) {
      onStagedFilesChange((prev) => [...prev, ...accepted]);
    }
  };

  const removeStaged = (localId: string) => {
    onStagedFilesChange((prev) => {
      const target = prev.find((item) => item.localId === localId);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((item) => item.localId !== localId);
    });
  };

  const updateStagedCaption = (localId: string, caption: string) => {
    onStagedFilesChange((prev) =>
      prev.map((item) => (item.localId === localId ? { ...item, caption } : item)),
    );
  };

  const handleUploadStagedForCurrentStage = async () => {
    if (!cardId || stagedForStage.length === 0) return;
    setIsUploading(true);
    const uploaded: KanbanCardAttachmentData[] = [];
    const succeededLocalIds = new Set<string>();

    try {
      for (const item of stagedForStage) {
        const created = await uploadAttachmentFile(cardId, item);
        uploaded.push(created);
        succeededLocalIds.add(item.localId);
        URL.revokeObjectURL(item.previewUrl);
      }

      const nextList = [...attachments, ...uploaded];
      setAttachments(nextList);
      onCountsChange?.(cardId, computeCounts(nextList));
      onStagedFilesChange((prev) =>
        prev.filter((item) => !succeededLocalIds.has(item.localId)),
      );
      toast.success(
        uploaded.length === 1
          ? "Attachment uploaded"
          : `${uploaded.length} attachments uploaded`,
      );
    } catch (err: unknown) {
      if (uploaded.length > 0) {
        const nextList = [...attachments, ...uploaded];
        setAttachments(nextList);
        onCountsChange?.(cardId, computeCounts(nextList));
        onStagedFilesChange((prev) =>
          prev.filter((item) => !succeededLocalIds.has(item.localId)),
        );
      }
      toast.error(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setIsUploading(false);
    }
  };

  const handleDeleteAttachment = async (att: KanbanCardAttachmentData) => {
    if (!cardId) return;
    setDeletingId(att.id);
    try {
      const res = await fetch(
        `/api/cards/${encodeURIComponent(cardId)}/attachments/${encodeURIComponent(att.id)}`,
        { method: "DELETE" },
      );
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data?.error || "Failed to delete attachment");
      }
      const nextList = attachments.filter((a) => a.id !== att.id);
      setAttachments(nextList);
      onCountsChange?.(cardId, computeCounts(nextList));
      toast.success("Attachment deleted");
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to delete attachment");
    } finally {
      setDeletingId(null);
    }
  };

  const handleSaveCaption = async (att: KanbanCardAttachmentData) => {
    if (!cardId) return;
    setSavingCaptionId(att.id);
    try {
      const res = await fetch(
        `/api/cards/${encodeURIComponent(cardId)}/attachments/${encodeURIComponent(att.id)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ caption: editingCaptionValue }),
        },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || "Failed to update description");
      }
      setAttachments((prev) =>
        prev.map((a) => (a.id === att.id ? (data.attachment as KanbanCardAttachmentData) : a)),
      );
      setEditingCaptionId(null);
      toast.success("Description updated");
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to update description");
    } finally {
      setSavingCaptionId(null);
    }
  };

  const activeLightboxItem =
    lightboxIndex !== null && stageItems[lightboxIndex]
      ? stageItems[lightboxIndex]
      : null;

  return (
    <div className="space-y-3 pt-2 border-t border-border/60" data-testid="card-attachments-section">
      {/* Stage Switcher Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-lg bg-muted/60 p-1 border border-border/60">
          <button
            type="button"
            onClick={() => {
              setActiveStage("report");
              setLightboxIndex(null);
            }}
            data-testid="attachments-tab-report"
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
              activeStage === "report"
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Bug className="h-3.5 w-3.5 text-amber-500" />
            Bug Report / Before
            {totalReportCount > 0 && (
              <Badge variant="secondary" className="h-4 px-1.5 text-[10px]">
                {totalReportCount}
              </Badge>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveStage("resolution");
              setLightboxIndex(null);
            }}
            data-testid="attachments-tab-resolution"
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
              activeStage === "resolution"
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
            After Fix / Solution
            {totalResolutionCount > 0 && (
              <Badge
                variant="secondary"
                className="h-4 px-1.5 text-[10px] bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
              >
                {totalResolutionCount}
              </Badge>
            )}
          </button>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-8 text-xs"
          disabled={disabled || isUploading}
          onClick={() => fileInputRef.current?.click()}
          data-testid="attachments-add-files-btn"
        >
          <Upload className="h-3.5 w-3.5 mr-1.5" />
          Add media
        </Button>

        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept={ACCEPTED_MEDIA}
          className="hidden"
          data-testid="attachments-file-input"
          onChange={(e) => {
            if (e.target.files) {
              addFilesToStage(e.target.files);
              e.target.value = "";
            }
          }}
        />
      </div>

      {/* Stage Helper Caption */}
      <p className="text-[11px] text-muted-foreground">
        {activeStage === "report"
          ? "Attach one or more screenshots or videos with descriptions showing the bug or task context."
          : "Screenshots and videos showing the fixed state (attached by AI agents via Kanban MCP or manually here)."}
      </p>

      {/* Drag & Drop Zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!disabled && !isUploading) setIsDraggingOver(true);
        }}
        onDragLeave={() => setIsDraggingOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDraggingOver(false);
          if (!disabled && !isUploading && e.dataTransfer.files?.length) {
            addFilesToStage(e.dataTransfer.files);
          }
        }}
        onClick={() => !disabled && !isUploading && fileInputRef.current?.click()}
        className={`flex items-center justify-center gap-2 rounded-lg border border-dashed px-3 py-3 text-xs cursor-pointer transition-colors ${
          isDraggingOver
            ? "border-primary bg-primary/5 text-foreground"
            : "border-border/70 bg-muted/20 text-muted-foreground hover:border-primary/40 hover:bg-muted/40"
        }`}
      >
        <Upload className="h-3.5 w-3.5 shrink-0" />
        <span>
          Drop screenshots or videos here, or click to select multiple files
        </span>
      </div>

      {/* Staged (Not Yet Uploaded) Queue */}
      {stagedForStage.length > 0 && (
        <div className="space-y-2 rounded-lg border border-primary/30 bg-primary/5 p-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-foreground">
              Ready to upload ({stagedForStage.length})
            </span>
            {cardId ? (
              <Button
                type="button"
                size="sm"
                className="h-7 text-xs"
                onClick={handleUploadStagedForCurrentStage}
                disabled={isUploading || disabled}
                data-testid="attachments-upload-staged-btn"
              >
                {isUploading ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                    Uploading...
                  </>
                ) : (
                  <>
                    <Upload className="h-3.5 w-3.5 mr-1.5" />
                    Upload {stagedForStage.length === 1 ? "file" : `${stagedForStage.length} files`}
                  </>
                )}
              </Button>
            ) : (
              <span className="text-[11px] text-muted-foreground">
                Will upload automatically when card is created
              </span>
            )}
          </div>

          <div className="space-y-2">
            {stagedForStage.map((item) => (
              <div
                key={item.localId}
                className="flex items-start gap-2.5 rounded-md border border-border/60 bg-background p-2"
                data-testid="staged-attachment-item"
              >
                <div className="h-14 w-16 shrink-0 overflow-hidden rounded bg-muted flex items-center justify-center">
                  {item.mediaType === "image" ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={item.previewUrl}
                      alt={item.file.name}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <video
                      src={item.previewUrl}
                      className="h-full w-full object-cover"
                      muted
                    />
                  )}
                </div>

                <div className="flex-1 min-w-0 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium truncate">
                      {item.file.name}
                    </span>
                    <span className="text-[10px] text-muted-foreground shrink-0">
                      {formatBytes(item.file.size)}
                    </span>
                  </div>
                  <Input
                    value={item.caption}
                    onChange={(e) =>
                      updateStagedCaption(item.localId, e.target.value)
                    }
                    placeholder="Add a description for this screenshot/video..."
                    className="h-7 text-xs"
                    disabled={isUploading || disabled}
                    data-testid="staged-attachment-caption"
                  />
                </div>

                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6 shrink-0 text-muted-foreground hover:text-destructive"
                  onClick={() => removeStaged(item.localId)}
                  disabled={isUploading || disabled}
                >
                  <X className="h-3.5 w-3.5" />
                  <span className="sr-only">Remove staged file</span>
                </Button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Existing Uploaded Attachments Gallery */}
      {isLoading ? (
        <div className="flex items-center justify-center gap-2 py-6 text-xs text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading attachments...
        </div>
      ) : stageItems.length > 0 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" data-testid="attachments-gallery">
          {stageItems.map((att, idx) => {
            const src = att.content_url || `/api/cards/${att.card_id}/attachments/${att.id}/content`;
            const isEditingCap = editingCaptionId === att.id;
            return (
              <div
                key={att.id}
                className="flex flex-col rounded-lg border border-border/70 bg-card overflow-hidden shadow-xs"
                data-testid={`attachment-item-${att.stage}`}
              >
                {/* Media Preview */}
                <div className="relative aspect-video bg-muted/60 overflow-hidden group">
                  {att.media_type === "image" ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={src}
                      alt={att.caption || att.filename}
                      className="h-full w-full object-cover cursor-pointer transition-transform group-hover:scale-[1.02]"
                      onClick={() => setLightboxIndex(idx)}
                    />
                  ) : (
                    <video
                      src={src}
                      controls
                      preload="metadata"
                      className="h-full w-full object-contain bg-black"
                    />
                  )}

                  {/* Top overlay controls */}
                  <div className="absolute top-1.5 right-1.5 flex items-center gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                    <Button
                      type="button"
                      variant="secondary"
                      size="icon"
                      className="h-6 w-6 bg-background/85 hover:bg-background"
                      onClick={() => setLightboxIndex(idx)}
                      title="Expand preview"
                    >
                      <Maximize2 className="h-3 w-3" />
                    </Button>
                    <a
                      href={src}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-background/85 hover:bg-background text-foreground"
                      title="Open in new tab"
                    >
                      <ExternalLink className="h-3 w-3" />
                    </a>
                    <Button
                      type="button"
                      variant="secondary"
                      size="icon"
                      className="h-6 w-6 bg-background/85 hover:bg-destructive hover:text-destructive-foreground"
                      disabled={deletingId === att.id}
                      onClick={() => handleDeleteAttachment(att)}
                      title="Delete attachment"
                      data-testid="attachment-delete-btn"
                    >
                      {deletingId === att.id ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Trash2 className="h-3 w-3" />
                      )}
                    </Button>
                  </div>

                  {/* Uploader role badge */}
                  {att.uploaded_by_role === "agent" && (
                    <Badge
                      variant="secondary"
                      className="absolute top-1.5 left-1.5 h-5 px-1.5 text-[10px] gap-1 bg-emerald-600/90 text-white border-0"
                    >
                      <Bot className="h-3 w-3" />
                      AI Agent
                    </Badge>
                  )}
                </div>

                {/* Metadata & Caption */}
                <div className="p-2.5 space-y-1.5 flex-1 flex flex-col">
                  <div className="flex items-center justify-between gap-1.5 text-[11px] text-muted-foreground">
                    <span className="flex items-center gap-1 truncate font-medium text-foreground/90">
                      {att.media_type === "image" ? (
                        <ImageIcon className="h-3 w-3 shrink-0 text-blue-500" />
                      ) : (
                        <Film className="h-3 w-3 shrink-0 text-purple-500" />
                      )}
                      <span className="truncate" title={att.filename}>
                        {att.filename}
                      </span>
                    </span>
                    <span className="shrink-0 text-[10px]">
                      {formatBytes(att.size_bytes)}
                    </span>
                  </div>

                  {isEditingCap ? (
                    <div className="flex items-center gap-1 pt-0.5">
                      <Input
                        value={editingCaptionValue}
                        onChange={(e) => setEditingCaptionValue(e.target.value)}
                        placeholder="Add description..."
                        className="h-7 text-xs flex-1"
                        disabled={savingCaptionId === att.id}
                        autoFocus
                      />
                      <Button
                        type="button"
                        size="icon"
                        className="h-7 w-7 shrink-0"
                        disabled={savingCaptionId === att.id}
                        onClick={() => handleSaveCaption(att)}
                      >
                        {savingCaptionId === att.id ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Check className="h-3 w-3" />
                        )}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 shrink-0"
                        onClick={() => setEditingCaptionId(null)}
                      >
                        <X className="h-3 w-3" />
                      </Button>
                    </div>
                  ) : (
                    <div className="flex items-start justify-between gap-1.5">
                      <p className="text-xs text-muted-foreground leading-snug break-words flex-1">
                        {att.caption || (
                          <span className="italic opacity-60">No description</span>
                        )}
                      </p>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-5 w-5 shrink-0 text-muted-foreground hover:text-foreground"
                        onClick={() => {
                          setEditingCaptionId(att.id);
                          setEditingCaptionValue(att.caption || "");
                        }}
                        title="Edit description"
                      >
                        <Pencil className="h-3 w-3" />
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        stagedForStage.length === 0 && (
          <div className="rounded-lg border border-border/50 bg-muted/10 px-3 py-4 text-center text-xs text-muted-foreground">
            {activeStage === "report"
              ? "No bug report screenshots or videos yet."
              : "No after-fix proof attached yet. AI agents can attach screenshots/videos via Kanban MCP."}
          </div>
        )
      )}

      {/* Full-Screen Lightbox Viewer */}
      {activeLightboxItem && lightboxIndex !== null && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/85 p-4"
          onClick={() => setLightboxIndex(null)}
        >
          <div
            className="relative flex max-h-[90vh] max-w-4xl w-full flex-col overflow-hidden rounded-xl bg-background border border-border shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-2.5">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-sm font-medium truncate">
                  {activeLightboxItem.filename}
                </span>
                {activeLightboxItem.uploaded_by_role === "agent" && (
                  <Badge className="h-5 px-1.5 text-[10px] gap-1 bg-emerald-600 text-white">
                    <Bot className="h-3 w-3" />
                    AI Agent
                  </Badge>
                )}
                <span className="text-xs text-muted-foreground">
                  {lightboxIndex + 1} / {stageItems.length}
                </span>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-7 w-7"
                onClick={() => setLightboxIndex(null)}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>

            <div className="relative flex-1 bg-black/95 flex items-center justify-center min-h-[300px] max-h-[70vh] overflow-hidden">
              {activeLightboxItem.media_type === "image" ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={
                    activeLightboxItem.content_url ||
                    `/api/cards/${activeLightboxItem.card_id}/attachments/${activeLightboxItem.id}/content`
                  }
                  alt={activeLightboxItem.caption || activeLightboxItem.filename}
                  className="max-h-[70vh] max-w-full object-contain"
                />
              ) : (
                <video
                  src={
                    activeLightboxItem.content_url ||
                    `/api/cards/${activeLightboxItem.card_id}/attachments/${activeLightboxItem.id}/content`
                  }
                  controls
                  autoPlay
                  className="max-h-[70vh] max-w-full"
                />
              )}

              {stageItems.length > 1 && (
                <>
                  <Button
                    type="button"
                    variant="secondary"
                    size="icon"
                    className="absolute left-3 top-1/2 -translate-y-1/2 h-9 w-9 rounded-full bg-background/80"
                    onClick={() =>
                      setLightboxIndex(
                        (lightboxIndex - 1 + stageItems.length) % stageItems.length,
                      )
                    }
                  >
                    <ChevronLeft className="h-5 w-5" />
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="icon"
                    className="absolute right-3 top-1/2 -translate-y-1/2 h-9 w-9 rounded-full bg-background/80"
                    onClick={() =>
                      setLightboxIndex((lightboxIndex + 1) % stageItems.length)
                    }
                  >
                    <ChevronRight className="h-5 w-5" />
                  </Button>
                </>
              )}
            </div>

            {activeLightboxItem.caption && (
              <div className="border-t border-border px-4 py-3 text-sm text-foreground bg-card">
                {activeLightboxItem.caption}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
