export type GoalMode = 'lean_bulk' | 'cut' | 'maintain';

export type NutritionSource = 'ag_photo' | 'ag_text' | 'barcode' | 'manual';
export type NutritionConfidence = 'high' | 'medium' | 'low';
export type WeeklyStatus = 'on_track' | 'increase_kcal' | 'decrease_kcal' | 'insufficient_data';

export interface FitnessConfig {
  goal_mode: GoalMode;
  target_weekly_gain_kg: number;
  target_gain_min_kg: number;
  target_gain_max_kg: number;
  daily_calories_target: number;
  protein_per_kg: number;
  daily_protein_target: number;
  max_weekly_kcal_step: number;
  min_weighins_per_week: number;
  min_food_days_per_week: number;
  default_rest_sec: number;
  ag_chat_url: string;
}

export interface RoutineExercise {
  routine_id: string;
  routine_name: string;
  exercise_order: number;
  exercise_name: string;
  target_sets: number;
  target_reps: string;
  target_rpe: number;
  rest_sec: number;
}

export interface WorkoutSetLog {
  id: string;
  date: string; // YYYY-MM-DD
  timestamp: string; // ISO-8601
  session_id: string;
  routine_name: string;
  exercise_name: string;
  set_num: number;
  weight_kg: number;
  reps: number;
  rpe: number;
  notes: string;
}

export interface NutritionEntry {
  id: string;
  date: string; // YYYY-MM-DD
  time: string; // HH:mm
  meal_name: string;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  source: NutritionSource;
  confidence: NutritionConfidence;
  notes: string;
}

export interface WeightEntry {
  date: string; // YYYY-MM-DD
  weight_kg: number;
  fat_pct: number | null;
  source: string;
  external_id: string;
  rolling_7d_avg: number | null;
}

export interface WeeklySummaryRow {
  week_start: string;
  weigh_ins: number;
  avg_weight_kg: number | null;
  weight_delta_kg: number | null;
  food_days: number;
  avg_calories: number | null;
  avg_protein_g: number | null;
  target_calories: number;
  recommended_calories: number;
  status: WeeklyStatus;
}

export interface BootstrapData {
  today?: string;
  config: FitnessConfig;
  routines: RoutineExercise[];
  recentWorkouts: WorkoutSetLog[];
  lastExerciseSets: Record<string, WorkoutSetLog[]>;
  nutritionToday: NutritionEntry[];
  nutritionRecent: NutritionEntry[];
  weightLog: WeightEntry[];
  weeklySummary: WeeklySummaryRow[];
  serverTime: string;
}

export interface RawBootstrapData {
  today?: string;
  config: FitnessConfig;
  routines?: RoutineExercise[];
  recentWorkouts?: WorkoutSetLog[];
  lastExerciseSets?: Record<string, WorkoutSetLog[]>;
  nutritionToday?: NutritionEntry[];
  nutritionRecent?: NutritionEntry[];
  weightLog?: WeightEntry[];
  weeklySummary?: WeeklySummaryRow[];
  serverTime?: string;
}

export interface ConnectionSettings {
  apiUrl: string;
  apiToken: string;
  demoMode: boolean;
}

export type MutationAction =
  | 'log_workout_sets'
  | 'save_routines'
  | 'log_nutrition'
  | 'delete_nutrition'
  | 'log_weight'
  | 'update_config'
  | 'sync_withings'
  | 'install_withings_trigger'
  | 'apply_weekly_adjustment'
  | 'write_weekly_summary';

export interface PendingMutation {
  id: string;
  action: MutationAction;
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface ActiveSetDraft {
  id: string;
  set_num: number;
  weight_kg: string;
  reps: string;
  rpe: number;
  completed: boolean;
  notes: string;
}

export interface ActiveExerciseDraft {
  exercise_name: string;
  target_sets: number;
  target_reps: string;
  target_rpe: number;
  rest_sec: number;
  sets: ActiveSetDraft[];
}

export interface ActiveWorkoutSession {
  session_id: string;
  routine_id: string;
  routine_name: string;
  startedAt: string;
  exercises: ActiveExerciseDraft[];
}
