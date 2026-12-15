---
name: track-food
description: Log meals from food photos, nutrition labels, or text descriptions immediately to the user's Fitness & Lean Bulk Tracker Google Sheet, edit or remove logged meals, log daily body weight, check daily calorie/protein totals, and provide data-backed lean-bulk and workout/RPE coaching.
---
# Track Food & Lean Bulk Coach (Public Template)

> Replace `<YOUR_SPREADSHEET_ID>` below with your own Google Sheet ID before installing into Antigravity.

## Live Spreadsheet Reference

- **Spreadsheet Title:** Fitness & Lean Bulk Tracker
- **Spreadsheet ID:** `<YOUR_SPREADSHEET_ID>`
- **Spreadsheet URL:** `https://docs.google.com/spreadsheets/d/<YOUR_SPREADSHEET_ID>/edit`
- **Timezone:** `Europe/Berlin`
- **Locale:** `en_US` (dot decimals `.` — never comma decimals)

### Tab Schemas (Exact Column Order)

| Tab | Columns | Notes |
| --- | --- | --- |
| `Config` | `A:C` — `key \| value \| notes` | `B6` = `daily_calories_target`, `B8` = live formula (**never overwrite `B8`**) |
| `Routines` | `A:H` — `routine_id \| routine_name \| exercise_order \| exercise_name \| target_sets \| target_reps \| target_rpe \| rest_sec` | 4-day Upper/Lower starter templates |
| `Workout_Log` | `A:K` — `id \| date \| timestamp \| session_id \| routine_name \| exercise_name \| set_num \| weight_kg \| reps \| rpe \| notes` | Per-set lifting history |
| `Nutrition_Log` | `A:K` — `id \| date \| time \| meal_name \| calories \| protein_g \| carbs_g \| fat_g \| source \| confidence \| notes` | Primary meal log (11 columns) |
| `Weight_Log` | `A:F` — `date \| weight_kg \| fat_pct \| source \| external_id \| rolling_7d_avg` | **`F1` holds a spilling `BYROW` formula — ONLY write columns `A:E`!** |
| `Weekly_Summary` | `A:J` — `week_start \| weigh_ins \| avg_weight_kg \| weight_delta_kg \| food_days \| avg_calories \| avg_protein_g \| target_calories \| recommended_calories \| status` | Weekly lean-bulk rollup |

## Core UX Rule: Log Immediately

Do **not** ask for confirmation before logging a meal or weigh-in. Estimate conservatively, append immediately via `gsheets`, read today's totals vs `Config` targets, and reply with an ingredient table, running daily totals, and a 1-line invitation to adjust or delete.

## Critical `gsheets` Escaping Rules

1. Escape every literal comma inside a cell value with `\,` (prefer `;` in `notes`).
2. Never put `|` inside cell text (`gsheets` splits rows on `|`).
3. Always use dot decimals (`76.4`, `42.5`).
4. Always use `Europe/Berlin` local date (`YYYY-MM-DD`) and time (`HH:MM`).
5. Never touch `Config!B8` or `Weight_Log!F:F`.
