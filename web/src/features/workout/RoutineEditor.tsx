import React, { useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Save, Trash2, X } from 'lucide-react';
import type { RoutineExercise } from '../../types/fitness';
import { flattenRoutines, groupRoutines, RPE_OPTIONS, type GroupedRoutine } from './workoutUtils';

interface RoutineEditorProps {
  routines: RoutineExercise[];
  onSave: (next: RoutineExercise[]) => Promise<void>;
  onClose: () => void;
}

export const RoutineEditor: React.FC<RoutineEditorProps> = ({ routines, onSave, onClose }) => {
  const [groups, setGroups] = useState<GroupedRoutine[]>(() => groupRoutines(routines));
  const [selectedId, setSelectedId] = useState<string>(() => groups[0]?.routine_id ?? '');
  const [saving, setSaving] = useState(false);

  const activeGroup = groups.find((g) => g.routine_id === selectedId) ?? groups[0] ?? null;

  const updateGroup = (routineId: string, updater: (g: GroupedRoutine) => GroupedRoutine) => {
    setGroups((prev) => prev.map((g) => (g.routine_id === routineId ? updater(g) : g)));
  };

  const handleAddRoutine = () => {
    const id = `routine_${Date.now().toString(36)}`;
    const newGrp: GroupedRoutine = {
      routine_id: id,
      routine_name: `Custom Day ${groups.length + 1}`,
      exercises: [
        {
          routine_id: id,
          routine_name: `Custom Day ${groups.length + 1}`,
          exercise_order: 1,
          exercise_name: 'New Exercise',
          target_sets: 3,
          target_reps: '8-10',
          target_rpe: 8.0,
          rest_sec: 120,
        },
      ],
    };
    setGroups((prev) => [...prev, newGrp]);
    setSelectedId(id);
  };

  const handleDeleteRoutine = (routineId: string) => {
    const next = groups.filter((g) => g.routine_id !== routineId);
    setGroups(next);
    if (selectedId === routineId) {
      setSelectedId(next[0]?.routine_id ?? '');
    }
  };

  const handleAddExercise = () => {
    if (!activeGroup) return;
    updateGroup(activeGroup.routine_id, (g) => ({
      ...g,
      exercises: [
        ...g.exercises,
        {
          routine_id: g.routine_id,
          routine_name: g.routine_name,
          exercise_order: g.exercises.length + 1,
          exercise_name: '',
          target_sets: 3,
          target_reps: '8-10',
          target_rpe: 8.0,
          rest_sec: 120,
        },
      ],
    }));
  };

  const moveExercise = (idx: number, dir: -1 | 1) => {
    if (!activeGroup) return;
    const target = idx + dir;
    if (target < 0 || target >= activeGroup.exercises.length) return;
    updateGroup(activeGroup.routine_id, (g) => {
      const next = [...g.exercises];
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      return { ...g, exercises: next };
    });
  };

  const handleSave = async () => {
    const cleaned = groups
      .map((g) => ({
        ...g,
        routine_name: g.routine_name.trim() || 'Untitled Routine',
        exercises: g.exercises
          .filter((e) => e.exercise_name.trim().length > 0)
          .map((e) => ({
            ...e,
            exercise_name: e.exercise_name.trim(),
            target_sets: Math.max(1, Math.min(20, Math.round(Number(e.target_sets) || 3))),
            target_reps: e.target_reps.trim() || '8-10',
            rest_sec: Math.max(15, Math.min(600, Math.round(Number(e.rest_sec) || 120))),
          })),
      }))
      .filter((g) => g.exercises.length > 0);

    setSaving(true);
    try {
      await onSave(flattenRoutines(cleaned));
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-base font-bold text-slate-50">Edit Routines</h2>
          <p className="text-xs text-slate-400">Syncs directly to your Routines tab</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 items-center gap-1 rounded-xl border border-white/10 bg-white/5 px-3 text-xs font-medium text-slate-300"
          >
            <X className="h-3.5 w-3.5" />
            Cancel
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="flex h-9 items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 text-xs font-bold text-slate-950 disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>

      {/* Routine Selector Pills */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {groups.map((g) => (
          <button
            key={g.routine_id}
            type="button"
            onClick={() => setSelectedId(g.routine_id)}
            className={`shrink-0 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
              activeGroup?.routine_id === g.routine_id
                ? 'bg-emerald-500 text-slate-950'
                : 'border border-white/10 bg-white/5 text-slate-300'
            }`}
          >
            {g.routine_name}
          </button>
        ))}
        <button
          type="button"
          onClick={handleAddRoutine}
          className="flex shrink-0 items-center gap-1 rounded-xl border border-dashed border-white/20 px-3 py-2 text-xs font-medium text-slate-300 hover:border-emerald-400/50 hover:text-emerald-300"
        >
          <Plus className="h-3.5 w-3.5" />
          New Day
        </button>
      </div>

      {activeGroup && (
        <div className="space-y-3">
          <div className="surface-card flex items-center gap-2 rounded-2xl p-3">
            <input
              type="text"
              value={activeGroup.routine_name}
              onChange={(e) =>
                updateGroup(activeGroup.routine_id, (g) => ({ ...g, routine_name: e.target.value }))
              }
              className="h-10 min-w-0 flex-1 rounded-xl border border-white/10 bg-[#0B0D10] px-3 text-sm font-semibold text-slate-100 focus:border-emerald-500/60 focus:outline-none"
              placeholder="Routine name"
              aria-label="Routine name"
            />
            {groups.length > 1 && (
              <button
                type="button"
                onClick={() => handleDeleteRoutine(activeGroup.routine_id)}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-rose-500/20 bg-rose-500/10 text-rose-400"
                aria-label="Delete routine"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
          </div>

          {activeGroup.exercises.map((ex, idx) => (
            <div key={`${activeGroup.routine_id}-${idx}`} className="surface-card rounded-2xl p-3.5">
              <div className="flex items-center gap-1.5">
                <span className="shrink-0 font-mono-num text-xs font-semibold text-slate-500">
                  {idx + 1}.
                </span>
                <input
                  type="text"
                  value={ex.exercise_name}
                  placeholder="Exercise name (e.g. Incline DB Press)"
                  aria-label={`Exercise ${idx + 1} name`}
                  onChange={(e) =>
                    updateGroup(activeGroup.routine_id, (g) => ({
                      ...g,
                      exercises: g.exercises.map((item, i) =>
                        i === idx ? { ...item, exercise_name: e.target.value } : item,
                      ),
                    }))
                  }
                  className="h-10 min-w-0 flex-1 rounded-xl border border-white/10 bg-[#0B0D10] px-2.5 text-sm font-medium text-slate-100 focus:border-emerald-500/60 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={idx === 0}
                  onClick={() => moveExercise(idx, -1)}
                  className="flex h-9 w-8 shrink-0 items-center justify-center rounded-lg bg-white/5 text-slate-400 disabled:opacity-25"
                  aria-label="Move up"
                >
                  <ArrowUp className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={idx === activeGroup.exercises.length - 1}
                  onClick={() => moveExercise(idx, 1)}
                  className="flex h-9 w-8 shrink-0 items-center justify-center rounded-lg bg-white/5 text-slate-400 disabled:opacity-25"
                  aria-label="Move down"
                >
                  <ArrowDown className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    updateGroup(activeGroup.routine_id, (g) => ({
                      ...g,
                      exercises: g.exercises.filter((_, i) => i !== idx),
                    }))
                  }
                  className="flex h-9 w-8 shrink-0 items-center justify-center rounded-lg bg-rose-500/10 text-rose-400"
                  aria-label="Remove exercise"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="mt-2.5 grid grid-cols-4 gap-2">
                <label className="block">
                  <span className="text-[10px] uppercase text-slate-500">Sets</span>
                  <input
                    type="number"
                    min="1"
                    max="10"
                    value={ex.target_sets}
                    onChange={(e) =>
                      updateGroup(activeGroup.routine_id, (g) => ({
                        ...g,
                        exercises: g.exercises.map((item, i) =>
                          i === idx ? { ...item, target_sets: Number(e.target.value) || 1 } : item,
                        ),
                      }))
                    }
                    className="mt-1 h-9 w-full rounded-lg border border-white/10 bg-[#0B0D10] px-2 font-mono-num text-xs text-slate-100"
                  />
                </label>

                <label className="block">
                  <span className="text-[10px] uppercase text-slate-500">Reps</span>
                  <input
                    type="text"
                    value={ex.target_reps}
                    onChange={(e) =>
                      updateGroup(activeGroup.routine_id, (g) => ({
                        ...g,
                        exercises: g.exercises.map((item, i) =>
                          i === idx ? { ...item, target_reps: e.target.value } : item,
                        ),
                      }))
                    }
                    className="mt-1 h-9 w-full rounded-lg border border-white/10 bg-[#0B0D10] px-2 font-mono-num text-xs text-slate-100"
                  />
                </label>

                <label className="block">
                  <span className="text-[10px] uppercase text-slate-500">RPE</span>
                  <select
                    value={ex.target_rpe}
                    onChange={(e) =>
                      updateGroup(activeGroup.routine_id, (g) => ({
                        ...g,
                        exercises: g.exercises.map((item, i) =>
                          i === idx ? { ...item, target_rpe: Number(e.target.value) } : item,
                        ),
                      }))
                    }
                    className="mt-1 h-9 w-full rounded-lg border border-white/10 bg-[#0B0D10] px-1.5 font-mono-num text-xs text-slate-100"
                  >
                    {RPE_OPTIONS.map((r) => (
                      <option key={r} value={r}>
                        {r.toFixed(1)}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block">
                  <span className="text-[10px] uppercase text-slate-500">Rest (s)</span>
                  <input
                    type="number"
                    step="15"
                    min="30"
                    max="300"
                    value={ex.rest_sec}
                    onChange={(e) =>
                      updateGroup(activeGroup.routine_id, (g) => ({
                        ...g,
                        exercises: g.exercises.map((item, i) =>
                          i === idx ? { ...item, rest_sec: Number(e.target.value) || 90 } : item,
                        ),
                      }))
                    }
                    className="mt-1 h-9 w-full rounded-lg border border-white/10 bg-[#0B0D10] px-2 font-mono-num text-xs text-slate-100"
                  />
                </label>
              </div>
            </div>
          ))}

          <button
            type="button"
            onClick={handleAddExercise}
            className="flex h-11 w-full items-center justify-center gap-1.5 rounded-2xl border border-dashed border-white/15 text-xs font-semibold text-slate-300 hover:border-emerald-500/50 hover:text-emerald-300"
          >
            <Plus className="h-4 w-4" />
            Add Exercise
          </button>
        </div>
      )}
    </div>
  );
};
