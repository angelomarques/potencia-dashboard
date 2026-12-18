"use client";

import React, { useCallback, useState } from "react";
import {
  Bot,
  Check,
  Copy,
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

const CONTENT_MCP_TOOLS: Array<{
  name: string;
  highlighted?: boolean;
  description: string;
}> = [
  {
    name: "get_pending_fixes",
    highlighted: true,
    description:
      "Fetch open timestamped change_request items waiting on AI / 3D regeneration.",
  },
  {
    name: "post_review_message",
    highlighted: true,
    description:
      "Post an agent_update or comment back into the item review chat with optional clip timestamps.",
  },
  {
    name: "resolve_review_comment",
    highlighted: true,
    description:
      "Mark a change_request as resolved after regenerating or patching the media asset.",
  },
  {
    name: "upsert_content_item",
    highlighted: true,
    description:
      "Create or update a content item (title, mediaUrl, status, generatorTool, sourcePrompt).",
  },
  {
    name: "get_schedule_gaps",
    highlighted: true,
    description:
      "Inspect missing/partial calendar days and unscheduled ready items for a target month.",
  },
  {
    name: "list_content_items",
    description:
      "Filter content items by project, status, target platform, or open fix count.",
  },
  {
    name: "get_content_item",
    description:
      "Fetch full item details along with review messages, insights, and attached inputs.",
  },
  {
    name: "create_content_upload_url",
    highlighted: true,
    description:
      "Generate a presigned R2 PUT URL to upload rendered videos, thumbnails, or reference files (up to 100 MB).",
  },
  {
    name: "list_content_attachments",
    highlighted: true,
    description:
      "List attached files (R2/URLs) and inline text snippets (prompts, scripts, JSON) for an item.",
  },
  {
    name: "add_content_attachment",
    description:
      "Attach a file reference or inline text snippet (prompt, script, note) to a content item.",
  },
  {
    name: "delete_content_attachment",
    description:
      "Remove an input or attachment from a content item by attachmentId.",
  },
  {
    name: "list_content_projects",
    description: "List available Potencia Dashboard project slugs.",
  },
  {
    name: "log_content_insight",
    description:
      "Log performance snapshots (views, likes, comments, shares, saves, watch time).",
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

export function ContentMcpDialog() {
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

  const endpointUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/api/content/mcp`
      : "https://dashboard.potenciaapps.com.br/api/content/mcp";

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
      toast.success("MCP token created. Copy it now — it won't be shown again.");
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
        "potencia-content": {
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
        "potencia-content": {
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
          data-testid="content-mcp-button"
        >
          <Bot className="h-3.5 w-3.5 text-violet-500" />
          AI MCP Setup
        </Button>
      </DialogTrigger>

      <DialogContent className="sm:max-w-[680px] max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-violet-500" />
            Content Studio AI MCP Setup
          </DialogTitle>
          <DialogDescription>
            Connect Blender, Three.js, HyperFrames, Veo, Cursor, Claude, or
            Antigravity harnesses to push generated media, read timestamped clip
            fix requests, and track schedule gaps.
          </DialogDescription>
        </DialogHeader>

        {/* Endpoint Banner */}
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
          <p className="text-[11px] text-muted-foreground">
            Uses the same personal Potencia MCP Bearer token managed in Project
            Settings (Kanban MCP tokens).
          </p>
        </div>

        {/* Create Token Form */}
        <form onSubmit={handleCreate} className="flex items-end gap-2">
          <div className="flex-1 space-y-1.5">
            <Label htmlFor="content-mcp-token-name" className="text-xs">
              Generate or reuse personal MCP token
            </Label>
            <Input
              id="content-mcp-token-name"
              placeholder="e.g. Blender Worker, Three.js Agent, Antigravity"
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

        {/* Active Tokens */}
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

        {/* 12 MCP Tools Reference */}
        <div className="space-y-2 pt-2 border-t border-border/60">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 text-violet-500" />
              Available Content MCP Tools ({CONTENT_MCP_TOOLS.length})
            </span>
            <span className="text-[11px] text-muted-foreground">
              Highlighted = Core AI loop
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            {CONTENT_MCP_TOOLS.map((tool) => (
              <div
                key={tool.name}
                className={`rounded-md border px-2.5 py-2 text-xs ${
                  tool.highlighted
                    ? "border-violet-500/35 bg-violet-500/5"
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
                      className="h-4 px-1 text-[9px] border-violet-500/40 text-violet-600 dark:text-violet-300"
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

        {/* Copyable JSON Snippets */}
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
