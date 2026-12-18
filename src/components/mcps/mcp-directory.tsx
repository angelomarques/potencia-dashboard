"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  BarChart3,
  Check,
  ChevronDown,
  ChevronUp,
  Clapperboard,
  Copy,
  Download,
  Kanban,
  KeyRound,
  Landmark,
  ListOrdered,
  Palette,
  Search,
  Send,
  Terminal,
  Wrench,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  buildAntigravityConfig,
  buildCursorConfig,
  buildStdioConfig,
  DEFAULT_MCP_BASE_URL,
  type McpServerDoc,
} from "@/lib/mcps/catalog";

type ConfigTab = "antigravity" | "cursor" | "stdio";

const SERVER_META: Record<
  McpServerDoc["id"],
  {
    icon: React.ComponentType<{ className?: string }>;
    accentClass: string;
    iconBgClass: string;
  }
> = {
  kanban: {
    icon: Kanban,
    accentClass: "text-emerald-600 dark:text-emerald-400",
    iconBgClass: "bg-emerald-500/10 text-emerald-600 border-emerald-500/20",
  },
  leads: {
    icon: Send,
    accentClass: "text-teal-600 dark:text-teal-400",
    iconBgClass: "bg-teal-500/10 text-teal-600 border-teal-500/20",
  },
  content: {
    icon: Clapperboard,
    accentClass: "text-violet-600 dark:text-violet-400",
    iconBgClass: "bg-violet-500/10 text-violet-600 border-violet-500/20",
  },
  finance: {
    icon: Landmark,
    accentClass: "text-emerald-700 dark:text-emerald-300",
    iconBgClass: "bg-emerald-600/10 text-emerald-700 border-emerald-600/20",
  },
  queue: {
    icon: ListOrdered,
    accentClass: "text-amber-600 dark:text-amber-400",
    iconBgClass: "bg-amber-500/10 text-amber-600 border-amber-500/20",
  },
  analytics: {
    icon: BarChart3,
    accentClass: "text-indigo-600 dark:text-indigo-400",
    iconBgClass: "bg-indigo-500/10 text-indigo-600 border-indigo-500/20",
  },
  daisy: {
    icon: Palette,
    accentClass: "text-pink-600 dark:text-pink-400",
    iconBgClass: "bg-pink-500/10 text-pink-600 border-pink-500/20",
  },
  downloads: {
    icon: Download,
    accentClass: "text-blue-600 dark:text-blue-400",
    iconBgClass: "bg-blue-500/10 text-blue-600 border-blue-500/20",
  },
};

const CATEGORIES = [
  "All",
  "Workspace",
  "Growth",
  "Content",
  "Operations",
  "Analytics",
  "Design",
  "Distribution",
] as const;

const COLLAPSED_TOOL_LIMIT = 8;

interface McpServerCardProps {
  server: McpServerDoc;
  query: string;
}

