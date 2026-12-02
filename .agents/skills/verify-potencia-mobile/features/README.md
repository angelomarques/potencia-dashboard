# Potencia Mobile verification map

This directory is the maintained source for verifying the user-facing behavior of the Potencia mobile app (`apps/mobile`, Expo Router / React Native). Read this index before driving the app, then use the matching feature file as the recipe.

## Baseline preconditions

- Launch Expo Web at `http://127.0.0.1:$VERIFY_MOBILE_PORT` (default `19006`) via `.agents/skills/verify-potencia-mobile/scripts/launch.sh`.
- Run `.agents/skills/verify-potencia-mobile/scripts/doctor.sh` and require `PASS doctor` before driving any feature.
- Never drive an instance that was not started by this verification run.
- For authenticated features, also launch the Potencia Dashboard API (`VERIFY_PORT=43210 .agents/skills/verify-potencia-dashboard/scripts/launch.sh`), point `EXPO_PUBLIC_API_URL` at it, and provide `VERIFY_EMAIL` + `VERIFY_PASSWORD` (or `E2E_COOKIE_HEADER` + `VERIFY_USER_JSON`).

## Driving conventions

- Start every recipe from the baseline state unless its preconditions say otherwise.
- Drive at mobile viewport (`390x844`, touch enabled) via `.agents/skills/verify-potencia-mobile/scripts/drive.mjs <feature-id>`.
- Prefer `testID` (`data-testid` on web) and visible labels over DOM hierarchy or coordinates.
- Clean up test mutations after verifying persistence. Never remove `.verify-artifacts/` during cleanup.

## Proof and skip reporting

- Capture both the user action and the resulting state, not only the final screen.
- UI proof includes an ARIA snapshot (`aria.txt`), mobile-viewport PNG screenshots, and `report.json`.
- Because Expo Web stands in for native Android, explicitly record native-only capabilities (Expo SecureStore, push token registration, Android emulator networking, native ffmpeg export) as unverified on native unless tested on an Android emulator/device.
- Report any skipped authenticated flow with the attempted command and unmet precondition.

## Feature entry contract

Each feature file starts with an H1 title and one paragraph describing the user-visible behavior. It then uses exactly four H2 sections in this order:

1. `Sub-features` lists short IDs with one line for each behavior.
2. `How to get to it (user POV)` lists every user entry point.
3. `Driving it with verify-potencia-mobile` starts with `Preconditions:` and uses labeled bullets pairing each user action with an exact command and observable result.
4. `Gotchas` lists traps that can waste or invalidate a verification run.

## Features

- [Sign-in shell](./sign-in-shell.md) covers unauthenticated boot, `Potencia` branding, API target subcopy, and credential inputs.
- [Projects home](./projects-home.md) covers the `Projects` tab, metric cards, pending tasks, and opening project boards/flows.
- [Finanças](./financas.md) covers the `Finanças` tab, month/scope filters, and `Visão` / `Lançamentos` / `Orçamento` / `Metas` views.
- [YouTube queue](./youtube-queue.md) covers the `YouTube` tab, adding a channel, and opening a channel's upload queue.
- [Account and push](./account-and-push.md) covers the `Account` tab, signed-in user card, test push notification, and sign-out.
