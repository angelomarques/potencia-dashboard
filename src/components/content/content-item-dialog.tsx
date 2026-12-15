"use client";

import React, { useRef, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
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
  CONTENT_STATUSES,
  CONTENT_STATUS_META,
  GENERATOR_TOOLS,
  GENERATOR_TOOL_META,
  MEDIA_TYPES,
  MEDIA_TYPE_META,
  SOCIAL_PLATFORMS,
  SOCIAL_PLATFORM_META,
  type ContentItemWithStats,
  type ContentStatus,
  type CreateContentItemInput,
  type GeneratorTool,
  type MediaType,
  type SocialPlatform,
  type UpdateContentItemInput,
} from "@/lib/content/types";
import type { ContentProjectOption } from "@/lib/content/repo";
import { Loader2, Upload } from "lucide-react";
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

interface ContentItemDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projects: ContentProjectOption[];
  defaultProjectSlug?: string;
  prefilledScheduledFor?: number | null;
  prefilledStatus?: ContentStatus | null;
  item?: ContentItemWithStats | null;
  r2Configured?: boolean;
  onCreate: (input: CreateContentItemInput) => Promise<void>;
  onUpdate: (id: string, input: UpdateContentItemInput) => Promise<void>;
}

interface ContentItemFormProps {
  projects: ContentProjectOption[];
  defaultProjectSlug?: string;
  prefilledScheduledFor?: number | null;
  prefilledStatus?: ContentStatus | null;
  item?: ContentItemWithStats | null;
  r2Configured?: boolean;
  onCreate: (input: CreateContentItemInput) => Promise<void>;
  onUpdate: (id: string, input: UpdateContentItemInput) => Promise<void>;
  onClose: () => void;
}

