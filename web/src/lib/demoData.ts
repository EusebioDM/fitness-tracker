import type {
  BootstrapData,
  FitnessConfig,
  NutritionEntry,
  RoutineExercise,
  WeightEntry,
  WorkoutSetLog,
} from '../types/fitness';
import {
  computeRolling7dAvg,
  computeWeeklySummaries,
  formatIsoDateUtc,
  getLocalDateStr,
  parseIsoDateUtc,
} from './leanBulk';

export const STARTER_ROUTINES: RoutineExercise[] = [
  // Upper A
  { routine_id: 'upper_a', routine_name: 'Upper A', exercise_order: 1, exercise_name: 'Incline Dumbbell Press', target_sets: 3, target_reps: '8-10', target_rpe: 8.0, rest_sec: 150 },
  { routine_id: 'upper_a', routine_name: 'Upper A', exercise_order: 2, exercise_name: 'Weighted Pull-Ups', target_sets: 3, target_reps: '6-8', target_rpe: 8.0, rest_sec: 150 },
  { routine_id: 'upper_a', routine_name: 'Upper A', exercise_order: 3, exercise_name: 'Flat Barbell Bench Press', target_sets: 3, target_reps: '6-8', target_rpe: 8.0, rest_sec: 150 },
  { routine_id: 'upper_a', routine_name: 'Upper A', exercise_order: 4, exercise_name: 'Chest-Supported Row', target_sets: 3, target_reps: '8-10', target_rpe: 8.0, rest_sec: 120 },
  { routine_id: 'upper_a', routine_name: 'Upper A', exercise_order: 5, exercise_name: 'Cable Lateral Raises', target_sets: 3, target_reps: '12-15', target_rpe: 8.0, rest_sec: 90 },
  // Lower A
  { routine_id: 'lower_a', routine_name: 'Lower A', exercise_order: 1, exercise_name: 'Barbell Back Squat', target_sets: 3, target_reps: '6-8', target_rpe: 8.0, rest_sec: 150 },
  { routine_id: 'lower_a', routine_name: 'Lower A', exercise_order: 2, exercise_name: 'Romanian Deadlift', target_sets: 3, target_reps: '8-10', target_rpe: 8.0, rest_sec: 150 },
  { routine_id: 'lower_a', routine_name: 'Lower A', exercise_order: 3, exercise_name: 'Bulgarian Split Squat', target_sets: 3, target_reps: '8-10', target_rpe: 8.0, rest_sec: 120 },
  { routine_id: 'lower_a', routine_name: 'Lower A', exercise_order: 4, exercise_name: 'Seated Leg Curl', target_sets: 3, target_reps: '10-12', target_rpe: 8.0, rest_sec: 90 },
  { routine_id: 'lower_a', routine_name: 'Lower A', exercise_order: 5, exercise_name: 'Standing Calf Raise', target_sets: 4, target_reps: '10-12', target_rpe: 8.0, rest_sec: 90 },
  // Upper B
  { routine_id: 'upper_b', routine_name: 'Upper B', exercise_order: 1, exercise_name: 'Overhead Barbell Press', target_sets: 3, target_reps: '6-8', target_rpe: 8.0, rest_sec: 150 },
  { routine_id: 'upper_b', routine_name: 'Upper B', exercise_order: 2, exercise_name: 'Lat Pulldown', target_sets: 3, target_reps: '8-10', target_rpe: 8.0, rest_sec: 120 },
  { routine_id: 'upper_b', routine_name: 'Upper B', exercise_order: 3, exercise_name: 'Seated Cable Row', target_sets: 3, target_reps: '10-12', target_rpe: 8.0, rest_sec: 120 },
  { routine_id: 'upper_b', routine_name: 'Upper B', exercise_order: 4, exercise_name: 'Incline Dumbbell Curl', target_sets: 3, target_reps: '10-12', target_rpe: 8.0, rest_sec: 90 },
  { routine_id: 'upper_b', routine_name: 'Upper B', exercise_order: 5, exercise_name: 'Overhead Cable Tricep Extension', target_sets: 3, target_reps: '10-12', target_rpe: 8.0, rest_sec: 90 },
  // Lower B
  { routine_id: 'lower_b', routine_name: 'Lower B', exercise_order: 1, exercise_name: 'Conventional Deadlift', target_sets: 3, target_reps: '5-6', target_rpe: 8.0, rest_sec: 150 },
  { routine_id: 'lower_b', routine_name: 'Lower B', exercise_order: 2, exercise_name: 'Leg Press', target_sets: 3, target_reps: '10-12', target_rpe: 8.0, rest_sec: 120 },
  { routine_id: 'lower_b', routine_name: 'Lower B', exercise_order: 3, exercise_name: 'Lying Leg Curl', target_sets: 3, target_reps: '10-12', target_rpe: 8.0, rest_sec: 90 },
  { routine_id: 'lower_b', routine_name: 'Lower B', exercise_order: 4, exercise_name: 'Leg Extension', target_sets: 3, target_reps: '10-12', target_rpe: 8.0, rest_sec: 90 },
  { routine_id: 'lower_b', routine_name: 'Lower B', exercise_order: 5, exercise_name: 'Hanging Leg Raise', target_sets: 3, target_reps: '10-15', target_rpe: 8.0, rest_sec: 90 },
];

