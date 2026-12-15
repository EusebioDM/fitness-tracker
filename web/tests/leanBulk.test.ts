import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { FitnessConfig, NutritionEntry, WeightEntry } from '../src/types/fitness.ts';
import {
  computeE1RM,
  computeRolling7dAvg,
  computeWeeklySummaries,
  getIsoWeekStart,
} from '../src/lib/leanBulk.ts';

const defaultCfg: FitnessConfig = {
  goal_mode: 'lean_bulk',
  target_weekly_gain_kg: 0.15,
  target_gain_min_kg: 0.10,
  target_gain_max_kg: 0.20,
  daily_calories_target: 2600,
  protein_per_kg: 2.0,
  daily_protein_target: 152,
  max_weekly_kcal_step: 150,
  min_weighins_per_week: 4,
  min_food_days_per_week: 5,
  default_rest_sec: 120,
  ag_chat_url: '',
};

function makeWeekWeights(mondayStr: string, weights: number[]): WeightEntry[] {
  const start = new Date(`${mondayStr}T00:00:00Z`);
  return weights.map((w, i) => ({
    date: new Date(start.getTime() + i * 86400000).toISOString().slice(0, 10),
    weight_kg: w,
    fat_pct: null,
    source: 'withings',
    external_id: '',
    rolling_7d_avg: null,
  }));
}

function makeWeekNutrition(
  mondayStr: string,
  days: number,
  kcal: number,
  protein = 155,
): NutritionEntry[] {
  const out: NutritionEntry[] = [];
  const start = new Date(`${mondayStr}T00:00:00Z`);
  for (let i = 0; i < days; i++) {
    const d = new Date(start.getTime() + i * 86400000).toISOString().slice(0, 10);
    out.push({
      id: `m_${d}`,
      date: d,
      time: '12:00',
      meal_name: 'Daily Meals',
      calories: kcal,
      protein_g: protein,
      carbs_g: 280,
      fat_g: 75,
      source: 'manual',
      confidence: 'high',
      notes: '',
    });
  }
  return out;
}

describe('getIsoWeekStart', () => {
  it('returns Monday for a mid-week date', () => {
    assert.equal(getIsoWeekStart('2026-12-16'), '2026-12-14'); // Wed -> Mon
  });

  it('returns Monday for a Sunday date', () => {
    assert.equal(getIsoWeekStart('2026-12-20'), '2026-12-14'); // Sun -> Mon
  });

  it('returns the same day for a Monday date', () => {
    assert.equal(getIsoWeekStart('2026-12-14'), '2026-12-14');
  });
});

describe('computeRolling7dAvg', () => {
  it('computes trailing 7-day window and sorts entries ascending by date', () => {
    const input: WeightEntry[] = [
      { date: '2026-12-03', weight_kg: 76.0, fat_pct: null, source: 'manual', external_id: '', rolling_7d_avg: null },
      { date: '2026-12-01', weight_kg: 75.0, fat_pct: null, source: 'manual', external_id: '', rolling_7d_avg: null },
      { date: '2026-12-02', weight_kg: 75.5, fat_pct: null, source: 'manual', external_id: '', rolling_7d_avg: null },
      // 8 days after Dec 1 -> only Dec 3 & Dec 9 fall in the 7-day window (Dec 3..Dec 9 inclusive)
      { date: '2026-12-09', weight_kg: 77.0, fat_pct: null, source: 'manual', external_id: '', rolling_7d_avg: null },
    ];
    const res = computeRolling7dAvg(input);
    assert.equal(res.length, 4);
    assert.equal(res[0].date, '2026-12-01');
    assert.equal(res[0].rolling_7d_avg, 75.0);
    assert.equal(res[1].date, '2026-12-02');
    assert.equal(res[1].rolling_7d_avg, 75.25);
    assert.equal(res[2].date, '2026-12-03');
    assert.equal(res[2].rolling_7d_avg, 75.5);
    assert.equal(res[3].date, '2026-12-09');
    assert.equal(res[3].rolling_7d_avg, 76.5);
  });
});

describe('computeE1RM', () => {
  it('computes standard Epley estimated 1RM and handles invalid inputs', () => {
    assert.equal(computeE1RM(100, 5), 116.7);
    assert.equal(computeE1RM(100, 1), 100);
    assert.equal(computeE1RM(0, 5), 0);
    assert.equal(computeE1RM(100, 0), 0);
  });

  it('adjusts estimated 1RM for RPE (RIR clamped to [0, 4])', () => {
    // 100 kg x 5 @ RPE 8 -> 2 RIR -> effective 7 reps -> 100 * (1 + 7/30) = 123.3
    assert.equal(computeE1RM(100, 5, 8), 123.3);
    // RPE 10 -> 0 RIR -> same as standard Epley
    assert.equal(computeE1RM(100, 5, 10), 116.7);
    // RPE 5 -> 5 RIR clamped to 4 RIR -> effective 9 reps -> 100 * (1 + 9/30) = 130
    assert.equal(computeE1RM(100, 5, 5), 130);
  });
});

