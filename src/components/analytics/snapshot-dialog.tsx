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
import { formatUsdCents, PLATFORM_META } from "@/lib/analytics/platforms";
import type { SocialAccount } from "@/lib/analytics/types";

interface SnapshotDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  accounts: SocialAccount[];
  defaultAccountId?: string | null;
  defaultDate: string;
  onSaved: () => void | Promise<void>;
}

type SnapshotFormState = {
  accountId: string;
  snapshotDate: string;
  views: string;
  reach: string;
  impressions: string;
  followersTotal: string;
  followersDelta: string;
  likes: string;
  comments: string;
  shares: string;
  saves: string;
  watchTimeMinutes: string;
  messagesReceived: string;
  messagesSent: string;
  estimatedRevenueCents: string;
  notes: string;
};

function makeInitialForm(accountId: string, snapshotDate: string): SnapshotFormState {
  return {
    accountId,
    snapshotDate,
    views: "0",
    reach: "0",
    impressions: "0",
    followersTotal: "0",
    followersDelta: "0",
    likes: "0",
    comments: "0",
    shares: "0",
    saves: "0",
    watchTimeMinutes: "0",
    messagesReceived: "0",
    messagesSent: "0",
    estimatedRevenueCents: "0",
    notes: "",
  };
}

function parseIntField(raw: string, label: string, allowNegative = false): number {
  const trimmed = raw.trim();
  if (!trimmed) return 0;
  if (!/^-?\d+$/.test(trimmed)) {
    throw new Error(`${label} must be a whole number`);
  }
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value)) {
    throw new Error(`${label} is out of range`);
  }
  if (!allowNegative && value < 0) {
    throw new Error(`${label} cannot be negative`);
  }
  return value;
}

