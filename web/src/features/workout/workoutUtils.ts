import type {
  ActiveExerciseDraft,
  ActiveWorkoutSession,
  RoutineExercise,
  WorkoutSetLog,
} from '../../types/fitness';

export const RPE_OPTIONS = [6.0, 6.5, 7.0, 7.5, 8.0, 8.5, 9.0, 9.5, 10.0] as const;

export interface GroupedRoutine {
  routine_id: string;
  routine_name: string;
  exercises: RoutineExercise[];
}

export function groupRoutines(rows: RoutineExercise[]): GroupedRoutine[] {
  const map = new Map<string, GroupedRoutine>();
  const sorted = rows.slice().sort((a, b) => a.exercise_order - b.exercise_order);

  for (const row of sorted) {
    let grp = map.get(row.routine_id);
    if (!grp) {
      grp = {
        routine_id: row.routine_id,
        routine_name: row.routine_name,
        exercises: [],
      };
      map.set(row.routine_id, grp);
    }
    grp.exercises.push(row);
  }
  return Array.from(map.values());
}

export function flattenRoutines(groups: GroupedRoutine[]): RoutineExercise[] {
  const out: RoutineExercise[] = [];
  for (const grp of groups) {
    grp.exercises.forEach((ex, idx) => {
      out.push({
        ...ex,
        routine_id: grp.routine_id,
        routine_name: grp.routine_name,
        exercise_order: idx + 1,
      });
    });
  }
  return out;
}

export function createSessionFromRoutine(
  routine: GroupedRoutine,
  lastExerciseSets: Record<string, WorkoutSetLog[]>,
): ActiveWorkoutSession {
  const now = new Date();
  const sessionId = `sess_${now.getTime()}`;

  const exercises: ActiveExerciseDraft[] = routine.exercises.map((ex) => {
    const prevSets = lastExerciseSets[ex.exercise_name] ?? [];
    const defaultWeight = prevSets[0]?.weight_kg ? String(prevSets[0].weight_kg) : '';
    const defaultReps = prevSets[0]?.reps
      ? String(prevSets[0].reps)
      : ex.target_reps.split('-')[0] || '8';

    const setCount = Math.max(1, ex.target_sets || 3);
    const sets = Array.from({ length: setCount }, (_, i) => {
      const prevForSet = prevSets[i] ?? prevSets[prevSets.length - 1];
      return {
        id: `set_${now.getTime()}_${ex.exercise_order}_${i + 1}_${Math.random().toString(36).slice(2, 5)}`,
        set_num: i + 1,
        weight_kg: prevForSet ? String(prevForSet.weight_kg) : defaultWeight,
        reps: prevForSet ? String(prevForSet.reps) : defaultReps,
        rpe: ex.target_rpe || 8.0,
        completed: false,
        notes: '',
      };
    });

    return {
      exercise_name: ex.exercise_name,
      target_sets: setCount,
      target_reps: ex.target_reps,
      target_rpe: ex.target_rpe || 8.0,
      rest_sec: ex.rest_sec || 120,
      sets,
    };
  });

  return {
    session_id: sessionId,
    routine_id: routine.routine_id,
    routine_name: routine.routine_name,
    startedAt: now.toISOString(),
    exercises,
  };
}

export function formatLastTimeCue(prevSets: WorkoutSetLog[] | undefined): string | null {
  if (!prevSets || prevSets.length === 0) return null;
  const weights = Array.from(new Set(prevSets.map((s) => s.weight_kg)));
  const repsStr = prevSets.map((s) => s.reps).join(', ');
  const avgRpe =
    Math.round((prevSets.reduce((a, s) => a + s.rpe, 0) / prevSets.length) * 10) / 10;

  if (weights.length === 1) {
    return `${weights[0]} kg × ${repsStr} @ RPE ${avgRpe}`;
  }
  return prevSets.map((s) => `${s.weight_kg}×${s.reps}`).join(' · ');
}

export function getOverloadHint(
  prevSets: WorkoutSetLog[] | undefined,
  targetReps: string,
  targetRpe: number,
): string | null {
  if (!prevSets || prevSets.length === 0) return null;
  const m = /(\d+)\s*[-–]\s*(\d+)/.exec(targetReps);
  const topRep = m ? Number(m[2]) : Number(targetReps) || 0;
  if (!topRep) return null;

  const allHitTop = prevSets.every((s) => s.reps >= topRep && s.rpe <= targetRpe + 0.5);
  if (allHitTop) {
    return 'Ready to add +2.5 kg (or +1.25 kg DB)';
  }
  const anyHighRpe = prevSets.some((s) => s.rpe >= 9.5);
  if (anyHighRpe) {
    return 'Hold load — clean up reps around target RPE';
  }
  return 'Keep load — aim for +1 rep across sets';
}