function shiftDate(baseIso: string, deltaDays: number): string {
  const dt = parseIsoDateUtc(baseIso)!;
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return formatIsoDateUtc(dt);
}

export function buildDemoBootstrap(): BootstrapData {
  const today = getLocalDateStr();

  const config: FitnessConfig = {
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
    ag_chat_url: 'https://antigravity.google',
  };

  // 21-day realistic lean-bulk weight series (trending gently +0.06 kg/wk -> triggers subtle +100 kcal suggestion!)
  const rawWeights: Array<[number, number, number]> = [
    [-20, 75.6, 14.3],
    [-19, 75.5, 14.2],
    [-18, 75.7, 14.3],
    [-16, 75.6, 14.2],
    [-15, 75.8, 14.3],
    [-13, 75.7, 14.2],
    [-12, 75.8, 14.2],
    [-11, 75.6, 14.1],
    [-10, 75.9, 14.2],
    [-8, 75.8, 14.2],
    [-7, 75.8, 14.2],
    [-6, 75.9, 14.1],
    [-5, 75.8, 14.1],
    [-4, 76.0, 14.2],
    [-3, 75.9, 14.1],
    [-2, 75.9, 14.1],
    [-1, 76.0, 14.2],
    [0, 76.1, 14.1],
  ];

  const weightLog: WeightEntry[] = computeRolling7dAvg(
    rawWeights.map(([offset, wt, fat], idx) => ({
      date: shiftDate(today, offset),
      weight_kg: wt,
      fat_pct: fat,
      source: 'withings',
      external_id: `withings_demo_${idx + 1}`,
      rolling_7d_avg: null,
    })),
  );

  // 20 days of realistic nutrition history + today's meals in progress
  const nutritionRecent: NutritionEntry[] = [];
  for (let offset = -20; offset <= -1; offset++) {
    const d = shiftDate(today, offset);
    if (offset === -17 || offset === -9) continue; // realistic 6/7 days logged
    const jitter = ((offset * 37) % 120) - 40;
    nutritionRecent.push(
      {
        id: `demo_m_${d}_1`,
        date: d,
        time: '08:20',
        meal_name: 'Skyr Protein Oats & Berries',
        calories: 590,
        protein_g: 46,
        carbs_g: 74,
        fat_g: 11,
        source: 'ag_photo',
        confidence: 'high',
        notes: '250g Skyr; 70g oats; 25g whey; 80g blueberries',
      },
      {
        id: `demo_m_${d}_2`,
        date: d,
        time: '13:10',
        meal_name: 'Chicken Jasmine Rice Bowl',
        calories: 780 + Math.round(jitter / 2),
        protein_g: 58,
        carbs_g: 92,
        fat_g: 18,
        source: 'ag_photo',
        confidence: 'medium',
        notes: '190g grilled chicken breast; 240g cooked jasmine rice; broccoli; 10g olive oil',
      },
      {
        id: `demo_m_${d}_3`,
        date: d,
        time: '19:45',
        meal_name: 'Salmon Pasta & Avocado Salad',
        calories: 1210 + Math.round(jitter / 2),
        protein_g: 54,
        carbs_g: 128,
        fat_g: 46,
        source: 'ag_text',
        confidence: 'medium',
        notes: '180g salmon fillet; 140g dry pasta; olive oil & greens',
      },
    );
  }

  const nutritionToday: NutritionEntry[] = [
    {
      id: `demo_today_1`,
      date: today,
      time: '08:15',
      meal_name: 'High-Protein Skyr Oats',
      calories: 615,
      protein_g: 48,
      carbs_g: 76,
      fat_g: 12,
      source: 'ag_photo',
      confidence: 'high',
      notes: '250g Skyr; 75g rolled oats; 30g vanilla whey; 60g blueberries',
    },
    {
      id: `demo_today_2`,
      date: today,
      time: '13:05',
      meal_name: 'Turkey Breast Rice & Edamame',
      calories: 745,
      protein_g: 56,
      carbs_g: 88,
      fat_g: 17,
      source: 'ag_photo',
      confidence: 'medium',
      notes: '180g cooked turkey; 220g basmati rice; 80g edamame; 10g sesame oil',
    },
    {
      id: `demo_today_3`,
      date: today,
      time: '16:20',
      meal_name: 'ESN Designer Bar (Hazelnut)',
      calories: 218,
      protein_g: 15,
      carbs_g: 18,
      fat_g: 9.5,
      source: 'barcode',
      confidence: 'high',
      notes: 'Scanned via Open Food Facts (EAN 4260654141840)',
    },
  ];

  nutritionRecent.push(...nutritionToday);

  // Recent workouts across 3 weeks for rich history charts & "Last time" cues
  const recentWorkouts: WorkoutSetLog[] = [];
  let setSeq = 1;
  const pushSession = (
    offset: number,
    routineName: string,
    exercises: Array<{ name: string; sets: Array<[number, number, number]> }>,
  ) => {
    const d = shiftDate(today, offset);
    const sid = `sess_demo_${d}_${routineName.toLowerCase().replace(/\s+/g, '_')}`;
    for (const ex of exercises) {
      ex.sets.forEach(([wt, reps, rpe], idx) => {
        recentWorkouts.push({
          id: `demo_set_${setSeq++}`,
          date: d,
          timestamp: `${d}T18:${String(10 + idx * 4).padStart(2, '0')}:00.000Z`,
          session_id: sid,
          routine_name: routineName,
          exercise_name: ex.name,
          set_num: idx + 1,
          weight_kg: wt,
          reps,
          rpe,
          notes: '',
        });
      });
    }
  };

  pushSession(-14, 'Upper A', [
    { name: 'Incline Dumbbell Press', sets: [[28, 9, 7.5], [28, 9, 8.0], [28, 8, 8.5]] },
    { name: 'Weighted Pull-Ups', sets: [[10, 8, 7.5], [10, 7, 8.0], [10, 7, 8.5]] },
    { name: 'Flat Barbell Bench Press', sets: [[77.5, 7, 8.0], [77.5, 7, 8.0], [77.5, 6, 8.5]] },
    { name: 'Chest-Supported Row', sets: [[50, 10, 8.0], [50, 9, 8.0], [50, 9, 8.5]] },
    { name: 'Cable Lateral Raises', sets: [[10, 14, 8.0], [10, 13, 8.0], [10, 12, 8.5]] },
  ]);

  pushSession(-12, 'Lower A', [
    { name: 'Barbell Back Squat', sets: [[95, 7, 7.5], [95, 7, 8.0], [95, 6, 8.5]] },
    { name: 'Romanian Deadlift', sets: [[85, 9, 7.5], [85, 9, 8.0], [85, 8, 8.0]] },
    { name: 'Bulgarian Split Squat', sets: [[20, 9, 8.0], [20, 9, 8.0], [20, 8, 8.5]] },
    { name: 'Seated Leg Curl', sets: [[55, 11, 8.0], [55, 11, 8.0], [55, 10, 8.5]] },
    { name: 'Standing Calf Raise', sets: [[65, 12, 8.0], [65, 11, 8.0], [65, 11, 8.5], [65, 10, 8.5]] },
  ]);

  pushSession(-7, 'Upper A', [
    { name: 'Incline Dumbbell Press', sets: [[30, 9, 8.0], [30, 8, 8.0], [30, 8, 8.5]] },
    { name: 'Weighted Pull-Ups', sets: [[12.5, 7, 8.0], [12.5, 7, 8.0], [12.5, 6, 8.5]] },
    { name: 'Flat Barbell Bench Press', sets: [[80, 7, 8.0], [80, 7, 8.5], [80, 6, 8.5]] },
    { name: 'Chest-Supported Row', sets: [[52.5, 10, 8.0], [52.5, 9, 8.0], [52.5, 9, 8.5]] },
    { name: 'Cable Lateral Raises', sets: [[10, 15, 8.0], [10, 14, 8.0], [10, 13, 8.5]] },
  ]);

  pushSession(-5, 'Lower A', [
    { name: 'Barbell Back Squat', sets: [[97.5, 7, 8.0], [97.5, 7, 8.0], [97.5, 7, 8.5]] },
    { name: 'Romanian Deadlift', sets: [[87.5, 9, 8.0], [87.5, 9, 8.0], [87.5, 9, 8.5]] },
    { name: 'Bulgarian Split Squat', sets: [[22, 9, 8.0], [22, 9, 8.0], [22, 8, 8.5]] },
    { name: 'Seated Leg Curl', sets: [[57.5, 11, 8.0], [57.5, 11, 8.5], [57.5, 10, 8.5]] },
    { name: 'Standing Calf Raise', sets: [[67.5, 12, 8.0], [67.5, 12, 8.0], [67.5, 11, 8.5], [67.5, 11, 8.5]] },
  ]);

  pushSession(-2, 'Upper A', [
    { name: 'Incline Dumbbell Press', sets: [[30, 10, 8.0], [30, 9, 8.0], [30, 9, 8.5]] },
    { name: 'Weighted Pull-Ups', sets: [[12.5, 8, 8.0], [12.5, 7, 8.0], [12.5, 7, 8.5]] },
    { name: 'Flat Barbell Bench Press', sets: [[80, 8, 8.0], [80, 7, 8.0], [80, 7, 8.5]] },
    { name: 'Chest-Supported Row', sets: [[55, 9, 8.0], [55, 9, 8.0], [55, 8, 8.5]] },
    { name: 'Cable Lateral Raises', sets: [[12.5, 13, 8.0], [12.5, 12, 8.0], [12.5, 12, 8.5]] },
  ]);

  pushSession(-1, 'Upper B', [
    { name: 'Overhead Barbell Press', sets: [[52.5, 7, 8.0], [52.5, 7, 8.0], [52.5, 6, 8.5]] },
    { name: 'Lat Pulldown', sets: [[65, 10, 8.0], [65, 9, 8.0], [65, 9, 8.5]] },
    { name: 'Seated Cable Row', sets: [[62.5, 11, 8.0], [62.5, 10, 8.0], [62.5, 10, 8.5]] },
    { name: 'Incline Dumbbell Curl', sets: [[14, 11, 8.0], [14, 11, 8.5], [14, 10, 8.5]] },
    { name: 'Overhead Cable Tricep Extension', sets: [[27.5, 12, 8.0], [27.5, 11, 8.0], [27.5, 11, 8.5]] },
  ]);

  const lastExerciseSets: Record<string, WorkoutSetLog[]> = {};
  const byEx = new Map<string, WorkoutSetLog[]>();
  for (const s of recentWorkouts) {
    const arr = byEx.get(s.exercise_name) ?? [];
    arr.push(s);
    byEx.set(s.exercise_name, arr);
  }
  for (const [ex, list] of byEx.entries()) {
    const sorted = list.slice().sort((a, b) => b.date.localeCompare(a.date));
    const latestSession = sorted[0].session_id;
    lastExerciseSets[ex] = sorted
      .filter((s) => s.session_id === latestSession)
      .sort((a, b) => a.set_num - b.set_num);
  }

  const weeklySummary = computeWeeklySummaries(weightLog, nutritionRecent, config);

  return {
    today,
    config,
    routines: STARTER_ROUTINES,
    recentWorkouts,
    lastExerciseSets,
    nutritionToday,
    nutritionRecent,
    weightLog,
    weeklySummary,
    serverTime: new Date().toISOString(),
  };
}
