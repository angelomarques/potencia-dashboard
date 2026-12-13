"use client";

import React, { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { ArrowUpRight, Bot, Check, Copy, KeyRound, Terminal } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface McpSetupDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const subscribeNoop = () => () => {};
const getClientOrigin = () =>
  typeof window !== "undefined" && window.location?.origin
    ? window.location.origin
    : "https://dashboard.potenciaapps.com.br";
const getServerOrigin = () => "https://dashboard.potenciaapps.com.br";

const MCP_TOOLS = [
  {
    name: "list_projects",
    summary: "List Dashboard Projects so agents can link accounts with projectSlug.",
  },
  {
    name: "list_accounts",
    summary: "List registered social accounts filtered by platform, projectSlug, or status.",
  },
  {
    name: "upsert_account",
    summary: "Create or update a YouTube, TikTok, Instagram, Facebook, or WhatsApp channel.",
  },
  {
    name: "delete_account",
    summary: "Delete a social account and cascade its snapshots and content items.",
  },
  {
    name: "record_daily_snapshot",
    summary: "Push a single day's views, reach, audience, engagement, watch time, or messages.",
  },
  {
    name: "record_daily_snapshots_batch",
    summary: "Sync or backfill up to 500 daily snapshots in one batch request.",
  },
  {
    name: "list_daily_snapshots",
    summary: "List recorded daily snapshots with date, platform, and project filters.",
  },
  {
    name: "upsert_content_item",
    summary: "Upsert individual videos, shorts, reels, posts, or WhatsApp broadcasts.",
  },
  {
    name: "upsert_content_items_batch",
    summary: "Batch upsert up to 500 content items in a single request.",
  },
  {
    name: "list_content_items",
    summary: "List recorded content items ordered by views descending.",
  },
  {
    name: "get_analytics_overview",
    summary: "Query Studio KPIs, time-series, platform breakdown, and top content.",
  },
] as const;

export function McpSetupDialog({ open, onOpenChange }: McpSetupDialogProps) {
  const origin = useSyncExternalStore(subscribeNoop, getClientOrigin, getServerOrigin);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const endpointUrl = `${origin}/api/analytics/mcp`;
  const configSnippet = JSON.stringify(
    {
      mcpServers: {
        "potencia-analytics": {
          type: "streamable-http",
          url: endpointUrl,
          headers: {
            Authorization: "Bearer <YOUR_POTENCIA_MCP_TOKEN>",
          },
        },
      },
    },
    null,
    2,
  );

  const handleCopy = async (key: string, value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      toast.success(`Copied ${label}`);
      setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 2000);
    } catch {
      toast.error("Could not copy to clipboard");
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[620px] max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Bot className="h-5 w-5 text-violet-500" />
            Analytics MCP Server Setup
          </DialogTitle>
          <DialogDescription>
            Connect routine agents directly over Streamable HTTP so they can push daily channel
            snapshots and content performance without platform API keys.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Streamable HTTP Endpoint
              </span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 gap-1.5 px-2 text-xs"
                onClick={() => handleCopy("endpoint", endpointUrl, "endpoint URL")}
              >
                {copiedKey === "endpoint" ? (
                  <Check className="h-3.5 w-3.5 text-emerald-500" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                Copy URL
              </Button>
            </div>
            <div className="rounded-lg border bg-muted/40 px-3 py-2 font-mono text-xs text-foreground break-all">
              {endpointUrl}
            </div>
          </div>

          <div className="rounded-lg border border-border/80 bg-muted/25 p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <KeyRound className="h-3.5 w-3.5 text-primary" />
                Shared Personal Token (kbn_)
              </div>
              <Button variant="outline" size="sm" className="h-7 gap-1 px-2 text-xs" asChild>
                <Link href="/projects" onClick={() => onOpenChange(false)}>
                  Manage in /projects
                  <ArrowUpRight className="h-3 w-3" />
                </Link>
              </Button>
            </div>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Analytics MCP uses the same personal <code className="font-mono">kbn_</code> bearer
              token minted in <strong className="text-foreground">/projects → MCP Access</strong>{" "}
              and shared across Kanban, Leads, Content Studio, Finance, Downloads, and Daisy
              Studio. No extra environment variables are required.
            </p>
            <p className="text-[11px] text-muted-foreground">
              Optional fallback: legacy <code className="font-mono">ANALYTICS_MCP_TOKEN</code> and{" "}
              <code className="font-mono">ANALYTICS_MCP_OWNER_EMAIL</code> remain supported if
              configured.
            </p>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                <Terminal className="h-3.5 w-3.5" />
                MCP Client Config
              </span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 gap-1.5 px-2 text-xs"
                onClick={() => handleCopy("config", configSnippet, "MCP config JSON")}
              >
                {copiedKey === "config" ? (
                  <Check className="h-3.5 w-3.5 text-emerald-500" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                Copy JSON
              </Button>
            </div>
            <pre className="overflow-x-auto rounded-lg border bg-muted/40 p-3 font-mono text-xs leading-relaxed text-foreground">
              {configSnippet}
            </pre>
          </div>

          <div className="space-y-2">
            <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Available MCP Tools
            </span>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {MCP_TOOLS.map((tool) => (
                <div
                  key={tool.name}
                  className="rounded-lg border border-border/80 bg-card p-2.5 text-xs"
                >
                  <Badge variant="secondary" className="font-mono text-[11px]">
                    {tool.name}
                  </Badge>
                  <p className="mt-1.5 text-muted-foreground leading-snug">{tool.summary}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
