"use client";

import React, { useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { PLATFORM_META } from "@/lib/analytics/platforms";
import {
  SOCIAL_PLATFORMS,
  type AnalyticsProjectOption,
  type SocialAccount,
  type SocialPlatform,
} from "@/lib/analytics/types";
import { cn } from "@/lib/utils";

interface AccountDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projects: AnalyticsProjectOption[];
  account?: SocialAccount | null;
  defaultPlatform?: SocialPlatform;
  defaultProjectSlug?: string | null;
  onSaved: () => void | Promise<void>;
}

interface AccountDialogFormProps {
  projects: AnalyticsProjectOption[];
  account: SocialAccount | null;
  defaultPlatform: SocialPlatform;
  defaultProjectSlug: string | null;
  onClose: () => void;
  onSaved: () => void | Promise<void>;
}

function AccountDialogForm({
  projects,
  account,
  defaultPlatform,
  defaultProjectSlug,
  onClose,
  onSaved,
}: AccountDialogFormProps) {
  const isEditing = Boolean(account);

  const [platform, setPlatform] = useState<SocialPlatform>(
    account?.platform ?? defaultPlatform,
  );
  const [handle, setHandle] = useState(account?.handle ?? "");
  const [displayName, setDisplayName] = useState(account?.displayName ?? "");
  const [projectSlug, setProjectSlug] = useState<string>(
    account ? (account.projectSlug ?? "") : (defaultProjectSlug ?? ""),
  );
  const [profileUrl, setProfileUrl] = useState(account?.profileUrl ?? "");
  const [notes, setNotes] = useState(account?.notes ?? "");
  const [isActive, setIsActive] = useState(account?.isActive ?? true);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!handle.trim()) {
      toast.error("Channel handle or identifier is required");
      return;
    }
    if (!displayName.trim()) {
      toast.error("Display name is required");
      return;
    }

    setSaving(true);
    try {
      const res = await fetch("/api/analytics/accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          platform,
          handle: handle.trim(),
          displayName: displayName.trim(),
          projectSlug: projectSlug.trim() || null,
          profileUrl: profileUrl.trim() || null,
          notes: notes.trim() || null,
          isActive,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || "Failed to save social account");
      }

      toast.success(
        isEditing
          ? `Updated ${displayName.trim()}`
          : `Added ${PLATFORM_META[platform].label} channel ${displayName.trim()}`,
      );
      onClose();
      await onSaved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save social account");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="space-y-1.5">
        <Label>Platform</Label>
        <div className="grid grid-cols-5 gap-1.5">
          {SOCIAL_PLATFORMS.map((item) => {
            const meta = PLATFORM_META[item];
            const selected = platform === item;
            return (
              <button
                key={item}
                type="button"
                disabled={isEditing}
                onClick={() => setPlatform(item)}
                className={cn(
                  "flex flex-col items-center gap-1 rounded-lg border px-2 py-2 text-xs font-medium transition-colors",
                  selected
                    ? "border-foreground/40 bg-muted text-foreground shadow-xs"
                    : "border-border bg-background text-muted-foreground hover:bg-muted/50",
                  isEditing && "cursor-not-allowed opacity-70",
                )}
              >
                <span className={cn("h-2 w-2 rounded-full", meta.dotClass)} />
                <span>{meta.label}</span>
              </button>
            );
          })}
        </div>
        {isEditing ? (
          <p className="text-[11px] text-muted-foreground">
            Platform and handle uniquely identify this account.
          </p>
        ) : null}
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="analytics-account-handle">Handle / Channel ID</Label>
          <Input
            id="analytics-account-handle"
            value={handle}
            onChange={(e) => setHandle(e.target.value)}
            placeholder="@potenciaapps"
            disabled={isEditing}
            required
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="analytics-account-display-name">Display Name</Label>
          <Input
            id="analytics-account-display-name"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="Potencia Official"
            required
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="analytics-account-project">Dashboard Project</Label>
          <select
            id="analytics-account-project"
            value={projectSlug}
            onChange={(e) => setProjectSlug(e.target.value)}
            className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          >
            <option value="">Unassigned / General</option>
            {projects.map((project) => (
              <option key={project.slug} value={project.slug}>
                {project.name}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="analytics-account-url">Profile URL (optional)</Label>
          <Input
            id="analytics-account-url"
            type="url"
            value={profileUrl}
            onChange={(e) => setProfileUrl(e.target.value)}
            placeholder="https://youtube.com/@potencia"
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="analytics-account-notes">Notes (optional)</Label>
        <Textarea
          id="analytics-account-notes"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Sync schedule, target audience, or routine agent owner..."
          rows={2}
        />
      </div>

      <label className="flex items-center gap-2.5 rounded-lg border border-border/80 bg-muted/25 px-3 py-2 text-sm">
        <input
          type="checkbox"
          checked={isActive}
          onChange={(e) => setIsActive(e.target.checked)}
          className="h-4 w-4 rounded border-input accent-primary"
        />
        <span>Active channel (included in current audience totals)</span>
      </label>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
          Cancel
        </Button>
        <Button type="submit" disabled={saving}>
          {saving ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Saving...
            </>
          ) : isEditing ? (
            "Save Changes"
          ) : (
            "Add Account"
          )}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function AccountDialog({
  open,
  onOpenChange,
  projects,
  account = null,
  defaultPlatform = "youtube",
  defaultProjectSlug = null,
  onSaved,
}: AccountDialogProps) {
  const isEditing = Boolean(account);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[540px] max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEditing ? "Edit Social Account" : "Add Social Account"}</DialogTitle>
          <DialogDescription>
            Connect a YouTube, TikTok, Instagram, Facebook, or WhatsApp channel and optionally
            link it to a Dashboard Project.
          </DialogDescription>
        </DialogHeader>

        {open ? (
          <AccountDialogForm
            key={`${account?.id ?? "new"}-${defaultPlatform}-${defaultProjectSlug ?? ""}`}
            projects={projects}
            account={account}
            defaultPlatform={defaultPlatform}
            defaultProjectSlug={defaultProjectSlug}
            onClose={() => onOpenChange(false)}
            onSaved={onSaved}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