describe('computeWeeklySummaries', () => {
  it('marks the first week as insufficient_data because no prior week delta exists', () => {
    const weights = makeWeekWeights('2026-11-30', [75.0, 75.1, 75.0, 75.1, 75.0]);
    const food = makeWeekNutrition('2026-11-30', 6, 2600);
    const res = computeWeeklySummaries(weights, food, defaultCfg);
    assert.equal(res.length, 1);
    assert.equal(res[0].status, 'insufficient_data');
    assert.equal(res[0].weight_delta_kg, null);
    assert.equal(res[0].recommended_calories, 2600);
  });

  it('marks week on_track when weekly gain is inside [+0.10, +0.20] kg/week', () => {
    const weights = [
      ...makeWeekWeights('2026-11-30', [75.0, 75.0, 75.0, 75.0]),
      ...makeWeekWeights('2026-12-07', [75.15, 75.15, 75.15, 75.15]),
    ];
    const food = [
      ...makeWeekNutrition('2026-11-30', 5, 2600),
      ...makeWeekNutrition('2026-12-07', 5, 2600),
    ];
    const res = computeWeeklySummaries(weights, food, defaultCfg);
    assert.equal(res[1].weight_delta_kg, 0.15);
    assert.equal(res[1].status, 'on_track');
    assert.equal(res[1].recommended_calories, 2600);
  });

  it('recommends increase_kcal clamped to +150 kcal when gaining too slowly', () => {
    const weights = [
      ...makeWeekWeights('2026-11-30', [75.0, 75.0, 75.0, 75.0]),
      ...makeWeekWeights('2026-12-07', [75.0, 75.0, 75.0, 75.0]),
    ];
    const food = [
      ...makeWeekNutrition('2026-11-30', 6, 2600),
      ...makeWeekNutrition('2026-12-07', 6, 2600),
    ];
    const res = computeWeeklySummaries(weights, food, defaultCfg);
    // (0.15 - 0.00) * 1100 = 165 -> clamped to 150 -> 2750
    assert.equal(res[1].status, 'increase_kcal');
    assert.equal(res[1].recommended_calories, 2750);
  });

  it('rounds increase_kcal to the nearest 25 kcal when under the clamp', () => {
    const weights = [
      ...makeWeekWeights('2026-11-30', [75.0, 75.0, 75.0, 75.0]),
      ...makeWeekWeights('2026-12-07', [75.08, 75.08, 75.08, 75.08]),
    ];
    const food = makeWeekNutrition('2026-12-07', 5, 2600);
    const res = computeWeeklySummaries(weights, food, defaultCfg);
    // (0.15 - 0.08) * 1100 = 77 -> rounded to nearest 25 = 75 -> 2675
    assert.equal(res[1].status, 'increase_kcal');
    assert.equal(res[1].recommended_calories, 2675);
  });

  it('recommends decrease_kcal clamped to -150 kcal when gaining too fast', () => {
    const weights = [
      ...makeWeekWeights('2026-11-30', [75.0, 75.0, 75.0, 75.0]),
      ...makeWeekWeights('2026-12-07', [75.35, 75.35, 75.35, 75.35]),
    ];
    const food = makeWeekNutrition('2026-12-07', 6, 2650);
    const res = computeWeeklySummaries(weights, food, defaultCfg);
    // (0.15 - 0.35) * 1100 = -220 -> clamped to -150 -> 2450
    assert.equal(res[1].status, 'decrease_kcal');
    assert.equal(res[1].recommended_calories, 2450);
  });

  it('gates adjustment as insufficient_data when weigh-ins < 4', () => {
    const weights = [
      ...makeWeekWeights('2026-11-30', [75.0, 75.0, 75.0, 75.0]),
      ...makeWeekWeights('2026-12-07', [75.5, 75.5, 75.5]), // only 3 weigh-ins
    ];
    const food = makeWeekNutrition('2026-12-07', 6, 2600);
    const res = computeWeeklySummaries(weights, food, defaultCfg);
    assert.equal(res[1].weigh_ins, 3);
    assert.equal(res[1].status, 'insufficient_data');
    assert.equal(res[1].recommended_calories, 2600);
  });

  it('gates adjustment as insufficient_data when food days < 5', () => {
    const weights = [
      ...makeWeekWeights('2026-11-30', [75.0, 75.0, 75.0, 75.0]),
      ...makeWeekWeights('2026-12-07', [75.5, 75.5, 75.5, 75.5]),
    ];
    const food = makeWeekNutrition('2026-12-07', 4, 2600); // only 4 food days
    const res = computeWeeklySummaries(weights, food, defaultCfg);
    assert.equal(res[1].food_days, 4);
    assert.equal(res[1].status, 'insufficient_data');
    assert.equal(res[1].recommended_calories, 2600);
  });

  it('does not produce a false delta across non-consecutive week gaps', () => {
    const weights = [
      ...makeWeekWeights('2026-11-16', [75.0, 75.0, 75.0, 75.0]),
      ...makeWeekWeights('2026-12-07', [76.0, 76.0, 76.0, 76.0]),
    ];
    const food = makeWeekNutrition('2026-12-07', 6, 2600);
    const res = computeWeeklySummaries(weights, food, defaultCfg);
    assert.equal(res[1].weight_delta_kg, null);
    assert.equal(res[1].status, 'insufficient_data');
  });

  it('supports 0 target gain for maintain mode without falling back to lean-bulk defaults', () => {
    const maintainCfg: FitnessConfig = {
      ...defaultCfg,
      goal_mode: 'maintain',
      target_weekly_gain_kg: 0,
      target_gain_min_kg: -0.05,
      target_gain_max_kg: 0.05,
      daily_calories_target: 2400,
    };
    const weights = [
      ...makeWeekWeights('2026-11-30', [75.0, 75.0, 75.0, 75.0]),
      ...makeWeekWeights('2026-12-07', [75.02, 75.02, 75.02, 75.02]),
      ...makeWeekWeights('2026-12-14', [75.22, 75.22, 75.22, 75.22]),
    ];
    const food = [
      ...makeWeekNutrition('2026-12-07', 5, 2400),
      ...makeWeekNutrition('2026-12-14', 5, 2400),
    ];
    const res = computeWeeklySummaries(weights, food, maintainCfg);
    // Week 2: +0.02 kg inside [-0.05, +0.05] -> on_track
    assert.equal(res[1].status, 'on_track');
    assert.equal(res[1].recommended_calories, 2400);
    // Week 3: +0.20 kg -> (0 - 0.20) * 1100 = -220 -> clamped -150 -> 2250
    assert.equal(res[2].status, 'decrease_kcal');
    assert.equal(res[2].recommended_calories, 2250);
  });

  it('supports negative target gain for cut mode and enforces 1200 kcal floor', () => {
    const cutCfg: FitnessConfig = {
      ...defaultCfg,
      goal_mode: 'cut',
      target_weekly_gain_kg: -0.35,
      target_gain_min_kg: -0.45,
      target_gain_max_kg: -0.25,
      daily_calories_target: 2100,
    };
    const weights = [
      ...makeWeekWeights('2026-11-30', [78.0, 78.0, 78.0, 78.0]),
      ...makeWeekWeights('2026-12-07', [77.65, 77.65, 77.65, 77.65]), // -0.35 -> on_track
      ...makeWeekWeights('2026-12-14', [77.55, 77.55, 77.55, 77.55]), // -0.10 -> too slow -> decrease_kcal
      ...makeWeekWeights('2026-12-21', [76.95, 76.95, 76.95, 76.95]), // -0.60 -> too fast -> increase_kcal
    ];
    const food = [
      ...makeWeekNutrition('2026-12-07', 6, 2100),
      ...makeWeekNutrition('2026-12-14', 6, 2100),
      ...makeWeekNutrition('2026-12-21', 6, 2100),
    ];
    const res = computeWeeklySummaries(weights, food, cutCfg);
    assert.equal(res[1].weight_delta_kg, -0.35);
    assert.equal(res[1].status, 'on_track');
    assert.equal(res[1].recommended_calories, 2100);

    // (-0.35 - (-0.10)) * 1100 = -275 -> clamped -150 -> 1950
    assert.equal(res[2].status, 'decrease_kcal');
    assert.equal(res[2].recommended_calories, 1950);

    // (-0.35 - (-0.60)) * 1100 = +275 -> clamped +150 -> 2250
    assert.equal(res[3].status, 'increase_kcal');
    assert.equal(res[3].recommended_calories, 2250);

    // Verify 1200 kcal safety floor
    const floorRes = computeWeeklySummaries(
      [
        ...makeWeekWeights('2026-11-30', [78.0, 78.0, 78.0, 78.0]),
        ...makeWeekWeights('2026-12-07', [78.0, 78.0, 78.0, 78.0]),
      ],
      makeWeekNutrition('2026-12-07', 6, 1250),
      { ...cutCfg, daily_calories_target: 1250 },
    );
    assert.equal(floorRes[1].recommended_calories, 1200);
  });
});
