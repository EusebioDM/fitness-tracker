import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type {
  BootstrapData,
  ConnectionSettings,
  FitnessConfig,
  MutationAction,
  NutritionEntry,
  PendingMutation,
  RawBootstrapData,
  RoutineExercise,
  WeightEntry,
  WorkoutSetLog,
} from '../types/fitness';
import { fetchBootstrap, pingApi, postMutation } from '../lib/api';
import { buildDemoBootstrap } from '../lib/demoData';
import { computeRolling7dAvg, computeWeeklySummaries, getLocalDateStr } from '../lib/leanBulk';
import {
  loadCachedBootstrap,
  loadConnectionSettings,
  loadPendingQueue,
  saveCachedBootstrap,
  saveConnectionSettings,
  savePendingQueue,
} from '../lib/storage';

export type SyncState = 'idle' | 'syncing' | 'error' | 'offline';

export interface ToastMessage {
  id: string;
  text: string;
  tone: 'success' | 'info' | 'error';
}

interface FitnessContextValue {
  data: BootstrapData;
  settings: ConnectionSettings;
  pendingCount: number;
  syncState: SyncState;
  lastSyncedAt: string | null;
  lastError: string | null;
  isOnline: boolean;
  toast: ToastMessage | null;
  showToast: (text: string, tone?: ToastMessage['tone']) => void;
  updateSettings: (next: ConnectionSettings, syncImmediately?: boolean) => Promise<void>;
  testConnection: (url: string, token: string) => Promise<void>;
  syncNow: () => Promise<void>;
  logWorkoutSets: (sets: WorkoutSetLog[]) => Promise<void>;
  saveRoutines: (routines: RoutineExercise[]) => Promise<void>;
  logNutrition: (entry: NutritionEntry) => Promise<void>;
  deleteNutrition: (id: string) => Promise<void>;
  logWeight: (entry: { date?: string; weight_kg: number; fat_pct?: number | null }) => Promise<void>;
  updateConfig: (updates: Partial<FitnessConfig>) => Promise<void>;
  applyWeeklyAdjustment: (calories: number) => Promise<void>;
  syncWithings: (backfill?: boolean) => Promise<void>;
  installWithingsTrigger: () => Promise<void>;
}

const FitnessContext = createContext<FitnessContextValue | null>(null);

export function rebuildLastExerciseSets(workouts: WorkoutSetLog[]): Record<string, WorkoutSetLog[]> {
  const byEx = new Map<string, WorkoutSetLog[]>();
  for (const s of workouts) {
    if (!s.exercise_name) continue;
    const arr = byEx.get(s.exercise_name) ?? [];
    arr.push(s);
    byEx.set(s.exercise_name, arr);
  }
  const map: Record<string, WorkoutSetLog[]> = {};
  for (const [ex, list] of byEx.entries()) {
    const sorted = list.slice().sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return (b.timestamp || '').localeCompare(a.timestamp || '');
    });
    const latestSession = sorted[0].session_id || sorted[0].date;
    map[ex] = sorted
      .filter((s) => (s.session_id || s.date) === latestSession)
      .sort((a, b) => a.set_num - b.set_num);
  }
  return map;
}

export function normalizeBootstrap(raw: RawBootstrapData): BootstrapData {
  const today = getLocalDateStr();
  const config = raw.config;
  const routines = raw.routines ?? [];
  const recentWorkouts = raw.recentWorkouts ?? [];
  const nutritionRecent = raw.nutritionRecent ?? [];
  const weightLog = computeRolling7dAvg(raw.weightLog ?? []);
  const lastExerciseSets = rebuildLastExerciseSets(recentWorkouts);
  const nutritionToday = nutritionRecent.filter((m) => m.date === today);
  const weeklySummary = computeWeeklySummaries(weightLog, nutritionRecent, config);

  return {
    today,
    config,
    routines,
    recentWorkouts,
    lastExerciseSets,
    nutritionToday,
    nutritionRecent,
    weightLog,
    weeklySummary,
    serverTime: raw.serverTime ?? new Date().toISOString(),
  };
}