function ContentItemDialogForm({
  projects,
  defaultProjectSlug,
  prefilledScheduledFor,
  prefilledStatus,
  item,
  r2Configured,
  onCreate,
  onUpdate,
  onClose,
}: ContentItemFormProps) {
  const isEditing = Boolean(item);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const initialProject =
    item?.projectSlug ||
    (defaultProjectSlug && defaultProjectSlug !== "all"
      ? defaultProjectSlug
      : projects[0]?.slug || "lawa");

  const initialStatus: ContentStatus =
    item?.status ??
    prefilledStatus ??
    (prefilledScheduledFor != null ? "scheduled" : "in_review");

  const [projectSlug, setProjectSlug] = useState(initialProject);
  const [title, setTitle] = useState(item?.title || "");
  const [mediaType, setMediaType] = useState<MediaType>(
    item?.mediaType || "video",
  );
  const [generatorTool, setGeneratorTool] = useState<GeneratorTool>(
    item?.generatorTool || "blender",
  );
  const [status, setStatus] = useState<ContentStatus>(initialStatus);
  const [targetPlatforms, setTargetPlatforms] = useState<SocialPlatform[]>(
    item?.targetPlatforms || [],
  );
  const [mediaUrl, setMediaUrl] = useState(item?.mediaUrl || "");
  const [r2Key, setR2Key] = useState<string | null>(item?.r2Key ?? null);
  const [thumbnailUrl, setThumbnailUrl] = useState(item?.thumbnailUrl || "");
  const [durationStr, setDurationStr] = useState(
    item?.durationSeconds != null ? String(item.durationSeconds) : "",
  );
  const [scheduledStr, setScheduledStr] = useState(() =>
    toLocalDateTimeInputValue(
      item ? item.scheduledFor : (prefilledScheduledFor ?? null),
    ),
  );
  const [publishedUrl, setPublishedUrl] = useState(item?.publishedUrl || "");
  const [caption, setCaption] = useState(item?.caption || "");
  const [sourcePrompt, setSourcePrompt] = useState(item?.sourcePrompt || "");
  const [tagsStr, setTagsStr] = useState(
    item?.tags?.length ? item.tags.join(", ") : "",
  );
  const [description, setDescription] = useState(item?.description || "");

  const [uploading, setUploading] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const togglePlatform = (platform: SocialPlatform) => {
    setTargetPlatforms((prev) =>
      prev.includes(platform)
        ? prev.filter((p) => p !== platform)
        : [...prev, platform],
    );
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("projectSlug", projectSlug);

      const res = await fetch("/api/content/upload", {
        method: "POST",
        body: formData,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || "Failed to upload media file");
      }

      if (data.mediaUrl) {
        setMediaUrl(data.mediaUrl);
      }
      if (data.r2Key) {
        setR2Key(data.r2Key);
      }
      if (typeof data.contentType === "string") {
        if (data.contentType.startsWith("image/") && mediaType === "video") {
          setMediaType("image");
        } else if (data.contentType.startsWith("video/")) {
          setMediaType("video");
        }
      }
      toast.success("Media uploaded to R2");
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
    if (!title.trim()) {
      toast.error("Title is required.");
      return;
    }

    let durationSeconds: number | null = null;
    if (durationStr.trim()) {
      const parsed = Number(durationStr.trim());
      if (!Number.isFinite(parsed) || parsed < 0) {
        toast.error("Duration must be a non-negative number of seconds.");
        return;
      }
      durationSeconds = parsed;
    }

    const scheduledFor = fromLocalDateTimeInputValue(scheduledStr);
    const tags = tagsStr
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);

    setIsSubmitting(true);
    try {
      const payload = {
        projectSlug,
        title: title.trim(),
        description: description.trim() || null,
        mediaType,
        status,
        generatorTool,
        mediaUrl: mediaUrl.trim() || null,
        r2Key: mediaUrl.trim() ? r2Key : null,
        thumbnailUrl: thumbnailUrl.trim() || null,
        durationSeconds,
        targetPlatforms,
        caption: caption.trim() || null,
        tags,
        scheduledFor,
        publishedUrl: publishedUrl.trim() || null,
        sourcePrompt: sourcePrompt.trim() || null,
      };

      if (isEditing && item) {
        await onUpdate(item.id, payload);
      } else {
        await onCreate(payload);
      }
      onClose();
    } catch {
      // Error surfaced via caller toast
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-4 py-1 max-h-[76vh] overflow-y-auto pr-1"
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <div className="space-y-1.5">
          <Label htmlFor="content-title">Title *</Label>
          <Input
            id="content-title"
            placeholder="e.g. Lawa 3D Product Launch Reel"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
            autoFocus
            disabled={isSubmitting}
            data-testid="content-title-input"
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="content-project">Project *</Label>
          <Select
            value={projectSlug}
            onValueChange={setProjectSlug}
            disabled={isSubmitting}
          >
            <SelectTrigger
              id="content-project"
              data-testid="content-project-select"
            >
              <SelectValue placeholder="Select project" />
            </SelectTrigger>
            <SelectContent>
              {projects.map((p) => (
                <SelectItem key={p.slug} value={p.slug}>
                  {p.name} ({p.slug})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <div className="space-y-1.5">
          <Label>Media Type</Label>
          <Select
            value={mediaType}
            onValueChange={(v) => setMediaType(v as MediaType)}
            disabled={isSubmitting}
          >
            <SelectTrigger data-testid="content-mediatype-select">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {MEDIA_TYPES.map((mt) => (
                <SelectItem key={mt} value={mt}>
                  {MEDIA_TYPE_META[mt].label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <Label>Generator Tool</Label>
          <Select
            value={generatorTool}
            onValueChange={(v) => setGeneratorTool(v as GeneratorTool)}
            disabled={isSubmitting}
          >
            <SelectTrigger data-testid="content-tool-select">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {GENERATOR_TOOLS.map((gt) => (
                <SelectItem key={gt} value={gt}>
                  {GENERATOR_TOOL_META[gt].label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <Label>Status</Label>
          <Select
            value={status}
            onValueChange={(v) => setStatus(v as ContentStatus)}
            disabled={isSubmitting}
          >
            <SelectTrigger data-testid="content-status-select">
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
        </div>
      </div>

      {/* Target Platforms Multi-Toggle */}
      <div className="space-y-1.5">
        <Label>Target Platforms</Label>
        <div className="flex flex-wrap gap-1.5">
          {SOCIAL_PLATFORMS.map((platform) => {
            const active = targetPlatforms.includes(platform);
            const meta = SOCIAL_PLATFORM_META[platform];
            return (
              <Button
                key={platform}
                type="button"
                variant={active ? "default" : "outline"}
                size="sm"
                className={`h-7 px-2.5 text-xs ${
                  active ? "" : "text-muted-foreground"
                }`}
                onClick={() => togglePlatform(platform)}
                disabled={isSubmitting}
                data-testid={`platform-toggle-${platform}`}
              >
                {meta.label}
              </Button>
            );
          })}
        </div>
      </div>

      {/* Media URL + Optional R2 Upload */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor="content-media-url">Media URL</Label>
          <span className="text-[11px] text-muted-foreground">
            {r2Configured
              ? "Paste URL or upload to R2"
              : "Paste external URL (or upload if R2 is configured)"}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <Input
            id="content-media-url"
            placeholder="https://... or /api/content/media/..."
            value={mediaUrl}
            onChange={(e) => {
              setMediaUrl(e.target.value);
              if (!e.target.value.trim()) setR2Key(null);
            }}
            disabled={isSubmitting || uploading}
            data-testid="content-media-url-input"
          />
          <input
            ref={fileInputRef}
            type="file"
            accept="video/*,image/*"
            className="hidden"
            onChange={handleFileChange}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-9 shrink-0 gap-1.5 text-xs"
            disabled={isSubmitting || uploading}
            onClick={() => fileInputRef.current?.click()}
            data-testid="content-upload-button"
          >
            {uploading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Upload className="h-3.5 w-3.5" />
            )}
            {uploading ? "Uploading..." : "Upload File"}
          </Button>
        </div>
        {r2Key && (
          <p className="text-[11px] font-mono text-muted-foreground truncate">
            R2 key: {r2Key}
          </p>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <div className="space-y-1.5">
          <Label htmlFor="content-thumbnail-url">Thumbnail URL</Label>
          <Input
            id="content-thumbnail-url"
            placeholder="https://..."
            value={thumbnailUrl}
            onChange={(e) => setThumbnailUrl(e.target.value)}
            disabled={isSubmitting}
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="content-duration">Duration (seconds)</Label>
          <Input
            id="content-duration"
            type="number"
            min="0"
            step="0.1"
            placeholder="e.g. 30"
            value={durationStr}
            onChange={(e) => setDurationStr(e.target.value)}
            disabled={isSubmitting}
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="content-scheduled-for">Scheduled Date/Time</Label>
          <Input
            id="content-scheduled-for"
            type="datetime-local"
            value={scheduledStr}
            onChange={(e) => setScheduledStr(e.target.value)}
            disabled={isSubmitting}
            data-testid="content-scheduled-input"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <div className="space-y-1.5">
          <Label htmlFor="content-published-url">Published URL</Label>
          <Input
            id="content-published-url"
            placeholder="https://youtube.com/shorts/..."
            value={publishedUrl}
            onChange={(e) => setPublishedUrl(e.target.value)}
            disabled={isSubmitting}
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="content-tags">Tags (comma-separated)</Label>
          <Input
            id="content-tags"
            placeholder="launch, 3d, reel"
            value={tagsStr}
            onChange={(e) => setTagsStr(e.target.value)}
            disabled={isSubmitting}
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="content-caption">Post Caption / Hook</Label>
        <Textarea
          id="content-caption"
          placeholder="Social caption, hook, or CTA..."
          rows={2}
          value={caption}
          onChange={(e) => setCaption(e.target.value)}
          disabled={isSubmitting}
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="content-source-prompt">
          Source Prompt / Scene Path
        </Label>
        <Textarea
          id="content-source-prompt"
          placeholder="e.g. scenes/lawa_hero.blend or Veo/HyperFrames prompt..."
          rows={2}
          value={sourcePrompt}
          onChange={(e) => setSourcePrompt(e.target.value)}
          disabled={isSubmitting}
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="content-description">Description / Notes</Label>
        <Textarea
          id="content-description"
          placeholder="Creative direction, render settings, or review context..."
          rows={2}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          disabled={isSubmitting}
        />
      </div>

      <DialogFooter className="pt-2">
        <Button
          type="button"
          variant="outline"
          onClick={onClose}
          disabled={isSubmitting}
        >
          Cancel
        </Button>
        <Button
          type="submit"
          disabled={isSubmitting || uploading || !title.trim()}
          data-testid="save-content-submit"
        >
          {isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          {isEditing ? "Save Changes" : "Create Content"}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function ContentItemDialog({
  open,
  onOpenChange,
  projects,
  defaultProjectSlug,
  prefilledScheduledFor,
  prefilledStatus,
  item,
  r2Configured,
  onCreate,
  onUpdate,
}: ContentItemDialogProps) {
  const isEditing = Boolean(item);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[680px]">
        <DialogHeader>
          <DialogTitle>
            {isEditing ? "Edit Content Item" : "New Content Item"}
          </DialogTitle>
          <DialogDescription>
            {isEditing
              ? "Update asset metadata, generator source, target platforms, or schedule slot."
              : "Queue a generated video, image, or carousel for team review and scheduling."}
          </DialogDescription>
        </DialogHeader>

        {open && (
          <ContentItemDialogForm
            key={
              item
                ? item.id
                : `new-${defaultProjectSlug || "all"}-${prefilledScheduledFor || "none"}-${prefilledStatus || "default"}`
            }
            projects={projects}
            defaultProjectSlug={defaultProjectSlug}
            prefilledScheduledFor={prefilledScheduledFor}
            prefilledStatus={prefilledStatus}
            item={item}
            r2Configured={r2Configured}
            onCreate={onCreate}
            onUpdate={onUpdate}
            onClose={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
