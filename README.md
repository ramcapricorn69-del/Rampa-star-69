# DirectSMS Hub & RamChat

Lightweight Next.js 15 + PostgreSQL one-way messaging hub (`DirectSMS Owner Console`) with two completely separate, shrunk Android APK starters designed to live in separate GitHub repos if preferred.

## Projects
- **Web Backend & Owner Console** (`/`, `/directsms`, `/api/directsms/*`) — Next.js 15 + PostgreSQL
- **`/android-owner`** — Ultra-light standalone **Owner APK** (`INTERNET` only, opens your hosted URL)
- **`/android-directsms`** — Ultra-light standalone **RamChat Message APK** (offline UI + `ROLE_SMS` ready, R8 shrunk, connects only to your Owner hosted URL)

## Workflows (No PC Needed)
- `.github/workflows/build-owner-apk.yml` — builds `DirectSMS-Owner-APK` (`app-release.apk`) using `OWNER_APP_URL`
- `.github/workflows/build-ramchat-apk.yml` — builds `RamChat-APK` (`app-release.apk`) using `RAMCHAT_API_BASE_URL` (and optional `GOOGLE_SERVICES_JSON` secret)

## Environment Variables
Copy `.env.example` to `.env.local` (or set them in your hosting provider):
- `DATABASE_URL` (or `POSTGRES_URL` / `NEON_DATABASE_URL`) — PostgreSQL connection string (tables auto-create on first request, or run `db/directsms-schema.sql`).
- `DIRECTSMS_COMPANY_NAME` — Optional default sender name on the server. Editable anytime inside the Owner Console and resettable to the server default.
- `DIRECTSMS_OWNER_PIN` — Recommended owner login passcode (if omitted, first visitor sets it once).
- `DIRECTSMS_SESSION_SECRET` — Optional 16+ char secret for HMAC session tokens.
- `FCM_SERVICE_ACCOUNT_KEY` — Optional Firebase service account JSON (raw or base64) for FCM HTTP v1 push notifications.

## Run Locally
```bash
npm install
npm run build
npm start
```
