"use client";

import React, { useEffect, useState } from "react";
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
  type CardPriority,
  type KanbanCardAttachmentCounts,
  type KanbanCardData,
  type KanbanColumnData,
} from "@/types/kanban";
import {
  CardAttachmentsSection,
  uploadAttachmentFile,
  type StagedAttachment,
} from "./card-attachments-section";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

interface CardDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  columns: KanbanColumnData[];
  initialColumnId?: string;
  card?: KanbanCardData | null;
  onSave: (cardData: {
    id?: string;
    title: string;
    description: string;
    priority: CardPriority;
    columnId: string;
  }) => Promise<KanbanCardData>;
  onAttachmentsChanged?: (
    cardId: string,
    counts: KanbanCardAttachmentCounts,
  ) => void;
}

interface CardFormProps {
  columns: KanbanColumnData[];
  initialColumnId?: string;
  card?: KanbanCardData | null;
  onSave: (cardData: {
    id?: string;
    title: string;
    description: string;
    priority: CardPriority;
    columnId: string;
  }) => Promise<KanbanCardData>;
  onAttachmentsChanged?: (
    cardId: string,
    counts: KanbanCardAttachmentCounts,
  ) => void;
  onClose: () => void;
}

function CardDialogForm({
  columns,
  initialColumnId,
  card,
  onSave,
  onAttachmentsChanged,
  onClose,
}: CardFormProps) {
  const isEditing = Boolean(card);
  const [title, setTitle] = useState(card?.title || "");
  const [description, setDescription] = useState(card?.description || "");
  const [priority, setPriority] = useState<CardPriority>(
    (card?.priority as CardPriority) || "medium",
  );
  const [columnId, setColumnId] = useState(
    card?.column_id || initialColumnId || columns[0]?.id || "",
  );
  const [stagedFiles, setStagedFiles] = useState<StagedAttachment[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    return () => {
      stagedFiles.forEach((f) => URL.revokeObjectURL(f.previewUrl));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      toast.error("Card title is required.");
      return;
    }
    if (!columnId) {
      toast.error("Please select a target column.");
      return;
    }

    setIsSubmitting(true);
    try {
      const savedCard = await onSave({
        id: card?.id,
        title: title.trim(),
        description: description.trim(),
        priority,
        columnId,
      });

      if (stagedFiles.length > 0) {
        let uploadedReport = 0;
        let uploadedResolution = 0;
        const failedNames: string[] = [];

        for (const item of stagedFiles) {
          try {
            await uploadAttachmentFile(savedCard.id, item);
            if (item.stage === "resolution") uploadedResolution += 1;
            else uploadedReport += 1;
          } catch {
            failedNames.push(item.file.name);
          }
        }

        const prev = savedCard.attachment_counts ?? {
          report: 0,
          resolution: 0,
          total: 0,
        };
        const nextCounts: KanbanCardAttachmentCounts = {
          report: prev.report + uploadedReport,
          resolution: prev.resolution + uploadedResolution,
          total: prev.total + uploadedReport + uploadedResolution,
        };
        onAttachmentsChanged?.(savedCard.id, nextCounts);

        if (failedNames.length > 0) {
          toast.error(
            `Card saved, but failed to upload: ${failedNames.join(", ")}`,
          );
        } else if (uploadedReport + uploadedResolution > 0) {
          toast.success(
            `Uploaded ${uploadedReport + uploadedResolution} attachment(s)`,
          );
        }
      }

      onClose();
    } catch {
      // Error is surfaced by onSave toast
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="flex flex-col min-h-0 flex-1 overflow-hidden"
    >
      <div className="space-y-4 py-2 pr-1 overflow-y-auto flex-1">
        <div className="space-y-1.5">
          <Label htmlFor="card-title">Title</Label>
          <Input
            id="card-title"
            placeholder="e.g. Fix checkout button alignment on mobile"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
            autoFocus
            disabled={isSubmitting}
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="card-desc">Description</Label>
          <Textarea
            id="card-desc"
            placeholder="Add extra context, steps to reproduce, acceptance criteria, or links..."
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={3}
            disabled={isSubmitting}
          />
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <Label>Column</Label>
            <Select
              value={columnId}
              onValueChange={setColumnId}
              disabled={isSubmitting}
            >
              <SelectTrigger>
                <SelectValue placeholder="Select column" />
              </SelectTrigger>
              <SelectContent>
                {columns.map((col) => (
                  <SelectItem key={col.id} value={col.id}>
                    <span className="flex items-center gap-2">
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: col.color || "#94a3b8" }}
                      />
                      {col.name}
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label>Priority</Label>
            <Select
              value={priority}
              onValueChange={(val) => setPriority(val as CardPriority)}
              disabled={isSubmitting}
            >
              <SelectTrigger>
                <SelectValue placeholder="Select priority" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="low">
                  <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-400">
                    <span className="h-1.5 w-1.5 rounded-full bg-slate-400" />
                    Low
                  </span>
                </SelectItem>
                <SelectItem value="medium">
                  <span className="flex items-center gap-1.5 text-blue-600 dark:text-blue-400">
                    <span className="h-1.5 w-1.5 rounded-full bg-blue-500" />
                    Medium
                  </span>
                </SelectItem>
                <SelectItem value="high">
                  <span className="flex items-center gap-1.5 text-amber-600 dark:text-amber-400">
                    <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                    High
                  </span>
                </SelectItem>
                <SelectItem value="urgent">
                  <span className="flex items-center gap-1.5 text-red-600 dark:text-red-400 font-medium">
                    <span className="h-1.5 w-1.5 rounded-full bg-red-500" />
                    Urgent
                  </span>
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        {/* Multi-media Attachments (Bug Report / Before & After Fix / Solution) */}
        <CardAttachmentsSection
          cardId={card?.id}
          stagedFiles={stagedFiles}
          onStagedFilesChange={setStagedFiles}
          onCountsChange={onAttachmentsChanged}
          disabled={isSubmitting}
        />
      </div>

      <DialogFooter className="pt-3 border-t border-border/60 mt-2 shrink-0">
        <Button
          type="button"
          variant="outline"
          onClick={onClose}
          disabled={isSubmitting}
        >
          Cancel
        </Button>
        <Button type="submit" disabled={isSubmitting || !title.trim()}>
          {isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          {isEditing
            ? stagedFiles.length > 0
              ? `Save & Upload (${stagedFiles.length})`
              : "Save Changes"
            : stagedFiles.length > 0
              ? `Create Card & Upload (${stagedFiles.length})`
              : "Create Card"}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function CardDialog({
  open,
  onOpenChange,
  columns,
  initialColumnId,
  card,
  onSave,
  onAttachmentsChanged,
}: CardDialogProps) {
  const isEditing = Boolean(card);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[680px] max-h-[90vh] flex flex-col">
        <DialogHeader className="shrink-0">
          <DialogTitle>{isEditing ? "Edit Card" : "Create Card"}</DialogTitle>
          <DialogDescription>
            {isEditing
              ? "Update details, bug report media, and after-fix proof for this task."
              : "Add a new task card with optional screenshots or videos."}
          </DialogDescription>
        </DialogHeader>

        {open && (
          <CardDialogForm
            key={card ? card.id : `new-${initialColumnId || "col"}`}
            columns={columns}
            initialColumnId={initialColumnId}
            card={card}
            onSave={onSave}
            onAttachmentsChanged={onAttachmentsChanged}
            onClose={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
