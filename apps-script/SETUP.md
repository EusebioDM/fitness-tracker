# Apps Script Auto-Deploy (`clasp` + GitHub Actions) & Withings Setup

IronLedger uses a **thin Google Apps Script bridge** (`appsscript.json`, `Code.gs`, `Withings.gs`) for Sheet I/O and Withings OAuth2. All lean-bulk math lives exclusively in TypeScript inside `web/`.

With a **1-time `clasp` + GitHub Secrets setup (~3 minutes)**, you never have to copy-paste `.gs` files into the Apps Script editor again — every push to `apps-script/**` on `main` (or manual workflow run) automatically tests, pushes, and updates your live Web App deployment **in place without ever changing its URL**.

---

## 1. Enable the Apps Script API & Copy Your Script ID

1. Visit [script.google.com/home/usersettings](https://script.google.com/home/usersettings) and toggle **Google Apps Script API** **ON**.
2. Open your **Fitness & Lean Bulk Tracker** Google Sheet.
3. Click **Extensions → Apps Script**.
4. Open **Project Settings** (gear icon on the left) and copy the **Script ID**.

---

## 2. Authenticate `clasp` Once Locally

On your computer (with Node.js installed), run:

```bash
npx --yes @google/clasp@2.4.2 login
```

Sign in with the Google account that owns your Sheet. This writes your OAuth credentials to `~/.clasprc.json`.

Print its contents so you can copy them into GitHub Secrets in the next step:

```bash
cat ~/.clasprc.json
```

> **Security:** Never commit `.clasprc.json` or `.clasp.json` to git (both are listed in `.gitignore`).

---

## 3. Add GitHub Actions Secrets (1-Time)

In your GitHub repository, go to **Settings → Secrets and variables → Actions → New repository secret** and add:

| Secret Name | Value |
| :--- | :--- |
| `CLASP_CLASPRC_JSON` | Full JSON contents of your `~/.clasprc.json` from Step 2 |
| `APPS_SCRIPT_ID` | Your **Script ID** from Step 1 |
| `APPS_SCRIPT_DEPLOYMENT_ID` | *(Add in Step 5 after creating your first Web App deployment)* |

> **Note:** Until `CLASP_CLASPRC_JSON` and `APPS_SCRIPT_ID` are set, the workflow runs unit tests and exits gracefully with a notice instead of failing CI.

---

## 4. Push the Apps Script Files Automatically

1. In GitHub, open the **Actions** tab → **Deploy Apps Script Backend** → click **Run workflow** (`main`).
2. `clasp` automatically pushes **only** `appsscript.json`, `Code.gs`, and `Withings.gs` (controlled by `apps-script/.claspignore`).

---

## 5. Create the Initial Web App Deployment & Lock Its URL

1. Back in your Google Sheet's **Extensions → Apps Script** tab, refresh the page — `Code.gs` and `Withings.gs` are already there.
2. Click **Deploy → New deployment**.
3. Select type **Web app**:
   - **Description:** `IronLedger API`
   - **Execute as:** `Me`
   - **Who has access:** `Anyone`
4. Click **Deploy**, authorize the requested scopes, and copy BOTH values shown:
   - **Web app URL** (`https://script.google.com/macros/s/.../exec`)
   - **Deployment ID** (`AKfycb...`)
5. Save your **Web app URL** in Apps Script **Project Settings → Script Properties**:
   - Key: `WEB_APP_URL`
   - Value: your Web app URL
6. Save your **Deployment ID** as the GitHub Secret `APPS_SCRIPT_DEPLOYMENT_ID` (from Step 3).
   - From now on, every push to `apps-script/**` on `main` automatically runs `clasp push --force` and `clasp deploy -i "$APPS_SCRIPT_DEPLOYMENT_ID"` — updating your live Web App **without changing its URL**.
7. Configure your API secret (and link your Sheet if standalone):
   - **Standalone Apps Script project** (created at `script.google.com` instead of via Sheet **Extensions → Apps Script**): in **Project Settings → Script Properties**, add `SPREADSHEET_ID` (the Sheet ID from `docs.google.com/spreadsheets/d/<SPREADSHEET_ID>/edit`) and `API_SECRET` (any strong random token, e.g. `il_...`). No Google Sheets custom menu is required.
   - **Container-bound project** (opened via Sheet **Extensions → Apps Script**): reload your Google Sheet, click **`🏋️ Fitness Tracker → Generate / Show API Secret`**, and copy your `API_SECRET`.

---

## 6. Connect Your Withings Scale (Free Developer App)

1. Sign in at [developer.withings.com](https://developer.withings.com/) and create a **Withings Public Cloud** application:
   - **Application Name:** `IronLedger Personal`
   - **Callback URI:** `<YOUR_WEB_APP_URL>?action=withings_callback`
2. Copy your **Client ID** and **Consumer Secret**.
3. In Apps Script **Project Settings → Script Properties**, add:
   - `WITHINGS_CLIENT_ID`
   - `WITHINGS_CLIENT_SECRET`
4. Open your IronLedger PWA **Settings** tab (after connecting your Web App URL and API Secret in Step 7) and use the **Withings Scale Sync** card in order *(container-bound users can also use the Google Sheet **`🏋️ Fitness Tracker`** menu)*:
   1. **Connect Withings** → opens the standalone authorization page; click **Authorize Withings** and approve `user.metrics`.
   2. **Backfill All** → imports your full scale weight & body-fat history into `Weight_Log!A:E` (leaving `F:F` untouched for the `BYROW` formula).
   3. **Enable 10:00 Daily Sync** → installs the daily trigger to pull morning weigh-ins every day around 10:00 `Europe/Berlin`.

---

## 7. Connect the PWA on Your Phone

1. Open your deployed IronLedger PWA URL.
2. Go to **Settings**, paste your **Web App URL** and **API Secret Token**, toggle **Demo Mode** off, and tap **Save & Sync Now**.
3. Use your browser menu (**Add to Home Screen** / **Install App**) to install IronLedger as a standalone app.

---

## Optional: Pushing Manually from Your Laptop

If you ever want to push locally without waiting for GitHub Actions:

```bash
cp apps-script/.clasp.json.example apps-script/.clasp.json
# Edit apps-script/.clasp.json and insert your Script ID (file is gitignored)
cd apps-script
npx --yes @google/clasp@2.4.2 push --force
```
