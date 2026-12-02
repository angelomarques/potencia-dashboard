# YouTube Manager

Signed-in users manage YouTube channels at `/youtube` and per-channel upload/publish queues at `/youtube/[channelId]`, including R2 uploads, signed-URL inline previews, dry-run publishing, and deleting videos from both D1 and R2.

## Sub-features

- `yt-channels-shell` lists channels and the add-channel form at `/youtube`.
- `yt-channel-detail` shows the channel OAuth status badge and upload form at `/youtube/[channelId]`.
- `yt-upload-pending` uploads a video to R2 and creates a `pending` row with `r2_key`.
- `yt-dry-run-publish` publishes in `dry_run` mode when YouTube OAuth env vars are absent.
- `yt-preview-video` fetches a signed R2 URL and plays it in an inline `<video controls>` element.
- `yt-delete-video` removes both the D1 row and the underlying R2 object.

## How to get to it (user POV)

- Click `YouTube` in the dashboard header bar.
- Navigate directly to `/youtube` or `/youtube/[channelId]`.

## Driving it with verify-potencia-dashboard

Preconditions:

- Dashboard is launched and `doctor.sh` reports `PASS doctor`.
- D1, R2 (`CLOUDFLARE_R2_*`), and `better-auth` env vars are configured, and `E2E_COOKIE_HEADER` (or `VERIFY_EMAIL` + `VERIFY_PASSWORD`) is exported.

- **Drive channels shell.** Run `VERIFY_PORT=43210 .agents/skills/verify-potencia-dashboard/scripts/drive.mjs youtube-manager`. Page loads without redirecting to `/sign-in`, and `youtube.png` + `aria.txt` are written to `.verify-artifacts/potencia-dashboard/<run-id>/youtube-manager/`.
- **Drive video delete E2E.** Run `VERIFY_URL=http://127.0.0.1:43210 pnpm test:e2e:youtube-delete`. Playwright verifies delete removes the video from the queue.
- **Headless D1 + R2 gate (optional).** Run `pnpm prove:youtube` for non-browser R2 upload/delete + D1 consistency checks.

## Gotchas

- Without `YOUTUBE_CLIENT_ID` and `YOUTUBE_CLIENT_SECRET`, publishing stays in `dry_run` mode and never touches the YouTube Data API.
- Deleting a video must remove both the D1 record and the R2 object; verify both sides rather than trusting only the UI row disappearing.
