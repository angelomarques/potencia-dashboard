# YouTube queue

Signed-in users open the `YouTube` tab to create channels (`Channel name`, optional `Handle`) and open per-channel upload/publish queues (`/channel/[channelId]`).

## Sub-features

- `mobile-yt-list` lists YouTube channels with handle, `token_status` badge, and `Open queue` action.
- `mobile-yt-create` creates a new channel via `Channel name` + `Add channel` (`POST /api/youtube/channels`).
- `mobile-yt-queue` navigates to `/channel/[channelId]` when tapping a channel card.

## How to get to it (user POV)

- Tap `YouTube` in the bottom tab bar.

## Driving it with verify-potencia-mobile

Preconditions:

- Expo Web is running and `doctor.sh` passes with `REQUIRE_API=1`.
- Dashboard API has the YouTube migration applied and auth credentials are exported.

- **Drive YouTube tab.** Run `VERIFY_MOBILE_PORT=19006 .agents/skills/verify-potencia-mobile/scripts/drive.mjs youtube-queue`. The driver opens the `YouTube` tab, verifies `Channel name` input renders, and saves `youtube.png`, `aria.txt`, and `report.json`.

## Gotchas

- `Add channel` stays disabled until `Channel name` contains non-whitespace characters.
- Clean up any test channels created during mutation proofs after verifying persistence.
