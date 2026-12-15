import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Clock,
  Dumbbell,
  Edit3,
  History,
  Play,
  Plus,
  Timer,
  Trash2,
} from 'lucide-react';
import { useFitness } from '../../context/FitnessContext';
import { formatShortDate, getLocalDateStr } from '../../lib/leanBulk';
import {
  loadActiveWorkoutSession,
  saveActiveWorkoutSession,
  saveRestTimerState,
} from '../../lib/storage';
import type { ActiveWorkoutSession, WorkoutSetLog } from '../../types/fitness';
import { ExerciseHistoryModal } from './ExerciseHistoryModal';
import { RestTimer } from './RestTimer';
import { RoutineEditor } from './RoutineEditor';
import {
  createSessionFromRoutine,
  formatLastTimeCue,
  getOverloadHint,
  groupRoutines,
  RPE_OPTIONS,
} from './workoutUtils';

interface WorkoutTabProps {
  onActiveChange?: (hasActive: boolean) => void;
}

export const WorkoutTab: React.FC<WorkoutTabProps> = ({ onActiveChange }) => {
  const { data, logWorkoutSets, saveRoutines, showToast } = useFitness();
  const [session, setSession] = useState<ActiveWorkoutSession | null>(() =>
    loadActiveWorkoutSession(),
  );
  const [editingRoutines, setEditingRoutines] = useState(false);
  const [historyExercise, setHistoryExercise] = useState<string | null>(null);
  const [timerTrigger, setTimerTrigger] = useState<{
    endAtMs: number;
    totalSec: number;
    label?: string;
  } | null>(null);
  const [elapsedMin, setElapsedMin] = useState(0);
  const [finishing, setFinishing] = useState(false);

  const grouped = useMemo(() => groupRoutines(data.routines), [data.routines]);

  useEffect(() => {
    saveActiveWorkoutSession(session);
    onActiveChange?.(Boolean(session));
  }, [session, onActiveChange]);

  useEffect(() => {
    if (!session) return;
    const updateElapsed = () => {
      const startMs = Date.parse(session.startedAt);
      const diff = Number.isFinite(startMs) ? Math.max(0, Date.now() - startMs) : 0;
      setElapsedMin(Math.floor(diff / 60000));
    };
    updateElapsed();
    const id = window.setInterval(updateElapsed, 15000);
    return () => window.clearInterval(id);
  }, [session]);

  const recentSessions = useMemo(() => {
    const map = new Map<string, { id: string; date: string; routine: string; sets: number; tonnage: number }>();
    for (const s of data.recentWorkouts) {
      const key = s.session_id || `${s.date}_${s.routine_name}`;
      const existing = map.get(key) ?? {
        id: key,
        date: s.date,
        routine: s.routine_name,
        sets: 0,
        tonnage: 0,
      };
      existing.sets += 1;
      existing.tonnage += s.weight_kg * s.reps;
      map.set(key, existing);
    }
    return Array.from(map.values())
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 5);
  }, [data.recentWorkouts]);

  if (editingRoutines) {
    return (
      <RoutineEditor
        routines={data.routines}
        onSave={saveRoutines}
        onClose={() => setEditingRoutines(false)}
      />
    );
  }

  const startRoutine = (routineId: string) => {
    const target = grouped.find((g) => g.routine_id === routineId);
    if (!target) return;
    setSession(createSessionFromRoutine(target, data.lastExerciseSets));
  };

  const updateSetField = (
    exIdx: number,
    setIdx: number,
    patch: Partial<{ weight_kg: string; reps: string; rpe: number; completed: boolean }>,
  ) => {
    setSession((prev) => {
      if (!prev) return null;
      return {
        ...prev,
        exercises: prev.exercises.map((ex, ei) => {
          if (ei !== exIdx) return ex;
          return {
            ...ex,
            sets: ex.sets.map((s, si) => (si === setIdx ? { ...s, ...patch } : s)),
          };
        }),
      };
    });
  };

  const toggleSetComplete = (exIdx: number, setIdx: number) => {
    if (!session) return;
    const ex = session.exercises[exIdx];
    const current = ex.sets[setIdx];
    const nextCompleted = !current.completed;
    updateSetField(exIdx, setIdx, { completed: nextCompleted });

    if (nextCompleted) {
      const restSec = ex.rest_sec || data.config.default_rest_sec || 120;
      setTimerTrigger({
        endAtMs: Date.now() + restSec * 1000,
        totalSec: restSec,
        label: ex.exercise_name,
      });
    }
  };

  const addSet = (exIdx: number) => {
    setSession((prev) => {
      if (!prev) return null;
      return {
        ...prev,
        exercises: prev.exercises.map((ex, ei) => {
          if (ei !== exIdx) return ex;
          const last = ex.sets[ex.sets.length - 1];
          return {
            ...ex,
            sets: [
              ...ex.sets,
              {
                id: `set_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
                set_num: ex.sets.length + 1,
                weight_kg: last?.weight_kg ?? '',
                reps: last?.reps ?? '8',
                rpe: last?.rpe ?? ex.target_rpe,
                completed: false,
                notes: '',
              },
            ],
          };
        }),
      };
    });
  };

  const removeSet = (exIdx: number, setIdx: number) => {
    setSession((prev) => {
      if (!prev) return null;
      return {
        ...prev,
        exercises: prev.exercises.map((ex, ei) => {
          if (ei !== exIdx || ex.sets.length <= 1) return ex;
          const remaining = ex.sets
            .filter((_, si) => si !== setIdx)
            .map((s, idx) => ({ ...s, set_num: idx + 1 }));
          return { ...ex, sets: remaining };
        }),
      };
    });
  };

  const handleFinishSession = async () => {
    if (!session) return;
    const today = getLocalDateStr();
    const nowIso = new Date().toISOString();
    const completedSets: WorkoutSetLog[] = [];

    for (const ex of session.exercises) {
      let loggedNum = 1;
      for (const s of ex.sets) {
        if (!s.completed) continue;
        const wt = Number(s.weight_kg.replace(',', '.'));
        const reps = Number(s.reps);
        if (!isFinite(reps) || reps <= 0) continue;
        completedSets.push({
          id: s.id,
          date: today,
          timestamp: nowIso,
          session_id: session.session_id,
          routine_name: session.routine_name,
          exercise_name: ex.exercise_name,
          set_num: loggedNum++,
          weight_kg: isFinite(wt) && wt >= 0 ? wt : 0,
          reps,
          rpe: s.rpe,
          notes: s.notes,
        });
      }
    }

    if (completedSets.length === 0) {
      showToast('Check off at least one completed set before finishing.', 'info');
      return;
    }

    setFinishing(true);
    try {
      await logWorkoutSets(completedSets);
      saveRestTimerState(null);
      setSession(null);
      setTimerTrigger(null);
    } finally {
      setFinishing(false);
    }
  };

  const handleDiscardSession = () => {
    if (window.confirm('Discard active workout without saving?')) {
      saveRestTimerState(null);
      setSession(null);
      setTimerTrigger(null);
    }
  };

  // Active workout logger view
  if (session) {
    const totalSets = session.exercises.reduce((s, ex) => s + ex.sets.length, 0);
    const doneSets = session.exercises.reduce(
      (s, ex) => s + ex.sets.filter((st) => st.completed).length,
      0,
    );

    return (
      <div className="space-y-4 pb-20">
        {/* Session Header Bar */}
        <div className="surface-card sticky top-[58px] z-20 flex items-center justify-between gap-2 rounded-2xl px-4 py-3 backdrop-blur-md">
          <div>
            <div className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-emerald-400" />
              <h2 className="text-sm font-bold text-slate-50">{session.routine_name}</h2>
            </div>
            <div className="mt-0.5 flex items-center gap-3 font-mono-num text-[11px] text-slate-400">
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3 w-3" /> {elapsedMin}m
              </span>
              <span>
                {doneSets}/{totalSets} sets
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleDiscardSession}
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-slate-400 hover:text-rose-400"
              aria-label="Discard workout"
            >
              <Trash2 className="h-4 w-4" />
            </button>
            <button
              type="button"
              disabled={finishing}
              onClick={handleFinishSession}
              className="h-9 rounded-xl bg-emerald-500 px-3.5 text-xs font-bold text-slate-950 transition hover:bg-emerald-400 active:scale-95 disabled:opacity-50"
            >
              {finishing ? 'Saving…' : 'Finish'}
            </button>
          </div>
        </div>

        {/* Exercise Cards */}
        {session.exercises.map((ex, exIdx) => {
          const prevSets = data.lastExerciseSets[ex.exercise_name];
          const lastCue = formatLastTimeCue(prevSets);
          const hint = getOverloadHint(prevSets, ex.target_reps, ex.target_rpe);

          return (
            <section key={`${ex.exercise_name}-${exIdx}`} className="surface-card rounded-2xl p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-slate-50">{ex.exercise_name}</h3>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                    <span className="font-mono-num">
                      Target: {ex.target_sets}×{ex.target_reps} @ RPE {ex.target_rpe.toFixed(1)}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setTimerTrigger({
                          endAtMs: Date.now() + (ex.rest_sec || 120) * 1000,
                          totalSec: ex.rest_sec || 120,
                          label: ex.exercise_name,
                        })
                      }
                      className="inline-flex items-center gap-1 rounded-md bg-white/5 px-1.5 py-0.5 font-mono-num text-slate-300 hover:bg-white/10"
                    >
                      <Timer className="h-3 w-3 text-emerald-400" />
                      {ex.rest_sec}s
                    </button>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setHistoryExercise(ex.exercise_name)}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/8 bg-white/5 text-slate-300 hover:bg-white/10"
                  aria-label={`View history for ${ex.exercise_name}`}
                >
                  <History className="h-4 w-4" />
                </button>
              </div>

              {lastCue && (
                <div className="mt-2.5 rounded-xl bg-white/[0.035] px-3 py-2 text-[11px]">
                  <div className="text-slate-300">
                    <span className="font-semibold text-slate-400">Last time:</span>{' '}
                    <span className="font-mono-num">{lastCue}</span>
                  </div>
                  {hint && <div className="mt-0.5 text-emerald-400/90">{hint}</div>}
                </div>
              )}

              {/* Set Table Header */}
              <div className="mt-3 grid grid-cols-[24px_minmax(0,1fr)_minmax(0,1fr)_68px_44px] items-center gap-1.5 px-0.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                <span>Set</span>
                <span>Weight</span>
                <span>Reps</span>
                <span>RPE</span>
                <span className="text-center">Done</span>
              </div>

              <div className="mt-1.5 space-y-2">
                {ex.sets.map((s, setIdx) => (
                  <div
                    key={s.id}
                    className={`grid grid-cols-[24px_minmax(0,1fr)_minmax(0,1fr)_68px_44px] items-center gap-1.5 rounded-xl p-1 transition ${
                      s.completed ? 'bg-emerald-500/10' : ''
                    }`}
                  >
                    <button
                      type="button"
                      disabled={ex.sets.length <= 1}
                      onClick={() => removeSet(exIdx, setIdx)}
                      title={ex.sets.length > 1 ? 'Tap to remove set' : `Set ${s.set_num}`}
                      aria-label={ex.sets.length > 1 ? `Remove set ${s.set_num}` : `Set ${s.set_num}`}
                      className="flex h-10 items-center justify-center font-mono-num text-xs font-semibold text-slate-400 hover:text-rose-400 disabled:hover:text-slate-400"
                    >
                      {s.set_num}
                    </button>

                    <input
                      type="number"
                      inputMode="decimal"
                      step="0.5"
                      min="0"
                      value={s.weight_kg}
                      placeholder="0"
                      onChange={(e) =>
                        updateSetField(exIdx, setIdx, { weight_kg: e.target.value })
                      }
                      className="h-11 w-full min-w-0 rounded-xl border border-white/10 bg-[#0B0D10] px-1.5 text-center font-mono-num text-sm font-semibold text-slate-100 focus:border-emerald-500/60 focus:outline-none"
                      aria-label={`Set ${s.set_num} weight in kg`}
                    />

                    <input
                      type="number"
                      inputMode="numeric"
                      min="1"
                      value={s.reps}
                      placeholder="8"
                      onChange={(e) => updateSetField(exIdx, setIdx, { reps: e.target.value })}
                      className="h-11 w-full min-w-0 rounded-xl border border-white/10 bg-[#0B0D10] px-1.5 text-center font-mono-num text-sm font-semibold text-slate-100 focus:border-emerald-500/60 focus:outline-none"
                      aria-label={`Set ${s.set_num} reps`}
                    />

                    <select
                      value={s.rpe}
                      onChange={(e) =>
                        updateSetField(exIdx, setIdx, { rpe: Number(e.target.value) })
                      }
                      className="h-11 w-full min-w-0 rounded-xl border border-white/10 bg-[#0B0D10] px-1 text-center font-mono-num text-xs font-semibold text-slate-200 focus:border-emerald-500/60 focus:outline-none"
                      aria-label={`Set ${s.set_num} RPE`}
                    >
                      {RPE_OPTIONS.map((r) => (
                        <option key={r} value={r}>
                          {r.toFixed(1)}
                        </option>
                      ))}
                    </select>

                    <button
                      type="button"
                      onClick={() => toggleSetComplete(exIdx, setIdx)}
                      aria-pressed={s.completed}
                      className={`flex h-11 w-11 items-center justify-center rounded-xl transition active:scale-90 ${
                        s.completed
                          ? 'bg-emerald-500 text-slate-950 shadow-lg shadow-emerald-500/20'
                          : 'border border-white/12 bg-white/5 text-slate-400 hover:bg-white/10'
                      }`}
                      aria-label={`Mark set ${s.set_num} complete`}
                    >
                      <Check className="h-5 w-5 stroke-[2.5]" />
                    </button>
                  </div>
                ))}
              </div>

              <button
                type="button"
                onClick={() => addSet(exIdx)}
                className="mt-2.5 flex h-9 w-full items-center justify-center gap-1 rounded-xl border border-white/8 bg-white/[0.03] text-xs font-medium text-slate-300 hover:bg-white/8"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Set
              </button>
            </section>
          );
        })}

        <RestTimer trigger={timerTrigger} onDismiss={() => setTimerTrigger(null)} />

        {historyExercise && (
          <ExerciseHistoryModal
            exerciseName={historyExercise}
            allWorkouts={data.recentWorkouts}
            onClose={() => setHistoryExercise(null)}
          />
        )}
      </div>
    );
  }

  // Routine Picker & Recent Sessions View
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-bold text-slate-50">Start Workout</h2>
          <p className="text-xs text-slate-400">Pick a split day or customize your templates</p>
        </div>
        <button
          type="button"
          onClick={() => setEditingRoutines(true)}
          className="flex h-9 items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 text-xs font-semibold text-slate-200 hover:bg-white/10"
        >
          <Edit3 className="h-3.5 w-3.5" />
          Edit Routines
        </button>
      </div>

      <div className="grid gap-3">
        {grouped.map((r) => (
          <div key={r.routine_id} className="surface-card rounded-2xl p-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-50">{r.routine_name}</h3>
                <p className="mt-0.5 text-xs text-slate-400">
                  {r.exercises.length} exercises ·{' '}
                  {r.exercises.reduce((sum, e) => sum + e.target_sets, 0)} working sets
                </p>
              </div>
              <button
                type="button"
                onClick={() => startRoutine(r.routine_id)}
                className="flex h-10 items-center gap-1.5 rounded-xl bg-emerald-500 px-4 text-xs font-bold text-slate-950 transition hover:bg-emerald-400 active:scale-95"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                Start
              </button>
            </div>

            <div className="mt-3 flex flex-wrap gap-1.5">
              {r.exercises.map((ex) => (
                <button
                  key={`${r.routine_id}-${ex.exercise_order}`}
                  type="button"
                  onClick={() => setHistoryExercise(ex.exercise_name)}
                  className="rounded-lg border border-white/8 bg-[#0B0D10]/70 px-2.5 py-1 text-[11px] text-slate-300 transition hover:border-emerald-500/40 hover:text-emerald-300"
                >
                  {ex.exercise_name}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>

      {/* Recent Sessions */}
      {recentSessions.length > 0 && (
        <section className="surface-card rounded-2xl p-4">
          <div className="mb-3 flex items-center gap-2">
            <Dumbbell className="h-4 w-4 text-emerald-400" />
            <h3 className="text-sm font-semibold text-slate-100">Recent Sessions</h3>
          </div>
          <div className="divide-y divide-white/6">
            {recentSessions.map((sess) => (
              <div key={sess.id} className="flex items-center justify-between py-2.5 text-xs">
                <div>
                  <div className="font-semibold text-slate-200">{sess.routine}</div>
                  <div className="text-[11px] text-slate-500">{formatShortDate(sess.date)}</div>
                </div>
                <div className="text-right font-mono-num">
                  <div className="text-slate-200">{sess.sets} sets</div>
                  <div className="text-[11px] text-slate-500">
                    {Math.round(sess.tonnage).toLocaleString()} kg vol
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {historyExercise && (
        <ExerciseHistoryModal
          exerciseName={historyExercise}
          allWorkouts={data.recentWorkouts}
          onClose={() => setHistoryExercise(null)}
        />
      )}
    </div>
  );
};
