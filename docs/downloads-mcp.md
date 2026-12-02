# Downloads MCP server

Publish and manage downloadable files (Android APKs, desktop installers, archives, PDFs) in the public Cloudflare R2 bucket `potencia-downloads` and render them live on `https://www.potenciaapps.com.br/downloads`.

- **MCP endpoint:** `https://dashboard.potenciaapps.com.br/api/downloads/mcp` — MCP **Streamable HTTP**, stateless, JSON responses (`src/app/api/downloads/mcp/route.ts`).
- **Public feed:** `GET https://dashboard.potenciaapps.com.br/api/downloads/public` — unauthenticated, returns only `published = 1` entries sorted by `sort_order, title`, cached via `Cache-Control: public, s-maxage=30, stale-while-revalidate=300`.
- **Auth:** Per-user `kbn_` bearer tokens (`Authorization: Bearer <token>`) stored hashed in D1 (`kanban_mcp_tokens`, shared with Kanban & Leads MCP) **plus** an admin email allowlist (`DOWNLOADS_ADMIN_EMAILS`, fallback `DAISY_OWNER_EMAIL`; fails closed with `403` if neither is set).
- **R2 key policy:** New uploads are immutable at `downloads/<slug>/<version>/<fileName>`. Replacing a file bumps the version to a new key (safe against CDN staleness and supports instant rollback). The legacy key `potencia-dashboard/potencia-dashboard.apk` is read-only/protected and is never overwritten or deleted by `delete_download(deleteFiles: true)`.

## Tools

| Tool | What it does |
|---|---|
| `list_downloads` | Lists downloads (`includeUnpublished`, default `true`) with `publicUrl`, `landingUrl`, `version`, `sizeBytes`, `sizeLabel`, and dual ISO + epoch-ms timestamps. |
| `get_download` | Retrieves one download by `slug` along with its full `download_versions` history. |
| `create_upload_url` | Generates a short-lived presigned R2 `PUT` URL (`60..3600s`, default `900s`) for `downloads/<slug>/<version>/<fileName>` with signed `Content-Type` and `Content-Disposition: attachment; filename="..."` headers and a `curlExample`. Use this for large files (APKs, installers, up to `DOWNLOADS_MAX_BYTES`, default 500 MB). |
| `create_download` | Registers a newly uploaded R2 object (`uploadKey` under `downloads/<slug>/`). HEADs the R2 object and records authoritative `sizeBytes`, `etag`, and `contentType` from R2. |
| `update_download` | Supports metadata-only edits (`title`, `description`, `platform`, `published`, `sortOrder`, `sha256`), publishing/unpublishing (`published: false`), replacing the file (`uploadKey` + new `version`; rejects same-version unless `allowSameVersion: true`), or `rollbackToVersion` (re-points to an earlier row in `download_versions`). |
| `delete_download` | Deletes a download and its version history (`confirm: true` required). When `deleteFiles: true`, deletes its R2 objects (never deletes the protected legacy APK key). |
| `upload_file_base64` | Server-side R2 PUT for small files (`<= 3 MB` decoded). Returns `uploadKey` to pass into `create_download` or `update_download`. |
| `upload_local_file` *(stdio proxy only)* | Added by `scripts/downloads-mcp-stdio.mjs`: streams a local file from disk straight to R2 via `create_upload_url` + `axios` PUT, computes SHA-256, infers platform/MIME type from extension, and calls `create_download` or `update_download`. |

## Minting a Token

1. Sign in to the Potencia Dashboard with an email listed in `DOWNLOADS_ADMIN_EMAILS`.
2. Open `/projects` or `/leads` and click **MCP Access**.
3. Generate a personal `kbn_` token (or reuse an existing one). The same personal token works for Kanban, Leads, and Downloads MCP.

## Antigravity Configuration (`~/.gemini/config/mcp_config.json`)

### Option 1: Recommended stdio proxy (one-step local file uploads)

Run from a checkout of this repo after `pnpm install`:

