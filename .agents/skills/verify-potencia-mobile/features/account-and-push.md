# Account and push

Signed-in users open the `Account` tab to inspect their signed-in identity and API URL, trigger a test push notification (`POST /api/push/test`), or sign out.

## Sub-features

- `mobile-account-info` renders user name, email, and `API <EXPO_PUBLIC_API_URL>`.
- `mobile-account-test-push` triggers `Send test notification` and displays either the sent count or the no-token message.
- `mobile-account-signout` taps `Sign out`, clears stored session state, and returns to `/sign-in`.

## How to get to it (user POV)

- Tap `Account` in the bottom tab bar.

## Driving it with verify-potencia-mobile

Preconditions:

- Expo Web is running and `doctor.sh` passes with `REQUIRE_API=1`.
- Auth credentials are exported.

- **Drive Account tab.** Run `VERIFY_MOBILE_PORT=19006 .agents/skills/verify-potencia-mobile/scripts/drive.mjs account-and-push`. The driver opens `Account`, verifies `Send test notification` is visible, and saves `account.png`, `aria.txt`, and `report.json`.
- **Verify Android launcher icons.** Run `pnpm --filter @potencia/android exec playwright test e2e/launcher-icon.spec.ts`. All launcher icon assertions pass.

## Gotchas

- Expo push token registration only runs on native Android development builds (not Expo Web or Expo Go); clicking `Send test notification` from Expo Web will report `No Android Expo token yet. Use a development build, not Expo Go.` unless an Android device is already registered.
