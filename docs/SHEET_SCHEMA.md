# Google Sheet Schema & Lean Bulk Math Reference

**Recommended Settings:** Locale `en_US` (dot decimals `.` and comma formula separators `,`), Timezone `Europe/Berlin`.

---

## 1. Tab Schemas

### `Config` (`A:C`)
| Column | Name | Example | Notes |
| :--- | :--- | :--- | :--- |
| A | `key` | `daily_calories_target` | Unique config key |
| B | `value` | `2600` | Config value |
| C | `notes` | `Current daily calorie target (kcal)` | Human description |

Standard rows:
1. `goal_mode` — `lean_bulk` (`lean_bulk`, `cut`, or `maintain`)
2. `target_weekly_gain_kg` — `0.15`
3. `target_gain_min_kg` — `0.10`
4. `target_gain_max_kg` — `0.20`
5. `daily_calories_target` — `2600` (`B6`)
6. `protein_per_kg` — `2.0` (`B7`)
7. `daily_protein_target` — Live formula in **`B8`**:
   ```excel
   =ROUND(IFERROR(INDEX(Weight_Log!B2:B, COUNTA(Weight_Log!B2:B)), 75) * B7, 0)
   ```
   **Never overwrite `B8`!**
8. `max_weekly_kcal_step` — `150`
9. `min_weighins_per_week` — `4`
10. `min_food_days_per_week` — `5`
11. `default_rest_sec` — `120`
12. `ag_chat_url` — `https://antigravity.google` (or your Antigravity Project URL)

---

### `Routines` (`A:H`)
Columns: `routine_id | routine_name | exercise_order | exercise_name | target_sets | target_reps | target_rpe | rest_sec`

- Format `target_reps` (column `F`) as plain text (`@`) so values like `6-8` or `8-10` are not auto-converted into dates.
- Seeded with 4 starter templates: `upper_a` (Upper A), `lower_a` (Lower A), `upper_b` (Upper B), `lower_b` (Lower B).

---

### `Workout_Log` (`A:K`)
Columns: `id | date | timestamp | session_id | routine_name | exercise_name | set_num | weight_kg | reps | rpe | notes`

- `date`: `YYYY-MM-DD` in local timezone (`Europe/Berlin`)
- `timestamp`: ISO-8601 UTC or local timestamp
- `rpe`: `6.0` to `10.0` in `0.5` steps

---

### `Nutrition_Log` (`A:K`)
Columns: `id | date | time | meal_name | calories | protein_g | carbs_g | fat_g | source | confidence | notes`

- `source`: `ag_photo | ag_text | barcode | manual`
- `confidence`: `high | medium | low`

---

### `Weight_Log` (`A:F`)
Columns: `date | weight_kg | fat_pct | source | external_id | rolling_7d_avg`

- **`F1` holds a spilling `BYROW` formula** that computes the trailing 7-day rolling average for every populated row:
  ```excel
  =VSTACK("rolling_7d_avg", BYROW(A2:A, LAMBDA(d, IF(d="", "", ROUND(AVERAGEIFS(B$2:B, A$2:A, ">="&(d-6), A$2:A, "<="&d), 2)))))
  ```
- **Critical Rule:** Only ever write columns `A:E` (5 columns). Never write into column `F`.

---

### `Weekly_Summary` (`A:J`)
Columns: `week_start | weigh_ins | avg_weight_kg | weight_delta_kg | food_days | avg_calories | avg_protein_g | target_calories | recommended_calories | status`

- `week_start`: Monday (`YYYY-MM-DD`, ISO week start)
- `status`: `on_track | increase_kcal | decrease_kcal | insufficient_data`
- Computed exclusively client-side in TypeScript (`web/src/lib/leanBulk.ts`) and persisted back to `Weekly_Summary!A2:J` via the thin Apps Script bridge (`write_weekly_summary`, `log_weight`, or `apply_weekly_adjustment`).

---

## 2. Lean Bulk Calorie Adjustment Algorithm (`web/src/lib/leanBulk.ts`)

Given ISO Monday-to-Sunday weeks:
1. Compute `avg_weight_kg` for each week from `Weight_Log` entries in that week, and `weigh_ins` count.
2. Compute `weight_delta_kg = current_week.avg_weight_kg - prior_week.avg_weight_kg` (requires a prior week with `>= 1` weigh-in).
3. Compute `food_days` (unique dates in `Nutrition_Log` with total `calories > 0` during that week), `avg_calories`, and `avg_protein_g`.
4. **Data Sufficiency Gate:** If `weigh_ins < min_weighins_per_week` (4) OR `food_days < min_food_days_per_week` (5) OR no prior week average exists:
   - `status = "insufficient_data"`
   - `recommended_calories = target_calories` (hold steady).
5. **In-Band Check:** If `target_gain_min_kg <= weight_delta_kg <= target_gain_max_kg` (`+0.10` to `+0.20 kg/wk`):
   - `status = "on_track"`
   - `recommended_calories = target_calories`.
6. **Adjustment Formula:** Using `7,700 kcal / kg` (`1,100 kcal/day` per `1.0 kg/week`):
   - `raw_delta = (target_weekly_gain_kg - weight_delta_kg) * 1100`
   - Clamp `raw_delta` to `[-max_weekly_kcal_step, +max_weekly_kcal_step]` (`±150 kcal/day`)
   - Round to nearest `25 kcal`: `step = Math.round(clamped / 25) * 25`
   - `recommended_calories = target_calories + step`
   - `status = step > 0 ? "increase_kcal" : step < 0 ? "decrease_kcal" : "on_track"`
