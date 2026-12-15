# Apps Script Backend & Withings Setup (~5 Minutes)

## 1. Paste the Backend Code into Google Sheets

1. Open your **Fitness & Lean Bulk Tracker** Google Sheet.
2. Go to **Extensions → Apps Script**.
3. In **Project Settings** (gear icon), check **"Show `appsscript.json` manifest file in editor"**.
4. Replace `appsscript.json` with the contents of `apps-script/appsscript.json`.
5. Replace `Code.gs` with `apps-script/Code.gs`.
6. Click **+** next to Files → **Script** and create:
   - `LeanBulk.gs` (paste `apps-script/LeanBulk.gs`)
   - `Withings.gs` (paste `apps-script/Withings.gs`)
7. Save all files (`Ctrl+S` / `Cmd+S`).

---

## 2. Deploy the JSON Web App & Generate API Secret

1. Click **Deploy → New deployment**.
2. Type: **Web app**.
   - **Description:** `IronLedger API v1`
   - **Execute as:** `Me`
   - **Who has access:** `Anyone`
3. Click **Deploy**, authorize the requested scopes, and copy the **Web app URL** (`https://script.google.com/macros/s/.../exec`).
4. In **Project Settings → Script Properties**, add:
   - `WEB_APP_URL` = your Web app URL from step 3.
5. Reload your Google Sheet, click the new **`🏋️ Fitness Tracker → Generate / Show API Secret`** menu item, and copy your `API_SECRET`.

> **Updating code later:** Use **Deploy → Manage deployments → Edit (pencil) → New version → Deploy** so your Web App URL stays identical.

---

## 3. Connect Your Withings Scale (Free Developer App)

1. Sign in at [developer.withings.com](https://developer.withings.com/) and create a new **Withings Public Cloud** application:
   - **Application Name:** `IronLedger Personal`
   - **Callback URI:** `<YOUR_WEB_APP_URL>?action=withings_callback`
2. Copy your **Client ID** and **Consumer Secret**.
3. In Apps Script **Project Settings → Script Properties**, add:
   - `WITHINGS_CLIENT_ID`
   - `WITHINGS_CLIENT_SECRET`
4. Back in your Google Sheet, run in order from **`🏋️ Fitness Tracker`**:
   1. **Connect Withings** → click **Authorize Withings** and approve `user.metrics`.
   2. **Backfill All Withings History** → imports your full scale weight & body-fat history into `Weight_Log!A:E`.
   3. **Install Daily Sync Trigger (10:00)** → automatically pulls morning weigh-ins every day around 10:00 `Europe/Berlin`.

---

## 4. Connect the PWA on Your Phone

1. Open your deployed IronLedger PWA URL.
2. Go to **Settings**, paste your **Web App URL** and **API Secret Token**, switch **Demo Mode** off, and tap **Save & Sync Now**.
3. Use your browser menu (**Add to Home Screen** / **Install App**) to install IronLedger as a standalone app.
