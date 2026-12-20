# DirectSMS Owner APK (Standalone)

Ultra-light Android wrapper that opens your hosted **DirectSMS Owner Console** (`https://your-app.vercel.app`).

- **Only permission:** `INTERNET` (no SMS, no notifications, no overlay, no accessibility).
- **Zero extra libraries** — smallest possible APK size with R8 shrinking enabled.
- Can live in its own separate GitHub repo alongside your hosted web backend.

## Build on GitHub Actions (No PC Needed)
1. In GitHub repo **Settings → Secrets and variables → Actions → Variables**, add:
   - `OWNER_APP_URL` = `https://your-app.vercel.app`
2. Tap **Actions → Build Owner APK → Run workflow**.
3. Download `DirectSMS-Owner-APK` and install `app-release.apk`.
