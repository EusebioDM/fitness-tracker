import type {
  FitnessConfig,
  NutritionEntry,
  WeeklyStatus,
  WeeklySummaryRow,
  WeightEntry,
} from '../types/fitness';

export const KCAL_PER_KG_WEEK = 1100; // 7,700 kcal / 7 days

/**
 * Local YYYY-MM-DD formatted in Europe/Berlin (falls back to local browser time).
 */
export function getLocalDateStr(date: Date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Berlin',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date);
    const y = parts.find((p) => p.type === 'year')?.value;
    const m = parts.find((p) => p.type === 'month')?.value;
    const d = parts.find((p) => p.type === 'day')?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    // Fallback below
  }
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Local HH:mm in Europe/Berlin.
 */
export function getLocalTimeStr(date: Date = new Date()): string {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/Berlin',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(date);
  } catch {
    return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  }
}

export function parseIsoDateUtc(dateStr: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr.trim());
  if (!m) return null;
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
}

export function formatIsoDateUtc(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getIsoWeekStart(dateStr: string): string {
  const dt = parseIsoDateUtc(dateStr);
  if (!dt) return '';
  const day = dt.getUTCDay();
  const diff = day === 0 ? -6 : 1 - day;
  dt.setUTCDate(dt.getUTCDate() + diff);
  return formatIsoDateUtc(dt);
}

/**
 * Epley estimated 1RM (kg), optionally factoring in RPE (reps in reserve).
 */
export function computeE1RM(weightKg: number, reps: number, rpe?: number): number {
  if (!isFinite(weightKg) || !isFinite(reps) || weightKg <= 0 || reps <= 0) return 0;
  const rir = rpe !== undefined && isFinite(rpe) ? Math.max(0, Math.min(4, 10 - rpe)) : 0;
  const effectiveReps = reps + rir;
  if (effectiveReps <= 1) return Math.round(weightKg * 10) / 10;
  return Math.round(weightKg * (1 + effectiveReps / 30) * 10) / 10;
}

/**
 * Trailing 7-day rolling weight averages (matches LeanBulk.gs 1:1).
 */
export function computeRolling7dAvg(entries: WeightEntry[]): WeightEntry[] {
  const sorted = entries
    .filter((w) => w.date && parseIsoDateUtc(w.date) && isFinite(w.weight_kg))
    .slice()
    .sort((a, b) => a.date.localeCompare(b.date));

  const msPerDay = 86400000;
  const times = sorted.map((w) => parseIsoDateUtc(w.date)!.getTime());

  return sorted.map((entry, idx) => {
    const curMs = times[idx];
    const minMs = curMs - 6 * msPerDay;
    let sum = 0;
    let count = 0;
    for (let j = idx; j >= 0; j--) {
      if (times[j] < minMs) break;
      sum += sorted[j].weight_kg;
      count++;
    }
    const avg = count > 0 ? Math.round((sum / count) * 100) / 100 : entry.weight_kg;
    return { ...entry, rolling_7d_avg: avg };
  });
}

function roundToStep(value: number, step = 25): number {
  return Math.round(value / step) * step;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

/**
 * Client-side weekly lean-bulk summary preview (matches LeanBulk.gs 1:1).
 */
export function computeWeeklySummaries(
  weightLog: WeightEntry[],
  nutritionLog: NutritionEntry[],
  config: FitnessConfig,
): WeeklySummaryRow[] {
  const numOr = (val: unknown, fallback: number): number => {
    const n = Number(val);
    return Number.isFinite(n) ? n : fallback;
  };
  const targetGain = numOr(config.target_weekly_gain_kg, 0.15);
  const minGain = numOr(config.target_gain_min_kg, 0.10);
  const maxGain = numOr(config.target_gain_max_kg, 0.20);
  const targetKcal = numOr(config.daily_calories_target, 2600);
  const maxStep = numOr(config.max_weekly_kcal_step, 150);
  const minWeighins = numOr(config.min_weighins_per_week, 4);
  const minFoodDays = numOr(config.min_food_days_per_week, 5);

  const weekMap = new Map<
    string,
    {
      week_start: string;
      weights: number[];
      dailyNutrition: Map<string, { calories: number; protein_g: number }>;
    }
  >();

  const ensureWeek = (ws: string) => {
    let wk = weekMap.get(ws);
    if (!wk) {
      wk = { week_start: ws, weights: [], dailyNutrition: new Map() };
      weekMap.set(ws, wk);
    }
    return wk;
  };

  for (const w of weightLog) {
    if (!w.date || !isFinite(w.weight_kg)) continue;
    const ws = getIsoWeekStart(w.date);
    if (ws) ensureWeek(ws).weights.push(w.weight_kg);
  }

  for (const m of nutritionLog) {
    if (!m.date) continue;
    const ws = getIsoWeekStart(m.date);
    if (!ws) continue;
    const wk = ensureWeek(ws);
    const prev = wk.dailyNutrition.get(m.date) ?? { calories: 0, protein_g: 0 };
    prev.calories += Number(m.calories) || 0;
    prev.protein_g += Number(m.protein_g) || 0;
    wk.dailyNutrition.set(m.date, prev);
  }

  const sortedWeeks = Array.from(weekMap.keys()).sort();
  const out: WeeklySummaryRow[] = [];
  let prevAvgWeight: number | null = null;
  let prevWeekMs: number | null = null;
  const msPerWeek = 7 * 86400000;

  for (const ws of sortedWeeks) {
    const wk = weekMap.get(ws)!;
    const weighIns = wk.weights.length;
    const avgWeight =
      weighIns > 0
        ? Math.round((wk.weights.reduce((a, b) => a + b, 0) / weighIns) * 100) / 100
        : null;

    const validFoodDays = Array.from(wk.dailyNutrition.values()).filter((d) => d.calories > 0);
    const foodDays = validFoodDays.length;
    const avgCalories =
      foodDays > 0
        ? Math.round(validFoodDays.reduce((s, d) => s + d.calories, 0) / foodDays)
        : null;
    const avgProtein =
      foodDays > 0
        ? Math.round((validFoodDays.reduce((s, d) => s + d.protein_g, 0) / foodDays) * 10) / 10
        : null;

    const curWeekMs = parseIsoDateUtc(ws)!.getTime();
    const isConsecutive =
      prevWeekMs !== null && Math.round((curWeekMs - prevWeekMs) / msPerWeek) === 1;
    const weightDelta =
      avgWeight !== null && prevAvgWeight !== null && isConsecutive
        ? Math.round((avgWeight - prevAvgWeight) * 100) / 100
        : null;

    let status: WeeklyStatus = 'insufficient_data';
    let recommendedKcal = targetKcal;

    if (weighIns >= minWeighins && foodDays >= minFoodDays && weightDelta !== null) {
      if (weightDelta >= minGain && weightDelta <= maxGain) {
        status = 'on_track';
        recommendedKcal = targetKcal;
      } else {
        const rawDelta = (targetGain - weightDelta) * KCAL_PER_KG_WEEK;
        const step = roundToStep(clamp(rawDelta, -maxStep, maxStep), 25);
        recommendedKcal = Math.max(1200, targetKcal + step);
        if (step > 0) status = 'increase_kcal';
        else if (step < 0) status = 'decrease_kcal';
        else status = 'on_track';
      }
    }

    out.push({
      week_start: ws,
      weigh_ins: weighIns,
      avg_weight_kg: avgWeight,
      weight_delta_kg: weightDelta,
      food_days: foodDays,
      avg_calories: avgCalories,
      avg_protein_g: avgProtein,
      target_calories: targetKcal,
      recommended_calories: recommendedKcal,
      status,
    });

    if (avgWeight !== null) {
      prevAvgWeight = avgWeight;
      prevWeekMs = curWeekMs;
    }
  }

  return out;
}

export function formatShortDate(dateStr: string): string {
  const dt = parseIsoDateUtc(dateStr);
  if (!dt) return dateStr;
  return dt.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
}
