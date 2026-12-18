# Potência Motion — Companion Project & Integration Spec

> Reference documentation and integration contract for **Potência Motion**, an external companion repository that serves as the video-production execution branch of **Potência Content Studio**.

This document exists so engineers and agents working inside `potencia-dashboard` understand the boundary between the two repositories, what already integrates over MCP, and how future dashboard features should communicate with `potencia-motion` **solely through the shared job queue and Potência MCP**.

---

## 1. Architecture & Control/Execution Split

Potência Dashboard and Potência Motion follow a strict **control plane vs. execution plane** split:

```text
┌─────────────────────────────────────────────┐
│  potencia-dashboard (Next.js / Vercel)      │  ← CONTROL PLANE
│  • Auth, UI (/content, /youtube, /projects) │
│  • Persistence: Cloudflare D1 + R2          │
│  • MCP servers (/api/*/mcp, Bearer kbn_)    │
│  • Enqueues jobs; NEVER runs local renders  │
└──────────────────────┬──────────────────────┘
                       │  HTTPS MCP (Bearer kbn_)
                       │  • /api/content/mcp (items, reviews, formats*, skills*)
                       │  • /api/queue/mcp*  (native job queue; currently /api/kanban/mcp)
                       ▼
┌─────────────────────────────────────────────┐
│  potencia-motion (local + Studio on Vercel) │  ← EXECUTION PLANE
│  • Source-of-truth video files & projects/  │
│  • Heavy runtimes: FFmpeg, Python, edge-tts,│
│    HyperFrames, Three.js, GSAP, AI agents   │
│  • Studio UI (React + Hono, node flowchart) │
│  • Local queue runner CLI & agent skill     │
└─────────────────────────────────────────────┘
```

