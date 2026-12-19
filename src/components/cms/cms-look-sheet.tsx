"use client";

import React, { useEffect, useState } from "react";
import { Loader2, Plus, Shirt, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  CMS_ARTICLE_STATUSES,
  CMS_STATUS_META,
  slugifyCmsTitle,
  type CmsArticleStatus,
  type CmsLook,
  type CmsProjectOption,
  type CreateCmsLookInput,
  type CreateCmsLookPieceInput,
  type UpdateCmsLookInput,
} from "@/lib/cms/types";

type PieceDraft = {
  key: string;
  slug: string;
  slugTouched: boolean;
  name: string;
  photoUrl: string;
  affiliateUrl: string;
};

function emptyPiece(): PieceDraft {
  return {
    key: `piece_${crypto.randomUUID()}`,
    slug: "",
    slugTouched: false,
    name: "",
    photoUrl: "",
    affiliateUrl: "",
  };
}

interface CmsLookSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  look: CmsLook | null;
  projects: CmsProjectOption[];
  defaultProjectSlug?: string;
  onCreate: (input: CreateCmsLookInput) => Promise<CmsLook>;
  onUpdate: (id: string, input: UpdateCmsLookInput) => Promise<CmsLook>;
  onDelete: (id: string) => Promise<void>;
}

