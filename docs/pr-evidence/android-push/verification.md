# Android Expo push verification

Date: 2026-11-30
Branch: feat/android-expo-push
Base: origin/main (`b8d591c`, includes merged PR 23)

## Commands

```
pnpm test:push
pnpm --filter @potencia/android typecheck
pnpm typecheck
rg useEffect src/lib/push src/app/api/push apps/mobile
adb devices
```

## Results

- `pnpm test:push`: 6 passed (register, DeviceNotRegistered drop, 401, Android token, iOS reject)
- Mobile and root `tsc --noEmit`: pass
- `useEffect` in new mobile/push files: none
- `adb devices`: empty (no Android device in this session)

## Expo Go vs development build

Remote Android push is unavailable in Expo Go from SDK 53. `getExpoPushTokenAsync` needs a development or production build with FCM (`google-services.json` + Expo FCM V1 credential). Local notifications still work in Expo Go.

Physical delivery was not proven here. After `eas credentials` FCM V1 upload and a dev build, sign in, then Account → Send test notification.
