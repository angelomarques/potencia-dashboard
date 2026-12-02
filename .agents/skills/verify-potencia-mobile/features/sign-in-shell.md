# Sign-in shell

Unauthenticated users opening the Potencia mobile app land on the Sign In screen showing the Potencia logo, heading, configured API base URL, `Email` and `Password` fields, and `Sign in` button.

## Sub-features

- `mobile-signin-render` displays the `Potencia` heading, API URL subcopy, `Email` input, `Password` input, and `Sign in` button.
- `mobile-signin-input` accepts email and password text in the two inputs and enables the `Sign in` button.

## How to get to it (user POV)

- Open the app with no persisted session (`localStorage` empty on web, or fresh install on Android).
- Sign out from the `Account` tab.

## Driving it with verify-potencia-mobile

Preconditions:

- Expo Web is launched via `VERIFY_MOBILE_PORT=19006 .agents/skills/verify-potencia-mobile/scripts/launch.sh`.
- `VERIFY_MOBILE_PORT=19006 .agents/skills/verify-potencia-mobile/scripts/doctor.sh` prints `PASS doctor`.

- **Drive sign-in shell.** Run `VERIFY_MOBILE_PORT=19006 .agents/skills/verify-potencia-mobile/scripts/drive.mjs sign-in-shell`. The `Potencia` heading, `Email`, `Password`, and `Sign in` controls render at `390x844`, and filling both inputs updates their values without page errors.
- **Inspect proof artifacts.** Check `.verify-artifacts/potencia-mobile/<run-id>/sign-in-shell/report.json`, `aria.txt`, `before.png`, and `after.png`. `report.json` has `"passed": true` and screenshots show the form before and after input.

## Gotchas

- First load compiles the Expo Web Metro bundle on demand, which can take 10–30 seconds; allow sufficient timeout before assuming the screen is blank.
- Expo Web stores sessions in `localStorage` (`potencia.session.cookie`, `potencia.session.user`), whereas Android uses `expo-secure-store`.
