"use client";

import React, { useState, useSyncExternalStore } from "react";
import { Bot, Check, Copy, KeyRound, Terminal } from "lucide-react";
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
    name: "upsert_account",
    summary: "Create or update a YouTube, TikTok, Instagram, Facebook, or WhatsApp channel.",
  },
  {
    name: "record_daily_snapshot",
    summary: "Push a single day's views, reach, audience, engagement, watch time, or messages.",
  },
  {
    name: "record_daily_snapshots_batch",
    summary: "Sync or backfill multiple daily snapshots in one batch request.",
  },
  {
    name: "upsert_content_item",
    summary: "Upsert individual videos, shorts, reels, posts, or WhatsApp broadcasts.",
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
            Authorization: "Bearer ${ANALYTICS_MCP_TOKEN}",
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

          <div className="rounded-lg border border-border/80 bg-muted/25 p-3 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
              <KeyRound className="h-3.5 w-3.5 text-amber-500" />
              Required Server Environment Variables
            </div>
            <div className="grid grid-cols-1 gap-1.5 text-xs sm:grid-cols-2">
              <div className="rounded border bg-background px-2.5 py-1.5 font-mono">
                ANALYTICS_MCP_TOKEN
              </div>
              <div className="rounded border bg-background px-2.5 py-1.5 font-mono">
                ANALYTICS_MCP_OWNER_EMAIL
              </div>
            </div>
            <p className="text-[11px] text-muted-foreground">
              Bearer token (24+ chars) authenticates agent calls and scopes every account and
              snapshot to the owner email&apos;s workspace.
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
