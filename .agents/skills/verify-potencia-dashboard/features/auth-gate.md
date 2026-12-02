# Auth gate and sign-in

Unauthenticated visitors attempting to open any dashboard route or protected API are redirected to `/sign-in` or rejected with HTTP `401`, while `/sign-in` renders the email/password form and sign-up link.

## Sub-features

- `auth-redirect` redirects unauthenticated `/projects`, `/youtube`, `/help-center`, and `/financas` requests to `/sign-in`.
- `auth-api-401` rejects unauthenticated `GET /api/projects` with HTTP `401` and `{ "error": "Unauthorized" }`.
- `auth-signin-form` renders accessible `Email` and `Password` inputs, `Sign In` submit button, and `Sign up with Turnstile` link.

## How to get to it (user POV)

- Navigate directly to `/sign-in` in a browser.
- Navigate to any protected route (`/projects`, `/youtube`, `/help-center`, `/financas`) without a session cookie.

## Driving it with verify-potencia-dashboard

Preconditions:

- Dashboard is launched via `VERIFY_PORT=43210 .agents/skills/verify-potencia-dashboard/scripts/launch.sh`.
- `VERIFY_PORT=43210 .agents/skills/verify-potencia-dashboard/scripts/doctor.sh` prints `PASS doctor`.

- **Run auth-gate driver.** Execute `VERIFY_PORT=43210 .agents/skills/verify-potencia-dashboard/scripts/drive.mjs auth-gate`. All four protected routes land on `/sign-in`, `GET /api/projects` returns `401`, and the `Email` and `Password` inputs accept text.
- **Inspect proof artifacts.** Check `.verify-artifacts/potencia-dashboard/<run-id>/auth-gate/report.json`, `aria.txt`, `sign-in-before.png`, and `sign-in-after.png`. `report.json` has `"passed": true`, zero `pageErrors`, and screenshots show the Sign In card before and after filling credentials.

## Gotchas

- Do not submit real credentials unless `D1_DATABASE_ID` and `BETTER_AUTH_SECRET` are configured; without D1 env, `/api/auth/sign-in/email` fails with a server error rather than a clean credential rejection.
- `/sign-up` requires Cloudflare Turnstile (`NEXT_PUBLIC_TURNSTILE_SITE_KEY`), so automated sign-up is intentionally gated.
