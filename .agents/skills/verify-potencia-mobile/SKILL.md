---
name: verify-potencia-mobile
description: Verify the Potencia mobile app (apps/mobile — Expo Router / React Native: sign-in, Projects home, Finanças, YouTube queue, Account & push) by launching an isolated Expo Web instance and driving it at mobile viewport with Playwright Chromium, plus Android launcher-icon checks. Use when proving mobile UI or flow changes work end-to-end.
---

# Verify Potencia Mobile

Scripted end-to-end verification for `@potencia/android` (`apps/mobile`, Expo SDK 58 + Expo Router + React Native Web). Because `apps/mobile` has no backend of its own and talks to the Next.js dashboard API (`EXPO_PUBLIC_API_URL`), anonymous flows verify standalone while authenticated flows pair with a running Potencia Dashboard instance.

## Launch

Start an isolated Expo Web dev server (default port `19006`; override with `VERIFY_MOBILE_PORT` to run side-by-side instances):

```bash
VERIFY_MOBILE_PORT=19006 .agents/skills/verify-potencia-mobile/scripts/launch.sh
```

- Uses `EXPO_PUBLIC_API_URL` (defaults to `http://127.0.0.1:43210` if unset, or reads `apps/mobile/.env.local` if present).
- Runs `CI=1 pnpm --filter @potencia/android exec expo start --web --port "$VERIFY_MOBILE_PORT"` inside its own process group.
- Readiness: polls `http://127.0.0.1:$VERIFY_MOBILE_PORT/` until HTTP `200` with rendered Expo HTML (`id="root"`).
- State is stored in `.agents/skills/verify-potencia-mobile/.run-$VERIFY_MOBILE_PORT/`.
- Native Android note: for native-only behaviors (Expo push token registration, SecureStore, Android emulator networking via `http://10.0.2.2:3000`, native ffmpeg export), boot an AVD (`emulator -avd Medium_Phone_API_36.1`) and run `pnpm android`. Expo Web is the primary scripted harness and covers all shared React Native screens and routing.

## Doctor

Run this read-only health check before driving features or whenever a run looks off:

```bash
VERIFY_MOBILE_PORT=19006 .agents/skills/verify-potencia-mobile/scripts/doctor.sh
```

Verifies:
1. The PID recorded in `.run-$VERIFY_MOBILE_PORT/state.env` is alive (refuses to drive an instance this run did not start).
2. `GET http://127.0.0.1:$VERIFY_MOBILE_PORT/` returns HTTP `200`.
3. Reports whether `EXPO_PUBLIC_API_URL` is reachable (set `REQUIRE_API=1` to fail doctor if the API is down).

## Drive

Read [features/README.md](./features/README.md) first, then drive mapped features at a mobile viewport (`390x844`) using the Playwright Chromium driver:

```bash
VERIFY_MOBILE_PORT=19006 .agents/skills/verify-potencia-mobile/scripts/drive.mjs sign-in-shell
```

Supported feature IDs:
- `sign-in-shell` (no backend auth required — verifies Sign In screen renders `Potencia` heading, API URL subcopy, `Email`/`Password` inputs, and button enablement on input)
- `projects-home` (requires auth + live API — verifies Projects tab, metric cards, pending tasks, and project cards)
- `financas` (requires auth + live API — verifies Finanças tab, `testID="finance-title"`, scope pills, and `Visão`/`Lançamentos`/`Orçamento`/`Metas` tabs)
- `youtube-queue` (requires auth + live API — verifies YouTube tab, add-channel form, and channel queue list)
- `account-and-push` (requires auth + live API — verifies Account tab, signed-in identity, and `Send test notification` / `Sign out` controls)

For Android launcher icon verification, also run:

```bash
pnpm --filter @potencia/android exec playwright test e2e/launcher-icon.spec.ts
```

Prefer stable handles: `data-testid` (mapped from React Native `testID`, e.g., `finance-title`, `finance-scope`, `finance-tab-lancamentos`), visible labels (`Email`, `Password`, `Sign in`), and tab titles (`Projects`, `Finanças`, `YouTube`, `Account`).

## Evidence

Proof artifacts are written to:

```text
.verify-artifacts/potencia-mobile/<VERIFY_RUN_ID>/<feature>/
```

Each drive writes:
- `before.png` / `after.png` (mobile `390x844` screenshots)
- `aria.txt` — Playwright ARIA accessibility snapshot
- `report.json` — feature ID, URL, viewport, checks, console errors, page errors, and timestamp

Proof standards:
- Exercise the real rendered React Native Web UI at mobile dimensions (`390x844`), not unit mocks.
- Capture both the user action and the resulting UI state.
- When proving in Expo Web as a stand-in for native Android, explicitly note native-only steps (SecureStore, push token registration, native ffmpeg) as unverified on native until checked on an emulator/device.
- Never report a skipped authenticated journey as verified; report the unmet precondition (`EXPO_PUBLIC_API_URL` / credentials).

## Cleanup

Tear down only the Expo process started by this run:

```bash
VERIFY_MOBILE_PORT=19006 .agents/skills/verify-potencia-mobile/scripts/cleanup.sh
```

- Kills only the PID (and child process group) recorded in `.run-$VERIFY_MOBILE_PORT/state.env`. Never kills by process name.
- Removes `.run-$VERIFY_MOBILE_PORT/` scratch state.
- **Never deletes `.verify-artifacts/`** — proof artifacts survive teardown.

## Helpers

All scripts are executable (`chmod +x`):
- `.agents/skills/verify-potencia-mobile/scripts/launch.sh` — start isolated Expo Web dev server and wait for readiness
- `.agents/skills/verify-potencia-mobile/scripts/doctor.sh` — read-only health and ownership check
- `.agents/skills/verify-potencia-mobile/scripts/drive.mjs <feature-id>` — Playwright Chromium mobile-viewport driver that captures proof artifacts
- `.agents/skills/verify-potencia-mobile/scripts/cleanup.sh` — stop the launched Expo server and remove scratch state