function McpServerCard({ server, query }: McpServerCardProps) {
  const [configTab, setConfigTab] = useState<ConfigTab>("antigravity");
  const [expandedTools, setExpandedTools] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const meta = SERVER_META[server.id];
  const Icon = meta.icon;
  const normalizedQuery = query.trim().toLowerCase();

  const matchingTools = useMemo(() => {
    if (!normalizedQuery) return server.tools;
    const serverLevelMatch =
      server.name.toLowerCase().includes(normalizedQuery) ||
      server.serverKey.toLowerCase().includes(normalizedQuery) ||
      server.tagline.toLowerCase().includes(normalizedQuery) ||
      server.description.toLowerCase().includes(normalizedQuery) ||
      server.endpointPath.toLowerCase().includes(normalizedQuery) ||
      server.authLabel.toLowerCase().includes(normalizedQuery);

    const matchedTools = server.tools.filter(
      (tool) =>
        tool.name.toLowerCase().includes(normalizedQuery) ||
        tool.summary.toLowerCase().includes(normalizedQuery) ||
        tool.keyArgs?.some((arg) => arg.toLowerCase().includes(normalizedQuery)),
    );

    if (matchedTools.length > 0) return matchedTools;
    return serverLevelMatch ? server.tools : [];
  }, [normalizedQuery, server]);

  const showAllTools =
    expandedTools ||
    normalizedQuery.length > 0 ||
    matchingTools.length <= COLLAPSED_TOOL_LIMIT;
  const visibleTools = showAllTools
    ? matchingTools
    : matchingTools.slice(0, COLLAPSED_TOOL_LIMIT);
  const hiddenCount = matchingTools.length - visibleTools.length;

  const fullEndpointUrl = `${DEFAULT_MCP_BASE_URL}${server.endpointPath}`;

  const activeSnippet = useMemo(() => {
    if (configTab === "cursor") {
      return buildCursorConfig(server, DEFAULT_MCP_BASE_URL);
    }
    if (configTab === "stdio" && server.stdioProxy) {
      return buildStdioConfig(server, DEFAULT_MCP_BASE_URL) ?? "";
    }
    return buildAntigravityConfig(server, DEFAULT_MCP_BASE_URL);
  }, [configTab, server]);

  const copyText = async (key: string, value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => {
        setCopiedKey((current) => (current === key ? null : current));
      }, 2000);
      toast.success(`${label} copied to clipboard`);
    } catch {
      toast.error("Could not copy to clipboard");
    }
  };

  return (
    <Card
      id={`mcp-${server.id}`}
      data-testid={`mcp-card-${server.id}`}
      className="scroll-mt-24 overflow-hidden border-border/70 bg-card/90 shadow-sm"
    >
      {/* Card Header */}
      <div className="border-b border-border/60 bg-muted/20 p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-3.5">
            <div
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border ${meta.iconBgClass}`}
            >
              <Icon className="h-5 w-5" />
            </div>
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-xl font-bold tracking-tight">
                  {server.name}
                </h2>
                <code className="rounded bg-muted px-2 py-0.5 text-xs font-mono text-muted-foreground">
                  {server.serverKey}
                </code>
                <Badge variant="secondary" className="text-[11px] font-medium">
                  {server.category}
                </Badge>
                <Badge
                  variant="outline"
                  className="text-[11px] font-medium border-primary/30 text-primary"
                >
                  {server.tools.length} tools
                </Badge>
              </div>
              <p className="text-sm font-medium text-foreground/85">
                {server.tagline}
              </p>
              <p className="text-sm text-muted-foreground leading-relaxed max-w-3xl">
                {server.description}
              </p>
            </div>
          </div>

          {server.dashboardPath && server.dashboardLabel && (
            <Button
              variant="outline"
              size="sm"
              className="shrink-0 gap-1.5 self-start text-xs"
              asChild
            >
              <Link href={server.dashboardPath}>
                {server.dashboardLabel}
                <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            </Button>
          )}
        </div>

        {/* Endpoint & Auth Bar */}
        <div className="mt-5 grid grid-cols-1 gap-3 lg:grid-cols-2">
          <div className="flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-background px-3 py-2">
            <div className="min-w-0">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                Streamable HTTP Endpoint
              </div>
              <code className="block truncate text-xs font-mono text-foreground">
                POST {fullEndpointUrl}
              </code>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 shrink-0 gap-1 px-2 text-xs"
              onClick={() => copyText("endpoint", fullEndpointUrl, "Endpoint URL")}
            >
              {copiedKey === "endpoint" ? (
                <Check className="h-3.5 w-3.5 text-emerald-500" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              Copy
            </Button>
          </div>

          <div className="flex items-start gap-2.5 rounded-lg border border-border/70 bg-background px-3 py-2">
            <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                <span>Authentication &middot; {server.authLabel}</span>
                <Badge
                  variant="outline"
                  className="h-4 px-1.5 text-[10px] font-medium normal-case tracking-normal"
                >
                  {server.authKind === "admin-token"
                    ? "Admin / owner check"
                    : "Personal kbn_"}
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground leading-snug mt-0.5">
                {server.authDetails}
              </p>
            </div>
          </div>
        </div>

        {/* Highlights */}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {server.highlights.map((item) => (
            <span
              key={item}
              className="inline-flex items-center rounded-md bg-background/90 border border-border/60 px-2.5 py-1 text-[11px] text-muted-foreground"
            >
              {item}
            </span>
          ))}
          {server.publicFeedPath && (
            <span className="inline-flex items-center rounded-md bg-primary/5 border border-primary/25 px-2.5 py-1 text-[11px] text-primary font-mono">
              Public feed: GET {server.publicFeedPath}
            </span>
          )}
        </div>
      </div>

      {/* Body: Tools + Config Snippets */}
      <div className="grid grid-cols-1 divide-y divide-border/60 lg:grid-cols-12 lg:divide-x lg:divide-y-0">
        {/* Tools Reference */}
        <div className="p-5 sm:p-6 lg:col-span-7">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              <Wrench className="h-3.5 w-3.5" />
              Available Tools ({matchingTools.length}
              {normalizedQuery && matchingTools.length !== server.tools.length
                ? ` of ${server.tools.length}`
                : ""}
              )
            </h3>
            {server.tools.length > COLLAPSED_TOOL_LIMIT && !normalizedQuery && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 gap-1 px-2 text-xs text-muted-foreground"
                onClick={() => setExpandedTools((prev) => !prev)}
              >
                {expandedTools ? (
                  <>
                    Show fewer
                    <ChevronUp className="h-3.5 w-3.5" />
                  </>
                ) : (
                  <>
                    Show all {server.tools.length}
                    <ChevronDown className="h-3.5 w-3.5" />
                  </>
                )}
              </Button>
            )}
          </div>

          <div className="space-y-2">
            {visibleTools.map((tool) => (
              <div
                key={tool.name}
                className="rounded-lg border border-border/60 bg-muted/15 px-3.5 py-2.5 transition-colors hover:border-border"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <code className="text-xs font-semibold font-mono text-foreground">
                    {tool.name}
                  </code>
                  {tool.badge && (
                    <Badge
                      variant="secondary"
                      className="h-4 px-1.5 text-[10px] font-medium"
                    >
                      {tool.badge}
                    </Badge>
                  )}
                </div>
                <p className="mt-1 text-xs text-muted-foreground leading-relaxed">
                  {tool.summary}
                </p>
                {tool.keyArgs && tool.keyArgs.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1">
                    {tool.keyArgs.map((arg) => (
                      <code
                        key={arg}
                        className="rounded bg-background px-1.5 py-0.5 text-[10px] font-mono text-muted-foreground border border-border/60"
                      >
                        {arg}
                      </code>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>

          {hiddenCount > 0 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-3 w-full gap-1.5 text-xs"
              onClick={() => setExpandedTools(true)}
            >
              Show {hiddenCount} more tools
              <ChevronDown className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>

        {/* Client Configuration */}
        <div className="flex flex-col justify-between bg-muted/10 p-5 sm:p-6 lg:col-span-5">
          <div>
            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                <Terminal className="h-3.5 w-3.5" />
                Client Setup
              </h3>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 gap-1 px-2 text-xs"
                onClick={() =>
                  copyText(`config-${configTab}`, activeSnippet, "Config JSON")
                }
              >
                {copiedKey === `config-${configTab}` ? (
                  <Check className="h-3.5 w-3.5 text-emerald-500" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                Copy JSON
              </Button>
            </div>

            <div
              className="mb-3 flex flex-wrap gap-1.5"
              role="tablist"
              aria-label={`${server.name} client config format`}
            >
              <Button
                type="button"
                role="tab"
                aria-selected={configTab === "antigravity"}
                variant={configTab === "antigravity" ? "default" : "outline"}
                size="sm"
                className="h-7 px-2.5 text-xs"
                onClick={() => setConfigTab("antigravity")}
              >
                Antigravity
              </Button>
              <Button
                type="button"
                role="tab"
                aria-selected={configTab === "cursor"}
                variant={configTab === "cursor" ? "default" : "outline"}
                size="sm"
                className="h-7 px-2.5 text-xs"
                onClick={() => setConfigTab("cursor")}
              >
                Cursor / HTTP
              </Button>
              {server.stdioProxy && (
                <Button
                  type="button"
                  role="tab"
                  aria-selected={configTab === "stdio"}
                  variant={configTab === "stdio" ? "default" : "outline"}
                  size="sm"
                  className="h-7 px-2.5 text-xs"
                  onClick={() => setConfigTab("stdio")}
                >
                  Stdio Proxy
                </Button>
              )}
            </div>

            <pre className="overflow-x-auto rounded-lg border border-border/70 bg-background p-3 text-[11px] leading-relaxed font-mono text-foreground">
              <code>{activeSnippet}</code>
            </pre>

            <p className="mt-2.5 text-[11px] text-muted-foreground leading-relaxed">
              {configTab === "antigravity" && (
                <>
                  Paste into <code>~/.gemini/config/mcp_config.json</code> (or{" "}
                  <code>.agents/mcp_config.json</code>). Antigravity expects{" "}
                  <code>serverUrl</code>.
                </>
              )}
              {configTab === "cursor" && (
                <>
                  Paste into <code>~/.cursor/mcp.json</code> or{" "}
                  <code>.cursor/mcp.json</code>. Cursor and standard Streamable
                  HTTP clients expect <code>url</code>.
                </>
              )}
              {configTab === "stdio" && server.stdioProxy && (
                <>{server.stdioProxy.note}</>
              )}
            </p>
          </div>

          <div className="mt-5 rounded-lg border border-border/60 bg-background/80 p-3 text-[11px] text-muted-foreground">
            <span className="font-semibold text-foreground">Transport:</span>{" "}
            {server.transport}
          </div>
        </div>
      </div>
    </Card>
  );
}

interface McpDirectoryProps {
  servers: readonly McpServerDoc[];
}

export function McpDirectory({ servers }: McpDirectoryProps) {
  const [query, setQuery] = useState("");
  const [selectedCategory, setSelectedCategory] =
    useState<(typeof CATEGORIES)[number]>("All");

  const filteredServers = useMemo(() => {
    const q = query.trim().toLowerCase();
    return servers.filter((server) => {
      if (selectedCategory !== "All" && server.category !== selectedCategory) {
        return false;
      }
      if (!q) return true;
      const inServer =
        server.name.toLowerCase().includes(q) ||
        server.serverKey.toLowerCase().includes(q) ||
        server.tagline.toLowerCase().includes(q) ||
        server.description.toLowerCase().includes(q) ||
        server.endpointPath.toLowerCase().includes(q) ||
        server.authLabel.toLowerCase().includes(q) ||
        server.category.toLowerCase().includes(q);
      const inTools = server.tools.some(
        (tool) =>
          tool.name.toLowerCase().includes(q) ||
          tool.summary.toLowerCase().includes(q) ||
          tool.keyArgs?.some((arg) => arg.toLowerCase().includes(q)),
      );
      return inServer || inTools;
    });
  }, [query, selectedCategory, servers]);

  return (
    <div className="space-y-8">
      {/* Search & Category Filter Bar */}
      <div className="flex flex-col gap-3 rounded-xl border border-border/70 bg-card/80 p-4 shadow-sm md:flex-row md:items-center md:justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search MCPs, endpoints, or tool names (e.g. create_lead, rollback)…"
            aria-label="Search MCP servers and tools"
            className="h-9 pl-9 pr-8 text-sm"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {CATEGORIES.map((category) => (
            <Button
              key={category}
              type="button"
              size="sm"
              variant={selectedCategory === category ? "default" : "ghost"}
              className="h-8 px-3 text-xs"
              onClick={() => setSelectedCategory(category)}
            >
              {category}
            </Button>
          ))}
        </div>
      </div>

      {/* Results */}
      {filteredServers.length === 0 ? (
        <Card className="border-dashed p-10 text-center">
          <p className="text-sm font-medium text-foreground">
            No MCP servers or tools match &ldquo;{query}&rdquo;
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Try clearing your search or switching back to all categories.
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-4 text-xs"
            onClick={() => {
              setQuery("");
              setSelectedCategory("All");
            }}
          >
            Reset filters
          </Button>
        </Card>
      ) : (
        <div className="space-y-6">
          {filteredServers.map((server) => (
            <McpServerCard key={server.id} server={server} query={query} />
          ))}
        </div>
      )}
    </div>
  );
}
