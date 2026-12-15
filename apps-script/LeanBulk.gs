/**
 * IronLedger — Lean Bulk Engine (Google Apps Script)
 * Pure date, rolling 7-day average, and weekly calorie adjustment logic.
 */

var LEAN_BULK_KCAL_PER_KG_WEEK = 1100; // 7,700 kcal / 7 days

/**
 * Parse a YYYY-MM-DD date string into a UTC Date at midnight (avoids DST drift).
 */
function parseIsoDateUtc(dateStr) {
  if (!dateStr || typeof dateStr !== 'string') return null;
  var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr.trim());
  if (!m) return null;
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
}

/**
 * Format a UTC Date into YYYY-MM-DD.
 */
function formatIsoDateUtc(date) {
  var y = date.getUTCFullYear();
  var m = String(date.getUTCMonth() + 1).padStart(2, '0');
  var d = String(date.getUTCDate()).padStart(2, '0');
  return y + '-' + m + '-' + d;
}

/**
 * Return the Monday (ISO week start, YYYY-MM-DD) for a given YYYY-MM-DD date.
 */
function getIsoWeekStart(dateStr) {
  var dt = parseIsoDateUtc(dateStr);
  if (!dt) return '';
  var day = dt.getUTCDay(); // 0=Sun, 1=Mon, ..., 6=Sat
  var diff = day === 0 ? -6 : 1 - day;
  dt.setUTCDate(dt.getUTCDate() + diff);
  return formatIsoDateUtc(dt);
}

/**
 * Compute trailing 7-day rolling weight averages (inclusive of date and 6 days prior).
 * Input: [{ date: 'YYYY-MM-DD', weight_kg: number, ... }]
 * Returns new array sorted ascending by date with `rolling_7d_avg` populated.
 */
function computeRolling7dAvg(weightEntries) {
  var sorted = (weightEntries || [])
    .filter(function (w) { return w && parseIsoDateUtc(w.date) && isFinite(Number(w.weight_kg)); })
    .slice()
    .sort(function (a, b) { return a.date.localeCompare(b.date); });

  var msPerDay = 86400000;
  var parsedTimes = sorted.map(function (w) { return parseIsoDateUtc(w.date).getTime(); });

  return sorted.map(function (entry, idx) {
    var curMs = parsedTimes[idx];
    var minMs = curMs - 6 * msPerDay;
    var sum = 0;
    var count = 0;
    for (var j = idx; j >= 0; j--) {
      if (parsedTimes[j] < minMs) break;
      sum += Number(sorted[j].weight_kg);
      count++;
    }
    var avg = count > 0 ? Math.round((sum / count) * 100) / 100 : Number(entry.weight_kg);
    return Object.assign({}, entry, {
      weight_kg: Number(entry.weight_kg),
      rolling_7d_avg: avg
    });
  });
}

/**
 * Round a number to the nearest step (e.g. 25 kcal).
 */
function roundToStep(value, step) {
  var s = step || 25;
  return Math.round(value / s) * s;
}

/**
 * Clamp a number between min and max.
 */
function clampNumber(val, minVal, maxVal) {
  return Math.max(minVal, Math.min(maxVal, val));
}

/**
 * Compute weekly lean-bulk summary rows from Weight_Log, Nutrition_Log, and Config.
 *
 * @param {Array} weightLog - [{ date, weight_kg, ... }]
 * @param {Array} nutritionLog - [{ date, calories, protein_g, ... }]
 * @param {Object} config - { target_weekly_gain_kg, target_gain_min_kg, target_gain_max_kg, daily_calories_target, max_weekly_kcal_step, min_weighins_per_week, min_food_days_per_week }
 * @returns {Array} sorted ascending by week_start
 */
