# Potencia Dashboard verification map

This directory is the maintained source for verifying the user-facing behavior of the Potencia Dashboard web app. Read this index before driving the app, then use the matching feature file as the recipe.

## Baseline preconditions

- Launch an isolated Next.js dev instance at `http://127.0.0.1:$VERIFY_PORT` (default `43210`) via `.agents/skills/verify-potencia-dashboard/scripts/launch.sh`.
- Run `.agents/skills/verify-potencia-dashboard/scripts/doctor.sh` and require `PASS doctor` before driving any feature.
- Never drive an instance that was not started by this verification run.
- For authenticated features, provide valid D1 + `better-auth` env (via `.env.local` or `VERIFY_ENV_FILE`) plus `E2E_COOKIE_HEADER` or `VERIFY_EMAIL` + `VERIFY_PASSWORD`.

## Driving conventions

- Start every recipe from the baseline state unless its preconditions say otherwise.
- Prefer ARIA roles, accessible labels (`Email`, `Password`, `Sign In`), and stable `data-testid` attributes over CSS classes or DOM order.
- Run browser verification via `.agents/skills/verify-potencia-dashboard/scripts/drive.mjs <feature-id>` or `VERIFY_URL=http://127.0.0.1:$VERIFY_PORT pnpm test:e2e`.
- Clean up test mutations after verifying persistence. Never remove `.verify-artifacts/` during cleanup.

## Proof and skip reporting

- Capture both the user action and the resulting state, not only the final screen.
- UI proof includes an ARIA snapshot (`aria.txt`), PNG screenshots with URL/app identity visible, and `report.json`.
- Mutation proof includes reloading or reopening the entity from a second view.
- Record the feature ID and entry point used with every artifact.
- Report an unreachable or unauthenticated path with the attempted command and the unmet precondition; never claim a skipped path as verified.

## Feature entry contract

Each feature file starts with an H1 title and one paragraph describing the user-visible behavior. It then uses exactly four H2 sections in this order:

1. `Sub-features` lists short IDs with one line for each behavior.
2. `How to get to it (user POV)` lists every user entry point.
3. `Driving it with verify-potencia-dashboard` starts with `Preconditions:` and uses labeled bullets pairing each user action with an exact command and observable result.
4. `Gotchas` lists traps that can waste or invalidate a verification run.

## Features

- [Auth gate and sign-in](./auth-gate.md) covers protected-route redirects, `/api/projects` 401 guard, and `/sign-in` form behavior.
- [Projects and Kanban](./projects-kanban.md) covers `/projects` workspace list, creating a project, duplicate-slug validation, and opening `/projects/[slug]`.
- [YouTube Manager](./youtube-manager.md) covers `/youtube` channels, `/youtube/[channelId]` queue, upload pending, dry-run publish, preview, and delete.
- [Help Center inbox](./help-center.md) covers `/help-center` PostHog HogQL inbox grouped by project prefix without timeout.
- [Finanças](./financas.md) covers `/financas` monthly overview, scope filters, and ledger transactions.