```json
{
  "mcpServers": {
    "potencia-downloads": {
      "command": "node",
      "args": ["/path/to/potencia-dashboard/scripts/downloads-mcp-stdio.mjs"],
      "env": {
        "DOWNLOADS_MCP_TOKEN": "<YOUR_KBN_TOKEN>",
        "DOWNLOADS_MCP_URL": "https://dashboard.potenciaapps.com.br/api/downloads/mcp"
      }
    }
  }
}
```

### Option 2: Direct Streamable HTTP (remote)

When using remote-only mode, upload large files by running the `curlExample` returned by `create_upload_url` from your shell, then call `create_download` or `update_download`:

```json
{
  "mcpServers": {
    "potencia-downloads": {
      "serverUrl": "https://dashboard.potenciaapps.com.br/api/downloads/mcp",
      "headers": {
        "Authorization": "Bearer <YOUR_KBN_TOKEN>"
      }
    }
  }
}
```

## Environment Variables (names only)

| Variable | Required | Default / Notes |
|---|---|---|
| `CLOUDFLARE_ACCOUNT_ID` | yes | Existing Cloudflare account ID. |
| `CLOUDFLARE_API_TOKEN` | yes | Existing Cloudflare API token for D1 HTTP API. |
| `D1_DATABASE_ID` | yes | Existing D1 database ID. |
| `DOWNLOADS_R2_API_TOKEN` | yes (unless S3 keys set) | Cloudflare API token with R2 write permission on `potencia-downloads`. S3 creds are derived automatically (key ID via `/user/tokens/verify`, secret = SHA-256 hex of token). |
| `DOWNLOADS_R2_API_TOKEN_ID` | no | Optional token ID matching `DOWNLOADS_R2_API_TOKEN`; skips `/user/tokens/verify` lookup when provided. |
| `DOWNLOADS_R2_ACCESS_KEY_ID` | alt | Explicit S3 Access Key ID scoped to `potencia-downloads` (used instead of `DOWNLOADS_R2_API_TOKEN` when paired with `DOWNLOADS_R2_SECRET_ACCESS_KEY`). |
| `DOWNLOADS_R2_SECRET_ACCESS_KEY` | alt | Explicit S3 Secret Access Key paired with `DOWNLOADS_R2_ACCESS_KEY_ID`. |
| `DOWNLOADS_R2_BUCKET` | no | Defaults to `potencia-downloads`. |
| `DOWNLOADS_PUBLIC_BASE_URL` | no | Defaults to `https://pub-26586a5abfd04c41acdf4d8edec27840.r2.dev`. Switch to a custom domain later without changing DB rows. |
| `DOWNLOADS_ADMIN_EMAILS` | yes (or `DAISY_OWNER_EMAIL`) | Comma-separated allowlist of user emails allowed to access `/api/downloads/mcp`. Fails closed (`403`) if both this and `DAISY_OWNER_EMAIL` are empty. |
| `DOWNLOADS_MAX_BYTES` | no | Maximum file size in bytes (default `524288000` = 500 MB). |

## Rollout Steps (requires owner approval)

1. Back up production D1.
2. Apply the migration + idempotent legacy APK seed against production D1:
   ```bash
   pnpm db:migrate:downloads
   ```
3. Configure Vercel production & preview environment variables: `DOWNLOADS_R2_API_TOKEN`, `DOWNLOADS_ADMIN_EMAILS` (and optional overrides if desired).
4. Merge and deploy `potencia-dashboard` first, verify `GET https://dashboard.potenciaapps.com.br/api/downloads/public` returns the seeded `potencia-dashboard` 1.0.1 entry.
5. Merge and deploy `potencia-landing-page`.

## Verification

- Unit & in-memory SQLite integration tests:
  ```bash
  pnpm test:downloads
  pnpm test:downloads-mcp
  ```
- End-to-end Streamable HTTP + live R2 throwaway prove: see `.cursor/skills/prove-downloads-mcp/SKILL.md`.
