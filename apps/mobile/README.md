# Potencia Android

Expo app that uses the existing Next.js dashboard as its API. It does not have its own database or auth server.

## Run

From the repo root, with the web API already running (`pnpm dev`):

```bash
cp apps/mobile/.env.example apps/mobile/.env.local
# Android emulator: EXPO_PUBLIC_API_URL=http://10.0.2.2:3000
# Physical device:  EXPO_PUBLIC_API_URL=http://<your-lan-ip>:3000
# Production:       EXPO_PUBLIC_API_URL=https://dashboard.potenciaapps.com.br

pnpm android
```

Then open the project in Expo Go on an Android device/emulator, or press `a` in the Expo CLI.

Sign in with the same email/password as the web dashboard.

## What it covers

- Session against `POST /api/auth/sign-in/email` and cookie-backed `get-session`
- Kanban board via `GET /api/boards/:slug`, `POST /api/cards`, move, delete
- YouTube channels/queue via `/api/youtube/*`

Help Center and Daisy Studio stay on the web app (no equivalent public JSON API for those UIs).
