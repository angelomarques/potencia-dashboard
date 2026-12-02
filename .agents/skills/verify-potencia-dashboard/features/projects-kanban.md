# Projects and Kanban

Signed-in users land on `/projects`, browse existing workspaces (including seeded `lawa` and `youtube` projects), create new projects with auto-generated slugs, and open each project's Kanban board or video production flowchart.

## Sub-features

- `projects-list` renders `[data-testid="projects-home"]` with seeded project cards.
- `projects-create` opens the create dialog via `[data-testid="create-project-button"]`, derives the slug from the project name, and persists the new project card.
- `projects-duplicate-slug` shows `[data-testid="create-project-error"]` containing `already exists` when reusing a slug.
- `projects-board-open` opens `/projects/[slug]` with `[data-testid="project-kanban"]` and columns `Backlog`, `To do`, `In Progress`, `Review`, and `Done`.

## How to get to it (user POV)

- Sign in at `/sign-in` (redirects automatically to `/projects`).
- Click the `Potencia Dashboard` logo in the top header from any dashboard page.
- Click `Open board` on any project card to open `/projects/[slug]`.

## Driving it with verify-potencia-dashboard

Preconditions:

- Dashboard is launched and `doctor.sh` reports `PASS doctor`.
- D1 and `better-auth` env vars are configured, and `E2E_COOKIE_HEADER` (or `VERIFY_EMAIL` + `VERIFY_PASSWORD`) is exported.

- **Smoke projects home.** Run `VERIFY_PORT=43210 .agents/skills/verify-potencia-dashboard/scripts/drive.mjs projects-kanban`. `[data-testid="projects-home"]` is visible and `projects.png` + `aria.txt` are saved under `.verify-artifacts/potencia-dashboard/<run-id>/projects-kanban/`.
- **Run full create + duplicate + board E2E.** Run `VERIFY_URL=http://127.0.0.1:43210 pnpm exec playwright test tests/e2e/projects-create.spec.ts`. All tests pass, confirming unauthenticated guards, project creation, duplicate-slug validation, and Kanban column rendering.

## Gotchas

- If `E2E_COOKIE_HEADER` is unset, the signed-in suite in `tests/e2e/projects-create.spec.ts` skips automatically; report that as skipped with the unmet precondition, never as verified.
- Video creation projects (such as `youtube`) open a production flowchart (`[data-testid="production-flow"]`) instead of a Kanban board.
