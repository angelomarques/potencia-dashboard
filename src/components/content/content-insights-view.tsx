"use client";

import React, { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  computeEngagementRatePercent,
  summarizeInsights,
} from "@/lib/content/insights";
import { listSocialInsightsProviders } from "@/lib/content/providers";
import {
  SOCIAL_PLATFORMS,
  SOCIAL_PLATFORM_META,
  type ContentInsight,
  type ContentItemWithStats,
  type CreateInsightInput,
  type SocialPlatform,
} from "@/lib/content/types";
import {
  BarChart3,
  Bookmark,
  Eye,
  Heart,
  Loader2,
  MessageCircle,
  Plug,
  Plus,
  Share2,
  Trash2,
  TrendingUp,
  UserPlus,
} from "lucide-react";
import { toast } from "sonner";

function toLocalDateTimeInputValue(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatShortTimestamp(ms: number): string {
  try {
    return new Date(ms).toLocaleString("en-US", {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return "—";
  }
}

interface ContentInsightsViewProps {
  items: ContentItemWithStats[];
  insights: ContentInsight[];
  storageConfigured: boolean;
  onSelectItem: (itemId: string) => void;
  onCreateInsight: (
    contentItemId: string,
    payload: Omit<CreateInsightInput, "contentItemId">,
  ) => Promise<void>;
  onDeleteInsight: (contentItemId: string, insightId: string) => Promise<void>;
}

export function ContentInsightsView({
  items,
  insights,
  storageConfigured,
  onSelectItem,
  onCreateInsight,
  onDeleteInsight,
}: ContentInsightsViewProps) {
  const [showLogForm, setShowLogForm] = useState(false);
  const [selectedItemId, setSelectedItemId] = useState<string>(
    () => items[0]?.id ?? "",
  );
  const [platform, setPlatform] = useState<SocialPlatform>("youtube");
  const [recordedAtStr, setRecordedAtStr] = useState(() =>
    toLocalDateTimeInputValue(Date.now()),
  );
  const [viewsStr, setViewsStr] = useState("0");
  const [likesStr, setLikesStr] = useState("0");
  const [commentsStr, setCommentsStr] = useState("0");
  const [sharesStr, setSharesStr] = useState("0");
  const [savesStr, setSavesStr] = useState("0");
  const [watchTimeStr, setWatchTimeStr] = useState("0");
  const [followersGainedStr, setFollowersGainedStr] = useState("0");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const summary = useMemo(
    () => summarizeInsights(insights, items),
    [insights, items],
  );
  const providers = useMemo(() => listSocialInsightsProviders(), []);
  const itemById = useMemo(
    () => new Map(items.map((item) => [item.id, item])),
    [items],
  );

  const effectiveSelectedItemId = useMemo(() => {
    if (selectedItemId && itemById.has(selectedItemId)) return selectedItemId;
    return items[0]?.id ?? "";
  }, [selectedItemId, itemById, items]);

  const sortedSnapshots = useMemo(
    () =>
      [...insights].sort(
        (a, b) => b.recordedAt - a.recordedAt || b.createdAt - a.createdAt,
      ),
    [insights],
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveSelectedItemId) {
      toast.error("Create a content item first before logging insights.");
      return;
    }

    const parsedDate = recordedAtStr.trim()
      ? new Date(recordedAtStr).getTime()
      : Date.now();
    const recordedAt = Number.isNaN(parsedDate) ? Date.now() : parsedDate;

    const toInt = (val: string) => {
      const n = Number(val);
      return Number.isFinite(n) && n >= 0 ? Math.trunc(n) : 0;
    };

    const followersVal = Number(followersGainedStr);
    const followersGained = Number.isFinite(followersVal)
      ? Math.trunc(followersVal)
      : 0;

    setSubmitting(true);
    try {
      await onCreateInsight(effectiveSelectedItemId, {
        platform,
        source: "manual",
        recordedAt,
        views: toInt(viewsStr),
        likes: toInt(likesStr),
        comments: toInt(commentsStr),
        shares: toInt(sharesStr),
        saves: toInt(savesStr),
        watchTimeSeconds: toInt(watchTimeStr),
        followersGained,
        notes: notes.trim() || null,
      });
      setViewsStr("0");
      setLikesStr("0");
      setCommentsStr("0");
      setSharesStr("0");
      setSavesStr("0");
      setWatchTimeStr("0");
      setFollowersGainedStr("0");
      setNotes("");
      setShowLogForm(false);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (insight: ContentInsight) => {
    setDeletingId(insight.id);
    try {
      await onDeleteInsight(insight.contentItemId, insight.id);
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-5" data-testid="content-insights-view">
      {/* Header Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold tracking-tight flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-violet-500" />
            Cross-Platform Performance Insights
          </h2>
          <p className="text-xs text-muted-foreground">
            Totals use the latest snapshot per (content item, platform) so
            cumulative updates never double-count.
          </p>
        </div>

        <Button
          type="button"
          size="sm"
          disabled={!storageConfigured || items.length === 0}
          className="h-8 gap-1.5 text-xs"
          onClick={() => setShowLogForm((prev) => !prev)}
          data-testid="log-insight-button"
        >
          <Plus className="h-3.5 w-3.5" />
          {showLogForm ? "Close Form" : "Log Manual Insight"}
        </Button>
      </div>

      {/* Inline Log Manual Insight Form */}
      {showLogForm && (
        <Card className="border-primary/30 bg-card">
          <CardContent className="p-4">
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs">Content Item *</Label>
                  <Select
                    value={effectiveSelectedItemId}
                    onValueChange={setSelectedItemId}
                    disabled={submitting}
                  >
                    <SelectTrigger
                      className="h-8 text-xs"
                      data-testid="insight-item-select"
                    >
                      <SelectValue placeholder="Select item" />
                    </SelectTrigger>
                    <SelectContent>
                      {items.map((item) => (
                        <SelectItem key={item.id} value={item.id}>
                          {item.title} ({item.projectSlug})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs">Platform *</Label>
                  <Select
                    value={platform}
                    onValueChange={(v) => setPlatform(v as SocialPlatform)}
                    disabled={submitting}
                  >
                    <SelectTrigger
                      className="h-8 text-xs"
                      data-testid="insight-platform-select"
                    >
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

                <div className="space-y-1.5">
                  <Label htmlFor="insight-recorded-at" className="text-xs">
                    Recorded At
                  </Label>
                  <Input
                    id="insight-recorded-at"
                    type="datetime-local"
                    className="h-8 text-xs"
                    value={recordedAtStr}
                    onChange={(e) => setRecordedAtStr(e.target.value)}
                    disabled={submitting}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
                <div className="space-y-1">
                  <Label htmlFor="insight-views" className="text-xs">
                    Views
                  </Label>
                  <Input
                    id="insight-views"
                    type="number"
                    min="0"
                    className="h-8 text-xs"
                    value={viewsStr}
                    onChange={(e) => setViewsStr(e.target.value)}
                    data-testid="insight-views-input"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="insight-likes" className="text-xs">
                    Likes
                  </Label>
                  <Input
                    id="insight-likes"
                    type="number"
                    min="0"
                    className="h-8 text-xs"
                    value={likesStr}
                    onChange={(e) => setLikesStr(e.target.value)}
                    data-testid="insight-likes-input"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="insight-comments" className="text-xs">
                    Comments
                  </Label>
                  <Input
                    id="insight-comments"
                    type="number"
                    min="0"
                    className="h-8 text-xs"
                    value={commentsStr}
                    onChange={(e) => setCommentsStr(e.target.value)}
                    data-testid="insight-comments-input"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="insight-shares" className="text-xs">
                    Shares
                  </Label>
                  <Input
                    id="insight-shares"
                    type="number"
                    min="0"
                    className="h-8 text-xs"
                    value={sharesStr}
                    onChange={(e) => setSharesStr(e.target.value)}
                    data-testid="insight-shares-input"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="insight-saves" className="text-xs">
                    Saves
                  </Label>
                  <Input
                    id="insight-saves"
                    type="number"
                    min="0"
                    className="h-8 text-xs"
                    value={savesStr}
                    onChange={(e) => setSavesStr(e.target.value)}
                    data-testid="insight-saves-input"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="insight-watch-time" className="text-xs">
                    Watch Time (s)
                  </Label>
                  <Input
                    id="insight-watch-time"
                    type="number"
                    min="0"
                    className="h-8 text-xs"
                    value={watchTimeStr}
                    onChange={(e) => setWatchTimeStr(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="insight-followers" className="text-xs">
                    Followers +/-
                  </Label>
                  <Input
                    id="insight-followers"
                    type="number"
                    className="h-8 text-xs"
                    value={followersGainedStr}
                    onChange={(e) => setFollowersGainedStr(e.target.value)}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-end gap-3">
                <div className="flex-1 min-w-[220px] space-y-1">
                  <Label htmlFor="insight-notes" className="text-xs">
                    Notes
                  </Label>
                  <Textarea
                    id="insight-notes"
                    rows={1}
                    placeholder="e.g. 48h post-publish snapshot, strong retention on hook"
                    className="text-xs min-h-[34px]"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                  />
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 text-xs"
                    onClick={() => setShowLogForm(false)}
                    disabled={submitting}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    size="sm"
                    className="h-8 text-xs"
                    disabled={submitting}
                    data-testid="insight-submit-button"
                  >
                    {submitting && (
                      <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                    )}
                    Save Snapshot
                  </Button>
                </div>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {/* Top 7 KPI Cards */}
      <div className="grid gap-3 grid-cols-2 sm:grid-cols-4 lg:grid-cols-7">
        <Card className="border-border/70">
          <CardContent className="p-3.5">
            <div className="flex items-center justify-between">
              <span className="text-xs text-muted-foreground">Total Views</span>
              <Eye className="h-3.5 w-3.5 text-sky-500" />
            </div>
            <p className="mt-1.5 text-xl font-bold tabular-nums">
              {summary.totals.views.toLocaleString()}
            </p>
          </CardContent>
        </Card>

        <Card className="border-border/70">
          <CardContent className="p-3.5">
            <div className="flex items-center justify-between">
              <span className="text-xs text-muted-foreground">Total Likes</span>
              <Heart className="h-3.5 w-3.5 text-rose-500" />
            </div>
            <p className="mt-1.5 text-xl font-bold tabular-nums">
              {summary.totals.likes.toLocaleString()}
            </p>
          </CardContent>
        </Card>

        <Card className="border-border/70">
          <CardContent className="p-3.5">
            <div className="flex items-center justify-between">
              <span className="text-xs text-muted-foreground">Comments</span>
              <MessageCircle className="h-3.5 w-3.5 text-amber-500" />
            </div>
            <p className="mt-1.5 text-xl font-bold tabular-nums">
              {summary.totals.comments.toLocaleString()}
            </p>
          </CardContent>
        </Card>

        <Card className="border-border/70">
          <CardContent className="p-3.5">
            <div className="flex items-center justify-between">
              <span className="text-xs text-muted-foreground">Shares</span>
              <Share2 className="h-3.5 w-3.5 text-indigo-500" />
            </div>
            <p className="mt-1.5 text-xl font-bold tabular-nums">
              {summary.totals.shares.toLocaleString()}
            </p>
          </CardContent>
        </Card>

        <Card className="border-border/70">
          <CardContent className="p-3.5">
            <div className="flex items-center justify-between">
              <span className="text-xs text-muted-foreground">Saves</span>
              <Bookmark className="h-3.5 w-3.5 text-violet-500" />
            </div>
            <p className="mt-1.5 text-xl font-bold tabular-nums">
              {summary.totals.saves.toLocaleString()}
            </p>
          </CardContent>
        </Card>

        <Card className="border-border/70">
          <CardContent className="p-3.5">
            <div className="flex items-center justify-between">
              <span className="text-xs text-muted-foreground">Avg Eng.</span>
              <TrendingUp className="h-3.5 w-3.5 text-emerald-500" />
            </div>
            <p className="mt-1.5 text-xl font-bold tabular-nums">
              {summary.totals.engagementRate}%
            </p>
          </CardContent>
        </Card>

        <Card className="border-border/70">
          <CardContent className="p-3.5">
            <div className="flex items-center justify-between">
              <span className="text-xs text-muted-foreground">Followers</span>
              <UserPlus className="h-3.5 w-3.5 text-teal-500" />
            </div>
            <p className="mt-1.5 text-xl font-bold tabular-nums">
              {summary.totals.followersGained >= 0 ? "+" : ""}
              {summary.totals.followersGained.toLocaleString()}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Platform Breakdown Table */}
      <Card className="border-border/70">
        <CardContent className="p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Platform Breakdown
            </h3>
            <span className="text-[11px] text-muted-foreground">
              {summary.totals.trackedItemsCount} tracked{" "}
              {summary.totals.trackedItemsCount === 1 ? "item" : "items"}
            </span>
          </div>

          {summary.byPlatform.length === 0 ? (
            <p className="text-xs text-muted-foreground py-6 text-center">
              No insight snapshots logged yet. Click &ldquo;Log Manual
              Insight&rdquo; to track performance across social platforms.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-border/60 text-left text-muted-foreground">
                    <th className="py-2 pr-3 font-medium">Platform</th>
                    <th className="py-2 px-3 font-medium text-right">Items</th>
                    <th className="py-2 px-3 font-medium text-right">Views</th>
                    <th className="py-2 px-3 font-medium text-right">Likes</th>
                    <th className="py-2 px-3 font-medium text-right">
                      Comments
                    </th>
                    <th className="py-2 px-3 font-medium text-right">Shares</th>
                    <th className="py-2 px-3 font-medium text-right">Saves</th>
                    <th className="py-2 px-3 font-medium text-right">
                      Followers
                    </th>
                    <th className="py-2 pl-3 font-medium text-right">
                      Eng. Rate
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {summary.byPlatform.map((row) => {
                    const pMeta = SOCIAL_PLATFORM_META[row.platform];
                    return (
                      <tr
                        key={row.platform}
                        className="border-b border-border/40 last:border-0"
                      >
                        <td className="py-2.5 pr-3">
                          <Badge
                            variant="outline"
                            className={`text-[11px] ${pMeta.badgeClass}`}
                          >
                            {pMeta.label}
                          </Badge>
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums">
                          {row.itemCount}
                        </td>
                        <td className="py-2.5 px-3 text-right font-medium tabular-nums">
                          {row.views.toLocaleString()}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums">
                          {row.likes.toLocaleString()}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums">
                          {row.comments.toLocaleString()}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums">
                          {row.shares.toLocaleString()}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums">
                          {row.saves.toLocaleString()}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums">
                          {row.followersGained >= 0 ? "+" : ""}
                          {row.followersGained.toLocaleString()}
                        </td>
                        <td className="py-2.5 pl-3 text-right font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                          {row.engagementRate}%
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Social API Connections Panel */}
      <Card
        className="border-border/70"
        data-testid="social-api-connections-panel"
      >
        <CardContent className="p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                <Plug className="h-3.5 w-3.5 text-violet-500" />
                Social API Connections
              </h3>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                Provider adapters are scaffolded for automated sync; manual
                tracking is active today for all 6 networks.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {providers.map((provider) => {
              const pMeta = SOCIAL_PLATFORM_META[provider.platform];
              return (
                <div
                  key={provider.platform}
                  className="rounded-lg border border-border/70 bg-muted/20 p-3 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <Badge
                      variant="outline"
                      className={`text-[11px] ${pMeta.badgeClass}`}
                    >
                      {provider.label}
                    </Badge>
                    <Badge
                      variant="outline"
                      className="text-[10px] h-5 px-1.5 border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                    >
                      Manual tracking active — API sync ready
                    </Badge>
                  </div>
                  <p className="text-[11px] text-muted-foreground leading-relaxed">
                    {provider.notes}
                  </p>
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {provider.requiredEnvVars.map((envVar) => (
                      <code
                        key={envVar}
                        className="rounded bg-background px-1.5 py-0.5 text-[10px] font-mono text-muted-foreground border border-border/60"
                      >
                        {envVar}
                      </code>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {/* Recent Insight Snapshots Table */}
      <Card className="border-border/70">
        <CardContent className="p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Recent Insight Snapshots ({sortedSnapshots.length})
            </h3>
            <span className="text-[11px] text-muted-foreground">
              Newest recorded first
            </span>
          </div>

          {sortedSnapshots.length === 0 ? (
            <p className="text-xs text-muted-foreground py-4 text-center">
              No insight snapshots recorded yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-border/60 text-left text-muted-foreground">
                    <th className="py-2 pr-3 font-medium">Content Item</th>
                    <th className="py-2 px-3 font-medium">Platform</th>
                    <th className="py-2 px-3 font-medium">Recorded</th>
                    <th className="py-2 px-3 font-medium text-right">Views</th>
                    <th className="py-2 px-3 font-medium text-right">Likes</th>
                    <th className="py-2 px-3 font-medium text-right">
                      Comments
                    </th>
                    <th className="py-2 px-3 font-medium text-right">Shares</th>
                    <th className="py-2 px-3 font-medium text-right">Saves</th>
                    <th className="py-2 px-3 font-medium text-right">Eng.</th>
                    <th className="py-2 px-3 font-medium">Notes</th>
                    <th className="py-2 pl-3 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedSnapshots.map((snap) => {
                    const item = itemById.get(snap.contentItemId);
                    const pMeta = SOCIAL_PLATFORM_META[snap.platform];
                    const eng = computeEngagementRatePercent(snap);
                    return (
                      <tr
                        key={snap.id}
                        className="border-b border-border/40 last:border-0"
                        data-testid="insight-snapshot-row"
                      >
                        <td className="py-2.5 pr-3 font-medium">
                          {item ? (
                            <button
                              type="button"
                              onClick={() => onSelectItem(item.id)}
                              className="text-left hover:text-primary hover:underline cursor-pointer"
                            >
                              {item.title}
                            </button>
                          ) : (
                            <span className="text-muted-foreground">
                              {snap.contentItemId}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3">
                          <Badge
                            variant="outline"
                            className={`text-[10px] ${pMeta.badgeClass}`}
                          >
                            {pMeta.label}
                          </Badge>
                        </td>
                        <td className="py-2.5 px-3 text-muted-foreground whitespace-nowrap">
                          {formatShortTimestamp(snap.recordedAt)}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums">
                          {snap.views.toLocaleString()}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums">
                          {snap.likes.toLocaleString()}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums">
                          {snap.comments.toLocaleString()}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums">
                          {snap.shares.toLocaleString()}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums">
                          {snap.saves.toLocaleString()}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums">
                          {eng}%
                        </td>
                        <td className="py-2.5 px-3 text-muted-foreground max-w-[180px] truncate">
                          {snap.notes || "—"}
                        </td>
                        <td className="py-2.5 pl-3 text-right">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={deletingId === snap.id}
                            className="h-6 w-6 p-0 text-muted-foreground hover:text-destructive"
                            onClick={() => handleDelete(snap)}
                            title="Delete insight snapshot"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span className="sr-only">Delete snapshot</span>
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
