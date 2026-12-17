import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  Bot,
  KeyRound,
  Layers,
  ShieldCheck,
  Terminal,
  Wrench,
} from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { McpDirectory } from "@/components/mcps/mcp-directory";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { getMcpCatalogStats, MCP_CATALOG } from "@/lib/mcps/catalog";

export const metadata: Metadata = {
  title: "MCP Servers",
  description:
    "Public reference for all Potencia Dashboard Model Context Protocol (MCP) servers: Kanban, Leads, Content Studio, Website CMS, Finance, Analytics, Daisy Studio, and Downloads.",
};

export default function PublicMcpsPage() {
  const stats = getMcpCatalogStats(MCP_CATALOG);

  return (
    <div
      className="flex min-h-screen flex-col bg-background text-foreground"
      data-testid="public-mcps-page"
    >
      {/* Public Navigation Header */}
      <header className="sticky top-0 z-40 w-full border-b border-border/40 bg-background/80 backdrop-blur-md">
        <div className="container mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="flex items-center gap-3 transition-opacity hover:opacity-90"
            >
              <Logo variant="badge" size={36} className="rounded-lg shadow-sm" />
              <div className="flex items-center gap-2">
                <span className="text-lg font-bold tracking-tight">Potencia</span>
                <Badge
                  variant="secondary"
                  className="border-primary/20 bg-primary/10 text-xs font-medium text-primary"
                >
                  MCPs
                </Badge>
              </div>
            </Link>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <Button variant="ghost" size="sm" asChild className="hidden sm:inline-flex">
              <Link href="/">
                <ArrowLeft className="mr-1.5 h-3.5 w-3.5" />
                Home
              </Link>
            </Button>
            <Button variant="ghost" size="sm" asChild>
              <Link href="/sign-in">Sign In</Link>
            </Button>
            <Button size="sm" asChild>
              <Link href="/projects">
                Dashboard
                <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
              </Link>
            </Button>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero */}
        <section className="relative overflow-hidden border-b border-border/50 pb-12 pt-12 md:pb-16 md:pt-16">
          <div
            className="pointer-events-none absolute left-1/2 top-0 h-[300px] w-[680px] -translate-x-1/2 rounded-full bg-primary/10 blur-[120px]"
            aria-hidden="true"
          />

          <div className="container relative z-10 mx-auto max-w-6xl px-4 sm:px-6">
            <div className="max-w-3xl">
              <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/5 px-3.5 py-1 text-xs font-medium text-primary shadow-sm">
                <Bot className="h-3.5 w-3.5" />
                <span>Model Context Protocol &middot; Streamable HTTP</span>
              </div>

              <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl md:text-5xl leading-[1.12]">
                Potencia Dashboard{" "}
                <span className="bg-gradient-to-r from-primary via-emerald-500 to-teal-500 bg-clip-text text-transparent">
                  MCP Servers
                </span>
              </h1>

              <p className="mt-4 text-base text-muted-foreground sm:text-lg leading-relaxed">
                Connect Antigravity, Cursor, Claude Code, or any MCP-compatible
                agent directly to Potencia workspaces. Every server speaks
                stateless Streamable HTTP backed by the official{" "}
                <code className="rounded bg-muted px-1.5 py-0.5 text-xs font-mono text-foreground">
                  @modelcontextprotocol/sdk
                </code>
                .
              </p>
            </div>

            {/* Summary Stats */}
            <div className="mt-8 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Card className="flex items-center gap-3 border-border/60 bg-card/80 p-4">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Layers className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-2xl font-bold leading-none">
                    {stats.serverCount}
                  </div>
                  <div className="mt-1 text-xs text-muted-foreground">
                    Production MCP Servers
                  </div>
                </div>
              </Card>

              <Card className="flex items-center gap-3 border-border/60 bg-card/80 p-4">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Wrench className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-2xl font-bold leading-none">
                    {stats.totalTools}
                  </div>
                  <div className="mt-1 text-xs text-muted-foreground">
                    Documented Tools
                  </div>
                </div>
              </Card>

              <Card className="flex items-center gap-3 border-border/60 bg-card/80 p-4">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Terminal className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-2xl font-bold leading-none">
                    {stats.stdioProxyCount}
                  </div>
                  <div className="mt-1 text-xs text-muted-foreground">
                    Optional Local Stdio Proxies
                  </div>
                </div>
              </Card>
            </div>

            {/* Quick Jump Links */}
            <nav
              aria-label="Jump to MCP server"
              className="mt-6 flex flex-wrap items-center gap-2"
            >
              <span className="text-xs font-medium text-muted-foreground mr-1">
                Jump to:
              </span>
              {MCP_CATALOG.map((server) => (
                <a
                  key={server.id}
                  href={`#mcp-${server.id}`}
                  className="inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-background/80 px-3 py-1 text-xs font-medium text-foreground transition-colors hover:border-primary/50 hover:text-primary"
                >
                  <span>{server.name}</span>
                  <span className="text-[10px] text-muted-foreground">
                    ({server.tools.length})
                  </span>
                </a>
              ))}
            </nav>
          </div>
        </section>

        {/* Interactive MCP Directory */}
        <section className="py-10 md:py-14">
          <div className="container mx-auto max-w-6xl px-4 sm:px-6">
            <McpDirectory servers={MCP_CATALOG} />
          </div>
        </section>

        {/* Authentication & Protocol Overview */}
        <section className="border-t border-border/50 bg-muted/20 py-12 md:py-16">
          <div className="container mx-auto max-w-6xl px-4 sm:px-6">
            <div className="mb-8 max-w-2xl">
              <h2 className="text-2xl font-bold tracking-tight">
                Authentication &amp; Transport Notes
              </h2>
              <p className="mt-1.5 text-sm text-muted-foreground">
                Every Potencia MCP endpoint uses Bearer token authentication
                over HTTPS with stateless JSON responses.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
              <Card className="border-border/60 bg-card/85 p-5">
                <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <KeyRound className="h-4 w-4" />
                </div>
                <h3 className="text-sm font-semibold">
                  Shared Personal Tokens (<code>kbn_</code>)
                </h3>
                <p className="mt-1.5 text-xs text-muted-foreground leading-relaxed">
                  Sign in to the dashboard, open{" "}
                  <Link
                    href="/projects"
                    className="font-medium text-foreground underline underline-offset-4 hover:text-primary"
                  >
                    /projects
                  </Link>
                  ,{" "}
                  <Link
                    href="/leads"
                    className="font-medium text-foreground underline underline-offset-4 hover:text-primary"
                  >
                    /leads
                  </Link>
                  , or{" "}
                  <Link
                    href="/content"
                    className="font-medium text-foreground underline underline-offset-4 hover:text-primary"
                  >
                    /content
                  </Link>
                  , or{" "}
                  <Link
                    href="/cms"
                    className="font-medium text-foreground underline underline-offset-4 hover:text-primary"
                  >
                    /cms
                  </Link>
                  , and open MCP Access / Setup. One personal{" "}
                  <code>kbn_</code> token works across all 8 endpoints: Kanban,
                  Leads, Content Studio, Website CMS, Finance, Analytics, plus
                  Downloads and Daisy Studio (owner/admin emails).
                </p>
              </Card>

              <Card className="border-border/60 bg-card/85 p-5">
                <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <ShieldCheck className="h-4 w-4" />
                </div>
                <h3 className="text-sm font-semibold">
                  Optional Legacy Env Fallbacks
                </h3>
                <p className="mt-1.5 text-xs text-muted-foreground leading-relaxed">
                  No env tokens are required when using a personal{" "}
                  <code>kbn_</code> token. <strong>Finance MCP</strong> (
                  <code>FINANCE_MCP_TOKEN</code>),{" "}
                  <strong>Analytics MCP</strong> (
                  <code>ANALYTICS_MCP_TOKEN</code>), and{" "}
                  <strong>Daisy Studio MCP</strong> (
                  <code>DAISY_MCP_TOKENS</code>) still accept legacy env tokens
                  in constant time as optional fallbacks.
                </p>
              </Card>

              <Card className="border-border/60 bg-card/85 p-5">
                <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Terminal className="h-4 w-4" />
                </div>
                <h3 className="text-sm font-semibold">
                  Local Stdio Proxies for Files
                </h3>
                <p className="mt-1.5 text-xs text-muted-foreground leading-relaxed">
                  Remote HTTP servers cannot read files on your local disk. For{" "}
                  <strong>Daisy Studio</strong> (local sketches) and{" "}
                  <strong>Downloads</strong> (APKs/installers), run the bundled
                  Node stdio proxy scripts to upload local files directly.
                </p>
              </Card>
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-border/50 py-8 text-center text-xs text-muted-foreground">
        <div className="container mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-4 sm:flex-row sm:px-6">
          <div className="flex items-center gap-2">
            <Logo variant="mark" size={18} />
            <span className="font-medium text-foreground">
              Potencia Dashboard
            </span>
            <span>&middot; Public MCP Reference</span>
          </div>
          <div className="flex items-center gap-4">
            <Link href="/" className="hover:text-foreground transition-colors">
              Home
            </Link>
            <Link
              href="/sign-in"
              className="hover:text-foreground transition-colors"
            >
              Sign In
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