\* See [Section 5](#5-current-mcp-integration--gaps) for current status on `main`.

### Hard Boundary Rules (for future dashboard features)

When building features in `potencia-dashboard` to view, trigger, or manage Potência Motion videos:

1. **No compute in the dashboard.** Never shell out to `ffmpeg`, `python`, `hyperframes`, `edge-tts`, or headless browsers inside Next.js routes or Server Actions.
2. **Queue-only intent dispatch.** Every mutation targeting a video project (create project, scoped prompt edit, JSON patch, palette update, chapter rebuild, render, or arbitrary agent task) is submitted as a job to the shared queue (`queueName = "studio"`).
3. **No local filesystem assumptions.** The dashboard runs on Vercel and cannot read `potencia-motion/projects/...`. It reads metadata/status from D1 (and MCP) and streams/previews rendered binaries from **Cloudflare R2** via presigned URLs.
4. **Reuse existing Content Studio tables & UI where possible.** Do not duplicate `content_items`, `content_review_messages`, `content_attachments`, or `content_insights` (`migrations/0012_ai_content_studio.sql`, `migrations/0013_content_attachments.sql`). Keep `src/lib/video-production/` (legacy project-board production graph) distinct unless explicitly unified.

---

## 2. Companion Repository Overview (`potencia-motion`)

- **Local checkout:** `/home/angelo-marques/projects/personal/potencia-motion` (separate git repo; do not edit from `potencia-dashboard` unless explicitly asked).
- **Purpose:** Multi-format, multi-niche video production workspace combining agent-driven production skills, reusable audio assets, structured video projects, and **Potência Motion Studio** (web dashboard, node-based pipeline editor, and queue CLI).

### Repository Structure

```text
potencia-motion/
├── .agents/skills/          # Local production, verification, and queue-runner skills
├── projects/                # Video projects grouped by format
│   ├── shorts/              # Single 9:16 or 16:9 shorts (diorama, archival, editorial)
│   ├── series/              # Multi-episode batch faceless series (5–20+ episodes)
│   ├── docs/                # Long-form 16:9 YouTube documentaries & explainers
│   └── brand/               # SaaS / product launch & commercial motion videos
├── shared/audio/            # Reusable BGM and SFX packs (bgm/, sfx-cinematic/, sfx-editorial/)
├── studio/                  # Web dashboard, API server, and queue CLI (React + Hono)
├── STUDIO_CATALOG.md        # Detailed format × niche × skill matrix
└── README.md
```

> **Heavy media files** (`*.mp4`, `*.webm`, `*.mp3`, `*.wav`) are gitignored and omitted from Vercel workspace bundles. Configs, scripts, and source assets stay in git; renders are regenerated locally or uploaded to R2 for remote preview/review.

### Supported Video Formats

| Format | Aspect / Length | Primary Engine | Skill | Output Folder |
| :--- | :--- | :--- | :--- | :--- |
| **Stylized 3D Diorama Explainer** | `9:16` or `16:9` · 30–60s | HyperFrames + Three.js | `diorama-3d-explainer` | `projects/shorts/<slug>/` |
| **Cinematic Archival / Dossier / Cutaway** | `9:16` or `16:9` · 45–60s | HyperFrames + Three.js / Canvas / SVG | `finn-web-motion` | `projects/shorts/<slug>/` |
| **Editorial Lookbook / Lifestyle / Lore** | `9:16` · 25–45s | HyperFrames + GSAP | `editorial-vertical-shorts` | `projects/shorts/<slug>/` |
| **Batch Faceless Photo-Doc Series** | `9:16` · 35–45s × 5–20+ eps | FFmpeg + Pillow + `edge-tts` | `batch-faceless-shorts` | `projects/series/<series>/` |
| **Long-Form YouTube Documentary** | `16:9` · 8–20 min | Hybrid AI + Wikimedia + Maps + FFmpeg | `youtube-history-doc` | `projects/docs/<slug>/` |
| **Animated Stickman Explainer** | `16:9` · 1–12 min | HyperFrames + Procedural 2D Canvas | `youtube-stickman-explainer` | `projects/docs/<slug>/` |
| **Brand / SaaS Launch & Promo** | `16:9` or `9:16` · 10–60s | HyperFrames + GSAP | `product-launch-video` *(global)* | `projects/brand/<slug>/` |
| **Style-Sampled / Reversed Reference** | Any | HyperFrames | `style-sampling` / `reverse-any-video` *(global)* | `projects/shorts/<slug>/` |

### Agent Skills (`.agents/skills/`)

- **Production:** `diorama-3d-explainer`, `finn-web-motion`, `editorial-vertical-shorts`, `batch-faceless-shorts`, `youtube-history-doc`, `youtube-stickman-explainer`
- **Quality gate:** `subtitle-sync-verifier` (enforces verbatim word-for-word parity and real word-level timestamp alignment)
- **Queue execution:** `run-studio-queue` (drains pending jobs — deterministic jobs via CLI, AI/render jobs locally via agent)

### Potência Motion Studio (`studio/`)

- **Stack:** React 19, Vite 6, Tailwind CSS 4, `@xyflow/react`, Hono, Zod, TypeScript, Vitest, `pnpm`.
- **Views:** `DashboardView`, `ProjectEditorView` (`FlowchartCanvas`, scoped prompt editing, media preview), `ChannelsView`, `FormatsView`, `QueueView`.
- **Local dev:** Vite UI on `http://127.0.0.1:5179`, Hono API/media server on `http://127.0.0.1:4319` (`pnpm build && pnpm start` serves both on `4319`).
- **Vercel deployment (`studio/vercel.json`):** Runs Hono runtime with `pnpm run build:vercel` (`scripts/prepare-vercel-workspace.mjs`). On Vercel, write/render operations enqueue jobs instead of executing locally.

---

## 3. Data Ownership & Source of Truth

| Data | Authoritative Store | Notes |
| :--- | :--- | :--- |
| **Video source files** (`script.json`, `timeline-master.json`, `build_chapters.py`, `shared/engine.js`, `index.html`, `hyperframes.json`) | `potencia-motion/projects/<category>/<slug>/` | Scoped edits target individual beats, chapters, or hooks and recalculate offsets. |
| **Rendered media** (`chapters/`, `renders/*.mp4`) | Local filesystem (gitignored) → R2 when published for review | Dashboard plays via signed R2 URLs. |
| **Per-project Studio metadata** (stage, channel/format link, character sheet, per-node approvals, scoped edit queue, linked MCP item ID) | `potencia-motion/projects/<category>/<slug>/.potencia/studio.json` | |
| **Channels & niches** | `potencia-motion/studio/data/studio-db.json` | Local to Studio for now. |
| **Formats & skills catalog** | `potencia-content` MCP (not duplicated locally) | See Section 5 for schema/tool status on `main`. |
| **Content items, clip-anchored reviews, attachments, insights** | `potencia-dashboard` D1 (`/api/content/mcp`) | Linked via `content_items.id`. |
| **Shared job queue** | `potencia-dashboard` D1 (`/api/queue/mcp` target; `/api/kanban/mcp` temporary) | Namespace `queueName = "studio"`. |

---

## 4. Authentication

All MCP calls use the **shared personal `kbn_` bearer token** (`Authorization: Bearer kbn_...`), minted in `/projects → MCP Access` (or `/content → AI MCP Setup`), stored as a SHA-256 hash in D1 (`kanban_mcp_tokens`), and validated via `src/lib/mcps/auth.ts`.

In `potencia-motion/studio`, the server reads `POTENCIA_MCP_TOKEN` or falls back to the `kbn_` token in `~/.gemini/antigravity/mcp_config.json` (server-side only; never exposed to the browser).

---

## 5. Current MCP Integration & Gaps

As of `potencia-dashboard` `main` (`5b70ed9`), `potencia-motion/studio` integrates with two MCP servers:

### A. Content Studio MCP (`/api/content/mcp`, `potencia-content`)

**Already available on `main`** (used for project listing, deliverable sync, and review messages):
- `list_content_projects`, `list_content_items`, `get_content_item`, `upsert_content_item`
- `get_pending_fixes`, `post_review_message`, `resolve_review_comment`
- `log_content_insight`, `get_schedule_gaps`
- `list_content_attachments`, `add_content_attachment`, `delete_content_attachment`

**Expected by `studio/server/mcp-client.ts`, pending merge to `main`** (not yet registered in `src/lib/content/mcp/server.ts` on `main`):
- Formats: `list_content_formats`, `upsert_content_format`, `delete_content_format`
- Skills: `list_content_skills`, `upsert_content_skill`, `delete_content_skill`

*(Tracked on the separate `content_formats_and_skills_mcp` worktree/branch.)*

### B. Job Queue — Temporary Kanban Backing Store (`/api/kanban/mcp`, `potencia-kanban`)

Until `/api/queue/mcp` is deployed, `studio/server/queue.ts` encodes jobs as Kanban cards under project slug `studio-queue` (`POTENCIA_QUEUE_PROJECT_SLUG`), falling back to `studio/data/job-queue.json` when unauthenticated or in tests.

- **Serialization:** JSON embedded inside `<!-- STUDIO_JOB_V1 ... -->` in card `description` (truncated at **9,000 chars**).
- **Status → Column mapping:**

| Queue `status` | Kanban column |
| :--- | :--- |
| `queued` | `To do` |
| `running` | `In Progress` |
| `failed` | `Review` |
| `done` | `Done` |
| `cancelled` | `Backlog` |

- **Known limitations:** 9–10 KB description truncation (drops large prompt/operation payloads), no atomic `claim_next_job` locking, no stale-claim takeover, and mixes queue jobs into Kanban boards.

---

## 6. Native Queue MCP Specification (`/api/queue/mcp`)

Target replacement for the temporary Kanban store (adapted from `potencia-motion/studio/docs/potencia-mcp-queue-spec.md` to match `potencia-dashboard`'s **Cloudflare D1 / SQLite** conventions).

> **Note:** Once `/api/queue/mcp` is implemented and a dedicated runtime doc (e.g. `docs/queue-mcp.md`) is added, that doc becomes the source of truth for endpoint behavior.

### Endpoint & Transport

- **URL:** `https://dashboard.potenciaapps.com.br/api/queue/mcp`
- **Protocol:** Streamable HTTP, stateless JSON-RPC 2.0 `POST` (`@modelcontextprotocol/sdk`), matching `/api/content/mcp` and `/api/kanban/mcp`.
- **Auth:** Shared `kbn_` Bearer token via `src/lib/mcps/auth.ts`.
- **Responses:** Return `result.structuredContent` (preferred) alongside JSON-encoded text in `result.content`. On failure, set `result.isError: true` with a machine-readable `code` in `structuredContent` (or JSON-RPC `error.data.code`):
  - `VALIDATION_ERROR` (HTTP 400)
  - `NOT_FOUND` (HTTP 404)
  - `CONFLICT` (HTTP 409)

### Data Model — `queue_jobs` (Cloudflare D1 / SQLite)

> The upstream spec in `potencia-motion` writes Postgres types (`jsonb`, `timestamptz`). In `potencia-dashboard` D1, store JSON as `TEXT` (`*_json`) and timestamps as `INTEGER` epoch milliseconds (`unixepoch() * 1000`), matching `0012_ai_content_studio.sql`. Serialize timestamps as **ISO-8601 UTC strings** in the MCP JSON output.

| Column | D1 Type | Nullable | Default | Notes |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `TEXT` | no | `job_<hex>` | Primary key. |
| `queue_name` | `TEXT` | no | `'studio'` | App namespace (e.g. `studio`, `postflow`). |
| `kind` | `TEXT` | no | — | Job type identifier (opaque to queue server). |
| `status` | `TEXT` | no | `'queued'` | `queued` \| `running` \| `done` \| `failed` \| `cancelled`. |
| `priority` | `TEXT` | no | `'medium'` | `low` \| `medium` \| `high` \| `urgent`. |
| `title` | `TEXT` | no | — | Short display title (max 240 chars). |
| `project_slug` | `TEXT` | yes | `NULL` | Optional project slug for filtering. |
| `source` | `TEXT` | no | `'vercel'` | `vercel` \| `local` \| `cli` \| `api` (or `dashboard` if added later). |
| `payload_json` | `TEXT` | no | `'{}'` | Arbitrary JSON object; no 10,000-char limit. |
| `created_at` | `INTEGER` | no | `unixepoch() * 1000` | Epoch ms. |
| `updated_at` | `INTEGER` | no | `unixepoch() * 1000` | Updated on every state change. |
| `claimed_at` | `INTEGER` | yes | `NULL` | Set on claim/takeover; cleared on retry. |
| `claimed_by` | `TEXT` | yes | `NULL` | Worker ID (e.g. `antigravity`); cleared on retry. |
| `completed_at` | `INTEGER` | yes | `NULL` | Set on `done` or `cancelled`; cleared on retry. |
| `attempts` | `INTEGER` | no | `0` | Incremented on each new claim or stale takeover. |
| `result_summary` | `TEXT` | yes | `NULL` | Written on `complete_job` (max 4,000 chars). |
| `artifacts_json` | `TEXT` | yes | `NULL` | JSON array of output paths or URLs written on `complete_job`. |
| `error` | `TEXT` | yes | `NULL` | Written on `fail_job` (max 4,000 chars); cleared on claim/complete/retry. |
| `created_by` | `TEXT` | yes | `NULL` | Optional `REFERENCES user(id) ON DELETE SET NULL` (token owner). |

**Indexes:**
- `(queue_name, status, created_at DESC)` — `list_jobs`
- `(queue_name, project_slug, created_at DESC)` — project-filtered listing
- `(queue_name, priority, created_at ASC) WHERE status = 'queued'` — `claim_next_job`

**Priority rank order** (then oldest `created_at`, then lowest `id`): `urgent` (0) → `high` (1) → `medium` (2) → `low` (3).

### Canonical Job JSON Shape

```json
{
  "id": "job_a1b2c3d4e5",
  "queueName": "studio",
  "kind": "render",
  "status": "queued",
  "priority": "medium",
  "title": "Render Viking Daily Life",
  "projectSlug": "viking-daily-life",
  "source": "vercel",
  "payload": { "kind": "render", "quality": "final" },
  "createdAt": "2026-12-18T14:40:00.000Z",
  "updatedAt": "2026-12-18T14:40:00.000Z",
  "attempts": 0
}
```

Omit or return `null` consistently for unset optional fields (`projectSlug`, `claimedAt`, `claimedBy`, `completedAt`, `resultSummary`, `artifacts`, `error`).

### State Transitions, Staleness & Concurrency

Default `staleAfterMs` is `1800000` (30 minutes). A `running` job is stale when `now - coalesce(claimed_at, updated_at) >= staleAfterMs`.

| Current status | Allowed transitions | Idempotent / conflict rule |
| :--- | :--- | :--- |
| `queued` | `running`, `done`, `failed`, `cancelled` | `retry_job` returns unchanged. |
| `running` | `done`, `failed`, `cancelled`, `queued` (stale only), `running` (same worker or stale takeover) | `claim_job` with same `workerId` returns unchanged (no `attempts` increment). Different `workerId` while fresh → `CONFLICT`. |
| `failed` | `queued`, `done`, `cancelled` | `fail_job` with identical `error` returns unchanged. |
| `cancelled` | `queued` | `cancel_job` returns unchanged. `complete_job` / `fail_job` → `CONFLICT`. |
| `done` | none (terminal) | `complete_job` returns unchanged. `claim_job` / `fail_job` / `retry_job` / `cancel_job` → `CONFLICT`. |

Execute `claim_job` and `claim_next_job` in a single atomic SQL `UPDATE ... RETURNING *` so two concurrent workers cannot claim the same job.

### MCP Tools

| Tool | Required args | Optional args | Output |
| :--- | :--- | :--- | :--- |
| `enqueue_job` | `kind`, `title`, `payload` | `queueName` (`"studio"`), `projectSlug`, `priority` (`"medium"`), `source` (`"vercel"`) | `{ job }` |
| `list_jobs` | — | `queueName`, `status`, `kind`, `projectSlug`, `order` (`"desc"`), `limit` (`100`, max `500`) | `{ jobs, totalMatched }` |
| `get_job` | `id` | — | `{ job }` (`NOT_FOUND` if missing) |
| `claim_job` | `id`, `workerId` (1–120 chars) | `staleAfterMs` (`1800000`) | `{ job }` |
| `claim_next_job` | `workerId` | `queueName`, `kinds` (`string[]`), `staleAfterMs` | `{ job \| null }` |
| `complete_job` | `id`, `summary` (≤ 4000 chars) | `artifacts` (`string[]`) | `{ job }` |
| `fail_job` | `id`, `error` (≤ 4000 chars) | — | `{ job }` |
| `retry_job` | `id` | `staleAfterMs` | `{ job }` |
| `cancel_job` | `id` | — | `{ job }` |
| `get_queue_stats` | — | `queueName` | `{ queueName, counts: { queued, running, done, failed, cancelled, total } }` |

### Studio Payload Schemas (`queueName = "studio"`)

The queue server treats `payload` as opaque JSON. `potencia-motion/studio` validates these seven `kind` variants (`studio/shared/types.ts`):

**Deterministic jobs** (run automatically via `pnpm --dir studio queue run`):
- `create_project`: `{ kind, title, category, formatId?, channelId?, niche?, orientation, projectSlug?, hookText? }`
- `patch`: `{ kind, operations, summary? }`
- `palette`: `{ kind, updates }`
- `rebuild`: `{ kind, chapters? }`

**Agent / render jobs** (claimed and executed locally by an agent or `POTENCIA_AGENT_CMD`):
- `prompt_edit`: `{ kind, scope, targetId, targetLabel, prompt, agentPrompt, operations?, syncToMcp?, editRequestId? }`
- `render`: `{ kind, chapters?, notes?, quality? }`
- `agent_task`: `{ kind, prompt, skillSlug?, targetPath? }`

---

## 7. Local Execution & Queue CLI (`potencia-motion`)

Run from the `potencia-motion` repository root:

```bash
pnpm --dir studio queue status
pnpm --dir studio queue list --status queued
pnpm --dir studio queue run --worker antigravity          # deterministic jobs only
pnpm --dir studio queue claim <id> --worker antigravity   # agent/render jobs
pnpm --dir studio queue complete <id> --summary "..." --artifact "projects/.../renders/out.mp4"
pnpm --dir studio queue fail <id> --error "..."
pnpm --dir studio queue retry <id>
pnpm --dir studio queue cancel <id>
```

Or invoke the `run-studio-queue` skill inside `potencia-motion`.

---

## 8. Building Future Dashboard Features (Playbook)

When implementing a feature in `potencia-dashboard` (e.g. a video management view under `/content` or a dedicated route) that works with Potência Motion:

- **Listing & previewing videos:** Query `content_items` (D1) and stream renders via presigned R2 URLs (`/api/content/media` or existing R2 helpers). If `artifacts` on a completed job holds only a local path (`projects/.../renders/out.mp4`), show it as a non-playable path reference until uploaded to R2.
- **Triggering actions (edit, rebuild, render, new project):** Call the shared queue domain service directly from a Next.js API route / Server Action (same pattern as `src/lib/kanban/service.ts` shared by web REST and MCP) with `queueName: "studio"` and one of the 7 payload kinds above.
- **Tracking progress:** Poll or query `get_queue_stats` for badges and `list_jobs` (filtered by `queueName: "studio"` and optional `projectSlug`) for run history, `attempts`, `claimedBy`, `resultSummary`, and `error`.
- **Retries & cancellations:** Expose `retry_job` (for `failed` / `cancelled` / stale `running`) and `cancel_job` (for `queued` / `running` / `failed`).
- **Clip-anchored feedback:** Continue storing timestamped review comments in `content_review_messages` via `potencia-content`; optionally enqueue a `prompt_edit` or `agent_task` referencing those fix IDs when the user requests a re-render.

---

## 9. Environment Variables (Names Only — `potencia-motion/studio`)

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `PORT` | `4319` | Hono HTTP port. |
| `POTENCIA_MCP_TOKEN` | Reads `kbn_` token from `~/.gemini/antigravity/mcp_config.json` | Auth for Potência MCP servers (server-side only). |
| `POTENCIA_CONTENT_MCP_URL` | `https://dashboard.potenciaapps.com.br/api/content/mcp` | Content Studio MCP endpoint. |
| `POTENCIA_KANBAN_MCP_URL` | Default Kanban MCP endpoint | Temporary queue backing store. |
| `POTENCIA_QUEUE_MCP_URL` | `https://dashboard.potenciaapps.com.br/api/queue/mcp` *(target)* | Native queue MCP endpoint after cutover. |
| `GEMINI_API_KEY` | *(unset)* | Optional Gemini 2.5 Flash scoped JSON patch planning. |
| `POTENCIA_WORKSPACE_ROOT` | Repo root | Override workspace root path. |
| `POTENCIA_QUEUE_MODE` | Auto (`queue` on Vercel, direct locally) | Enqueue vs. direct execution. |
| `POTENCIA_QUEUE_BACKEND` | Auto (Kanban MCP when authenticated, file otherwise) | Override queue storage backend. |
| `POTENCIA_QUEUE_PROJECT_SLUG` | `studio-queue` | Kanban project slug for temporary queue. |
| `POTENCIA_QUEUE_FILE` | `studio/data/job-queue.json` | Local file queue path. |
| `POTENCIA_AGENT_CMD` | *(unset)* | Optional external agent command for agent/render jobs. |

---

## 10. Related Documentation

- `potencia-dashboard`: [kanban-mcp.md](./kanban-mcp.md), [daisy-integration.md](./daisy-integration.md), [leads-mcp.md](./leads-mcp.md), [downloads-mcp.md](./downloads-mcp.md), and `src/lib/mcps/catalog.ts`.
- `potencia-motion`: `README.md`, `STUDIO_CATALOG.md`, `studio/README.md`, `projects/README.md`, `studio/docs/potencia-mcp-queue-spec.md`.
