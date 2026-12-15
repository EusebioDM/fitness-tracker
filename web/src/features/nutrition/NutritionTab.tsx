import React, { useMemo, useState } from 'react';
import {
  Camera,
  ExternalLink,
  Plus,
  ScanBarcode,
  Trash2,
  Utensils,
} from 'lucide-react';
import { useFitness } from '../../context/FitnessContext';
import { getLocalDateStr, getLocalTimeStr } from '../../lib/leanBulk';
import type { NutritionEntry, NutritionSource } from '../../types/fitness';
import { BarcodeScannerModal } from './BarcodeScannerModal';

const SOURCE_LABELS: Record<NutritionSource, { label: string; className: string }> = {
  ag_photo: { label: 'AG Photo', className: 'bg-emerald-500/15 text-emerald-300' },
  ag_text: { label: 'AG Text', className: 'bg-sky-500/15 text-sky-300' },
  barcode: { label: 'Barcode', className: 'bg-amber-500/15 text-amber-300' },
  manual: { label: 'Manual', className: 'bg-white/10 text-slate-300' },
};

const MacroRing: React.FC<{
  label: string;
  current: number;
  target: number;
  unit: string;
  stroke: string;
}> = ({ label, current, target, unit, stroke }) => {
  const safeCurrent = Number.isFinite(current) ? Math.max(0, current) : 0;
  const safeTarget = Number.isFinite(target) && target > 0 ? target : 1;
  const pct = Math.min(1, safeCurrent / safeTarget);
  const remaining = Math.round(safeTarget - safeCurrent);
  const r = 42;
  const circ = 2 * Math.PI * r;
  const dashOffset = circ * (1 - pct);

  return (
    <div className="surface-inset flex flex-col items-center rounded-2xl p-3.5">
      <div className="relative flex h-24 w-24 items-center justify-center">
        <svg className="h-24 w-24 -rotate-90" viewBox="0 0 100 100">
          <circle
            cx="50"
            cy="50"
            r={r}
            fill="none"
            stroke="rgba(255,255,255,0.07)"
            strokeWidth="8"
          />
          <circle
            cx="50"
            cy="50"
            r={r}
            fill="none"
            stroke={stroke}
            strokeWidth="8"
            strokeLinecap="round"
            strokeDasharray={circ}
            strokeDashoffset={dashOffset}
            className="transition-all duration-500"
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="font-mono-num text-base font-bold text-slate-50">
            {Math.round(safeCurrent).toLocaleString()}
          </span>
          <span className="font-mono-num text-[10px] text-slate-400">
            / {Math.round(safeTarget).toLocaleString()} {unit}
          </span>
        </div>
      </div>

      <div className="mt-2 text-xs font-semibold text-slate-200">{label}</div>
      <div className="mt-0.5 font-mono-num text-[11px] text-slate-400">
        {remaining >= 0 ? `${remaining.toLocaleString()} ${unit} left` : `+${Math.abs(remaining).toLocaleString()} over`}
      </div>
    </div>
  );
};

