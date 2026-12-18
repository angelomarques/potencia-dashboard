import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildAntigravityConfig,
  buildCursorConfig,
  buildStdioConfig,
  getMcpCatalogStats,
  MCP_CATALOG,
  type McpServerDoc,
} from "../catalog";

const SERVER_FILES: Record<McpServerDoc["id"], string> = {
  kanban: "src/lib/kanban/mcp/server.ts",
  leads: "src/lib/leads/mcp/server.ts",
  content: "src/lib/content/mcp/server.ts",
  finance: "src/lib/finance/mcp/server.ts",
  queue: "src/lib/queue/mcp/server.ts",
  analytics: "src/lib/analytics/mcp/server.ts",
  daisy: "src/lib/daisy/mcp/server.ts",
  downloads: "src/lib/downloads/mcp/server.ts",
};

function extractRegisteredTools(relativePath: string): string[] {
  const fullPath = path.resolve(process.cwd(), relativePath);
  const content = fs.readFileSync(fullPath, "utf8");
  const matches = content.matchAll(/server\.registerTool\(\s*"([^"]+)"/g);
  return Array.from(matches, (m) => m[1]);
}

describe("MCP catalog", () => {
  it("lists all 8 MCP servers with unique ids, serverKeys, and endpoint paths", () => {
    expect(MCP_CATALOG).toHaveLength(8);
    expect(new Set(MCP_CATALOG.map((s) => s.id)).size).toBe(8);
    expect(new Set(MCP_CATALOG.map((s) => s.serverKey)).size).toBe(8);
    expect(new Set(MCP_CATALOG.map((s) => s.endpointPath)).size).toBe(8);
  });

  it("documents the shared personal kbn_ token across every MCP server", () => {
    for (const server of MCP_CATALOG) {
      expect(server.tokenPlaceholder).toBe("<YOUR_POTENCIA_MCP_TOKEN>");
      expect(server.authKind).not.toBe("env-token");
    }
  });

  it("stays in sync with every tool registered in each MCP server implementation", () => {
    for (const entry of MCP_CATALOG) {
      const registeredTools = extractRegisteredTools(SERVER_FILES[entry.id]);
      const documentedRemoteTools = entry.tools
        .filter((tool) => tool.badge !== "stdio proxy")
        .map((tool) => tool.name);

      expect(documentedRemoteTools).toEqual(registeredTools);
    }
  });

  it("computes catalog stats accurately", () => {
    const stats = getMcpCatalogStats();
    expect(stats.serverCount).toBe(8);
    expect(stats.totalTools).toBe(94);
    expect(stats.stdioProxyCount).toBe(2);
  });

  it("generates valid JSON snippets for Antigravity, Cursor, and Stdio proxies", () => {
    for (const server of MCP_CATALOG) {
      const antigravity = JSON.parse(
        buildAntigravityConfig(server, "https://example.com/"),
      );
      expect(antigravity.mcpServers[server.serverKey].serverUrl).toBe(
        `https://example.com${server.endpointPath}`,
      );
      expect(
        antigravity.mcpServers[server.serverKey].headers.Authorization,
      ).toContain("Bearer ");

      const cursor = JSON.parse(
        buildCursorConfig(server, "https://example.com"),
      );
      expect(cursor.mcpServers[server.serverKey].url).toBe(
        `https://example.com${server.endpointPath}`,
      );

      const stdioRaw = buildStdioConfig(server, "https://example.com");
      if (server.stdioProxy) {
        expect(stdioRaw).not.toBeNull();
        const stdio = JSON.parse(stdioRaw!);
        expect(stdio.mcpServers[server.serverKey].command).toBe("node");
        expect(stdio.mcpServers[server.serverKey].args).toEqual([
          server.stdioProxy.scriptPath,
        ]);
        expect(
          stdio.mcpServers[server.serverKey].env[server.stdioProxy.urlEnvVar],
        ).toBe(`https://example.com${server.endpointPath}`);
      } else {
        expect(stdioRaw).toBeNull();
      }
    }
  });
});
