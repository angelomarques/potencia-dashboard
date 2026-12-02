---
name: prove-downloads-mcp
description: End-to-end prove for the Downloads MCP endpoint (/api/downloads/mcp), public feed (/api/downloads/public), and live R2 presigned PUT/HEAD/GET/DELETE against bucket potencia-downloads using a local D1 mock.
---

# Prove Downloads MCP

Runs the dashboard against a local SQLite D1 mock (`scripts/d1-mock-server.mjs`) with migrations `0001`, `0005`, and `0010` (+ idempotent legacy APK seed), then exercises every Downloads MCP tool over real Streamable HTTP JSON-RPC and performs real presigned R2 uploads/cleanup against `potencia-downloads`. Never prints secret values and never modifies or deletes `potencia-dashboard/potencia-dashboard.apk`.

## Runbook

```bash
# 1. Source Cloudflare credentials (never echo secret values)
set -a; . /home/box/agent-data/secrets/cf-api.env; set +a

# 2. Start local strict D1 mock on port 8788
rm -f /tmp/downloads-mcp-prove.db
node scripts/d1-mock-server.mjs /tmp/downloads-mcp-prove.db 8788 &
MOCK_PID=$!

# 3. Apply auth + MCP token + downloads migrations (including idempotent APK seed) against the local D1 mock ONLY
export D1_HTTP_BASE_URL=http://127.0.0.1:8788/client/v4
export D1_DATABASE_ID=local-prove-db
export DOWNLOADS_R2_API_TOKEN="$CLOUDFLARE_API_TOKEN"
export DOWNLOADS_ADMIN_EMAILS="angelo-prove@example.com"
export BETTER_AUTH_SECRET="$(node -e 'console.log(require("crypto").randomBytes(32).toString("hex"))')"
export BETTER_AUTH_URL="http://localhost:43215"

node -e '
import { readFile } from "node:fs/promises";
import { splitSql, runD1Statements } from "./scripts/d1-migrate-lib.mjs";
const conn = {
  baseUrl: process.env.D1_HTTP_BASE_URL,
  accountId: process.env.CLOUDFLARE_ACCOUNT_ID,
  dbId: process.env.D1_DATABASE_ID,
  token: process.env.CLOUDFLARE_API_TOKEN,
};
for (const f of ["migrations/0001_init.sql", "migrations/0005_kanban_mcp_tokens.sql"]) {
  await runD1Statements(conn, splitSql(await readFile(f, "utf8")));
}
'
pnpm db:migrate:downloads

# 4. Start isolated Next.js dev server on port 43215
pnpm exec next dev --port 43215 &
DEV_PID=$!

# 5. Wait for dev server, then run the prove script (prints "ALL PASS")
BASE=http://localhost:43215 OUT=docs/pr-evidence/downloads-mcp \
  node .cursor/skills/prove-downloads-mcp/scripts/validate-mcp.mjs

# 6. Clean up local background processes
kill $DEV_PID $MOCK_PID 2>/dev/null || true
```

## Checks Performed

- `401` without bearer token; `403` for a second authenticated non-admin user.
- Raw JSON-RPC `initialize` and `tools/list` (all 7 tools).
- `create_upload_url` -> real `axios` PUT with exact returned signed headers -> `create_download` -> `get_download` -> `list_downloads` -> `GET /api/downloads/public` includes item -> public R2 URL serves uploaded bytes.
- `upload_file_base64` (v2) -> `update_download` replace + version bump -> same-version replace rejected -> `published: false` hides from public API -> `rollbackToVersion` restores v1 -> `delete_download(confirm: true, deleteFiles: true)`.
- S3 `HeadObject` confirms 404 on all prove keys; `ListObjectsV2` confirms `potencia-dashboard/potencia-dashboard.apk` is untouched (same size and ETag).
- Independent raw throwaway key `_prove/<uuid>/x.bin`: presigned PUT -> HEAD -> public GET -> DELETE -> HEAD 404.
- Writes redacted `mcp-transcript.json`, `public-api.json`, and `validation-report.json` to `OUT` (default `docs/pr-evidence/downloads-mcp/`).
