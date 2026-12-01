# Potencia Dashboard

Greenfield kanban (Trello/ClickUp-style) for tracking product work. V1 ships the **Lawa** board; the schema is multi-app ready.

## Stack

- Next.js App Router
- Cloudflare D1 (via REST/HTTP API from Vercel)
- better-auth (email/password)
- Cloudflare Turnstile on signup
- shadcn/ui + @dnd-kit

This repository is a **pnpm workspace**. The Next.js dashboard stays at the repo root (so Vercel, Playwright, and existing scripts are unchanged). The Android client lives in `apps/mobile` and calls this app’s `/api/*` routes.

## Local development

```bash
pnpm install
cp .env.example .env.local   # fill values
pnpm dev
```

### Android app

```bash
cp apps/mobile/.env.example apps/mobile/.env.local
pnpm android
```

See [apps/mobile/README.md](apps/mobile/README.md). The web app is the API; do not point the Android client at a second backend.

## Scripts

- `pnpm dev` — local server
- `pnpm build` — production build
- `pnpm start` — start production server

## Finanças

Personal and company ledger at `/financas` (web) and the **Finanças** tab in `apps/mobile`. Amounts are integer centavos. Overview, category budgets, institution activity, and income goals are computed from `finance_transactions`. Nothing in those totals is stored by hand.

Starter categories and institutions are created empty for each user. They are editable. Tests and the UI use example amounts. A real import, if you need one, reads only `finance-import.local.json` (gitignored) via `node scripts/import-finance-local.mjs`. Do not commit figures from a personal sheet.

### Migration

```bash
pnpm db:migrate:finance
```

Applies `migrations/0009_finance.sql`. Do not run this against production D1 until Ângelo approves.

### Environment

- `FINANCE_MCP_TOKEN` — bearer token, at least 24 characters
- `FINANCE_MCP_OWNER_EMAIL` — user whose rows the token can read and write
- `NEXT_PUBLIC_POSTHOG_KEY` — optional. When set, finance writes schedule a PostHog capture flushed with Next.js `after()`

### MCP

Streamable HTTP, stateless JSON responses:

`POST https://dashboard.potenciaapps.com.br/api/finance/mcp`

```http
Authorization: Bearer <FINANCE_MCP_TOKEN>
Content-Type: application/json
```

Cursor connector (`mcp.json`):

```json
{
  "mcpServers": {
    "potencia-finance": {
      "url": "https://dashboard.potenciaapps.com.br/api/finance/mcp",
      "headers": { "Authorization": "Bearer <FINANCE_MCP_TOKEN>" }
    }
  }
}
```

The token is checked in constant time. Every tool uses only the owner email's user id.

Tools: `list_transactions`, `create_transaction`, `update_transaction`, `delete_transaction`, `mark_transaction_paid`, `list_categories`, `create_category`, `update_category`, `delete_category`, `list_institutions`, `create_institution`, `update_institution`, `delete_institution`, `list_budgets`, `set_budget`, `list_income_goals`, `set_income_goal`, `get_overview`, `get_month_summary`, `get_year_summary`.

Amounts in tool arguments are centavos (`R$ 12,34` = `1234`). Responses also include `amountBrl`.

## License

Private / proprietary unless otherwise noted.

## YouTube Manager

Multi-channel YouTube queue inside the dashboard (`/youtube`).

- Media files live on **Cloudflare R2** (prefix `potencia-dashboard/youtube/…`).
- **Preview** on each queue row with an `r2_key` fetches a short-lived signed GetObject URL (auth session required; bucket stays private) and plays inline `<video controls>`.
- D1 tables: `youtube_channels`, `youtube_videos`, `youtube_upload_jobs` (`migrations/0002_youtube.sql`).
- Publish uses YouTube Data API when `YOUTUBE_CLIENT_ID` / `YOUTUBE_CLIENT_SECRET` and a channel refresh token are set; otherwise **dry-run** only.

### Apply migration

```bash
set -a; source /home/box/agent-data/secrets/potencia-dashboard.env; set +a
pnpm db:migrate:youtube
```

### Add a channel

1. Sign in → **YouTube** in the header → fill **Add channel** (name + optional handle).
2. To enable live publish later: `PATCH /api/youtube/channels/:id` with `{ "refreshToken": "<oauth refresh token>" }` (encrypted at rest). Or document the token in a secrets file Ari provisions — never commit it.

### Import Empire Oddities handoffs (ep022+)

```bash
set -a
source /home/box/agent-data/secrets/potencia-dashboard.env
source /home/box/agent-data/secrets/georealty-prove-r2.env
set +a
pnpm youtube:import-eo -- --from 22
# dry-run first: pnpm youtube:import-eo -- --from 22 --dry-run
```

Prefer `*_playable.mp4` when present. Idempotent per `episode` on channel `ytch_empire_oddities`.

### Prove

```bash
pnpm prove:youtube
# After EO import: PROVE_EO_EPISODE=ep022 pnpm prove:youtube
```

Skills: `.cursor/skills/verify-youtube-manager`, `.cursor/skills/prove-youtube-manager`.

### Vercel env checklist (names only)

- Existing: `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, `D1_DATABASE_ID`, auth/Turnstile
- Add: `CLOUDFLARE_R2_ACCESS_KEY_ID`, `CLOUDFLARE_R2_SECRET_ACCESS_KEY`, `CLOUDFLARE_R2_BUCKET`, `CLOUDFLARE_R2_ENDPOINT`
- Optional live publish: `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET`, `YOUTUBE_TOKEN_KEY`