function computeWeeklySummaries(weightLog, nutritionLog, config) {
  var cfg = config || {};
  var targetGain = isFinite(Number(cfg.target_weekly_gain_kg)) ? Number(cfg.target_weekly_gain_kg) : 0.15;
  var minGain = isFinite(Number(cfg.target_gain_min_kg)) ? Number(cfg.target_gain_min_kg) : 0.10;
  var maxGain = isFinite(Number(cfg.target_gain_max_kg)) ? Number(cfg.target_gain_max_kg) : 0.20;
  var targetKcal = isFinite(Number(cfg.daily_calories_target)) ? Number(cfg.daily_calories_target) : 2600;
  var maxStep = isFinite(Number(cfg.max_weekly_kcal_step)) ? Number(cfg.max_weekly_kcal_step) : 150;
  var minWeighins = isFinite(Number(cfg.min_weighins_per_week)) ? Number(cfg.min_weighins_per_week) : 4;
  var minFoodDays = isFinite(Number(cfg.min_food_days_per_week)) ? Number(cfg.min_food_days_per_week) : 5;

  var weekMap = {};

  function ensureWeek(weekStart) {
    if (!weekMap[weekStart]) {
      weekMap[weekStart] = {
        week_start: weekStart,
        weights: [],
        dailyNutrition: {}
      };
    }
    return weekMap[weekStart];
  }

  (weightLog || []).forEach(function (entry) {
    if (!entry || !entry.date || !isFinite(Number(entry.weight_kg))) return;
    var ws = getIsoWeekStart(entry.date);
    if (!ws) return;
    ensureWeek(ws).weights.push(Number(entry.weight_kg));
  });

  (nutritionLog || []).forEach(function (meal) {
    if (!meal || !meal.date) return;
    var ws = getIsoWeekStart(meal.date);
    if (!ws) return;
    var wk = ensureWeek(ws);
    if (!wk.dailyNutrition[meal.date]) {
      wk.dailyNutrition[meal.date] = { calories: 0, protein_g: 0 };
    }
    wk.dailyNutrition[meal.date].calories += Number(meal.calories) || 0;
    wk.dailyNutrition[meal.date].protein_g += Number(meal.protein_g) || 0;
  });

  var weekKeys = Object.keys(weekMap).sort();
  var results = [];
  var prevAvgWeight = null;
  var prevWeekMs = null;
  var msPerWeek = 7 * 86400000;

  weekKeys.forEach(function (ws) {
    var wk = weekMap[ws];
    var weighIns = wk.weights.length;
    var avgWeight = weighIns > 0
      ? Math.round((wk.weights.reduce(function (a, b) { return a + b; }, 0) / weighIns) * 100) / 100
      : null;

    var foodDayKeys = Object.keys(wk.dailyNutrition).filter(function (d) {
      return wk.dailyNutrition[d].calories > 0;
    });
    var foodDays = foodDayKeys.length;
    var avgCalories = foodDays > 0
      ? Math.round(foodDayKeys.reduce(function (s, d) { return s + wk.dailyNutrition[d].calories; }, 0) / foodDays)
      : null;
    var avgProtein = foodDays > 0
      ? Math.round((foodDayKeys.reduce(function (s, d) { return s + wk.dailyNutrition[d].protein_g; }, 0) / foodDays) * 10) / 10
      : null;

    var curWeekMs = parseIsoDateUtc(ws).getTime();
    var isConsecutivePrev = prevWeekMs !== null && Math.round((curWeekMs - prevWeekMs) / msPerWeek) === 1;
    var weightDelta = (avgWeight !== null && prevAvgWeight !== null && isConsecutivePrev)
      ? Math.round((avgWeight - prevAvgWeight) * 100) / 100
      : null;

    var status = 'insufficient_data';
    var recommendedKcal = targetKcal;

    if (weighIns >= minWeighins && foodDays >= minFoodDays && weightDelta !== null) {
      if (weightDelta >= minGain && weightDelta <= maxGain) {
        status = 'on_track';
        recommendedKcal = targetKcal;
      } else {
        var rawDelta = (targetGain - weightDelta) * LEAN_BULK_KCAL_PER_KG_WEEK;
        var clamped = clampNumber(rawDelta, -maxStep, maxStep);
        var step = roundToStep(clamped, 25);
        recommendedKcal = Math.max(1200, targetKcal + step);
        if (step > 0) {
          status = 'increase_kcal';
        } else if (step < 0) {
          status = 'decrease_kcal';
        } else {
          status = 'on_track';
        }
      }
    }

    results.push({
      week_start: ws,
      weigh_ins: weighIns,
      avg_weight_kg: avgWeight,
      weight_delta_kg: weightDelta,
      food_days: foodDays,
      avg_calories: avgCalories,
      avg_protein_g: avgProtein,
      target_calories: targetKcal,
      recommended_calories: recommendedKcal,
      status: status
    });

    if (avgWeight !== null) {
      prevAvgWeight = avgWeight;
      prevWeekMs = curWeekMs;
    }
  });

  return results;
}

/**
 * Recompute and persist the Weekly_Summary tab from live sheet data.
 */
function recomputeWeeklySummarySheet() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var config = readConfigMap_(ss);
  var weights = readWeightLog_(ss);
  var nutrition = readNutritionLog_(ss);
  var summaries = computeWeeklySummaries(weights, nutrition, config);

  var sheet = ss.getSheetByName('Weekly_Summary');
  if (!sheet) throw new Error('Weekly_Summary tab not found');

  var lastRow = sheet.getLastRow();
  if (lastRow > 1) {
    sheet.getRange(2, 1, lastRow - 1, 10).clearContent();
  }

  if (summaries.length > 0) {
    var rows = summaries.map(function (s) {
      return [
        s.week_start,
        s.weigh_ins,
        s.avg_weight_kg === null ? '' : s.avg_weight_kg,
        s.weight_delta_kg === null ? '' : s.weight_delta_kg,
        s.food_days,
        s.avg_calories === null ? '' : s.avg_calories,
        s.avg_protein_g === null ? '' : s.avg_protein_g,
        s.target_calories,
        s.recommended_calories,
        s.status
      ];
    });
    sheet.getRange(2, 1, rows.length, 10).setValues(rows);
  }

  return summaries;
}
