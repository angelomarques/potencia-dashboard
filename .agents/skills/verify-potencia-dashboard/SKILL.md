---
name: verify-potencia-dashboard
description: Verify the Potencia Dashboard Next.js web app (auth gate, projects & kanban, YouTube Manager, Help Center, Finanças) by launching an isolated dev instance and driving it with Playwright Chromium. Use when proving web UI or route changes work end-to-end.
---

# Verify Potencia Dashboard

Scripted end-to-end verification for the Potencia Dashboard web app (`Next.js 16` + `better-auth` + Cloudflare D1/R2 + PostHog). Every helper runs against an isolated port and state directory, captures screenshots and ARIA snapshots outside the scratch directory, and tears down only the process it started.

## Launch

Start an isolated `next dev` instance (default port `43210`; override with `VERIFY_PORT` to run multiple instances side by side):

```bash
VERIFY_PORT=43210 .agents/skills/verify-potencia-dashboard/scripts/launch.sh
```

- Sources `.env.local` (if present in the repo root) or an explicit `VERIFY_ENV_FILE`. Never paste secrets into logs or artifacts.
- Readiness: polls `http://127.0.0.1:$VERIFY_PORT/sign-in` until it returns HTTP `200` with rendered HTML containing `Sign In` (up to 90s).
- State is stored in `.agents/skills/verify-potencia-dashboard/.run-$VERIFY_PORT/` (PID, port, URL, server log).
- Note on DB/seed state: this app connects to Cloudflare D1 via HTTP API (`CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, `D1_DATABASE_ID`). Without those credentials, unauthenticated surfaces (`/sign-in`, `/sign-up`, route auth redirects, 401 API guards) still boot and verify cleanly; authenticated features require valid D1 + `better-auth` env and either `E2E_COOKIE_HEADER` or `VERIFY_EMAIL` + `VERIFY_PASSWORD`.

## Doctor

Run this read-only health check before driving features or whenever a run looks off:

```bash
VERIFY_PORT=43210 .agents/skills/verify-potencia-dashboard/scripts/doctor.sh
```

Verifies:
1. The PID recorded in `.run-$VERIFY_PORT/state.env` is alive (refuses to drive an instance this run did not start).
2. `GET /sign-in` returns HTTP `200`.
3. Unauthenticated `GET /projects` redirects (`307`/`302`) to `/sign-in`.
4. Unauthenticated `GET /api/projects` returns HTTP `401`.

## Drive

Read [features/README.md](./features/README.md) first, then drive one or more mapped features with the Playwright Chromium driver:

```bash
VERIFY_PORT=43210 .agents/skills/verify-potencia-dashboard/scripts/drive.mjs auth-gate
```

Supported feature IDs:
- `auth-gate` (no auth required — verifies `/sign-in` form, validation, protected route redirects, and `/api/projects` 401)
- `projects-kanban` (requires `E2E_COOKIE_HEADER` or `VERIFY_EMAIL` + `VERIFY_PASSWORD`)
- `youtube-manager` (requires auth; verifies `/youtube` shell and optional channel detail)
- `help-center` (requires auth + PostHog env; verifies `/help-center` loads without HogQL timeout)
- `financas` (requires auth; verifies `/financas` overview renders)

You can also run the repo's Playwright specs against the launched instance:

```bash
VERIFY_URL=http://127.0.0.1:43210 pnpm test:e2e
```

Prefer stable handles: ARIA roles/accessible names (`getByRole`, `getByLabel`) and `data-testid` attributes (`projects-home`, `project-card`, `create-project-button`, `project-kanban`).

## Evidence

Proof artifacts are written to:

```text
.verify-artifacts/potencia-dashboard/<VERIFY_RUN_ID>/<feature>/
```

Each drive writes:
- `before.png` / `after.png` (or step screenshots) — full-page PNGs with URL/app identity visible
- `aria.txt` — Playwright ARIA accessibility snapshot of the rendered page
- `report.json` — feature ID, URL, assertions passed/failed, console errors, page errors, and timestamp

Proof standards:
- Exercise the real user path in Chromium, not internal setters or test-only endpoints.
- Capture both the action and the resulting state (e.g., form submit + error/redirect, or create + reload/reopen).
- Verify side effects (API status codes, persisted rows on reload) alongside visible UI.
- Never report a skipped authenticated journey as verified; report the unmet precondition (`E2E_COOKIE_HEADER` / `VERIFY_EMAIL` unset).

## Cleanup

Tear down only the server process started by this run:

```bash
VERIFY_PORT=43210 .agents/skills/verify-potencia-dashboard/scripts/cleanup.sh
```

- Kills only the PID (and child process group) recorded in `.run-$VERIFY_PORT/state.env`. Never kills by process name (`pkill next`).
- Removes `.run-$VERIFY_PORT/` scratch state.
- **Never deletes `.verify-artifacts/`** — proof artifacts survive teardown.

## Helpers

All scripts are executable (`chmod +x`):
- `.agents/skills/verify-potencia-dashboard/scripts/launch.sh` — start isolated Next.js dev server and wait for readiness
- `.agents/skills/verify-potencia-dashboard/scripts/doctor.sh` — read-only health and ownership check
- `.agents/skills/verify-potencia-dashboard/scripts/drive.mjs <feature-id>` — Playwright Chromium driver that executes a mapped feature and saves proof artifacts
- `.agents/skills/verify-potencia-dashboard/scripts/cleanup.sh` — stop the launched server and remove scratch state