export const FitnessProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [settings, setSettings] = useState<ConnectionSettings>(() => loadConnectionSettings());
  const [data, setData] = useState<BootstrapData>(() => {
    const s = loadConnectionSettings();
    if (s.demoMode || !s.apiUrl) {
      return buildDemoBootstrap();
    }
    const cached = loadCachedBootstrap();
    return cached ? normalizeBootstrap(cached) : buildDemoBootstrap();
  });
  const [queue, setQueue] = useState<PendingMutation[]>(() => loadPendingQueue());
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [syncState, setSyncState] = useState<SyncState>('idle');
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const toastTimerRef = useRef<number | null>(null);
  const flushPromiseRef = useRef<Promise<boolean> | null>(null);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const showToast = useCallback((text: string, tone: ToastMessage['tone'] = 'success') => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    setToast({ id: String(Date.now()), text, tone });
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3200);
  }, []);

  const persistData = useCallback((next: BootstrapData, isDemo: boolean) => {
    setData(next);
    if (!isDemo) {
      saveCachedBootstrap(next);
    }
  }, []);

  const persistQueue = useCallback((nextQueue: PendingMutation[]) => {
    setQueue(nextQueue);
    savePendingQueue(nextQueue);
  }, []);

  const flushQueue = useCallback(
    async (activeSettings: ConnectionSettings): Promise<boolean> => {
      if (activeSettings.demoMode || !activeSettings.apiUrl || !activeSettings.apiToken) return true;
      if (!navigator.onLine) {
        setSyncState('offline');
        return false;
      }
      if (flushPromiseRef.current) {
        return flushPromiseRef.current;
      }
      if (loadPendingQueue().length === 0) return true;

      const run = (async (): Promise<boolean> => {
        setSyncState('syncing');
        try {
          while (true) {
            const current = loadPendingQueue();
            if (current.length === 0) break;
            if (!navigator.onLine) {
              setSyncState('offline');
              return false;
            }
            const item = current[0];
            await postMutation(
              activeSettings.apiUrl,
              activeSettings.apiToken,
              item.action,
              item.payload,
            );
            const latest = loadPendingQueue();
            persistQueue(latest.filter((q) => q.id !== item.id));
          }
          setLastError(null);
          return true;
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          setLastError(msg);
          setSyncState('error');
          return false;
        } finally {
          flushPromiseRef.current = null;
        }
      })();

      flushPromiseRef.current = run;
      return run;
    },
    [persistQueue],
  );

  const syncWithSettings = useCallback(
    async (activeSettings: ConnectionSettings): Promise<boolean> => {
      if (activeSettings.demoMode || !activeSettings.apiUrl) {
        setSyncState('idle');
        return true;
      }
      if (!navigator.onLine) {
        setSyncState('offline');
        return false;
      }

      setSyncState('syncing');
      try {
        const flushed = await flushQueue(activeSettings);
        if (!flushed) return false;
        const raw = await fetchBootstrap(activeSettings.apiUrl, activeSettings.apiToken);
        const fresh = normalizeBootstrap(raw);
        persistData(fresh, false);
        setLastSyncedAt(new Date().toISOString());
        setLastError(null);
        setSyncState('idle');
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setLastError(msg);
        setSyncState('error');
        return false;
      }
    },
    [flushQueue, persistData],
  );

  const syncNow = useCallback(async () => {
    if (settings.demoMode) {
      showToast('Demo Mode active — connect your Apps Script URL in Settings to sync live.', 'info');
      return;
    }
    await syncWithSettings(settings);
  }, [settings, syncWithSettings, showToast]);

  // Initial sync & online/visibility auto-flush listeners
  useEffect(() => {
    if (!settings.demoMode && settings.apiUrl && settings.apiToken) {
      void syncWithSettings(settings);
    }
    // Run only when connection identity changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.demoMode, settings.apiUrl, settings.apiToken]);

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      if (!settings.demoMode && settings.apiUrl && settings.apiToken) {
        void syncWithSettings(settings);
      }
    };
    const handleOffline = () => {
      setIsOnline(false);
      setSyncState('offline');
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && navigator.onLine && !settings.demoMode && settings.apiUrl) {
        const q = loadPendingQueue();
        if (q.length > 0) {
          void syncWithSettings(settings);
        }
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [settings, syncWithSettings]);

  const enqueueAndSync = useCallback(
    async (action: MutationAction, payload: Record<string, unknown>, refreshAfter = false) => {
      if (settings.demoMode || !settings.apiUrl || !settings.apiToken) {
        return;
      }

      const item: PendingMutation = {
        id: `mut_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        action,
        payload,
        createdAt: new Date().toISOString(),
      };

      const nextQueue = [...loadPendingQueue(), item];
      persistQueue(nextQueue);

      if (!navigator.onLine) {
        setSyncState('offline');
        showToast('Saved offline — will sync automatically when back online.', 'info');
        return;
      }

      const ok = await flushQueue(settings);
      if (ok) {
        setLastSyncedAt(new Date().toISOString());
        setSyncState('idle');
        if (refreshAfter) {
          await syncWithSettings(settings);
        }
      } else {
        showToast('Sync delayed — queued locally for retry.', 'info');
      }
    },
    [settings, persistQueue, flushQueue, syncWithSettings, showToast],
  );

  const updateSettings = useCallback(
    async (next: ConnectionSettings, syncImmediately = false) => {
      saveConnectionSettings(next);
      setSettings(next);
      if (next.demoMode || !next.apiUrl) {
        setData(buildDemoBootstrap());
        setSyncState('idle');
        setLastError(null);
        showToast('Switched to Demo Mode', 'info');
        return;
      }
      if (syncImmediately) {
        const ok = await syncWithSettings(next);
        showToast(
          ok ? 'Settings saved & synced' : 'Settings saved — sync failed, check error below',
          ok ? 'success' : 'error',
        );
      } else {
        showToast('Connection settings saved', 'success');
      }
    },
    [syncWithSettings, showToast],
  );

  const testConnection = useCallback(async (url: string, token: string) => {
    await pingApi(url, token);
  }, []);

  const logWorkoutSets = useCallback(
    async (sets: WorkoutSetLog[]) => {
      if (sets.length === 0) return;
      const mergedWorkouts = [...data.recentWorkouts, ...sets];
      const next: BootstrapData = {
        ...data,
        recentWorkouts: mergedWorkouts,
        lastExerciseSets: rebuildLastExerciseSets(mergedWorkouts),
      };
      persistData(next, settings.demoMode);
      showToast(`Logged ${sets.length} set${sets.length === 1 ? '' : 's'}`, 'success');
      await enqueueAndSync('log_workout_sets', { sets });
    },
    [data, settings.demoMode, persistData, showToast, enqueueAndSync],
  );

  const saveRoutines = useCallback(
    async (routines: RoutineExercise[]) => {
      const next: BootstrapData = { ...data, routines };
      persistData(next, settings.demoMode);
      showToast('Routines updated', 'success');
      await enqueueAndSync('save_routines', { routines });
    },
    [data, settings.demoMode, persistData, showToast, enqueueAndSync],
  );

  const logNutrition = useCallback(
    async (entry: NutritionEntry) => {
      const today = getLocalDateStr();
      const nextRecent = [...data.nutritionRecent, entry];
      const nextToday = entry.date === today ? [...data.nutritionToday, entry] : data.nutritionToday;
      const nextWeekly = computeWeeklySummaries(data.weightLog, nextRecent, data.config);

      persistData(
        {
          ...data,
          nutritionRecent: nextRecent,
          nutritionToday: nextToday,
          weeklySummary: nextWeekly,
        },
        settings.demoMode,
      );
      showToast(`Logged ${entry.meal_name} (${entry.calories} kcal)`, 'success');
      await enqueueAndSync('log_nutrition', entry as unknown as Record<string, unknown>);
    },
    [data, settings.demoMode, persistData, showToast, enqueueAndSync],
  );

  const deleteNutrition = useCallback(
    async (id: string) => {
      const nextRecent = data.nutritionRecent.filter((m) => m.id !== id);
      const nextToday = data.nutritionToday.filter((m) => m.id !== id);
      const nextWeekly = computeWeeklySummaries(data.weightLog, nextRecent, data.config);
      persistData(
        {
          ...data,
          nutritionRecent: nextRecent,
          nutritionToday: nextToday,
          weeklySummary: nextWeekly,
        },
        settings.demoMode,
      );
      showToast('Meal removed', 'info');
      await enqueueAndSync('delete_nutrition', { id });
    },
    [data, settings.demoMode, persistData, showToast, enqueueAndSync],
  );

  const logWeight = useCallback(
    async (entry: { date?: string; weight_kg: number; fat_pct?: number | null }) => {
      const targetDate = entry.date || getLocalDateStr();
      const existingIdx = data.weightLog.findIndex((w) => w.date === targetDate);
      const nextRaw: WeightEntry[] = [...data.weightLog];
      const newRec: WeightEntry = {
        date: targetDate,
        weight_kg: Math.round(entry.weight_kg * 100) / 100,
        fat_pct:
          entry.fat_pct !== undefined
            ? entry.fat_pct
            : existingIdx >= 0
              ? nextRaw[existingIdx].fat_pct
              : null,
        source: 'manual',
        external_id: '',
        rolling_7d_avg: null,
      };
      if (existingIdx >= 0) {
        nextRaw[existingIdx] = newRec;
      } else {
        nextRaw.push(newRec);
      }

      const withAvg = computeRolling7dAvg(nextRaw);
      const latestWt = withAvg.length > 0 ? withAvg[withAvg.length - 1].weight_kg : 75;
      const nextConfig: FitnessConfig = {
        ...data.config,
        daily_protein_target: Math.round(latestWt * (data.config.protein_per_kg || 2.0)),
      };
      const nextWeekly = computeWeeklySummaries(withAvg, data.nutritionRecent, nextConfig);

      persistData(
        {
          ...data,
          config: nextConfig,
          weightLog: withAvg,
          weeklySummary: nextWeekly,
        },
        settings.demoMode,
      );
      showToast(`Logged ${newRec.weight_kg.toFixed(1)} kg`, 'success');
      await enqueueAndSync(
        'log_weight',
        {
          date: newRec.date,
          weight_kg: newRec.weight_kg,
          fat_pct: newRec.fat_pct,
          source: 'manual',
          weeklySummary: nextWeekly,
        },
        true,
      );
    },
    [data, settings.demoMode, persistData, showToast, enqueueAndSync],
  );

  const updateConfig = useCallback(
    async (updates: Partial<FitnessConfig>) => {
      // Never mutate daily_protein_target directly on the sheet (it's a live formula in B8)
      const safeUpdates: Record<string, unknown> = { ...updates };
      delete safeUpdates.daily_protein_target;

      const latestWt =
        data.weightLog.length > 0 ? data.weightLog[data.weightLog.length - 1].weight_kg : 75;
      const nextConfig: FitnessConfig = {
        ...data.config,
        ...updates,
        daily_protein_target: Math.round(
          latestWt * (updates.protein_per_kg ?? data.config.protein_per_kg ?? 2.0),
        ),
      };
      const nextWeekly = computeWeeklySummaries(data.weightLog, data.nutritionRecent, nextConfig);

      persistData(
        {
          ...data,
          config: nextConfig,
          weeklySummary: nextWeekly,
        },
        settings.demoMode,
      );
      showToast('Targets updated', 'success');
      await enqueueAndSync('update_config', { updates: safeUpdates });
    },
    [data, settings.demoMode, persistData, showToast, enqueueAndSync],
  );

  const applyWeeklyAdjustment = useCallback(
    async (calories: number) => {
      const rounded = Math.round(calories);
      const nextConfig: FitnessConfig = {
        ...data.config,
        daily_calories_target: rounded,
      };
      const nextWeekly = computeWeeklySummaries(data.weightLog, data.nutritionRecent, nextConfig);
      persistData(
        {
          ...data,
          config: nextConfig,
          weeklySummary: nextWeekly,
        },
        settings.demoMode,
      );
      showToast(`Daily target adjusted to ${rounded.toLocaleString()} kcal`, 'success');
      await enqueueAndSync(
        'apply_weekly_adjustment',
        {
          calories: rounded,
          weeklySummary: nextWeekly,
        },
        true,
      );
    },
    [data, settings.demoMode, persistData, showToast, enqueueAndSync],
  );

  const syncWithings = useCallback(
    async (backfill = false) => {
      if (settings.demoMode || !settings.apiUrl || !settings.apiToken) {
        showToast('Connect your live Apps Script backend first to sync Withings.', 'info');
        return;
      }
      setSyncState('syncing');
      try {
        const res = await postMutation<{ inserted?: number; updated?: number; days_processed?: number }>(
          settings.apiUrl,
          settings.apiToken,
          'sync_withings',
          { backfill },
        );
        await syncWithSettings(settings);
        const r = res.result;
        showToast(
          `Withings synced: ${r?.inserted ?? 0} new, ${r?.updated ?? 0} updated`,
          'success',
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setLastError(msg);
        setSyncState('error');
        showToast(msg, 'error');
      }
    },
    [settings, syncWithSettings, showToast],
  );

  const installWithingsTrigger = useCallback(async () => {
    if (settings.demoMode || !settings.apiUrl || !settings.apiToken) {
      showToast('Connect your live Apps Script backend first to enable daily Withings sync.', 'info');
      return;
    }
    try {
      const res = await postMutation<{ installed?: boolean; hour?: number; timezone?: string }>(
        settings.apiUrl,
        settings.apiToken,
        'install_withings_trigger',
        {},
      );
      const hour = res.result?.hour ?? 10;
      const tz = res.result?.timezone ?? 'Europe/Berlin';
      showToast(
        `Daily Withings sync enabled (${String(hour).padStart(2, '0')}:00 ${tz})`,
        'success',
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      showToast(msg, 'error');
    }
  }, [settings, showToast]);

  const value = useMemo<FitnessContextValue>(
    () => ({
      data,
      settings,
      pendingCount: queue.length,
      syncState,
      lastSyncedAt,
      lastError,
      isOnline,
      toast,
      showToast,
      updateSettings,
      testConnection,
      syncNow,
      logWorkoutSets,
      saveRoutines,
      logNutrition,
      deleteNutrition,
      logWeight,
      updateConfig,
      applyWeeklyAdjustment,
      syncWithings,
      installWithingsTrigger,
    }),
    [
      data,
      settings,
      queue.length,
      syncState,
      lastSyncedAt,
      lastError,
      isOnline,
      toast,
      showToast,
      updateSettings,
      testConnection,
      syncNow,
      logWorkoutSets,
      saveRoutines,
      logNutrition,
      deleteNutrition,
      logWeight,
      updateConfig,
      applyWeeklyAdjustment,
      syncWithings,
      installWithingsTrigger,
    ],
  );

  return <FitnessContext.Provider value={value}>{children}</FitnessContext.Provider>;
};

export function useFitness(): FitnessContextValue {
  const ctx = useContext(FitnessContext);
  if (!ctx) throw new Error('useFitness must be used inside FitnessProvider');
  return ctx;
}