export function CmsLookSheet({
  open,
  onOpenChange,
  look,
  projects,
  defaultProjectSlug,
  onCreate,
  onUpdate,
  onDelete,
}: CmsLookSheetProps) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="flex w-full flex-col gap-0 overflow-y-auto sm:max-w-xl">
        {open ? (
          <CmsLookSheetForm
            key={look?.id ?? "new-look"}
            look={look}
            projects={projects}
            defaultProjectSlug={defaultProjectSlug}
            onCreate={onCreate}
            onUpdate={onUpdate}
            onDelete={onDelete}
            onClose={() => onOpenChange(false)}
          />
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

interface CmsLookSheetFormProps {
  look: CmsLook | null;
  projects: CmsProjectOption[];
  defaultProjectSlug?: string;
  onCreate: (input: CreateCmsLookInput) => Promise<CmsLook>;
  onUpdate: (id: string, input: UpdateCmsLookInput) => Promise<CmsLook>;
  onDelete: (id: string) => Promise<void>;
  onClose: () => void;
}

function CmsLookSheetForm({
  look,
  projects,
  defaultProjectSlug,
  onCreate,
  onUpdate,
  onDelete,
  onClose,
}: CmsLookSheetFormProps) {
  const isEditing = Boolean(look);
  const initialProject =
    look?.projectSlug ||
    (defaultProjectSlug && defaultProjectSlug !== "all"
      ? defaultProjectSlug
      : projects[0]?.slug || "fashion-kingdom");

  const [projectSlug, setProjectSlug] = useState(initialProject);
  const [character, setCharacter] = useState(look?.character ?? "");
  const [title, setTitle] = useState(look?.title ?? look?.character ?? "");
  const [slug, setSlug] = useState(look?.slug ?? "");
  const [slugTouched, setSlugTouched] = useState(Boolean(look));
  const [lookNumber, setLookNumber] = useState(
    look?.lookNumber != null ? String(look.lookNumber) : "",
  );
  const [status, setStatus] = useState<CmsArticleStatus>(
    look?.status ?? "draft",
  );
  const [coverImageUrl, setCoverImageUrl] = useState(look?.coverImageUrl ?? "");
  const [pieces, setPieces] = useState<PieceDraft[]>(() =>
    look?.pieces.length
      ? look.pieces.map((piece) => ({
          key: piece.id,
          slug: piece.slug,
          slugTouched: true,
          name: piece.name,
          photoUrl: piece.photoUrl,
          affiliateUrl: piece.affiliateUrl,
        }))
      : [emptyPiece()],
  );
  const [saving, setSaving] = useState(false);
  const [loadingDetail, setLoadingDetail] = useState(Boolean(look));
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!look?.id) {
      setLoadingDetail(false);
      return;
    }
    let cancelled = false;
    const lookId = look.id;

    async function loadLookDetail() {
      try {
        const res = await fetch(`/api/cms/looks/${lookId}`, {
          cache: "no-store",
        });
        if (!res.ok) return;
        const data = await res.json();
        if (cancelled || !data.look) return;
        const loaded = data.look as CmsLook;
        setCharacter(loaded.character);
        setTitle(loaded.title);
        setSlug(loaded.slug);
        setLookNumber(String(loaded.lookNumber));
        setStatus(loaded.status);
        setCoverImageUrl(loaded.coverImageUrl ?? "");
        setProjectSlug(loaded.projectSlug);
        setPieces(
          loaded.pieces.length
            ? loaded.pieces.map((piece) => ({
                key: piece.id,
                slug: piece.slug,
                slugTouched: true,
                name: piece.name,
                photoUrl: piece.photoUrl,
                affiliateUrl: piece.affiliateUrl,
              }))
            : [emptyPiece()],
        );
      } finally {
        if (!cancelled) setLoadingDetail(false);
      }
    }

    void loadLookDetail();
    return () => {
      cancelled = true;
    };
  }, [look?.id]);

  const handleCharacterChange = (next: string) => {
    setCharacter(next);
    if (!slugTouched) {
      setSlug(slugifyCmsTitle(next));
    }
    if (!look && title === character) {
      setTitle(next);
    }
  };

  const collectPieces = (): CreateCmsLookPieceInput[] => {
    const collected: CreateCmsLookPieceInput[] = [];
    pieces.forEach((piece, index) => {
      if (!piece.name.trim() && !piece.photoUrl.trim() && !piece.affiliateUrl.trim()) {
        return;
      }
      collected.push({
        slug: piece.slugTouched && piece.slug.trim()
          ? piece.slug.trim()
          : slugifyCmsTitle(piece.name),
        name: piece.name.trim(),
        photoUrl: piece.photoUrl.trim(),
        affiliateUrl: piece.affiliateUrl.trim(),
        sortOrder: index,
      });
    });
    return collected;
  };

  const handleSave = async () => {
    const parsedNumber = Number(lookNumber);
    if (!Number.isInteger(parsedNumber) || parsedNumber < 1) {
      return;
    }
    setSaving(true);
    try {
      const nextPieces = collectPieces();
      if (look) {
        await onUpdate(look.id, {
          projectSlug,
          slug: slug.trim() || undefined,
          lookNumber: parsedNumber,
          character: character.trim(),
          title: title.trim() || character.trim(),
          status,
          coverImageUrl: coverImageUrl.trim() || null,
          pieces: nextPieces,
        });
      } else {
        await onCreate({
          projectSlug,
          slug: slug.trim() || undefined,
          lookNumber: parsedNumber,
          character: character.trim(),
          title: title.trim() || character.trim(),
          status,
          coverImageUrl: coverImageUrl.trim() || undefined,
          pieces: nextPieces,
        });
      }
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!look) return;
    setDeleting(true);
    try {
      await onDelete(look.id);
      onClose();
    } finally {
      setDeleting(false);
    }
  };

  return (
    <>
      <SheetHeader className="space-y-1 border-b border-border/70 pb-4 text-left">
        <SheetTitle className="flex items-center gap-2 text-xl font-bold tracking-tight">
          <Shirt className="h-5 w-5 text-sky-500" />
          {isEditing ? "Edit look" : "New look"}
        </SheetTitle>
        <SheetDescription>
          Character, look number, and one row per clothing piece.
        </SheetDescription>
      </SheetHeader>

      {loadingDetail ? (
        <div className="flex flex-1 items-center justify-center py-16">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <div className="flex flex-1 flex-col gap-4 py-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="look-project">Project</Label>
              <Select value={projectSlug} onValueChange={setProjectSlug}>
                <SelectTrigger id="look-project" className="h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {projects.map((project) => (
                    <SelectItem key={project.slug} value={project.slug}>
                      {project.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="look-status">Status</Label>
              <Select
                value={status}
                onValueChange={(value) => setStatus(value as CmsArticleStatus)}
              >
                <SelectTrigger id="look-status" className="h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CMS_ARTICLE_STATUSES.map((item) => (
                    <SelectItem key={item} value={item}>
                      {CMS_STATUS_META[item].label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="look-character">Character</Label>
              <Input
                id="look-character"
                value={character}
                onChange={(event) => handleCharacterChange(event.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="look-number">Look number</Label>
              <Input
                id="look-number"
                type="number"
                min={1}
                value={lookNumber}
                onChange={(event) => setLookNumber(event.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="look-title">Title</Label>
              <Input
                id="look-title"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="look-slug">Slug</Label>
              <Input
                id="look-slug"
                value={slug}
                onChange={(event) => {
                  setSlugTouched(true);
                  setSlug(event.target.value);
                }}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="look-cover">Cover image URL</Label>
            <Input
              id="look-cover"
              value={coverImageUrl}
              onChange={(event) => setCoverImageUrl(event.target.value)}
              placeholder="Defaults to the first piece photo"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label>Pieces</Label>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 gap-1 text-xs"
                onClick={() => setPieces((prev) => [...prev, emptyPiece()])}
              >
                <Plus className="h-3.5 w-3.5" />
                Add piece
              </Button>
            </div>
            {pieces.map((piece, index) => (
              <div
                key={piece.key}
                className="space-y-2 rounded-md border border-border/70 p-3"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-muted-foreground">
                    Piece {index + 1}
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2 text-destructive"
                    onClick={() =>
                      setPieces((prev) =>
                        prev.length === 1
                          ? [emptyPiece()]
                          : prev.filter((row) => row.key !== piece.key),
                      )
                    }
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
                <Input
                  placeholder="Name"
                  value={piece.name}
                  onChange={(event) => {
                    const name = event.target.value;
                    setPieces((prev) =>
                      prev.map((row) =>
                        row.key === piece.key
                          ? {
                              ...row,
                              name,
                              slug: row.slugTouched
                                ? row.slug
                                : slugifyCmsTitle(name),
                            }
                          : row,
                      ),
                    );
                  }}
                />
                <Input
                  placeholder="Photo URL"
                  value={piece.photoUrl}
                  onChange={(event) =>
                    setPieces((prev) =>
                      prev.map((row) =>
                        row.key === piece.key
                          ? { ...row, photoUrl: event.target.value }
                          : row,
                      ),
                    )
                  }
                />
                <Input
                  placeholder="Affiliate URL"
                  value={piece.affiliateUrl}
                  onChange={(event) =>
                    setPieces((prev) =>
                      prev.map((row) =>
                        row.key === piece.key
                          ? { ...row, affiliateUrl: event.target.value }
                          : row,
                      ),
                    )
                  }
                />
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="mt-auto flex items-center justify-between gap-2 border-t border-border/70 pt-4">
        {isEditing ? (
          confirmingDelete ? (
            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={deleting}
                onClick={() => void handleDelete()}
              >
                {deleting && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}
                Confirm delete
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setConfirmingDelete(false)}
              >
                Cancel
              </Button>
            </div>
          ) : (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="text-destructive"
              onClick={() => setConfirmingDelete(true)}
            >
              Delete
            </Button>
          )
        ) : (
          <span />
        )}
        <div className="flex items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            Close
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={saving || loadingDetail || !character.trim()}
            onClick={() => void handleSave()}
          >
            {saving && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}
            Save look
          </Button>
        </div>
      </div>
    </>
  );
}
