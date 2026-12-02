# Help Center inbox

Signed-in users open `/help-center` to view PostHog `*_help_center_submitted` events grouped by project prefix (`lw`, `pf`, `app`, and other discovered prefixes) without hitting a HogQL max-execution-time error.

## Sub-features

- `help-center-load` renders the `Help Center Inbox` heading and `Messages by Project` section without a PostHog timeout banner.
- `help-center-refresh` reloads messages via the `Refresh` button without timing out.
- `help-center-hogql-contract` ensures generated HogQL uses `PREWHERE timestamp >= now() - INTERVAL 365 DAY` and exact sanitized `event IN (...)` names.

## How to get to it (user POV)

- Click `Help center` in the dashboard header bar.
- Navigate directly to `/help-center`.

## Driving it with verify-potencia-dashboard

Preconditions:

- Dashboard is launched and `doctor.sh` reports `PASS doctor`.
- For the live UI check: `POSTHOG_PERSONAL_API_KEY`, `POSTHOG_PROJECT_ID`, and auth (`E2E_COOKIE_HEADER` or `VERIFY_EMAIL` + `VERIFY_PASSWORD`) are configured.

- **Verify HogQL query contract (no auth required).** Run `VERIFY_URL=http://127.0.0.1:43210 pnpm test:e2e:help-center`. All Playwright tests in `tests/e2e/help-center-query.spec.ts` pass.
- **Drive live Help Center inbox.** Run `VERIFY_PORT=43210 .agents/skills/verify-potencia-dashboard/scripts/drive.mjs help-center`. The page displays `Help Center Inbox`, does not contain `Query has hit the max execution time`, and saves `help-center.png` + `aria.txt` to `.verify-artifacts/potencia-dashboard/<run-id>/help-center/`.

## Gotchas

- An unbounded `endsWith(event, '_help_center_submitted')` HogQL scan times out on large PostHog projects; always confirm the absence of `Query has hit the max execution time` on the live page as well as in the query-plan spec.
- Help Center has no public JSON API for the mobile app and is verified on the web dashboard only.
