import React, { useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  Flame,
  Scale,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { useFitness } from '../../context/FitnessContext';
import { formatShortDate, getLocalDateStr } from '../../lib/leanBulk';
import type { WeeklyStatus, WeightEntry } from '../../types/fitness';

interface DashboardTabProps {
  onOpenNutrition: () => void;
}

const STATUS_META: Record<
  WeeklyStatus,
  { label: string; badgeClass: string; summary: string }
> = {
  on_track: {
    label: 'On Track',
    badgeClass: 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30',
    summary: 'Weight trend is right inside your lean-bulk sweet spot. Hold calories steady.',
  },
  increase_kcal: {
    label: 'Bump Calories',
    badgeClass: 'bg-amber-500/15 text-amber-300 border border-amber-500/30',
    summary: 'Gaining slower than target band. A small daily bump is recommended.',
  },
  decrease_kcal: {
    label: 'Trim Calories',
    badgeClass: 'bg-rose-500/15 text-rose-300 border border-rose-500/30',
    summary: 'Gaining faster than target band. A small daily trim helps keep gains lean.',
  },
  insufficient_data: {
    label: 'Collecting Data',
    badgeClass: 'bg-slate-500/15 text-slate-300 border border-slate-500/30',
    summary: 'Log at least 4 weigh-ins and 5 food days per week to unlock auto-adjustments.',
  },
};

const WeightTrendChart: React.FC<{ entries: WeightEntry[] }> = ({ entries }) => {
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const recent = useMemo(
    () => entries.filter((e) => Number.isFinite(e.weight_kg)).slice(-28),
    [entries],
  );

  if (recent.length < 2) {
    return (
      <div className="flex h-44 items-center justify-center rounded-xl border border-dashed border-white/10 text-sm text-slate-400">
        Log at least 2 weigh-ins to plot your 7-day trend.
      </div>
    );
  }

  const width = 340;
  const height = 168;
  const padL = 38;
  const padR = 12;
  const padT = 14;
  const padB = 26;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const allVals = recent.flatMap((e) =>
    e.rolling_7d_avg !== null && Number.isFinite(e.rolling_7d_avg)
      ? [e.weight_kg, e.rolling_7d_avg]
      : [e.weight_kg],
  );
  const rawMin = Math.min(...allVals);
  const rawMax = Math.max(...allVals);
  const span = Math.max(0.6, rawMax - rawMin);
  const minY = Math.floor((rawMin - span * 0.18) * 10) / 10;
  const maxY = Math.ceil((rawMax + span * 0.18) * 10) / 10;

  const xAt = (i: number) =>
    recent.length === 1 ? padL + plotW / 2 : padL + (i / (recent.length - 1)) * plotW;
  const yAt = (v: number) => padT + ((maxY - v) / (maxY - minY || 1)) * plotH;

  const trendPoints = recent.map((e, i) => ({
    x: xAt(i),
    y: yAt(
      e.rolling_7d_avg !== null && Number.isFinite(e.rolling_7d_avg)
        ? e.rolling_7d_avg
        : e.weight_kg,
    ),
    rawY: yAt(e.weight_kg),
    entry: e,
  }));

  const linePath = trendPoints
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ');
  const areaPath = `${linePath} L ${trendPoints[trendPoints.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${trendPoints[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`;

  const yTicks = [minY, (minY + maxY) / 2, maxY];
  const safeIdx =
    selectedIdx !== null && selectedIdx >= 0 && selectedIdx < trendPoints.length
      ? selectedIdx
      : trendPoints.length - 1;
  const active = trendPoints[safeIdx];

  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-2 text-xs text-slate-400">
        <span className="min-w-0 truncate">
          {formatShortDate(active.entry.date)} ·{' '}
          <span className="font-mono-num text-slate-200">{active.entry.weight_kg.toFixed(1)} kg</span>
          {active.entry.rolling_7d_avg !== null && Number.isFinite(active.entry.rolling_7d_avg) && (
            <>
              {' '}
              · 7d avg{' '}
              <span className="font-mono-num font-semibold text-emerald-400">
                {active.entry.rolling_7d_avg.toFixed(2)} kg
              </span>
            </>
          )}
        </span>
        <span className="shrink-0 text-[11px] text-slate-500">Last {recent.length} weigh-ins</span>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-44 w-full overflow-visible select-none"
        role="img"
        aria-label="Body weight and 7-day rolling average chart"
      >
        <defs>
          <linearGradient id="weightAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#10B981" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#10B981" stopOpacity="0.0" />
          </linearGradient>
        </defs>

        {yTicks.map((t, idx) => {
          const y = yAt(t);
          return (
            <g key={idx}>
              <line
                x1={padL}
                y1={y}
                x2={width - padR}
                y2={y}
                stroke="rgba(255,255,255,0.06)"
                strokeDasharray="3 3"
              />
              <text
                x={padL - 6}
                y={y + 3.5}
                textAnchor="end"
                className="fill-slate-500 text-[9px] font-mono-num"
              >
                {t.toFixed(1)}
              </text>
            </g>
          );
        })}

        <path d={areaPath} fill="url(#weightAreaGrad)" />

        {/* Raw daily dots */}
        {trendPoints.map((p, idx) => (
          <circle
            key={`raw-${idx}`}
            cx={p.x}
            cy={p.rawY}
            r={2.2}
            className="fill-slate-500/70"
          />
        ))}

        {/* 7-day rolling trend line */}
        <path
          d={linePath}
          fill="none"
          stroke="#10B981"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Interactive hit targets */}
        {trendPoints.map((p, idx) => {
          const isSelected = active === p;
          return (
            <g
              key={`pt-${idx}`}
              role="button"
              tabIndex={0}
              aria-label={`${formatShortDate(p.entry.date)}: ${p.entry.weight_kg.toFixed(1)} kg`}
              onClick={() => setSelectedIdx(idx)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setSelectedIdx(idx);
                }
              }}
              className="cursor-pointer focus:outline-none"
            >
              <circle cx={p.x} cy={p.y} r={10} fill="transparent" />
              {isSelected && (
                <>
                  <line
                    x1={p.x}
                    y1={padT}
                    x2={p.x}
                    y2={padT + plotH}
                    stroke="rgba(16,185,129,0.28)"
                    strokeDasharray="2 2"
                  />
                  <circle
                    cx={p.x}
                    cy={p.y}
                    r={4.2}
                    fill="#10B981"
                    stroke="#0B0D10"
                    strokeWidth="2"
                  />
                </>
              )}
            </g>
          );
        })}

        {/* First & last date ticks */}
        <text x={padL} y={height - 6} className="fill-slate-500 text-[9px]">
          {formatShortDate(recent[0].date)}
        </text>
        <text x={width - padR} y={height - 6} textAnchor="end" className="fill-slate-500 text-[9px]">
          {formatShortDate(recent[recent.length - 1].date)}
        </text>
      </svg>
    </div>
  );
};

