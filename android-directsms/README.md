# RamChat Android App — Phone-Only Build Guide (No PC Needed)

You do **not** need a PC or Android Studio to build the APK.

## 1. Push to a new GitHub repo
Push this project to your new GitHub repository.

## 2. Set your backend URL (from your phone browser)
1. Deploy the web backend to **Vercel** (free) + **Neon Postgres** (free) to get your `https://your-app.vercel.app` link.
2. In your GitHub repo: **Settings → Secrets and variables → Actions → Variables → New repository variable**
   - Name: `RAMCHAT_API_BASE_URL`
   - Value: `https://your-app.vercel.app`
3. *(Optional, for background wake-up push notifications)* In **Secrets**, add `GOOGLE_SERVICES_JSON` with the contents of your Firebase `google-services.json`.

## 3. Build & download RamChat.apk
1. On GitHub, tap the **Actions** tab → **Build RamChat APK** → **Run workflow**.
2. Wait ~2 minutes for the green checkmark.
3. Scroll down to **Artifacts** → download **RamChat-APK** (`.zip`).
4. Extract `app-release.apk` (R8-shrunk for smallest size) on your phone and tap it to **Install**.

## Minimal Permissions (Play-Protect Friendly)
- `INTERNET` — connects to your hosted API
- `ACCESS_NETWORK_STATE` & `RECEIVE_BOOT_COMPLETED` — silent system permissions so background sync runs after phone reboot or when internet returns
- Optional `ROLE_SMS` (`READ_SMS`, `RECEIVE_SMS`, `SEND_SMS`, `RECEIVE_MMS`) — required only if you want messages delivered into the phone's system SMS inbox