function SnapshotDialogForm({
  accounts,
  initialAccountId,
  defaultDate,
  onClose,
  onSaved,
}: {
  accounts: SocialAccount[];
  initialAccountId: string;
  defaultDate: string;
  onClose: () => void;
  onSaved: () => void | Promise<void>;
}) {
  const [form, setForm] = useState<SnapshotFormState>(() =>
    makeInitialForm(initialAccountId, defaultDate),
  );
  const [saving, setSaving] = useState(false);

  const setField = (key: keyof SnapshotFormState, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!form.accountId) {
      toast.error("Please select a social account");
      return;
    }

    let payload: Record<string, unknown>;
    try {
      payload = {
        accountId: form.accountId,
        snapshotDate: form.snapshotDate,
        views: parseIntField(form.views, "Views"),
        reach: parseIntField(form.reach, "Reach"),
        impressions: parseIntField(form.impressions, "Impressions"),
        followersTotal: parseIntField(form.followersTotal, "Total audience"),
        followersDelta: parseIntField(form.followersDelta, "Net audience change", true),
        likes: parseIntField(form.likes, "Likes"),
        comments: parseIntField(form.comments, "Comments"),
        shares: parseIntField(form.shares, "Shares"),
        saves: parseIntField(form.saves, "Saves"),
        watchTimeMinutes: parseIntField(form.watchTimeMinutes, "Watch time (minutes)"),
        messagesReceived: parseIntField(form.messagesReceived, "Messages received"),
        messagesSent: parseIntField(form.messagesSent, "Messages sent"),
        estimatedRevenueCents: parseIntField(
          form.estimatedRevenueCents,
          "Estimated revenue (cents)",
        ),
        sourceAgent: "dashboard-ui",
        notes: form.notes.trim() || null,
      };
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Invalid numeric input");
      return;
    }

    setSaving(true);
    try {
      const res = await fetch("/api/analytics/snapshots", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || "Failed to save daily snapshot");
      }

      toast.success(`Saved snapshot for ${form.snapshotDate}`);
      onClose();
      await onSaved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save daily snapshot");
    } finally {
      setSaving(false);
    }
  };

  const previewCents = /^-?\d+$/.test(form.estimatedRevenueCents.trim())
    ? Number(form.estimatedRevenueCents.trim())
    : 0;

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="snapshot-account">Channel Account</Label>
          <select
            id="snapshot-account"
            value={form.accountId}
            onChange={(e) => setField("accountId", e.target.value)}
            className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            required
          >
            {accounts.map((account) => (
              <option key={account.id} value={account.id}>
                {PLATFORM_META[account.platform].label} · {account.displayName} (
                {account.handle})
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="snapshot-date">Snapshot Date</Label>
          <Input
            id="snapshot-date"
            type="date"
            value={form.snapshotDate}
            onChange={(e) => setField("snapshotDate", e.target.value)}
            required
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <div className="space-y-1">
          <Label htmlFor="snapshot-views" className="text-xs">
            Views
          </Label>
          <Input
            id="snapshot-views"
            inputMode="numeric"
            value={form.views}
            onChange={(e) => setField("views", e.target.value)}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="snapshot-reach" className="text-xs">
            Reach
          </Label>
          <Input
            id="snapshot-reach"
            inputMode="numeric"
            value={form.reach}
            onChange={(e) => setField("reach", e.target.value)}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="snapshot-impressions" className="text-xs">
            Impressions
          </Label>
          <Input
            id="snapshot-impressions"
            inputMode="numeric"
            value={form.impressions}
            onChange={(e) => setField("impressions", e.target.value)}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="snapshot-followers-total" className="text-xs">
            Total Audience
          </Label>
          <Input
            id="snapshot-followers-total"
            inputMode="numeric"
            value={form.followersTotal}
            onChange={(e) => setField("followersTotal", e.target.value)}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="snapshot-followers-delta" className="text-xs">
            Net Audience (+/-)
          </Label>
          <Input
            id="snapshot-followers-delta"
            inputMode="numeric"
            value={form.followersDelta}
            onChange={(e) => setField("followersDelta", e.target.value)}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="snapshot-watch-time" className="text-xs">
            Watch Time (min)
          </Label>
          <Input
            id="snapshot-watch-time"
            inputMode="numeric"
            value={form.watchTimeMinutes}
            onChange={(e) => setField("watchTimeMinutes", e.target.value)}
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="space-y-1">
          <Label htmlFor="snapshot-likes" className="text-xs">
            Likes
          </Label>
          <Input
            id="snapshot-likes"
            inputMode="numeric"
            value={form.likes}
            onChange={(e) => setField("likes", e.target.value)}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="snapshot-comments" className="text-xs">
            Comments
          </Label>
          <Input
            id="snapshot-comments"
            inputMode="numeric"
            value={form.comments}
            onChange={(e) => setField("comments", e.target.value)}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="snapshot-shares" className="text-xs">
            Shares
          </Label>
          <Input
            id="snapshot-shares"
            inputMode="numeric"
            value={form.shares}
            onChange={(e) => setField("shares", e.target.value)}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="snapshot-saves" className="text-xs">
            Saves
          </Label>
          <Input
            id="snapshot-saves"
            inputMode="numeric"
            value={form.saves}
            onChange={(e) => setField("saves", e.target.value)}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="space-y-1">
          <Label htmlFor="snapshot-messages-in" className="text-xs">
            Messages Received
          </Label>
          <Input
            id="snapshot-messages-in"
            inputMode="numeric"
            value={form.messagesReceived}
            onChange={(e) => setField("messagesReceived", e.target.value)}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="snapshot-messages-out" className="text-xs">
            Messages Sent
          </Label>
          <Input
            id="snapshot-messages-out"
            inputMode="numeric"
            value={form.messagesSent}
            onChange={(e) => setField("messagesSent", e.target.value)}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="snapshot-revenue-cents" className="text-xs">
            Est. Revenue (cents · {formatUsdCents(previewCents)})
          </Label>
          <Input
            id="snapshot-revenue-cents"
            inputMode="numeric"
            value={form.estimatedRevenueCents}
            onChange={(e) => setField("estimatedRevenueCents", e.target.value)}
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="snapshot-notes" className="text-xs">
          Notes (optional)
        </Label>
        <Textarea
          id="snapshot-notes"
          value={form.notes}
          onChange={(e) => setField("notes", e.target.value)}
          placeholder="Campaign launch, viral short, manual correction..."
          rows={2}
        />
      </div>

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
          ) : (
            "Save Snapshot"
          )}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function SnapshotDialog({
  open,
  onOpenChange,
  accounts,
  defaultAccountId = null,
  defaultDate,
  onSaved,
}: SnapshotDialogProps) {
  const initialAccountId =
    (defaultAccountId && accounts.some((a) => a.id === defaultAccountId)
      ? defaultAccountId
      : accounts[0]?.id) ?? "";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[640px] max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Log Daily Snapshot</DialogTitle>
          <DialogDescription>
            Record or override daily performance metrics for a channel. Existing snapshots for
            the same account and date are updated idempotently.
          </DialogDescription>
        </DialogHeader>

        {accounts.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border bg-muted/30 p-5 text-center text-sm text-muted-foreground">
            Add at least one social account before logging daily snapshots.
          </div>
        ) : open ? (
          <SnapshotDialogForm
            key={`${initialAccountId}-${defaultDate}`}
            accounts={accounts}
            initialAccountId={initialAccountId}
            defaultDate={defaultDate}
            onClose={() => onOpenChange(false)}
            onSaved={onSaved}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