export const NutritionTab: React.FC = () => {
  const { data, logNutrition, deleteNutrition } = useFitness();
  const [showBarcode, setShowBarcode] = useState(false);
  const [showManual, setShowManual] = useState(false);
  const [mealName, setMealName] = useState('');
  const [calories, setCalories] = useState('');
  const [protein, setProtein] = useState('');
  const [carbs, setCarbs] = useState('');
  const [fat, setFat] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const today = getLocalDateStr();
  const todayMeals = useMemo(
    () =>
      data.nutritionRecent
        .filter((m) => m.date === today)
        .slice()
        .sort((a, b) => (a.time || '').localeCompare(b.time || '')),
    [data.nutritionRecent, today],
  );

  const totals = useMemo(
    () =>
      todayMeals.reduce(
        (acc, m) => ({
          calories: acc.calories + (Number(m.calories) || 0),
          protein: acc.protein + (Number(m.protein_g) || 0),
          carbs: acc.carbs + (Number(m.carbs_g) || 0),
          fat: acc.fat + (Number(m.fat_g) || 0),
        }),
        { calories: 0, protein: 0, carbs: 0, fat: 0 },
      ),
    [todayMeals],
  );

  const parseMacro = (val: string): number => {
    const n = Number(val.replace(',', '.'));
    return Number.isFinite(n) && n > 0 ? Math.round(n * 10) / 10 : 0;
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const kcal = Number(calories.replace(',', '.'));
    if (!mealName.trim() || !Number.isFinite(kcal) || kcal <= 0) return;

    setSubmitting(true);
    try {
      const entry: NutritionEntry = {
        id: `meal_${Date.now()}`,
        date: today,
        time: getLocalTimeStr(),
        meal_name: mealName.trim(),
        calories: Math.round(kcal),
        protein_g: parseMacro(protein),
        carbs_g: parseMacro(carbs),
        fat_g: parseMacro(fat),
        source: 'manual',
        confidence: 'high',
        notes: notes.trim(),
      };
      await logNutrition(entry);
      setMealName('');
      setCalories('');
      setProtein('');
      setCarbs('');
      setFat('');
      setNotes('');
      setShowManual(false);
    } finally {
      setSubmitting(false);
    }
  };

  const rawAgUrl = (data.config.ag_chat_url || '').trim();
  const agUrl = /^https?:\/\//i.test(rawAgUrl) ? rawAgUrl : 'https://antigravity.google';

  return (
    <div className="space-y-4">
      {/* Macro Rings */}
      <section className="surface-card rounded-2xl p-4">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-100">Today&apos;s Targets</h2>
          <span className="font-mono-num text-xs text-slate-500">{today}</span>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <MacroRing
            label="Calories"
            current={totals.calories}
            target={data.config.daily_calories_target}
            unit="kcal"
            stroke="#10B981"
          />
          <MacroRing
            label="Protein"
            current={totals.protein}
            target={data.config.daily_protein_target}
            unit="g"
            stroke="#38BDF8"
          />
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
          <div className="surface-inset flex items-center justify-between rounded-xl px-3 py-2">
            <span className="text-slate-400">Carbs</span>
            <span className="font-mono-num font-semibold text-slate-200">
              {Math.round(totals.carbs)} g
            </span>
          </div>
          <div className="surface-inset flex items-center justify-between rounded-xl px-3 py-2">
            <span className="text-slate-400">Fat</span>
            <span className="font-mono-num font-semibold text-slate-200">
              {Math.round(totals.fat)} g
            </span>
          </div>
        </div>
      </section>

      {/* Primary Logging Actions */}
      <div className="grid grid-cols-1 gap-2.5">
        <a
          href={agUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="flex h-12 items-center justify-between rounded-2xl bg-emerald-500 px-4 text-sm font-bold text-slate-950 transition hover:bg-emerald-400 active:scale-[0.99]"
        >
          <span className="flex items-center gap-2">
            <Camera className="h-4 w-4" />
            Log Food Photo in Antigravity
          </span>
          <ExternalLink className="h-4 w-4 opacity-80" />
        </a>

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => setShowBarcode(true)}
            className="flex h-11 items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/5 text-xs font-semibold text-slate-100 transition hover:bg-white/10 active:scale-[0.98]"
          >
            <ScanBarcode className="h-4 w-4 text-amber-400" />
            Scan Barcode
          </button>
          <button
            type="button"
            onClick={() => setShowManual((v) => !v)}
            className="flex h-11 items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/5 text-xs font-semibold text-slate-100 transition hover:bg-white/10 active:scale-[0.98]"
          >
            <Plus className="h-4 w-4 text-emerald-400" />
            {showManual ? 'Close Manual' : 'Manual Entry'}
          </button>
        </div>
      </div>

      {/* Inline Manual Entry Form */}
      {showManual && (
        <form onSubmit={handleManualSubmit} className="surface-card space-y-3 rounded-2xl p-4">
          <h3 className="text-sm font-semibold text-slate-100">Quick Manual Meal</h3>
          <input
            type="text"
            required
            placeholder="Meal name (e.g. Whey Shake + Banana)"
            value={mealName}
            onChange={(e) => setMealName(e.target.value)}
            className="h-11 w-full rounded-xl border border-white/10 bg-[#0B0D10] px-3 text-sm text-slate-100 placeholder:text-slate-600 focus:border-emerald-500/60 focus:outline-none"
          />
          <div className="grid grid-cols-4 gap-2">
            <label className="block">
              <span className="text-[10px] uppercase text-slate-500">kcal *</span>
              <input
                type="number"
                inputMode="numeric"
                required
                min="1"
                value={calories}
                onChange={(e) => setCalories(e.target.value)}
                className="mt-1 h-10 w-full rounded-xl border border-white/10 bg-[#0B0D10] px-2 font-mono-num text-sm text-slate-100"
              />
            </label>
            <label className="block">
              <span className="text-[10px] uppercase text-slate-500">Pro (g)</span>
              <input
                type="number"
                inputMode="decimal"
                min="0"
                step="0.5"
                value={protein}
                onChange={(e) => setProtein(e.target.value)}
                className="mt-1 h-10 w-full rounded-xl border border-white/10 bg-[#0B0D10] px-2 font-mono-num text-sm text-slate-100"
              />
            </label>
            <label className="block">
              <span className="text-[10px] uppercase text-slate-500">Carb (g)</span>
              <input
                type="number"
                inputMode="decimal"
                min="0"
                step="0.5"
                value={carbs}
                onChange={(e) => setCarbs(e.target.value)}
                className="mt-1 h-10 w-full rounded-xl border border-white/10 bg-[#0B0D10] px-2 font-mono-num text-sm text-slate-100"
              />
            </label>
            <label className="block">
              <span className="text-[10px] uppercase text-slate-500">Fat (g)</span>
              <input
                type="number"
                inputMode="decimal"
                min="0"
                step="0.5"
                value={fat}
                onChange={(e) => setFat(e.target.value)}
                className="mt-1 h-10 w-full rounded-xl border border-white/10 bg-[#0B0D10] px-2 font-mono-num text-sm text-slate-100"
              />
            </label>
          </div>
          <input
            type="text"
            placeholder="Notes (optional, e.g. 30g whey; 300ml milk)"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="h-10 w-full rounded-xl border border-white/10 bg-[#0B0D10] px-3 text-xs text-slate-200 placeholder:text-slate-600 focus:border-emerald-500/60 focus:outline-none"
          />
          <button
            type="submit"
            disabled={submitting}
            className="h-11 w-full rounded-xl bg-emerald-500 text-sm font-bold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
          >
            {submitting ? 'Logging…' : 'Save Meal'}
          </button>
        </form>
      )}

      {/* Today's Logged Meals */}
      <section className="surface-card rounded-2xl p-4">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Utensils className="h-4 w-4 text-slate-400" />
            <h3 className="text-sm font-semibold text-slate-100">Today&apos;s Meals</h3>
          </div>
          <span className="font-mono-num text-xs text-slate-500">{todayMeals.length} logged</span>
        </div>

        {todayMeals.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/10 p-6 text-center text-xs text-slate-400">
            No meals logged today yet. Snap a photo in Antigravity, scan a barcode, or add manually.
          </div>
        ) : (
          <div className="divide-y divide-white/6">
            {todayMeals.map((meal) => {
              const badge = SOURCE_LABELS[meal.source] ?? SOURCE_LABELS.manual;
              return (
                <div key={meal.id} className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono-num text-[11px] text-slate-500">
                        {meal.time || '--:--'}
                      </span>
                      <span className="truncate text-sm font-semibold text-slate-100">
                        {meal.meal_name}
                      </span>
                      <span className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${badge.className}`}>
                        {badge.label}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap gap-2 font-mono-num text-xs text-slate-300">
                      <span className="font-semibold text-emerald-400">{meal.calories} kcal</span>
                      <span className="text-sky-300">{meal.protein_g}g P</span>
                      <span className="text-slate-400">{meal.carbs_g}g C</span>
                      <span className="text-slate-400">{meal.fat_g}g F</span>
                    </div>
                    {meal.notes && (
                      <p className="mt-1 truncate text-[11px] text-slate-500">{meal.notes}</p>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => void deleteNutrition(meal.id)}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-rose-500/10 hover:text-rose-400"
                    aria-label={`Delete ${meal.meal_name}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {showBarcode && (
        <BarcodeScannerModal
          onLog={logNutrition}
          onClose={() => setShowBarcode(false)}
        />
      )}
    </div>
  );
};