export const DashboardTab: React.FC<DashboardTabProps> = ({ onOpenNutrition }) => {
  const { data, logWeight, applyWeeklyAdjustment } = useFitness();
  const [weightInput, setWeightInput] = useState('');
  const [fatInput, setFatInput] = useState('');
  const [submittingWeight, setSubmittingWeight] = useState(false);
  const [applyingKcal, setApplyingKcal] = useState(false);

  const latestWeight = data.weightLog.length > 0 ? data.weightLog[data.weightLog.length - 1] : null;
  const latestWeek = data.weeklySummary.length > 0 ? data.weeklySummary[data.weeklySummary.length - 1] : null;
  const status: WeeklyStatus = latestWeek?.status ?? 'insufficient_data';
  const meta = STATUS_META[status] ?? STATUS_META.insufficient_data;

  const today = getLocalDateStr();
  const todayMeals = useMemo(
    () => data.nutritionRecent.filter((m) => m.date === today),
    [data.nutritionRecent, today],
  );
  const todayKcal = useMemo(
    () => todayMeals.reduce((s, m) => s + (Number(m.calories) || 0), 0),
    [todayMeals],
  );
  const todayProtein = useMemo(
    () => Math.round(todayMeals.reduce((s, m) => s + (Number(m.protein_g) || 0), 0)),
    [todayMeals],
  );

  const kcalTarget = Math.max(1, Number(data.config.daily_calories_target) || 1);
  const proteinTarget = Math.max(1, Number(data.config.daily_protein_target) || 1);
  const kcalPct = Math.min(100, Math.round((todayKcal / kcalTarget) * 100));
  const proteinPct = Math.min(100, Math.round((todayProtein / proteinTarget) * 100));

  const minBand = Number.isFinite(data.config.target_gain_min_kg) ? data.config.target_gain_min_kg : 0.1;
  const maxBand = Number.isFinite(data.config.target_gain_max_kg) ? data.config.target_gain_max_kg : 0.2;

  const showAdjustmentCta =
    latestWeek &&
    (latestWeek.status === 'increase_kcal' || latestWeek.status === 'decrease_kcal') &&
    latestWeek.recommended_calories !== data.config.daily_calories_target;

  const adjustmentDelta = showAdjustmentCta
    ? latestWeek.recommended_calories - data.config.daily_calories_target
    : 0;

  const handleQuickWeightSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const wt = Number(weightInput.replace(',', '.'));
    if (!Number.isFinite(wt) || wt < 30 || wt > 250) return;
    const fat = fatInput.trim() ? Number(fatInput.replace(',', '.')) : null;
    setSubmittingWeight(true);
    try {
      await logWeight({
        date: today,
        weight_kg: wt,
        fat_pct: fat !== null && Number.isFinite(fat) && fat > 0 && fat <= 70 ? fat : null,
      });
      setWeightInput('');
      setFatInput('');
    } finally {
      setSubmittingWeight(false);
    }
  };

  const handleApplyKcal = async () => {
    if (!latestWeek) return;
    setApplyingKcal(true);
    try {
      await applyWeeklyAdjustment(latestWeek.recommended_calories);
    } finally {
      setApplyingKcal(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Lean Bulk Hero */}
      <section className="surface-card rounded-2xl p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
              7-Day Trend Weight
            </p>
            <div className="mt-1 flex flex-wrap items-baseline gap-2">
              <span className="font-mono-num text-3xl font-bold tracking-tight text-slate-50">
                {latestWeight?.rolling_7d_avg !== null && latestWeight?.rolling_7d_avg !== undefined
                  ? latestWeight.rolling_7d_avg.toFixed(2)
                  : latestWeight
                    ? latestWeight.weight_kg.toFixed(1)
                    : '—'}
              </span>
              <span className="text-sm font-medium text-slate-400">kg</span>
              {latestWeek?.weight_delta_kg !== null && latestWeek?.weight_delta_kg !== undefined && (
                <span
                  className={`inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 font-mono-num text-xs font-semibold ${
                    latestWeek.weight_delta_kg >= minBand &&
                    latestWeek.weight_delta_kg <= maxBand
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : 'bg-amber-500/15 text-amber-300'
                  }`}
                >
                  {latestWeek.weight_delta_kg >= 0 ? (
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  ) : (
                    <ArrowDownRight className="h-3.5 w-3.5" />
                  )}
                  {latestWeek.weight_delta_kg >= 0 ? '+' : ''}
                  {latestWeek.weight_delta_kg.toFixed(2)} kg/wk
                </span>
              )}
            </div>
          </div>
          <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${meta.badgeClass}`}>
            {meta.label}
          </span>
        </div>

        <p className="mt-2 text-xs leading-relaxed text-slate-400">{meta.summary}</p>

        <div className="mt-3 grid grid-cols-3 gap-2">
          <div className="surface-inset rounded-xl px-2.5 py-2">
            <div className="text-[11px] text-slate-400">Target Band</div>
            <div className="mt-0.5 font-mono-num text-xs font-semibold text-slate-100">
              {minBand >= 0 ? '+' : ''}
              {minBand.toFixed(2)}–{maxBand.toFixed(2)} kg
            </div>
          </div>
          <div className="surface-inset rounded-xl px-2.5 py-2">
            <div className="text-[11px] text-slate-400">Weigh-ins</div>
            <div className="mt-0.5 font-mono-num text-xs font-semibold text-slate-100">
              {latestWeek?.weigh_ins ?? 0} / {data.config.min_weighins_per_week} wk
            </div>
          </div>
          <div className="surface-inset rounded-xl px-2.5 py-2">
            <div className="text-[11px] text-slate-400">Food Days</div>
            <div className="mt-0.5 font-mono-num text-xs font-semibold text-slate-100">
              {latestWeek?.food_days ?? 0} / {data.config.min_food_days_per_week} wk
            </div>
          </div>
        </div>

        {showAdjustmentCta && latestWeek && (
          <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-amber-500/25 bg-amber-500/10 px-3.5 py-2.5">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-200">
                <Sparkles className="h-3.5 w-3.5 shrink-0" />
                Suggested: {adjustmentDelta > 0 ? '+' : ''}
                {adjustmentDelta} kcal/day →{' '}
                <span className="font-mono-num">
                  {latestWeek.recommended_calories.toLocaleString()} kcal
                </span>
              </div>
              <p className="mt-0.5 text-[11px] text-amber-200/75">
                Based on {latestWeek.weigh_ins} weigh-ins &amp; {latestWeek.food_days} food days this week.
              </p>
            </div>
            <button
              type="button"
              disabled={applyingKcal}
              onClick={handleApplyKcal}
              className="shrink-0 rounded-lg bg-amber-400 px-3 py-2 text-xs font-bold text-slate-950 transition hover:bg-amber-300 active:scale-[0.98] disabled:opacity-50"
            >
              {applyingKcal ? 'Applying…' : 'Apply'}
            </button>
          </div>
        )}
      </section>

      {/* Weight Trend SVG Chart */}
      <section className="surface-card rounded-2xl p-4">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-emerald-400" />
            <h2 className="text-sm font-semibold text-slate-100">Weight Trend</h2>
          </div>
          {latestWeight?.fat_pct !== null && latestWeight?.fat_pct !== undefined && (
            <span className="font-mono-num text-xs text-slate-400">
              Body fat {latestWeight.fat_pct.toFixed(1)}%
            </span>
          )}
        </div>
        <WeightTrendChart entries={data.weightLog} />
      </section>

      {/* Today's Nutrition Snapshot */}
      <section
        onClick={onOpenNutrition}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onOpenNutrition();
          }
        }}
        className="surface-card cursor-pointer rounded-2xl p-4 transition hover:border-white/15 active:scale-[0.995]"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Flame className="h-4 w-4 text-amber-400" />
            <h2 className="text-sm font-semibold text-slate-100">Today&apos;s Fuel</h2>
          </div>
          <span className="text-xs font-medium text-emerald-400">Open Nutrition →</span>
        </div>

        <div className="mt-3 space-y-3">
          <div>
            <div className="mb-1 flex justify-between text-xs">
              <span className="text-slate-400">Calories</span>
              <span className="font-mono-num text-slate-200">
                <strong className="text-slate-50">{todayKcal.toLocaleString()}</strong> /{' '}
                {kcalTarget.toLocaleString()} kcal
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-white/5">
              <div
                className="h-full rounded-full bg-emerald-500 transition-all duration-300"
                style={{ width: `${kcalPct}%` }}
              />
            </div>
          </div>

          <div>
            <div className="mb-1 flex justify-between text-xs">
              <span className="text-slate-400">Protein</span>
              <span className="font-mono-num text-slate-200">
                <strong className="text-slate-50">{todayProtein}</strong> /{' '}
                {proteinTarget} g
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-white/5">
              <div
                className="h-full rounded-full bg-sky-400 transition-all duration-300"
                style={{ width: `${proteinPct}%` }}
              />
            </div>
          </div>
        </div>
      </section>

      {/* Quick Weigh-In */}
      <section className="surface-card rounded-2xl p-4">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Scale className="h-4 w-4 text-slate-300" />
            <h2 className="text-sm font-semibold text-slate-100">Quick Weigh-In</h2>
          </div>
          <span className="font-mono-num text-xs text-slate-500">{today}</span>
        </div>
        <form onSubmit={handleQuickWeightSubmit} className="flex items-center gap-2">
          <div className="relative min-w-0 flex-1">
            <input
              type="number"
              inputMode="decimal"
              step="0.1"
              min="30"
              max="250"
              placeholder={latestWeight ? latestWeight.weight_kg.toFixed(1) : '76.0'}
              value={weightInput}
              onChange={(e) => setWeightInput(e.target.value)}
              className="h-11 w-full rounded-xl border border-white/10 bg-[#0B0D10] pl-3 pr-9 font-mono-num text-sm text-slate-100 placeholder:text-slate-600 focus:border-emerald-500/60 focus:outline-none"
              aria-label="Body weight in kg"
              required
            />
            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-500">
              kg
            </span>
          </div>
          <div className="relative w-24 shrink-0">
            <input
              type="number"
              inputMode="decimal"
              step="0.1"
              min="3"
              max="60"
              placeholder="BF %"
              value={fatInput}
              onChange={(e) => setFatInput(e.target.value)}
              className="h-11 w-full rounded-xl border border-white/10 bg-[#0B0D10] px-3 font-mono-num text-sm text-slate-100 placeholder:text-slate-600 focus:border-emerald-500/60 focus:outline-none"
              aria-label="Body fat percentage optional"
            />
          </div>
          <button
            type="submit"
            disabled={submittingWeight || !weightInput}
            className="h-11 shrink-0 rounded-xl bg-emerald-500 px-4 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400 active:scale-[0.98] disabled:opacity-40"
          >
            Log
          </button>
        </form>
      </section>

      {/* Weekly Check-In History */}
      {data.weeklySummary.length > 0 && (
        <section className="surface-card rounded-2xl p-4">
          <div className="mb-3 flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-slate-400" />
            <h2 className="text-sm font-semibold text-slate-100">Weekly Check-Ins</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-white/8 text-[11px] uppercase tracking-wider text-slate-500">
                  <th className="pb-2 pr-2 font-medium">Week</th>
                  <th className="pb-2 px-2 font-medium">Avg kg</th>
                  <th className="pb-2 px-2 font-medium">Delta</th>
                  <th className="pb-2 px-2 font-medium">Avg kcal</th>
                  <th className="pb-2 pl-2 text-right font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {data.weeklySummary
                  .slice()
                  .reverse()
                  .slice(0, 6)
                  .map((row) => {
                    const rowMeta = STATUS_META[row.status] ?? STATUS_META.insufficient_data;
                    return (
                      <tr key={row.week_start}>
                        <td className="py-2.5 pr-2 font-medium text-slate-300">
                          {formatShortDate(row.week_start)}
                        </td>
                        <td className="py-2.5 px-2 font-mono-num text-slate-200">
                          {row.avg_weight_kg !== null ? row.avg_weight_kg.toFixed(2) : '—'}
                        </td>
                        <td className="py-2.5 px-2 font-mono-num text-slate-300">
                          {row.weight_delta_kg !== null
                            ? `${row.weight_delta_kg >= 0 ? '+' : ''}${row.weight_delta_kg.toFixed(2)}`
                            : '—'}
                        </td>
                        <td className="py-2.5 px-2 font-mono-num text-slate-300">
                          {row.avg_calories !== null ? row.avg_calories.toLocaleString() : '—'}
                        </td>
                        <td className="py-2.5 pl-2 text-right">
                          <span
                            className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-semibold ${rowMeta.badgeClass}`}
                          >
                            {rowMeta.label}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
};
