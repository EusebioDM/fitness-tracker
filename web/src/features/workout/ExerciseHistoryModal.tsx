import React, { useEffect, useMemo, useState } from 'react';
import { Award, TrendingUp, X } from 'lucide-react';
import { computeE1RM, formatShortDate } from '../../lib/leanBulk';
import type { WorkoutSetLog } from '../../types/fitness';

interface ExerciseHistoryModalProps {
  exerciseName: string;
  allWorkouts: WorkoutSetLog[];
  onClose: () => void;
}

interface SessionSummary {
  sessionId: string;
  date: string;
  sets: WorkoutSetLog[];
  bestE1RM: number;
  volumeKg: number;
}

export const ExerciseHistoryModal: React.FC<ExerciseHistoryModalProps> = ({
  exerciseName,
  allWorkouts,
  onClose,
}) => {
  const [metric, setMetric] = useState<'e1rm' | 'volume'>('e1rm');

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const sessions = useMemo<SessionSummary[]>(() => {
    const filtered = allWorkouts.filter(
      (s) => s.exercise_name.toLowerCase() === exerciseName.toLowerCase(),
    );
    const bySession = new Map<string, WorkoutSetLog[]>();
    for (const s of filtered) {
      const key = s.session_id || s.date;
      const arr = bySession.get(key) ?? [];
      arr.push(s);
      bySession.set(key, arr);
    }

    return Array.from(bySession.entries())
      .map(([sessionId, sets]) => {
        const sortedSets = sets.slice().sort((a, b) => a.set_num - b.set_num);
        const bestE1RM = Math.max(
          ...sortedSets.map((s) => computeE1RM(s.weight_kg, s.reps, s.rpe)),
          0,
        );
        const volumeKg = Math.round(
          sortedSets.reduce((sum, s) => sum + (Number(s.weight_kg) || 0) * (Number(s.reps) || 0), 0),
        );
        return {
          sessionId,
          date: sortedSets[0].date,
          sets: sortedSets,
          bestE1RM,
          volumeKg,
        };
      })
      .sort((a, b) => a.date.localeCompare(b.date));
  }, [allWorkouts, exerciseName]);

  const bestPr = useMemo(
    () => (sessions.length > 0 ? Math.max(...sessions.map((s) => s.bestE1RM)) : 0),
    [sessions],
  );

  const chartData = sessions.slice(-12);
  const values = chartData.map((s) => (metric === 'e1rm' ? s.bestE1RM : s.volumeKg));
  const rawMin = values.length > 0 ? Math.min(...values) : 0;
  const rawMax = values.length > 0 ? Math.max(...values) : 100;
  const minVal = rawMin === rawMax ? Math.max(0, rawMin - 5) : rawMin * 0.94;
  const maxVal = rawMin === rawMax ? rawMax + 5 : rawMax * 1.05;

  const w = 320;
  const h = 140;
  const padL = 38;
  const padR = 12;
  const padT = 14;
  const padB = 22;

  const points = chartData.map((s, i) => {
    const x =
      chartData.length === 1
        ? padL + (w - padL - padR) / 2
        : padL + (i / (chartData.length - 1)) * (w - padL - padR);
    const val = metric === 'e1rm' ? s.bestE1RM : s.volumeKg;
    const y = padT + ((maxVal - val) / (maxVal - minVal || 1)) * (h - padT - padB);
    return { x, y, val, date: s.date };
  });

  const linePath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ');

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${exerciseName} progression history`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-0 backdrop-blur-sm sm:items-center sm:p-4"
    >
      <div className="max-h-[88dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-white/10 bg-[#12161C] p-4 pb-8 sm:rounded-3xl">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-medium uppercase tracking-wider text-emerald-400">
              Exercise Progression
            </p>
            <h2 className="mt-0.5 truncate text-lg font-bold text-slate-50">{exerciseName}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/8 text-slate-300 hover:bg-white/12"
            aria-label="Close history modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {sessions.length === 0 ? (
          <div className="mt-6 rounded-2xl border border-dashed border-white/10 p-6 text-center text-sm text-slate-400">
            No logged sets for this exercise yet. Complete a workout to start tracking e1RM &amp; volume!
          </div>
        ) : (
          <>
            <div className="mt-4 flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500/12 px-3 py-1.5 text-xs font-semibold text-emerald-300">
                <Award className="h-3.5 w-3.5" />
                Best e1RM: <span className="font-mono-num">{bestPr.toFixed(1)} kg</span>
              </div>

              <div className="inline-flex rounded-xl border border-white/10 bg-[#0B0D10] p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setMetric('e1rm')}
                  className={`rounded-lg px-2.5 py-1 font-medium transition ${
                    metric === 'e1rm' ? 'bg-white/12 text-slate-50' : 'text-slate-400'
                  }`}
                >
                  e1RM
                </button>
                <button
                  type="button"
                  onClick={() => setMetric('volume')}
                  className={`rounded-lg px-2.5 py-1 font-medium transition ${
                    metric === 'volume' ? 'bg-white/12 text-slate-50' : 'text-slate-400'
                  }`}
                >
                  Volume
                </button>
              </div>
            </div>

            <div className="surface-inset mt-3 rounded-2xl p-3">
              <div className="mb-1 flex items-center gap-1.5 text-[11px] text-slate-400">
                <TrendingUp className="h-3.5 w-3.5 text-emerald-400" />
                {metric === 'e1rm' ? 'Estimated 1RM (kg, RPE-adjusted)' : 'Session Tonnage (kg)'}
              </div>
              <svg viewBox={`0 0 ${w} ${h}`} className="h-36 w-full overflow-visible">
                {[minVal, (minVal + maxVal) / 2, maxVal].map((tick, idx) => {
                  const y = padT + ((maxVal - tick) / (maxVal - minVal || 1)) * (h - padT - padB);
                  return (
                    <g key={idx}>
                      <line
                        x1={padL}
                        y1={y}
                        x2={w - padR}
                        y2={y}
                        stroke="rgba(255,255,255,0.06)"
                        strokeDasharray="3 3"
                      />
                      <text
                        x={padL - 6}
                        y={y + 3}
                        textAnchor="end"
                        className="fill-slate-500 text-[9px] font-mono-num"
                      >
                        {Math.round(tick)}
                      </text>
                    </g>
                  );
                })}
                {points.length > 1 && (
                  <path
                    d={linePath}
                    fill="none"
                    stroke="#10B981"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}
                {points.map((p, idx) => (
                  <circle
                    key={idx}
                    cx={p.x}
                    cy={p.y}
                    r={3.5}
                    fill="#10B981"
                    stroke="#0B0D10"
                    strokeWidth="1.5"
                  />
                ))}
                <text x={padL} y={h - 4} className="fill-slate-500 text-[9px]">
                  {formatShortDate(chartData[0].date)}
                </text>
                <text x={w - padR} y={h - 4} textAnchor="end" className="fill-slate-500 text-[9px]">
                  {formatShortDate(chartData[chartData.length - 1].date)}
                </text>
              </svg>
            </div>

            <div className="mt-4 space-y-2.5">
              {sessions
                .slice()
                .reverse()
                .map((sess) => (
                  <div key={sess.sessionId} className="surface-inset rounded-xl p-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-200">
                        {formatShortDate(sess.date)}
                      </span>
                      <span className="font-mono-num text-slate-400">
                        e1RM <strong className="text-emerald-400">{sess.bestE1RM.toFixed(1)}</strong> ·{' '}
                        {sess.volumeKg.toLocaleString()} kg vol
                      </span>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {sess.sets.map((s) => (
                        <span
                          key={s.id}
                          className="rounded-lg bg-white/6 px-2 py-1 font-mono-num text-[11px] text-slate-200"
                        >
                          {s.weight_kg}×{s.reps}{' '}
                          <span className="text-slate-400">@{s.rpe}</span>
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
