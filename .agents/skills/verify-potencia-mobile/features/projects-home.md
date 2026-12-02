# Projects home

Signed-in users land on the `Projects` tab showing customizable lead outreach metric cards, today's pending due tasks, and cards for each Potencia workspace linking to either its Kanban board (`/board/[slug]`) or video production flowchart (`/flow/[slug]`).

## Sub-features

- `mobile-projects-metrics` displays lead outreach metric cards and toggles card visibility when editing.
- `mobile-projects-tasks` renders pending due tasks for the current local day.
- `mobile-projects-list` lists live workspaces from `GET /api/projects` (falling back to `DASHBOARD_PROJECTS` if offline) and navigates to `/board/[slug]` or `/flow/[slug]`.

## How to get to it (user POV)

- Sign in on `/sign-in` (lands on `Projects` tab by default).
- Tap `Projects` in the bottom tab bar from any other tab.

## Driving it with verify-potencia-mobile

Preconditions:

- Expo Web is running and `doctor.sh` passes with `REQUIRE_API=1`.
- Potencia Dashboard API is running at `EXPO_PUBLIC_API_URL` and valid credentials (`VERIFY_EMAIL` + `VERIFY_PASSWORD` or `E2E_COOKIE_HEADER` + `VERIFY_USER_JSON`) are exported.

- **Drive Projects home.** Run `VERIFY_MOBILE_PORT=19006 .agents/skills/verify-potencia-mobile/scripts/drive.mjs projects-home`. The `Projects` tab renders workspace cards and writes `projects-home.png`, `aria.txt`, and `report.json` under `.verify-artifacts/potencia-mobile/<run-id>/projects-home/`.

## Gotchas

- A `401` response from any of `/api/leads/metrics`, `/api/tasks`, or `/api/projects` automatically signs the user out and redirects to `/sign-in`.
- Native video editor ffmpeg export (`/editor/[nodeId]`) is Android-only and cannot be verified in Expo Web.
