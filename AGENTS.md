<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Companion Projects & Specs

- **Potência Motion** (`docs/potencia-motion.md`) — External video-production companion repo (execution branch of Content Studio). Dashboard features that view or manage its videos only talk to Potência MCP and the shared job queue (`queueName = "studio"`); all rendering, FFmpeg, Python, and AI/agent execution happens in `potencia-motion`.
- **Daisy Studio** (`docs/daisy-integration.md`, `docs/daisy-mcp.md`) — External AI UI-designer agent integration.
