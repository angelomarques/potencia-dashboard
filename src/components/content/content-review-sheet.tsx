"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  ATTACHMENT_ROLES,
  ATTACHMENT_ROLE_META,
  CONTENT_STATUSES,
  CONTENT_STATUS_META,
  formatClipRange,
  GENERATOR_TOOL_META,
  isScheduledStatus,
  MEDIA_TYPE_META,
  parseTimestampSeconds,
  REVIEW_MESSAGE_KIND_META,
  SOCIAL_PLATFORMS,
  SOCIAL_PLATFORM_META,
  type AttachmentKind,
  type AttachmentRole,
  type ContentAttachment,
  type ContentInsight,
  type ContentItem,
  type ContentItemWithStats,
  type ContentReviewMessage,
  type ContentStatus,
  type CreateInsightInput,
  type ReviewMessageKind,
  type SocialPlatform,
  type UpdateContentItemInput,
} from "@/lib/content/types";
import {
  computeEngagementRatePercent,
  summarizeInsights,
} from "@/lib/content/insights";
import {
  BarChart3,
  Bot,
  Box,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Film,
  Image as ImageIcon,
  Layers,
  Loader2,
  MessageSquare,
  Music,
  Paperclip,
  Pencil,
  Play,
  RotateCcw,
  Scissors,
  Send,
  Sparkles,
  Trash2,
  Upload,
  User,
  X,
} from "lucide-react";
import { toast } from "sonner";

