import React, { useState } from 'react';
import {
  Activity,
  CloudOff,
  Dumbbell,
  RefreshCw,
  Settings,
  Utensils,
} from 'lucide-react';
import { useFitness } from './context/FitnessContext';
import { DashboardTab } from './features/dashboard/DashboardTab';
import { NutritionTab } from './features/nutrition/NutritionTab';
import { SettingsTab } from './features/settings/SettingsTab';
import { WorkoutTab } from './features/workout/WorkoutTab';
import { loadActiveWorkoutSession } from './lib/storage';

type TabKey = 'dashboard' | 'workout' | 'nutrition' | 'settings';

export const App: React.FC = () => {
  const { settings, syncState, pendingCount, isOnline, syncNow, toast } = useFitness();
  const [activeTab, setActiveTab] = useState<TabKey>('dashboard');
  const [hasActiveWorkout, setHasActiveWorkout] = useState<boolean>(() =>
    Boolean(loadActiveWorkoutSession()),
  );

  const renderSyncBadge = () => {
    if (settings.demoMode) {
      return (
        <button
          type="button"
          onClick={() => setActiveTab('settings')}
          className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[11px] font-semibold text-amber-300"
        >
          Demo Mode
        </button>
      );
    }

    if (!isOnline || syncState === 'offline') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-slate-500/30 bg-slate-500/15 px-2.5 py-1 text-[11px] font-semibold text-slate-300">
          <CloudOff className="h-3 w-3" />
          Offline{pendingCount > 0 ? ` (${pendingCount})` : ''}
        </span>
      );
    }

    if (syncState === 'syncing') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/12 px-2.5 py-1 text-[11px] font-semibold text-emerald-300">
          <RefreshCw className="h-3 w-3 animate-spin" />
          Syncing
        </span>
      );
    }

    if (syncState === 'error' || pendingCount > 0) {
      return (
        <button
          type="button"
          onClick={() => void syncNow()}
          className="inline-flex items-center gap-1 rounded-full border border-rose-500/30 bg-rose-500/15 px-2.5 py-1 text-[11px] font-semibold text-rose-300"
        >
          {pendingCount > 0 ? `${pendingCount} Queued` : 'Retry Sync'}
        </button>
      );
    }

    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-300">
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
        Live
      </span>
    );
  };

  const navItems: Array<{ key: TabKey; label: string; icon: React.ReactNode }> = [
    { key: 'dashboard', label: 'Overview', icon: <Activity className="h-5 w-5" /> },
    { key: 'workout', label: 'Workout', icon: <Dumbbell className="h-5 w-5" /> },
    { key: 'nutrition', label: 'Nutrition', icon: <Utensils className="h-5 w-5" /> },
    { key: 'settings', label: 'Settings', icon: <Settings className="h-5 w-5" /> },
  ];

  return (
    <div className="min-h-dvh bg-[#0B0D10] text-slate-100">
      {/* Top Bar */}
      <header className="pt-safe sticky top-0 z-30 border-b border-white/[0.06] bg-[#0B0D10]/90 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-lg items-center justify-between px-4">
          <div className="flex items-center gap-2.5">
            <img src="./icon-192.svg" alt="" className="h-7 w-7 rounded-lg" />
            <div>
              <h1 className="text-sm font-bold tracking-tight text-slate-50">IronLedger</h1>
              <p className="text-[10px] font-medium uppercase tracking-widest text-slate-500">
                Lean Bulk OS
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {renderSyncBadge()}
            {!settings.demoMode && (
              <button
                type="button"
                onClick={() => void syncNow()}
                disabled={syncState === 'syncing'}
                className="flex h-8 w-8 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-slate-300 hover:bg-white/10 disabled:opacity-40"
                aria-label="Sync now"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncState === 'syncing' ? 'animate-spin' : ''}`} />
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-lg px-4 pb-28 pt-4">
        {activeTab === 'dashboard' && (
          <DashboardTab onOpenNutrition={() => setActiveTab('nutrition')} />
        )}
        {activeTab === 'workout' && <WorkoutTab onActiveChange={setHasActiveWorkout} />}
        {activeTab === 'nutrition' && <NutritionTab />}
        {activeTab === 'settings' && <SettingsTab />}
      </main>

      {/* Toast Feedback */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none fixed inset-x-0 top-16 z-50 mx-auto flex max-w-lg justify-center px-4"
        >
          <div
            className={`rounded-xl border px-3.5 py-2 text-xs font-semibold shadow-2xl backdrop-blur-md ${
              toast.tone === 'error'
                ? 'border-rose-500/40 bg-rose-950/90 text-rose-100'
                : toast.tone === 'info'
                  ? 'border-white/15 bg-[#181E27]/95 text-slate-100'
                  : 'border-emerald-500/40 bg-[#0D231B]/95 text-emerald-100'
            }`}
          >
            {toast.text}
          </div>
        </div>
      )}

      {/* Bottom Navigation */}
      <nav
        aria-label="Primary navigation"
        className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-white/[0.07] bg-[#0E1116]/95 backdrop-blur-lg"
      >
        <div className="mx-auto grid max-w-lg grid-cols-4 px-2 pt-1.5">
          {navItems.map((item) => {
            const active = activeTab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => setActiveTab(item.key)}
                className={`relative flex flex-col items-center justify-center gap-1 rounded-xl py-2 text-[11px] font-medium transition ${
                  active ? 'text-emerald-400' : 'text-slate-500 hover:text-slate-300'
                }`}
              >
                <span className="relative">
                  {item.icon}
                  {item.key === 'workout' && hasActiveWorkout && (
                    <span className="absolute -right-1 -top-1 h-2 w-2 rounded-full bg-emerald-400 ring-2 ring-[#0E1116]" />
                  )}
                </span>
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
};
