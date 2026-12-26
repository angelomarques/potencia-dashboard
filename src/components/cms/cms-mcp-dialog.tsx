"use client";

import React, { useCallback, useState } from "react";
import {
  Bot,
  Check,
  Copy,
  Globe,
  KeyRound,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { KanbanMcpTokenRecord } from "@/lib/kanban/mcp/tokens";

const CMS_MCP_TOOLS: Array<{
  name: string;
  highlighted?: boolean;
  description: string;
}> = [
  {
    name: "upsert_article",
    highlighted: true,
    description:
      "Create or update a Markdown article by id or (projectSlug, slug) with SEO & tags.",
  },
  {
    name: "publish_article",
    highlighted: true,
    description:
      "Transition an article to published, scheduled, draft, or archived with timestamps.",
  },
  {
    name: "get_article",
    highlighted: true,
    description:
      "Fetch full Markdown, SEO fields, and linked Content Studio items by id or slug.",
  },
  {
    name: "create_studio_item_from_article",
    highlighted: true,
    description:
      "Spawn a pre-filled Content Studio deliverable from an article and link them.",
  },
  {
    name: "list_articles",
    description:
      "Filter articles by project, status, locale, category, tag, featured, or search text.",
  },
  {
    name: "link_content_item",
    description:
      "Link an existing Content Studio deliverable to an article with a relation type.",
  },
  {
    name: "unlink_content_item",
    description:
      "Remove the link between an article and a Content Studio item.",
  },
  {
    name: "list_cms_projects",
    description: "List available Potencia Dashboard project slugs.",
  },
  {
    name: "delete_article",
    description:
      "Delete an article by id or (projectSlug, slug) and cascade its links.",
  },
  {
    name: "list_looks",
    description:
      "List looks and nested pieces by project, status, or search text.",
  },
  {
    name: "get_look",
    highlighted: true,
    description: "Fetch a look and its pieces by id or projectSlug + slug.",
  },
  {
    name: "upsert_look",
    highlighted: true,
    description:
      "Create or update a look. Omit pieces to leave children. Pass pieces to replace by slug.",
  },
  {
    name: "publish_look",
    highlighted: true,
    description:
      "Transition a look to published, scheduled, draft, or archived.",
  },
  {
    name: "delete_look",
    description: "Delete a look by id or (projectSlug, slug) and its pieces.",
  },
];

function formatDate(ts: number | null): string {
  if (!ts) return "Never";
  return new Date(ts).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

interface CmsMcpDialogProps {
  projectSlug?: string;
}

export function CmsMcpDialog({ projectSlug }: CmsMcpDialogProps = {}) {
  const [open, setOpen] = useState(false);
  const [tokens, setTokens] = useState<KanbanMcpTokenRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [newlyCreatedToken, setNewlyCreatedToken] = useState<string | null>(
    null,
  );
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const origin =
    typeof window !== "undefined"
      ? window.location.origin
      : "https://dashboard.potenciaapps.com.br";
  const endpointUrl = `${origin}/api/cms/mcp`;
  const publicFeedUrl = projectSlug
    ? `${origin}/api/cms/public?projectSlug=${encodeURIComponent(projectSlug)}`
    : `${origin}/api/cms/public`;

  const loadTokens = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/kanban/mcp/tokens", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to load MCP tokens");
      const data = await res.json();
      setTokens(data.tokens || []);
    } catch {
      toast.error("Could not load MCP tokens");
    } finally {
      setLoading(false);
    }
  }, []);

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (nextOpen) {
      void loadTokens();
    } else {
      setNewlyCreatedToken(null);
      setCopiedKey(null);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = name.trim();
    if (!clean) return;

    setCreating(true);
    try {
      const res = await fetch("/api/kanban/mcp/tokens", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: clean }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || "Failed to create token");
      }
      setNewlyCreatedToken(data.token);
      setTokens((prev) => [data.record, ...prev]);
      setName("");
      toast.success(
        "MCP token created. Copy it now — it won't be shown again.",
      );
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to create token",
      );
    } finally {
      setCreating(false);
    }
  };

  const handleRevoke = async (id: string) => {
    setRevokingId(id);
    try {
      const res = await fetch(`/api/kanban/mcp/tokens/${id}`, {
        method: "DELETE",
      });
      if (!res.ok) throw new Error("Failed to revoke token");
      setTokens((prev) =>
        prev.map((t) => (t.id === id ? { ...t, revokedAt: Date.now() } : t)),
      );
      toast.success("Token revoked");
    } catch {
      toast.error("Could not revoke token");
    } finally {
      setRevokingId(null);
    }
  };

  const copyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(
        () => setCopiedKey((cur) => (cur === key ? null : cur)),
        2000,
      );
      toast.success("Copied to clipboard");
    } catch {
      toast.error("Failed to copy");
    }
  };

  const tokenPlaceholder = newlyCreatedToken ?? "<YOUR_POTENCIA_MCP_TOKEN>";
  const antigravityConfig = JSON.stringify(
    {
      mcpServers: {
        "potencia-cms": {
          serverUrl: endpointUrl,
          headers: {
            Authorization: `Bearer ${tokenPlaceholder}`,
          },
        },
      },
    },
    null,
    2,
  );
  const cursorClaudeConfig = JSON.stringify(
    {
      mcpServers: {
        "potencia-cms": {
          url: endpointUrl,
          headers: {
            Authorization: `Bearer ${tokenPlaceholder}`,
          },
        },
      },
    },
    null,
    2,
  );

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-9 gap-1.5 text-xs"
          data-testid="cms-mcp-button"
        >
          <Bot className="h-3.5 w-3.5 text-sky-500" />
          AI MCP Setup
        </Button>
      </DialogTrigger>

      <DialogContent className="sm:max-w-[680px] max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-sky-500" />
            Website CMS AI MCP &amp; Public Feed
          </DialogTitle>
          <DialogDescription>
            Connect Antigravity, Cursor, or Claude agents to author and publish
            website articles, link Content Studio deliverables, and serve live
            entries on the public feed.
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-1 gap-2.5">
          <div className="rounded-lg border border-border/70 bg-muted/40 p-3 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-foreground">
                MCP Streamable HTTP Endpoint
              </span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-6 gap-1 px-2 text-[11px]"
                onClick={() => copyText("endpoint", endpointUrl)}
              >
                {copiedKey === "endpoint" ? (
                  <Check className="h-3 w-3 text-emerald-500" />
                ) : (
                  <Copy className="h-3 w-3" />
                )}
                Copy URL
              </Button>
            </div>
            <code className="block break-all rounded bg-background px-2.5 py-1.5 text-[11px] font-mono border border-border/60">
              {endpointUrl}
            </code>
          </div>

          <div className="rounded-lg border border-border/70 bg-muted/30 p-3 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-foreground flex items-center gap-1.5">
                <Globe className="h-3.5 w-3.5 text-emerald-500" />
                Public Read Feed (Unauthenticated GET)
              </span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-6 gap-1 px-2 text-[11px]"
                onClick={() => copyText("public-feed", publicFeedUrl)}
              >
                {copiedKey === "public-feed" ? (
                  <Check className="h-3 w-3 text-emerald-500" />
                ) : (
                  <Copy className="h-3 w-3" />
                )}
                Copy URL
              </Button>
            </div>
            <code className="block break-all rounded bg-background px-2.5 py-1.5 text-[11px] font-mono border border-border/60">
              {publicFeedUrl}
            </code>
            <p className="text-[11px] text-muted-foreground">
              Returns only <code>status = &apos;published&apos;</code> articles.
              Single entries are available at{" "}
              <code>
                /api/cms/public/[slug]?projectSlug={projectSlug ?? "..."}
              </code>
              .
            </p>
          </div>
        </div>

        <form onSubmit={handleCreate} className="flex items-end gap-2">
          <div className="flex-1 space-y-1.5">
            <Label htmlFor="cms-mcp-token-name" className="text-xs">
              Generate or reuse personal MCP token (<code>kbn_</code>)
            </Label>
            <Input
              id="cms-mcp-token-name"
              placeholder="e.g. Blog Writer Agent, Editorial Bot"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={80}
              disabled={creating}
              className="h-9 text-xs"
            />
          </div>
          <Button
            type="submit"
            size="sm"
            disabled={creating || !name.trim()}
            className="h-9 gap-1.5 text-xs"
          >
            {creating ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Plus className="h-3.5 w-3.5" />
            )}
            Generate Token
          </Button>
        </form>

        {newlyCreatedToken && (
          <div className="rounded-md border border-primary/40 bg-primary/5 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-foreground">
                Copy your new token now (shown once)
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 gap-1 px-2 text-xs"
                onClick={() => copyText("token", newlyCreatedToken)}
              >
                {copiedKey === "token" ? (
                  <Check className="h-3 w-3 text-emerald-500" />
                ) : (
                  <Copy className="h-3 w-3" />
                )}
                Copy token
              </Button>
            </div>
            <code className="block break-all rounded bg-background px-2.5 py-1.5 text-[11px] font-mono border border-border/60">
              {newlyCreatedToken}
            </code>
          </div>
        )}

        <div className="space-y-2">
          <span className="text-xs font-medium text-foreground">
            Your Potencia MCP Tokens
          </span>
          {loading ? (
            <div className="flex items-center justify-center py-4 text-xs text-muted-foreground">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Loading tokens...
            </div>
          ) : tokens.length === 0 ? (
            <div className="rounded-md border border-dashed border-border/80 px-4 py-4 text-center text-xs text-muted-foreground">
              No tokens yet. Generate one above or reuse a token from Project
              Settings.
            </div>
          ) : (
            <ul className="space-y-1.5 list-none p-0 m-0 max-h-36 overflow-y-auto">
              {tokens.map((t) => {
                const revoked = t.revokedAt !== null;
                return (
                  <li
                    key={t.id}
                    className="flex items-center justify-between gap-3 rounded-md border border-border/70 px-3 py-1.5 text-xs"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="font-medium truncate">{t.name}</span>
                        <code className="text-[11px] text-muted-foreground">
                          {t.tokenPrefix}…
                        </code>
                        {revoked ? (
                          <Badge
                            variant="secondary"
                            className="text-[10px] h-4 px-1.5"
                          >
                            Revoked
                          </Badge>
                        ) : (
                          <Badge
                            variant="outline"
                            className="text-[10px] h-4 px-1.5 border-emerald-500/40 text-emerald-600 dark:text-emerald-400"
                          >
                            Active
                          </Badge>
                        )}
                      </div>
                      <p className="text-[11px] text-muted-foreground">
                        Created {formatDate(t.createdAt)} · Last used{" "}
                        {formatDate(t.lastUsedAt)}
                      </p>
                    </div>
                    {!revoked && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={revokingId === t.id}
                        onClick={() => handleRevoke(t.id)}
                        className="h-7 px-2 text-xs text-destructive hover:text-destructive"
                      >
                        {revokingId === t.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="h-3.5 w-3.5" />
                        )}
                        <span className="sr-only">Revoke</span>
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="space-y-2 pt-2 border-t border-border/60">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 text-sky-500" />
              Available CMS MCP Tools ({CMS_MCP_TOOLS.length})
            </span>
            <span className="text-[11px] text-muted-foreground">
              Highlighted = Core editorial loop
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            {CMS_MCP_TOOLS.map((tool) => (
              <div
                key={tool.name}
                className={`rounded-md border px-2.5 py-2 text-xs ${
                  tool.highlighted
                    ? "border-sky-500/35 bg-sky-500/5"
                    : "border-border/60 bg-muted/20"
                }`}
              >
                <div className="flex items-center gap-1.5">
                  <code className="font-mono text-[11px] font-semibold text-foreground">
                    {tool.name}
                  </code>
                  {tool.highlighted && (
                    <Badge
                      variant="outline"
                      className="h-4 px-1 text-[9px] border-sky-500/40 text-sky-600 dark:text-sky-300"
                    >
                      Key
                    </Badge>
                  )}
                </div>
                <p className="mt-0.5 text-[11px] text-muted-foreground leading-snug">
                  {tool.description}
                </p>
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-3 pt-2 border-t border-border/60">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium">
                Antigravity (<code>mcp_config.json</code>)
              </span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-6 gap-1 px-2 text-[11px]"
                onClick={() => copyText("antigravity", antigravityConfig)}
              >
                {copiedKey === "antigravity" ? (
                  <Check className="h-3 w-3 text-emerald-500" />
                ) : (
                  <Copy className="h-3 w-3" />
                )}
                Copy
              </Button>
            </div>
            <pre className="overflow-x-auto rounded-md bg-muted/60 p-2.5 text-[11px] leading-relaxed border border-border/60">
              {antigravityConfig}
            </pre>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium">
                Cursor / Claude / AI Harness (<code>mcp.json</code>)
              </span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-6 gap-1 px-2 text-[11px]"
                onClick={() => copyText("cursor", cursorClaudeConfig)}
              >
                {copiedKey === "cursor" ? (
                  <Check className="h-3 w-3 text-emerald-500" />
                ) : (
                  <Copy className="h-3 w-3" />
                )}
                Copy
              </Button>
            </div>
            <pre className="overflow-x-auto rounded-md bg-muted/60 p-2.5 text-[11px] leading-relaxed border border-border/60">
              {cursorClaudeConfig}
            </pre>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