function toLocalDateTimeInputValue(ms: number | null | undefined): string {
  if (!ms || Number.isNaN(ms)) return "";
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fromLocalDateTimeInputValue(val: string): number | null {
  if (!val.trim()) return null;
  const parsed = new Date(val).getTime();
  return Number.isNaN(parsed) ? null : parsed;
}

function formatFullTimestamp(ms: number | null | undefined): string {
  if (!ms) return "—";
  try {
    return new Date(ms).toLocaleString("en-US", {
      dateStyle: "medium",
      timeStyle: "short",
    });
  } catch {
    return "—";
  }
}

const ATTACHMENT_FILE_ACCEPT =
  "image/*,video/*,audio/*,.glb,.gltf,.obj,.fbx,.blend,.pdf,.txt,.md,.json,.svg,.zip";

function formatAttachmentBytes(bytes: number | null | undefined): string | null {
  if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes < 0) {
    return null;
  }
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1).replace(/\.0$/, "")} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1).replace(/\.0$/, "")} MB`;
}

function inferRoleFromUploadedFile(
  contentType: string | null | undefined,
  fileName: string | null | undefined,
): AttachmentRole | null {
  const mime = (contentType ?? "").toLowerCase();
  const name = (fileName ?? "").toLowerCase();
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("audio/")) return "audio";
  if (mime.startsWith("video/")) return "video";
  if (/\.(glb|gltf|obj|fbx|blend)$/i.test(name)) return "model_3d";
  return null;
}

function AttachmentKindIcon({
  attachment,
  className = "h-4 w-4",
}: {
  attachment: ContentAttachment;
  className?: string;
}) {
  if (attachment.kind === "text") {
    return <FileText className={`${className} text-violet-500`} />;
  }
  const mime = (attachment.contentType ?? "").toLowerCase();
  const fileHint = (
    attachment.fileName ??
    attachment.fileUrl ??
    ""
  ).toLowerCase();
  if (mime.startsWith("image/") || attachment.role === "image") {
    return <ImageIcon className={`${className} text-emerald-500`} />;
  }
  if (mime.startsWith("audio/") || attachment.role === "audio") {
    return <Music className={`${className} text-cyan-500`} />;
  }
  if (
    attachment.role === "model_3d" ||
    /\.(glb|gltf|obj|fbx|blend)$/i.test(fileHint)
  ) {
    return <Box className={`${className} text-indigo-500`} />;
  }
  if (mime.startsWith("video/") || attachment.role === "video") {
    return <Film className={`${className} text-rose-500`} />;
  }
  return <Paperclip className={`${className} text-muted-foreground`} />;
}

interface ContentAttachmentsSectionProps {
  contentItemId: string;
  projectSlug: string;
  r2Configured: boolean;
  attachments: ContentAttachment[];
  isLoading: boolean;
  onAttachmentsUpdate: (nextAttachments: ContentAttachment[]) => void;
}

function ContentAttachmentsSection({
  contentItemId,
  projectSlug,
  r2Configured,
  attachments,
  isLoading,
  onAttachmentsUpdate,
}: ContentAttachmentsSectionProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [kind, setKind] = useState<AttachmentKind>("text");
  const [role, setRole] = useState<AttachmentRole>("prompt");
  const [roleTouched, setRoleTouched] = useState(false);
  const [title, setTitle] = useState("");
  const [notes, setNotes] = useState("");
  const [textContent, setTextContent] = useState("");
  const [fileUrl, setFileUrl] = useState("");
  const [r2Key, setR2Key] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [contentType, setContentType] = useState<string | null>(null);
  const [sizeBytes, setSizeBytes] = useState<number | null>(null);

  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  const switchKind = (nextKind: AttachmentKind) => {
    setKind(nextKind);
    if (!roleTouched) {
      setRole(nextKind === "text" ? "prompt" : "reference");
    }
  };

  const clearUploadedFileMetadata = () => {
    setR2Key(null);
    setFileName(null);
    setContentType(null);
    setSizeBytes(null);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("projectSlug", projectSlug);
      formData.append("purpose", "attachment");

      const res = await fetch("/api/content/upload", {
        method: "POST",
        body: formData,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || "Failed to upload attachment file");
      }

      const uploadedUrl =
        (typeof data.fileUrl === "string" && data.fileUrl) ||
        (typeof data.mediaUrl === "string" && data.mediaUrl) ||
        "";
      const uploadedName =
        typeof data.fileName === "string" && data.fileName
          ? data.fileName
          : file.name || null;
      const uploadedType =
        typeof data.contentType === "string" && data.contentType
          ? data.contentType
          : file.type || null;
      const uploadedSize =
        typeof data.sizeBytes === "number" ? data.sizeBytes : file.size;

      setFileUrl(uploadedUrl);
      setR2Key(typeof data.r2Key === "string" ? data.r2Key : null);
      setFileName(uploadedName);
      setContentType(uploadedType);
      setSizeBytes(uploadedSize);

      if (!title.trim() && uploadedName) {
        setTitle(uploadedName);
      }
      if (!roleTouched) {
        const inferred = inferRoleFromUploadedFile(uploadedType, uploadedName);
        if (inferred) setRole(inferred);
      }

      toast.success("File uploaded to R2");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      toast.error("Please enter a title for this input or attachment.");
      return;
    }

    if (kind === "text" && !textContent.trim()) {
      toast.error("Please enter text content for this snippet.");
      return;
    }

    if (kind === "file" && !fileUrl.trim() && !r2Key) {
      toast.error("Please upload a file or enter an external file URL.");
      return;
    }

    setSubmitting(true);
    try {
      const payload =
        kind === "text"
          ? {
              kind: "text" as const,
              role,
              title: trimmedTitle,
              notes: notes.trim() || null,
              textContent,
            }
          : {
              kind: "file" as const,
              role,
              title: trimmedTitle,
              notes: notes.trim() || null,
              fileUrl: fileUrl.trim() || null,
              r2Key,
              fileName,
              contentType,
              sizeBytes,
            };

      const res = await fetch(`/api/content/${contentItemId}/attachments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || "Failed to add attachment");
      }

      const created = data.attachment as ContentAttachment;
      onAttachmentsUpdate([...attachments, created]);

      setTitle("");
      setNotes("");
      setTextContent("");
      setFileUrl("");
      clearUploadedFileMetadata();
      setRoleTouched(false);
      setRole(kind === "text" ? "prompt" : "reference");
      toast.success(
        kind === "text" ? "Text snippet attached" : "File attachment added",
      );
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to save attachment",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (attachmentId: string) => {
    setDeletingId(attachmentId);
    try {
      const res = await fetch(
        `/api/content/${contentItemId}/attachments/${attachmentId}`,
        { method: "DELETE" },
      );
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data?.error || "Failed to delete attachment");
      }
      onAttachmentsUpdate(
        attachments.filter((att) => att.id !== attachmentId),
      );
      toast.success("Attachment deleted");
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to delete attachment",
      );
    } finally {
      setDeletingId(null);
    }
  };

  const handleCopySnippet = async (att: ContentAttachment) => {
    try {
      await navigator.clipboard.writeText(att.textContent ?? "");
      setCopiedId(att.id);
      setTimeout(() => {
        setCopiedId((cur) => (cur === att.id ? null : cur));
      }, 2000);
      toast.success("Copied to clipboard");
    } catch {
      toast.error("Failed to copy");
    }
  };

  const canSubmit =
    !submitting &&
    !uploading &&
    Boolean(title.trim()) &&
    (kind === "text"
      ? Boolean(textContent.trim())
      : Boolean(fileUrl.trim() || r2Key));

  return (
    <div className="space-y-4">
      {/* MCP Discoverability Helper Banner */}
      <div className="flex items-start gap-2.5 rounded-lg border border-violet-500/25 bg-violet-500/5 px-3 py-2.5 text-xs">
        <Bot className="h-4 w-4 text-violet-500 mt-0.5 shrink-0" />
        <p className="text-muted-foreground leading-relaxed">
          Attached files and text snippets are automatically readable by
          external AI tools (Blender, Three.js, video/image agents) via{" "}
          <code className="rounded bg-background/80 px-1 py-0.5 font-mono text-[11px] text-foreground">
            /api/content/mcp
          </code>{" "}
          (
          <code className="font-mono text-[11px] text-foreground">
            list_content_attachments
          </code>
          ,{" "}
          <code className="font-mono text-[11px] text-foreground">
            get_content_item
          </code>
          ).
        </p>
      </div>

      {/* Add Attachment Composer */}
      <form
        onSubmit={handleSubmit}
        className="rounded-lg border border-border/80 bg-muted/25 p-3.5 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold">Add Input / Attachment</span>
          <div className="flex items-center gap-1 rounded-md border border-border/70 bg-background p-0.5">
            <Button
              type="button"
              variant={kind === "text" ? "default" : "ghost"}
              size="sm"
              className="h-7 gap-1.5 px-2.5 text-xs"
              onClick={() => switchKind("text")}
              disabled={submitting || uploading}
              data-testid="attach-mode-text"
            >
              <FileText className="h-3.5 w-3.5" />
              Attach Text
            </Button>
            <Button
              type="button"
              variant={kind === "file" ? "default" : "ghost"}
              size="sm"
              className="h-7 gap-1.5 px-2.5 text-xs"
              onClick={() => switchKind("file")}
              disabled={submitting || uploading}
              data-testid="attach-mode-file"
            >
              <Paperclip className="h-3.5 w-3.5" />
              Attach File
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div className="sm:col-span-2 space-y-1">
            <Label htmlFor="attachment-title" className="text-[11px]">
              Title *
            </Label>
            <Input
              id="attachment-title"
              placeholder={
                kind === "text"
                  ? "e.g. Voiceover script, Camera prompt, Shot list"
                  : "e.g. Hero product PNG, Rigged .glb model, Voiceover MP3"
              }
              maxLength={200}
              className="h-8 text-xs bg-background"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              disabled={submitting || uploading}
              data-testid="attachment-title-input"
            />
          </div>

          <div className="space-y-1">
            <Label className="text-[11px]">Role</Label>
            <Select
              value={role}
              onValueChange={(v) => {
                setRole(v as AttachmentRole);
                setRoleTouched(true);
              }}
              disabled={submitting || uploading}
            >
              <SelectTrigger
                className="h-8 text-xs bg-background"
                data-testid="attachment-role-select"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ATTACHMENT_ROLES.map((r) => (
                  <SelectItem key={r} value={r}>
                    {ATTACHMENT_ROLE_META[r].label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="space-y-1">
          <Label htmlFor="attachment-notes" className="text-[11px]">
            Instructions / Notes for AI tool (optional)
          </Label>
          <Input
            id="attachment-notes"
            placeholder="e.g. Use this tone for scene 2"
            maxLength={10000}
            className="h-8 text-xs bg-background"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            disabled={submitting || uploading}
            data-testid="attachment-notes-input"
          />
        </div>

        {kind === "text" ? (
          <div className="space-y-1">
            <Label htmlFor="attachment-text-content" className="text-[11px]">
              Text Content * (script, prompt, shot list, JSON)
            </Label>
            <Textarea
              id="attachment-text-content"
              rows={5}
              placeholder="Paste voiceover script, prompt instructions, shot list, or JSON config..."
              className="font-mono text-xs bg-background min-h-[110px]"
              value={textContent}
              onChange={(e) => setTextContent(e.target.value)}
              disabled={submitting}
              data-testid="attachment-text-input"
            />
          </div>
        ) : (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="attachment-file-url" className="text-[11px]">
                {r2Configured
                  ? "Upload to R2 or paste File URL *"
                  : "External File URL *"}
              </Label>
              {!r2Configured && (
                <span className="text-[10px] text-muted-foreground">
                  Paste any URL (configure R2 env vars for direct uploads)
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Input
                id="attachment-file-url"
                placeholder="https://... or /api/content/media?key=..."
                className="h-8 text-xs bg-background flex-1"
                value={fileUrl}
                onChange={(e) => {
                  setFileUrl(e.target.value);
                  clearUploadedFileMetadata();
                }}
                disabled={submitting || uploading}
                data-testid="attachment-file-url-input"
              />
              {r2Configured && (
                <>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept={ATTACHMENT_FILE_ACCEPT}
                    className="hidden"
                    onChange={handleFileUpload}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 shrink-0 gap-1.5 text-xs"
                    disabled={submitting || uploading}
                    onClick={() => fileInputRef.current?.click()}
                    data-testid="attachment-upload-button"
                  >
                    {uploading ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Upload className="h-3.5 w-3.5" />
                    )}
                    {uploading ? "Uploading..." : "Upload File"}
                  </Button>
                </>
              )}
            </div>
            {(fileName || r2Key || sizeBytes != null) && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-border/60 bg-background/80 px-2.5 py-1.5 text-[11px] text-muted-foreground">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  {fileName && (
                    <span className="font-medium text-foreground truncate">
                      {fileName}
                    </span>
                  )}
                  {sizeBytes != null && (
                    <span className="tabular-nums">
                      ({formatAttachmentBytes(sizeBytes)})
                    </span>
                  )}
                  {r2Key && (
                    <code className="font-mono text-[10px] truncate max-w-[260px]">
                      {r2Key}
                    </code>
                  )}
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-5 px-1.5 text-[10px]"
                  onClick={() => {
                    setFileUrl("");
                    clearUploadedFileMetadata();
                  }}
                >
                  <X className="h-3 w-3 mr-0.5" />
                  Clear
                </Button>
              </div>
            )}
          </div>
        )}

        <div className="flex justify-end">
          <Button
            type="submit"
            size="sm"
            className="h-8 gap-1.5 text-xs"
            disabled={!canSubmit}
            data-testid="attachment-submit-button"
          >
            {submitting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Paperclip className="h-3.5 w-3.5" />
            )}
            {submitting
              ? "Saving..."
              : kind === "text"
                ? "Save Text Snippet"
                : "Save File Attachment"}
          </Button>
        </div>
      </form>

      {/* Attachments List */}
      {isLoading ? (
        <div className="flex items-center justify-center py-8 text-xs text-muted-foreground">
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          Loading inputs &amp; attachments...
        </div>
      ) : attachments.length === 0 ? (
        <div
          className="rounded-lg border border-dashed border-border/80 px-4 py-8 text-center"
          data-testid="attachments-empty"
        >
          <p className="text-xs font-medium text-foreground">
            No inputs or attachments yet
          </p>
          <p className="mt-1 text-[11px] text-muted-foreground">
            Attach prompts, voiceover scripts, 3D models, audio tracks, or
            reference images above for AI tools and collaborators.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {attachments.map((att) => {
            const roleMeta =
              ATTACHMENT_ROLE_META[att.role] ?? ATTACHMENT_ROLE_META.other;
            const sizeLabel = formatAttachmentBytes(att.sizeBytes);
            const resolvedUrl =
              att.fileUrl ||
              (att.r2Key
                ? `/api/content/media?key=${encodeURIComponent(att.r2Key)}`
                : null);
            const isLongText =
              att.kind === "text" &&
              Boolean(att.textContent) &&
              ((att.textContent?.length ?? 0) > 280 ||
                (att.textContent?.split("\n").length ?? 0) > 6);
            const isExpanded = Boolean(expandedIds[att.id]);
            const isImageFile =
              att.kind === "file" &&
              Boolean(resolvedUrl) &&
              Boolean(att.contentType?.startsWith("image/"));
            const isAudioFile =
              att.kind === "file" &&
              Boolean(resolvedUrl) &&
              Boolean(att.contentType?.startsWith("audio/"));

            return (
              <div
                key={att.id}
                className="rounded-lg border border-border/70 bg-card p-3.5 space-y-2.5"
                data-testid="content-attachment-card"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex items-start gap-2 min-w-0 flex-1">
                    <div className="mt-0.5 shrink-0">
                      <AttachmentKindIcon attachment={att} />
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-semibold text-foreground break-words">
                          {att.title}
                        </span>
                        <Badge
                          variant="outline"
                          className={`text-[10px] h-5 px-1.5 ${roleMeta.badgeClass}`}
                        >
                          {roleMeta.label}
                        </Badge>
                        {sizeLabel && (
                          <span className="text-[11px] font-mono text-muted-foreground tabular-nums">
                            {sizeLabel}
                          </span>
                        )}
                      </div>
                      {att.fileName && att.fileName !== att.title && (
                        <p className="text-[11px] font-mono text-muted-foreground truncate">
                          {att.fileName}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {att.kind === "text" && att.textContent && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 gap-1 px-2 text-[11px]"
                        onClick={() => handleCopySnippet(att)}
                        data-testid="attachment-copy-button"
                      >
                        {copiedId === att.id ? (
                          <Check className="h-3 w-3 text-emerald-500" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        {copiedId === att.id ? "Copied" : "Copy"}
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={deletingId === att.id}
                      onClick={() => handleDelete(att.id)}
                      className="h-7 w-7 p-0 text-muted-foreground hover:text-destructive"
                      title="Delete attachment"
                      data-testid="attachment-delete-button"
                    >
                      {deletingId === att.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5" />
                      )}
                    </Button>
                  </div>
                </div>

                {att.notes && (
                  <p className="rounded-md border border-border/60 bg-muted/30 px-2.5 py-1.5 text-[11px] text-muted-foreground whitespace-pre-wrap">
                    <span className="font-semibold text-foreground/80">
                      AI Notes:{" "}
                    </span>
                    {att.notes}
                  </p>
                )}

                {att.kind === "text" && att.textContent && (
                  <div className="space-y-1.5">
                    <pre
                      className={`rounded-md border border-border/60 bg-muted/40 p-2.5 font-mono text-[11px] leading-relaxed text-foreground whitespace-pre-wrap break-words overflow-y-auto ${
                        isExpanded ? "max-h-[420px]" : "max-h-36"
                      }`}
                    >
                      {att.textContent}
                    </pre>
                    {isLongText && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-6 gap-1 px-1.5 text-[11px] text-muted-foreground hover:text-foreground"
                        onClick={() =>
                          setExpandedIds((prev) => ({
                            ...prev,
                            [att.id]: !prev[att.id],
                          }))
                        }
                      >
                        {isExpanded ? (
                          <>
                            <ChevronUp className="h-3 w-3" />
                            Show less
                          </>
                        ) : (
                          <>
                            <ChevronDown className="h-3 w-3" />
                            Expand full text
                          </>
                        )}
                      </Button>
                    )}
                  </div>
                )}

                {att.kind === "file" && resolvedUrl && (
                  <div className="space-y-2">
                    {isImageFile && (
                      <div className="overflow-hidden rounded-md border border-border/60 bg-muted/30 p-1.5 flex justify-center">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={resolvedUrl}
                          alt={att.title}
                          className="max-h-48 w-auto rounded object-contain"
                          loading="lazy"
                        />
                      </div>
                    )}
                    {isAudioFile && (
                      <audio
                        controls
                        src={resolvedUrl}
                        preload="metadata"
                        className="w-full h-9"
                      />
                    )}
                    <div className="flex flex-wrap items-center gap-3">
                      <a
                        href={resolvedUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
                        data-testid="attachment-open-link"
                      >
                        <ExternalLink className="h-3 w-3" />
                        Open
                      </a>
                      <a
                        href={resolvedUrl}
                        download={att.fileName || att.title}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground hover:text-foreground hover:underline"
                        data-testid="attachment-download-link"
                      >
                        <Download className="h-3 w-3" />
                        Download
                      </a>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

interface ContentReviewSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  item: ContentItemWithStats | null;
  projectLabel: string;
  r2Configured: boolean;
  onEditItem: (item: ContentItemWithStats) => void;
  onUpdateItem: (
    itemId: string,
    input: UpdateContentItemInput,
  ) => Promise<ContentItem>;
  onDeleteItem: (itemId: string) => Promise<void>;
  onSyncItemFromReview: (
    item: ContentItem,
    messages: ContentReviewMessage[],
    insights: ContentInsight[],
  ) => void;
  onInsightCreated: (insight: ContentInsight) => void;
  onInsightDeleted: (contentItemId: string, insightId: string) => void;
  onAttachmentsChanged: (contentItemId: string, attachmentCount: number) => void;
}

export function ContentReviewSheet({
  open,
  onOpenChange,
  item,
  projectLabel,
  r2Configured,
  onEditItem,
  onUpdateItem,
  onDeleteItem,
  onSyncItemFromReview,
  onInsightCreated,
  onInsightDeleted,
  onAttachmentsChanged,
}: ContentReviewSheetProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const [detailItem, setDetailItem] = useState<ContentItem | null>(null);
  const [messages, setMessages] = useState<ContentReviewMessage[]>([]);
  const [itemInsights, setItemInsights] = useState<ContentInsight[]>([]);
  const [attachments, setAttachments] = useState<ContentAttachment[]>([]);
  const [loadedItemId, setLoadedItemId] = useState<string | null>(null);

  // Sheet view tabs
  const [sheetTab, setSheetTab] = useState<
    "review" | "attachments" | "insights"
  >("review");
  const [messageFilter, setMessageFilter] = useState<"all" | "open_fixes">(
    "all",
  );

  // Video playback & quick schedule state
  const [currentTime, setCurrentTime] = useState(0);
  const [videoDuration, setVideoDuration] = useState<number | null>(null);
  const [quickScheduleStr, setQuickScheduleStr] = useState("");
  const [prevSyncedItemKey, setPrevSyncedItemKey] = useState<string>("");
  const [prevItemId, setPrevItemId] = useState<string>("");

  // Review composer state
  const [messageKind, setMessageKind] =
    useState<ReviewMessageKind>("change_request");
  const [clipStartStr, setClipStartStr] = useState("");
  const [clipEndStr, setClipEndStr] = useState("");
  const [clipLabel, setClipLabel] = useState("");
  const [messageBody, setMessageBody] = useState("");
  const [sendingMessage, setSendingMessage] = useState(false);
  const [resolvingMsgId, setResolvingMsgId] = useState<string | null>(null);

  // Quick insights logger state
  const [insightPlatform, setInsightPlatform] =
    useState<SocialPlatform>("youtube");
  const [insightViews, setInsightViews] = useState("0");
  const [insightLikes, setInsightLikes] = useState("0");
  const [insightComments, setInsightComments] = useState("0");
  const [insightShares, setInsightShares] = useState("0");
  const [insightSaves, setInsightSaves] = useState("0");
  const [insightNotes, setInsightNotes] = useState("");
  const [savingInsight, setSavingInsight] = useState(false);

  // Action states
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deletingItem, setDeletingItem] = useState(false);

  const activeItem: ContentItem | null =
    detailItem && item && detailItem.id === item.id ? detailItem : item;

  const currentItemId = item?.id ?? "";
  if (currentItemId !== prevItemId) {
    setPrevItemId(currentItemId);
    setAttachments([]);
  }

  const itemSyncKey = activeItem
    ? `${activeItem.id}:${activeItem.scheduledFor ?? ""}`
    : "";
  if (itemSyncKey !== prevSyncedItemKey) {
    setPrevSyncedItemKey(itemSyncKey);
    setQuickScheduleStr(toLocalDateTimeInputValue(activeItem?.scheduledFor));
    setConfirmingDelete(false);
    if (activeItem?.targetPlatforms[0]) {
      setInsightPlatform(activeItem.targetPlatforms[0]);
    }
  }

  useEffect(() => {
    if (!open || !item?.id) return;
    let cancelled = false;
    const targetId = item.id;

    async function loadDetail() {
      try {
        const res = await fetch(`/api/content/${targetId}`, {
          cache: "no-store",
        });
        if (!res.ok) return;
        const data = await res.json();
        if (cancelled) return;
        if (data.item) setDetailItem(data.item);
        if (Array.isArray(data.messages)) setMessages(data.messages);
        if (Array.isArray(data.insights)) setItemInsights(data.insights);
        if (Array.isArray(data.attachments)) {
          const nextAttachments = data.attachments as ContentAttachment[];
          setAttachments(nextAttachments);
          onAttachmentsChanged(targetId, nextAttachments.length);
        } else {
          setAttachments([]);
        }
        setLoadedItemId(targetId);
      } catch {
        // Keep base item rendered if detail fetch fails transiently
      }
    }

    void loadDetail();
    return () => {
      cancelled = true;
    };
  }, [open, item?.id, onAttachmentsChanged]);

  const isLoadingDetail = Boolean(open && item && loadedItemId !== item.id);

  const openFixesCount = useMemo(
    () =>
      messages.filter(
        (m) => m.kind === "change_request" && m.status === "open",
      ).length,
    [messages],
  );

  const visibleMessages = useMemo(() => {
    if (messageFilter === "open_fixes") {
      return messages.filter(
        (m) => m.kind === "change_request" && m.status === "open",
      );
    }
    return messages;
  }, [messages, messageFilter]);

  const itemInsightSummary = useMemo(() => {
    if (!activeItem) return null;
    return summarizeInsights(itemInsights, [activeItem]);
  }, [itemInsights, activeItem]);

  if (!item || !activeItem) return null;

  const seekToClip = (seconds: number) => {
    if (!videoRef.current) return;
    videoRef.current.currentTime = Math.max(0, seconds);
    setCurrentTime(Math.max(0, seconds));
    void videoRef.current.play().catch(() => {});
  };

  const captureCurrentTime = (target: "start" | "end") => {
    const rawSec = videoRef.current?.currentTime ?? currentTime;
    const formatted = formatClipRange(rawSec, null) ?? "0:00";
    if (target === "start") {
      setClipStartStr(formatted);
    } else {
      setClipEndStr(formatted);
    }
  };

  const handleStatusChange = async (nextStatus: ContentStatus) => {
    setUpdatingStatus(true);
    try {
      const updated = await onUpdateItem(activeItem.id, {
        status: nextStatus,
        ...(nextStatus === "posted" && !activeItem.publishedAt
          ? { publishedAt: Date.now() }
          : {}),
      });
      setDetailItem(updated);
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleSaveSchedule = async () => {
    const scheduledFor = fromLocalDateTimeInputValue(quickScheduleStr);
    const shouldMoveToScheduled =
      scheduledFor != null &&
      !isScheduledStatus(activeItem.status) &&
      activeItem.status !== "posted" &&
      activeItem.status !== "archived";

    setUpdatingStatus(true);
    try {
      const updated = await onUpdateItem(activeItem.id, {
        scheduledFor,
        ...(shouldMoveToScheduled ? { status: "scheduled" } : {}),
      });
      setDetailItem(updated);
      toast.success(
        scheduledFor ? "Schedule date saved" : "Schedule date cleared",
      );
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleConfirmDelete = async () => {
    setDeletingItem(true);
    try {
      await onDeleteItem(activeItem.id);
      onOpenChange(false);
    } finally {
      setDeletingItem(false);
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    const body = messageBody.trim();
    if (!body) {
      toast.error("Please enter a review message.");
      return;
    }

    const clipStartSec = clipStartStr.trim()
      ? parseTimestampSeconds(clipStartStr)
      : null;
    if (clipStartStr.trim() && clipStartSec === null) {
      toast.error("Invalid clip start timestamp. Use mm:ss or seconds.");
      return;
    }

    const clipEndSec = clipEndStr.trim()
      ? parseTimestampSeconds(clipEndStr)
      : null;
    if (clipEndStr.trim() && clipEndSec === null) {
      toast.error("Invalid clip end timestamp. Use mm:ss or seconds.");
      return;
    }

    if (
      clipStartSec != null &&
      clipEndSec != null &&
      clipEndSec < clipStartSec
    ) {
      toast.error("Clip end time cannot be before clip start time.");
      return;
    }

    setSendingMessage(true);
    try {
      const res = await fetch(`/api/content/${activeItem.id}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          body,
          kind: messageKind,
          clipStartSec,
          clipEndSec,
          clipLabel: clipLabel.trim() || null,
          autoTransition: true,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || "Failed to post review message");
      }

      const nextMessages = [...messages, data.message as ContentReviewMessage];
      const nextItem = (data.item as ContentItem) ?? activeItem;
      setMessages(nextMessages);
      setDetailItem(nextItem);
      onSyncItemFromReview(nextItem, nextMessages, itemInsights);

      setMessageBody("");
      setClipStartStr("");
      setClipEndStr("");
      setClipLabel("");
      toast.success("Review message posted");
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to send message",
      );
    } finally {
      setSendingMessage(false);
    }
  };

  const handleToggleResolve = async (msg: ContentReviewMessage) => {
    const nextResolved = msg.status !== "resolved";
    setResolvingMsgId(msg.id);
    try {
      const res = await fetch(
        `/api/content/${activeItem.id}/messages/${msg.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ resolved: nextResolved }),
        },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || "Failed to update comment status");
      }

      const updatedMsg = data.message as ContentReviewMessage;
      const nextMessages = messages.map((m) =>
        m.id === msg.id ? updatedMsg : m,
      );
      setMessages(nextMessages);
      onSyncItemFromReview(activeItem, nextMessages, itemInsights);
      toast.success(
        nextResolved ? "Fix marked resolved" : "Fix reopened",
      );
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to update status",
      );
    } finally {
      setResolvingMsgId(null);
    }
  };

  const handleAddItemInsight = async (e: React.FormEvent) => {
    e.preventDefault();
    const toInt = (v: string) => {
      const n = Number(v);
      return Number.isFinite(n) && n >= 0 ? Math.trunc(n) : 0;
    };

    const payload: Omit<CreateInsightInput, "contentItemId"> = {
      platform: insightPlatform,
      source: "manual",
      recordedAt: Date.now(),
      views: toInt(insightViews),
      likes: toInt(insightLikes),
      comments: toInt(insightComments),
      shares: toInt(insightShares),
      saves: toInt(insightSaves),
      notes: insightNotes.trim() || null,
    };

    setSavingInsight(true);
    try {
      const res = await fetch(`/api/content/${activeItem.id}/insights`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || "Failed to log insight");
      }
      const created = data.insight as ContentInsight;
      const nextInsights = [created, ...itemInsights];
      setItemInsights(nextInsights);
      onInsightCreated(created);
      setInsightViews("0");
      setInsightLikes("0");
      setInsightComments("0");
      setInsightShares("0");
      setInsightSaves("0");
      setInsightNotes("");
      toast.success("Insight logged");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to log insight");
    } finally {
      setSavingInsight(false);
    }
  };

  const handleDeleteItemInsight = async (insightId: string) => {
    try {
      const res = await fetch(
        `/api/content/${activeItem.id}/insights/${insightId}`,
        { method: "DELETE" },
      );
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data?.error || "Failed to delete insight");
      }
      const nextInsights = itemInsights.filter((ins) => ins.id !== insightId);
      setItemInsights(nextInsights);
      onInsightDeleted(activeItem.id, insightId);
      toast.success("Insight snapshot removed");
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to delete insight",
      );
    }
  };

  const toolMeta =
    GENERATOR_TOOL_META[activeItem.generatorTool] ?? GENERATOR_TOOL_META.other;
  const currentTimeFormatted = formatClipRange(currentTime, null) ?? "0:00";
  const totalDurationFormatted = formatClipRange(
    videoDuration ?? activeItem.durationSeconds,
    null,
  );
  const imagePreviewSrc =
    activeItem.mediaType === "image" || activeItem.mediaType === "carousel"
      ? activeItem.mediaUrl || activeItem.thumbnailUrl
      : null;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-full sm:max-w-4xl overflow-y-auto flex flex-col gap-5 p-6"
        data-testid="content-review-sheet"
      >
        {/* Header */}
        <SheetHeader className="space-y-2 border-b border-border/70 pb-4 text-left">
          <div className="flex flex-wrap items-center gap-1.5 pr-8">
            <Badge
              variant="secondary"
              className="text-[11px] font-mono uppercase"
            >
              {projectLabel}
            </Badge>
            <Badge variant="outline" className="text-[11px] gap-1">
              <Sparkles className="h-3 w-3 text-violet-500" />
              {toolMeta.label}
            </Badge>
            <Badge variant="outline" className="text-[11px] gap-1">
              {activeItem.mediaType === "image" ? (
                <ImageIcon className="h-3 w-3" />
              ) : activeItem.mediaType === "carousel" ? (
                <Layers className="h-3 w-3" />
              ) : (
                <Film className="h-3 w-3" />
              )}
              {MEDIA_TYPE_META[activeItem.mediaType].label}
            </Badge>
            {activeItem.targetPlatforms.map((p) => (
              <Badge
                key={p}
                variant="outline"
                className={`text-[11px] ${SOCIAL_PLATFORM_META[p].badgeClass}`}
              >
                {SOCIAL_PLATFORM_META[p].label}
              </Badge>
            ))}
          </div>

          <div className="flex flex-wrap items-start justify-between gap-3 pt-1">
            <div className="min-w-0 flex-1">
              <SheetTitle className="text-xl font-bold tracking-tight">
                {activeItem.title}
              </SheetTitle>
              <SheetDescription className="mt-1 text-xs">
                {activeItem.description ||
                  activeItem.caption ||
                  "Review media asset, tag clip timestamps, and coordinate revisions."}
              </SheetDescription>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 text-xs gap-1.5"
                onClick={() => onEditItem(item)}
                data-testid="sheet-edit-content"
              >
                <Pencil className="h-3.5 w-3.5" />
                Edit
              </Button>
              {confirmingDelete ? (
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    className="h-8 text-xs"
                    disabled={deletingItem}
                    onClick={handleConfirmDelete}
                    data-testid="sheet-confirm-delete-content"
                  >
                    {deletingItem ? "Deleting..." : "Confirm"}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-8 text-xs"
                    onClick={() => setConfirmingDelete(false)}
                    disabled={deletingItem}
                  >
                    Cancel
                  </Button>
                </div>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 text-xs text-destructive hover:text-destructive"
                  onClick={() => setConfirmingDelete(true)}
                  data-testid="sheet-delete-content"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              )}
            </div>
          </div>
        </SheetHeader>

        {/* Media Preview Section */}
        <div className="space-y-2.5">
          {activeItem.mediaType === "video" ? (
            activeItem.mediaUrl ? (
              <div className="rounded-lg border border-border/70 bg-muted/20 p-3 space-y-2.5">
                <div className="overflow-hidden rounded-md bg-black">
                  <video
                    ref={videoRef}
                    key={activeItem.mediaUrl}
                    src={activeItem.mediaUrl}
                    poster={activeItem.thumbnailUrl ?? undefined}
                    controls
                    playsInline
                    preload="metadata"
                    onTimeUpdate={(e) =>
                      setCurrentTime(e.currentTarget.currentTime)
                    }
                    onLoadedMetadata={(e) =>
                      setVideoDuration(e.currentTarget.duration)
                    }
                    className="w-full max-h-[360px]"
                    data-testid="review-video-player"
                  >
                    Your browser does not support video playback.
                  </video>
                </div>

                {/* Live Timestamp & 1-click Clip Range Controls */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-3">
                    <span
                      className="inline-flex items-center gap-1.5 font-mono text-xs font-medium text-foreground"
                      data-testid="video-time-readout"
                    >
                      <Clock className="h-3.5 w-3.5 text-violet-500" />
                      {currentTimeFormatted}
                      {totalDurationFormatted
                        ? ` / ${totalDurationFormatted}`
                        : ""}
                    </span>
                    <a
                      href={activeItem.mediaUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-primary hover:underline"
                    >
                      Open media
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 gap-1 px-2 text-[11px]"
                      onClick={() => captureCurrentTime("start")}
                      data-testid="set-clip-start-btn"
                    >
                      <Scissors className="h-3 w-3 text-violet-500" />
                      Set Clip Start ({currentTimeFormatted})
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 gap-1 px-2 text-[11px]"
                      onClick={() => captureCurrentTime("end")}
                      data-testid="set-clip-end-btn"
                    >
                      <Scissors className="h-3 w-3 text-violet-500" />
                      Set Clip End ({currentTimeFormatted})
                    </Button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border/80 bg-muted/20 py-10 text-center">
                <Film className="h-8 w-8 text-muted-foreground mb-2" />
                <p className="text-xs font-medium text-foreground">
                  No video media URL attached yet
                </p>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  Upload a render or attach a URL via Edit or AI MCP.
                </p>
              </div>
            )
          ) : imagePreviewSrc ? (
            <div className="rounded-lg border border-border/70 bg-muted/20 p-3 space-y-2">
              <div className="overflow-hidden rounded-md bg-muted/50 flex justify-center">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={imagePreviewSrc}
                  alt={activeItem.title}
                  className="max-h-[360px] w-auto object-contain rounded"
                />
              </div>
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>{MEDIA_TYPE_META[activeItem.mediaType].label} preview</span>
                <a
                  href={imagePreviewSrc}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-primary hover:underline"
                >
                  Open full asset
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border/80 bg-muted/20 py-10 text-center">
              <ImageIcon className="h-8 w-8 text-muted-foreground mb-2" />
              <p className="text-xs font-medium text-foreground">
                No {activeItem.mediaType} preview URL attached yet
              </p>
            </div>
          )}
        </div>

        {/* Quick Action Bar: Status, Approve -> Ready, Schedule */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/70 bg-card p-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-muted-foreground">
              Status:
            </span>
            <Select
              value={activeItem.status}
              onValueChange={(v) => handleStatusChange(v as ContentStatus)}
              disabled={updatingStatus}
            >
              <SelectTrigger
                className="h-8 w-[195px] text-xs"
                data-testid="sheet-status-select"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CONTENT_STATUSES.map((st) => (
                  <SelectItem key={st} value={st}>
                    <span className="flex items-center gap-2">
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{
                          backgroundColor: CONTENT_STATUS_META[st].dotColor,
                        }}
                      />
                      {CONTENT_STATUS_META[st].label}
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            {activeItem.status !== "ready" &&
              !isScheduledStatus(activeItem.status) &&
              activeItem.status !== "posted" && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={updatingStatus}
                  className="h-8 gap-1.5 text-xs border-emerald-500/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/10"
                  onClick={() => handleStatusChange("ready")}
                  data-testid="approve-ready-button"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Approve → Ready
                </Button>
              )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <CalendarClock className="h-3.5 w-3.5 text-muted-foreground" />
            <Input
              type="datetime-local"
              className="h-8 w-[195px] text-xs"
              value={quickScheduleStr}
              onChange={(e) => setQuickScheduleStr(e.target.value)}
              disabled={updatingStatus}
              data-testid="quick-schedule-input"
            />
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="h-8 text-xs"
              disabled={updatingStatus}
              onClick={handleSaveSchedule}
              data-testid="quick-schedule-save"
            >
              Save Schedule
            </Button>
          </div>
        </div>

        {/* Source Prompt / Caption Summary (when present) */}
        {(activeItem.caption || activeItem.sourcePrompt || activeItem.publishedUrl) && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs rounded-lg border border-border/60 bg-muted/20 p-3">
            {activeItem.caption && (
              <div>
                <span className="font-semibold text-muted-foreground block mb-0.5">
                  Caption
                </span>
                <p className="text-foreground whitespace-pre-wrap">
                  {activeItem.caption}
                </p>
              </div>
            )}
            {activeItem.sourcePrompt && (
              <div>
                <span className="font-semibold text-muted-foreground block mb-0.5">
                  Source Prompt / Scene
                </span>
                <p className="font-mono text-[11px] text-foreground whitespace-pre-wrap">
                  {activeItem.sourcePrompt}
                </p>
              </div>
            )}
            {activeItem.publishedUrl && (
              <div className="sm:col-span-2">
                <span className="font-semibold text-muted-foreground mr-2">
                  Published URL:
                </span>
                <a
                  href={activeItem.publishedUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary hover:underline inline-flex items-center gap-1"
                >
                  {activeItem.publishedUrl}
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            )}
          </div>
        )}

        {/* Sheet Inner Tabs: Review Chat, Inputs & Attachments, Item Insights */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 pb-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              variant={sheetTab === "review" ? "default" : "ghost"}
              size="sm"
              className="h-8 gap-1.5 text-xs"
              onClick={() => setSheetTab("review")}
              data-testid="sheet-tab-review"
            >
              <MessageSquare className="h-3.5 w-3.5" />
              Review Chat ({messages.length})
              {openFixesCount > 0 && (
                <Badge
                  variant="secondary"
                  className="h-4 px-1 text-[10px] bg-rose-500/20 text-rose-700 dark:text-rose-200"
                >
                  {openFixesCount} open
                </Badge>
              )}
            </Button>
            <Button
              type="button"
              variant={sheetTab === "attachments" ? "default" : "ghost"}
              size="sm"
              className="h-8 gap-1.5 text-xs"
              onClick={() => setSheetTab("attachments")}
              data-testid="review-tab-attachments"
            >
              <Paperclip className="h-3.5 w-3.5" />
              Inputs &amp; Attachments
              <Badge
                variant="secondary"
                className="h-4 px-1.5 text-[10px] tabular-nums"
              >
                {loadedItemId === item.id
                  ? attachments.length
                  : item.attachmentCount}
              </Badge>
            </Button>
            <Button
              type="button"
              variant={sheetTab === "insights" ? "default" : "ghost"}
              size="sm"
              className="h-8 gap-1.5 text-xs"
              onClick={() => setSheetTab("insights")}
              data-testid="sheet-tab-insights"
            >
              <BarChart3 className="h-3.5 w-3.5" />
              Insights ({itemInsights.length})
            </Button>
          </div>

          {sheetTab === "review" && (
            <div className="flex items-center gap-1 rounded-md border border-border/70 bg-muted/30 p-0.5">
              <Button
                type="button"
                variant={messageFilter === "all" ? "secondary" : "ghost"}
                size="sm"
                className="h-6 px-2 text-[11px]"
                onClick={() => setMessageFilter("all")}
              >
                All ({messages.length})
              </Button>
              <Button
                type="button"
                variant={messageFilter === "open_fixes" ? "secondary" : "ghost"}
                size="sm"
                className="h-6 px-2 text-[11px]"
                onClick={() => setMessageFilter("open_fixes")}
                data-testid="filter-open-fixes-btn"
              >
                Open fixes ({openFixesCount})
              </Button>
            </div>
          )}
        </div>

        {/* TAB 1: Review Chat & Clip Comments */}
        {sheetTab === "review" ? (
          <div className="flex flex-col gap-4 flex-1">
            {isLoadingDetail ? (
              <div className="flex items-center justify-center py-8 text-xs text-muted-foreground">
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Loading review thread...
              </div>
            ) : visibleMessages.length === 0 ? (
              <div
                className="rounded-lg border border-dashed border-border/80 px-4 py-8 text-center"
                data-testid="review-chat-empty"
              >
                <p className="text-xs font-medium text-foreground">
                  {messageFilter === "open_fixes"
                    ? "No open change requests"
                    : "No review messages yet"}
                </p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {messageFilter === "open_fixes"
                    ? "All change requests have been resolved or none have been filed."
                    : "Post a timestamped clip change request or comment below. AI agents can pick these up via MCP."}
                </p>
              </div>
            ) : (
              <ol
                className="space-y-3 list-none p-0 m-0"
                data-testid="review-messages-list"
              >
                {visibleMessages.map((msg) => {
                  const isAgent = msg.authorType === "agent";
                  const kindMeta = REVIEW_MESSAGE_KIND_META[msg.kind];
                  const clipText = formatClipRange(
                    msg.clipStartSec,
                    msg.clipEndSec,
                  );
                  const hasClip = Boolean(clipText || msg.clipLabel);
                  const seekTarget = msg.clipStartSec ?? msg.clipEndSec;

                  return (
                    <li
                      key={msg.id}
                      className={`rounded-lg border p-3.5 space-y-2 ${
                        isAgent
                          ? "border-sky-500/35 bg-sky-500/5"
                          : "border-border/70 bg-card"
                      }`}
                      data-testid="review-message-item"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge
                            variant="outline"
                            className={`text-[10px] h-5 px-1.5 gap-1 ${
                              isAgent
                                ? "border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300"
                                : "border-violet-500/40 bg-violet-500/10 text-violet-700 dark:text-violet-300"
                            }`}
                          >
                            {isAgent ? (
                              <Bot className="h-3 w-3" />
                            ) : (
                              <User className="h-3 w-3" />
                            )}
                            {isAgent ? "AI Agent" : "Human"}
                          </Badge>

                          <span className="text-xs font-semibold text-foreground">
                            {msg.authorName}
                          </span>

                          <Badge
                            variant="outline"
                            className={`text-[10px] h-5 px-1.5 ${kindMeta.badgeClass}`}
                          >
                            {kindMeta.label}
                          </Badge>

                          {msg.kind === "change_request" && (
                            <Badge
                              variant="outline"
                              className={`text-[10px] h-5 px-1.5 ${
                                msg.status === "resolved"
                                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                                  : "border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                              }`}
                            >
                              {msg.status === "resolved" ? "Resolved" : "Open"}
                            </Badge>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          <time className="text-[11px] text-muted-foreground">
                            {formatFullTimestamp(msg.createdAt)}
                          </time>
                          {msg.kind === "change_request" && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={resolvingMsgId === msg.id}
                              onClick={() => handleToggleResolve(msg)}
                              className="h-6 px-2 text-[11px] gap-1"
                              data-testid={`resolve-message-btn-${msg.id}`}
                            >
                              {msg.status === "resolved" ? (
                                <>
                                  <RotateCcw className="h-3 w-3" />
                                  Reopen
                                </>
                              ) : (
                                <>
                                  <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                                  Resolve
                                </>
                              )}
                            </Button>
                          )}
                        </div>
                      </div>

                      {hasClip && (
                        <div>
                          <button
                            type="button"
                            onClick={() => {
                              if (seekTarget != null) {
                                seekToClip(seekTarget);
                              }
                            }}
                            className={`inline-flex items-center gap-1.5 rounded-full border border-violet-500/35 bg-violet-500/10 px-2.5 py-0.5 text-[11px] font-medium text-violet-700 dark:text-violet-300 ${
                              seekTarget != null && activeItem.mediaType === "video"
                                ? "hover:bg-violet-500/20 cursor-pointer"
                                : ""
                            }`}
                            data-testid="review-clip-badge"
                          >
                            <Play className="h-2.5 w-2.5" />
                            <span>
                              {clipText ?? "Clip"}
                              {msg.clipLabel ? ` • ${msg.clipLabel}` : ""}
                            </span>
                          </button>
                        </div>
                      )}

                      <p className="text-xs text-foreground whitespace-pre-wrap leading-relaxed">
                        {msg.body}
                      </p>

                      {msg.status === "resolved" && msg.resolvedBy && (
                        <p className="text-[11px] text-muted-foreground">
                          Resolved by {msg.resolvedBy}{" "}
                          {msg.resolvedAt
                            ? `· ${formatFullTimestamp(msg.resolvedAt)}`
                            : ""}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ol>
            )}

            {/* Chat Composer */}
            <form
              onSubmit={handleSendMessage}
              className="rounded-lg border border-border/80 bg-muted/25 p-3.5 space-y-3"
              data-testid="review-composer-form"
            >
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                <div className="space-y-1">
                  <Label className="text-[11px]">Message Kind</Label>
                  <Select
                    value={messageKind}
                    onValueChange={(v) => setMessageKind(v as ReviewMessageKind)}
                    disabled={sendingMessage}
                  >
                    <SelectTrigger
                      className="h-8 text-xs bg-background"
                      data-testid="review-kind-select"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="change_request">
                        Change Request
                      </SelectItem>
                      <SelectItem value="comment">Comment</SelectItem>
                      <SelectItem value="approval">Approval</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-1">
                    <Label htmlFor="clip-start" className="text-[11px]">
                      Clip Start
                    </Label>
                    {activeItem.mediaType === "video" && activeItem.mediaUrl && (
                      <button
                        type="button"
                        onClick={() => captureCurrentTime("start")}
                        className="text-[10px] text-primary hover:underline cursor-pointer"
                      >
                        Use current time
                      </button>
                    )}
                  </div>
                  <Input
                    id="clip-start"
                    placeholder="0:05"
                    className="h-8 text-xs bg-background"
                    value={clipStartStr}
                    onChange={(e) => setClipStartStr(e.target.value)}
                    disabled={sendingMessage}
                    data-testid="review-clip-start"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-1">
                    <Label htmlFor="clip-end" className="text-[11px]">
                      Clip End
                    </Label>
                    {activeItem.mediaType === "video" && activeItem.mediaUrl && (
                      <button
                        type="button"
                        onClick={() => captureCurrentTime("end")}
                        className="text-[10px] text-primary hover:underline cursor-pointer"
                      >
                        Use current time
                      </button>
                    )}
                  </div>
                  <Input
                    id="clip-end"
                    placeholder="0:12"
                    className="h-8 text-xs bg-background"
                    value={clipEndStr}
                    onChange={(e) => setClipEndStr(e.target.value)}
                    disabled={sendingMessage}
                    data-testid="review-clip-end"
                  />
                </div>

                <div className="space-y-1">
                  <Label htmlFor="clip-label" className="text-[11px]">
                    Clip Label
                  </Label>
                  <Input
                    id="clip-label"
                    placeholder="e.g. Lighting flicker"
                    className="h-8 text-xs bg-background"
                    value={clipLabel}
                    onChange={(e) => setClipLabel(e.target.value)}
                    disabled={sendingMessage}
                    data-testid="review-clip-label"
                  />
                </div>
              </div>

              <div className="flex items-end gap-2">
                <Textarea
                  placeholder={
                    messageKind === "change_request"
                      ? "Describe the exact fix needed in this clip range..."
                      : messageKind === "approval"
                        ? "Add an approval note (marks item Ready)..."
                        : "Leave review feedback..."
                  }
                  rows={2}
                  className="text-xs bg-background flex-1"
                  value={messageBody}
                  onChange={(e) => setMessageBody(e.target.value)}
                  disabled={sendingMessage}
                  data-testid="review-message-input"
                />
                <Button
                  type="submit"
                  size="sm"
                  disabled={sendingMessage || !messageBody.trim()}
                  className="h-9 gap-1.5 text-xs shrink-0"
                  data-testid="review-send-button"
                >
                  {sendingMessage ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Send className="h-3.5 w-3.5" />
                  )}
                  Send
                </Button>
              </div>
            </form>
          </div>
        ) : sheetTab === "attachments" ? (
          /* TAB 2: Inputs & Attachments */
          <ContentAttachmentsSection
            key={activeItem.id}
            contentItemId={activeItem.id}
            projectSlug={activeItem.projectSlug}
            r2Configured={r2Configured}
            attachments={attachments}
            isLoading={isLoadingDetail}
            onAttachmentsUpdate={(nextAttachments) => {
              setAttachments(nextAttachments);
              onAttachmentsChanged(activeItem.id, nextAttachments.length);
            }}
          />
        ) : (
          /* TAB 3: Per-Item Insights */
          <div className="space-y-4">
            {itemInsightSummary && (
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                <div className="rounded-md border border-border/70 p-2.5">
                  <span className="text-[11px] text-muted-foreground block">
                    Views
                  </span>
                  <span className="text-sm font-bold tabular-nums">
                    {itemInsightSummary.totals.views.toLocaleString()}
                  </span>
                </div>
                <div className="rounded-md border border-border/70 p-2.5">
                  <span className="text-[11px] text-muted-foreground block">
                    Likes
                  </span>
                  <span className="text-sm font-bold tabular-nums">
                    {itemInsightSummary.totals.likes.toLocaleString()}
                  </span>
                </div>
                <div className="rounded-md border border-border/70 p-2.5">
                  <span className="text-[11px] text-muted-foreground block">
                    Comments
                  </span>
                  <span className="text-sm font-bold tabular-nums">
                    {itemInsightSummary.totals.comments.toLocaleString()}
                  </span>
                </div>
                <div className="rounded-md border border-border/70 p-2.5">
                  <span className="text-[11px] text-muted-foreground block">
                    Shares
                  </span>
                  <span className="text-sm font-bold tabular-nums">
                    {itemInsightSummary.totals.shares.toLocaleString()}
                  </span>
                </div>
                <div className="rounded-md border border-border/70 p-2.5">
                  <span className="text-[11px] text-muted-foreground block">
                    Saves
                  </span>
                  <span className="text-sm font-bold tabular-nums">
                    {itemInsightSummary.totals.saves.toLocaleString()}
                  </span>
                </div>
                <div className="rounded-md border border-border/70 p-2.5">
                  <span className="text-[11px] text-muted-foreground block">
                    Eng. Rate
                  </span>
                  <span className="text-sm font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                    {itemInsightSummary.totals.engagementRate}%
                  </span>
                </div>
              </div>
            )}

            <form
              onSubmit={handleAddItemInsight}
              className="rounded-lg border border-border/70 bg-muted/20 p-3 space-y-3"
            >
              <span className="text-xs font-semibold block">
                Log Platform Insight for this Asset
              </span>
              <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
                <div className="space-y-1">
                  <Label className="text-[11px]">Platform</Label>
                  <Select
                    value={insightPlatform}
                    onValueChange={(v) =>
                      setInsightPlatform(v as SocialPlatform)
                    }
                    disabled={savingInsight}
                  >
                    <SelectTrigger className="h-8 text-xs bg-background">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {SOCIAL_PLATFORMS.map((p) => (
                        <SelectItem key={p} value={p}>
                          {SOCIAL_PLATFORM_META[p].label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px]">Views</Label>
                  <Input
                    type="number"
                    min="0"
                    className="h-8 text-xs bg-background"
                    value={insightViews}
                    onChange={(e) => setInsightViews(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px]">Likes</Label>
                  <Input
                    type="number"
                    min="0"
                    className="h-8 text-xs bg-background"
                    value={insightLikes}
                    onChange={(e) => setInsightLikes(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px]">Comments</Label>
                  <Input
                    type="number"
                    min="0"
                    className="h-8 text-xs bg-background"
                    value={insightComments}
                    onChange={(e) => setInsightComments(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px]">Shares</Label>
                  <Input
                    type="number"
                    min="0"
                    className="h-8 text-xs bg-background"
                    value={insightShares}
                    onChange={(e) => setInsightShares(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px]">Saves</Label>
                  <Input
                    type="number"
                    min="0"
                    className="h-8 text-xs bg-background"
                    value={insightSaves}
                    onChange={(e) => setInsightSaves(e.target.value)}
                  />
                </div>
              </div>

              <div className="flex items-center gap-2">
                <Input
                  placeholder="Optional notes (e.g. 24h after posting)..."
                  className="h-8 text-xs bg-background flex-1"
                  value={insightNotes}
                  onChange={(e) => setInsightNotes(e.target.value)}
                />
                <Button
                  type="submit"
                  size="sm"
                  className="h-8 text-xs shrink-0"
                  disabled={savingInsight}
                >
                  {savingInsight && (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  )}
                  Log Insight
                </Button>
              </div>
            </form>

            {itemInsights.length === 0 ? (
              <div className="rounded-lg border border-dashed border-border/80 px-4 py-6 text-center text-xs text-muted-foreground">
                No insight snapshots recorded for this asset yet.
              </div>
            ) : (
              <div className="space-y-2">
                {itemInsights.map((ins) => {
                  const pMeta = SOCIAL_PLATFORM_META[ins.platform];
                  const eng = computeEngagementRatePercent(ins);
                  return (
                    <div
                      key={ins.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/70 px-3 py-2 text-xs"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge
                          variant="outline"
                          className={`text-[10px] ${pMeta.badgeClass}`}
                        >
                          {pMeta.label}
                        </Badge>
                        <span className="font-medium tabular-nums">
                          {ins.views.toLocaleString()} views ·{" "}
                          {ins.likes.toLocaleString()} likes ·{" "}
                          {ins.comments.toLocaleString()} comments
                        </span>
                        <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                          ({eng}% eng.)
                        </span>
                        {ins.notes && (
                          <span className="text-muted-foreground">
                            — {ins.notes}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-muted-foreground">
                          {formatFullTimestamp(ins.recordedAt)}
                        </span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-6 w-6 p-0 text-muted-foreground hover:text-destructive"
                          onClick={() => handleDeleteItemInsight(ins.id)}
                          title="Delete insight"
                        >
                          <Trash2 className="h-3 w-3" />
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
