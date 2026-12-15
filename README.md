# IronLedger — Fitness & Lean Bulk Tracker

A self-hosted, **\$0/month** progressive web app (PWA) for strength training (RPE-based), daily nutrition logging, Withings scale sync, and automated lean-bulk calorie coaching — backed by a single **Google Sheet** and **Google Apps Script**.

## Architecture

| Layer | Technology | Hosting / Cost |
| :--- | :--- | :--- |
| **Mobile PWA** (`web/`) | React 19, TypeScript, Vite 6, Tailwind CSS v4, `lucide-react` | GitHub Pages (\$0/mo) |
| **API & Sync Engine** (`apps-script/`) | Google Apps Script (bound to your Sheet) | Google Workspace (\$0/mo) |
| **Database** | Google Sheets (6 structured tabs) | Google Drive (\$0/mo) |
| **Scale Integration** | Withings OAuth2 v2 directly in Apps Script (daily trigger + backfill) | Withings Developer API (\$0/mo) |
| **Barcode Scanning** | Native `BarcodeDetector` + manual EAN + Open Food Facts v2 | Open Food Facts (\$0/mo) |
| **Food Photo Logging** | `track-food` Antigravity skill (instant log-immediately UX) | Included |

## Key Features

- **Lean Bulk Engine:** 7-day rolling weight averages targeting `+0.10` to `+0.20 kg/week` (center `+0.15 kg/wk`), `7,700 kcal/kg` energy balance, `±150 kcal/day` weekly clamp, gated on `>= 4` weigh-ins and `>= 5` food days/week.
- **Gym-Ready Workout Logger:** Active session persisted in `localStorage` (survives tab switches or app reloads), RPE `6.0–10.0` in `0.5` steps, `"Last time"` cues per exercise, timestamp-based screen-lock-safe rest timer with Wake Lock + Web Audio chime + vibration, exercise history modal with e1RM/volume chart, and full routine editor.
- **Offline-First Sync:** Caches all data locally and queues mutations (`log_workout_sets`, `log_nutrition`, `log_weight`, `save_routines`, etc.) when offline in the gym, auto-flushing when connectivity returns.
- **Demo Mode:** Ships with a realistic 3-week dataset so you can explore the full app immediately before connecting your Google Apps Script URL.

## Quick Start

### 1. Local Development
```bash
cd web
npm install
npm run dev
```

### 2. Run Backend Logic Tests
```bash
node apps-script/test_logic.mjs
```

### 3. Deploy Backend & Connect Withings
See [apps-script/SETUP.md](apps-script/SETUP.md) for the 5-minute Apps Script & Withings OAuth2 setup guide, and [docs/SHEET_SCHEMA.md](docs/SHEET_SCHEMA.md) for the exact 6-tab Google Sheet schema.

### 4. Connect PWA
Open the deployed GitHub Pages URL on your phone → **Settings** → paste your **Apps Script Web App URL** and **API Secret Token** → toggle **Demo Mode** off → **Save & Sync Now**, then **Add to Home Screen**.
