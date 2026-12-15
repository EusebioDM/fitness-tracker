import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Cloud,
  ExternalLink,
  Eye,
  EyeOff,
  History,
  RefreshCw,
  Save,
  Scale,
  Sliders,
} from 'lucide-react';
import { useFitness } from '../../context/FitnessContext';
import type { FitnessConfig, GoalMode } from '../../types/fitness';

function buildWithingsAuthUrl(apiUrl: string, apiToken: string): string | null {
  const trimmedUrl = apiUrl.trim();
  const trimmedToken = apiToken.trim();
  if (!trimmedUrl || !trimmedToken) return null;
  try {
    const parsed = new URL(trimmedUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    parsed.searchParams.set('action', 'withings_auth');
    parsed.searchParams.set('token', trimmedToken);
    return parsed.toString();
  } catch {
    return null;
  }
}

export const SettingsTab: React.FC = () => {
  const {
    data,
    settings,
    pendingCount,
    lastSyncedAt,
    lastError,
    updateSettings,
    testConnection,
    updateConfig,
    syncWithings,
    installWithingsTrigger,
    showToast,
  } = useFitness();

  const [apiUrl, setApiUrl] = useState(settings.apiUrl);
  const [apiToken, setApiToken] = useState(settings.apiToken);
  const [demoMode, setDemoMode] = useState(settings.demoMode);
  const [showToken, setShowToken] = useState(false);
  const [testing, setTesting] = useState(false);
  const [savingConn, setSavingConn] = useState(false);
  const [syncingScale, setSyncingScale] = useState(false);
  const [installingTrigger, setInstallingTrigger] = useState(false);

  const [cfg, setCfg] = useState<FitnessConfig>(data.config);
  const [savingCfg, setSavingCfg] = useState(false);

  useEffect(() => {
    setCfg(data.config);
  }, [data.config]);

  const handleTest = async () => {
    if (!apiUrl.trim() || !apiToken.trim()) {
      showToast('Enter both Web App URL and API Secret Token first.', 'error');
      return;
    }
    setTesting(true);
    try {
      await testConnection(apiUrl.trim(), apiToken.trim());
      showToast('Connection verified with Apps Script!', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Connection failed', 'error');
    } finally {
      setTesting(false);
    }
  };

  const handleSaveConnection = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConn(true);
    try {
      await updateSettings(
        {
          apiUrl: apiUrl.trim(),
          apiToken: apiToken.trim(),
          demoMode,
        },
        !demoMode && Boolean(apiUrl.trim()),
      );
    } finally {
      setSavingConn(false);
    }
  };

  const handleWithings = async (backfill: boolean) => {
    setSyncingScale(true);
    try {
      await syncWithings(backfill);
    } finally {
      setSyncingScale(false);
    }
  };

  const handleInstallWithingsTrigger = async () => {
    setInstallingTrigger(true);
    try {
      await installWithingsTrigger();
    } finally {
      setInstallingTrigger(false);
    }
  };

  const withingsAuthUrl = !settings.demoMode
    ? buildWithingsAuthUrl(settings.apiUrl, settings.apiToken)
    : null;
  const withingsDisabled =
    settings.demoMode || !settings.apiUrl.trim() || !settings.apiToken.trim();

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    const finiteOr = (v: unknown, fallback: number): number => {
      const n = Number(v);
      return Number.isFinite(n) ? n : fallback;
    };
    setSavingCfg(true);
    try {
      await updateConfig({
        goal_mode: cfg.goal_mode,
        daily_calories_target: Math.max(1200, Math.round(finiteOr(cfg.daily_calories_target, 2600))),
        protein_per_kg: Math.max(0.8, finiteOr(cfg.protein_per_kg, 2.0)),
        target_weekly_gain_kg: finiteOr(cfg.target_weekly_gain_kg, 0.15),
        target_gain_min_kg: finiteOr(cfg.target_gain_min_kg, 0.10),
        target_gain_max_kg: finiteOr(cfg.target_gain_max_kg, 0.20),
        max_weekly_kcal_step: Math.max(25, Math.round(finiteOr(cfg.max_weekly_kcal_step, 150))),
        min_weighins_per_week: Math.max(1, Math.min(7, Math.round(finiteOr(cfg.min_weighins_per_week, 4)))),
        min_food_days_per_week: Math.max(1, Math.min(7, Math.round(finiteOr(cfg.min_food_days_per_week, 5)))),
        default_rest_sec: Math.max(15, Math.min(600, Math.round(finiteOr(cfg.default_rest_sec, 120)))),
        ag_chat_url: cfg.ag_chat_url.trim() || 'https://antigravity.google',
      });
    } finally {
      setSavingCfg(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Backend Connection Card */}
      <form onSubmit={handleSaveConnection} className="surface-card space-y-3.5 rounded-2xl p-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Cloud className="h-4 w-4 text-emerald-400" />
            <h2 className="text-sm font-semibold text-slate-100">Google Sheets Backend</h2>
          </div>
          {pendingCount > 0 && (
            <span className="rounded-full bg-amber-500/15 px-2 py-0.5 font-mono-num text-[11px] font-semibold text-amber-300">
              {pendingCount} queued
            </span>
          )}
        </div>

        <label className="flex items-center justify-between rounded-xl border border-white/8 bg-[#0B0D10]/70 px-3.5 py-2.5">
          <div>
            <div className="text-xs font-semibold text-slate-200">Demo Mode</div>
            <div className="text-[11px] text-slate-500">
              Use local 3-week sample dataset without Google Sheets
            </div>
          </div>
          <input
            type="checkbox"
            checked={demoMode}
            onChange={(e) => setDemoMode(e.target.checked)}
            className="h-5 w-5 accent-emerald-500"
          />
        </label>

        <div className="space-y-2.5">
          <label className="block">
            <span className="text-[11px] font-medium text-slate-400">Apps Script Web App URL</span>
            <input
              type="url"
              placeholder="https://script.google.com/macros/s/.../exec"
              value={apiUrl}
              onChange={(e) => setApiUrl(e.target.value)}
              className="mt-1 h-11 w-full rounded-xl border border-white/10 bg-[#0B0D10] px-3 text-xs text-slate-100 placeholder:text-slate-600 focus:border-emerald-500/60 focus:outline-none"
            />
          </label>

          <label className="block">
            <span className="text-[11px] font-medium text-slate-400">API Secret Token</span>
            <div className="relative mt-1">
              <input
                type={showToken ? 'text' : 'password'}
                placeholder="il_..."
                value={apiToken}
                onChange={(e) => setApiToken(e.target.value)}
                className="h-11 w-full rounded-xl border border-white/10 bg-[#0B0D10] pl-3 pr-10 font-mono-num text-xs text-slate-100 placeholder:text-slate-600 focus:border-emerald-500/60 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowToken((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                aria-label={showToken ? 'Hide token' : 'Show token'}
              >
                {showToken ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </label>
        </div>

        {lastError && (
          <div className="rounded-xl bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
            Last sync error: {lastError}
          </div>
        )}
        {lastSyncedAt && !demoMode && (
          <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
            Last synced {new Date(lastSyncedAt).toLocaleTimeString()}
          </div>
        )}

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={testing || !apiUrl.trim() || !apiToken.trim()}
            onClick={handleTest}
            className="flex h-10 items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/5 text-xs font-semibold text-slate-200 hover:bg-white/10 disabled:opacity-40"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${testing ? 'animate-spin' : ''}`} />
            Test Ping
          </button>
          <button
            type="submit"
            disabled={savingConn}
            className="flex h-10 items-center justify-center gap-1.5 rounded-xl bg-emerald-500 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            {savingConn ? 'Syncing…' : 'Save & Sync Now'}
          </button>
        </div>
      </form>

      {/* Withings Scale Sync */}
      <section className="surface-card space-y-3 rounded-2xl p-4">
        <div className="flex items-center gap-2">
          <Scale className="h-4 w-4 text-sky-400" />
          <h2 className="text-sm font-semibold text-slate-100">Withings Scale Sync</h2>
        </div>
        <p className="text-xs leading-relaxed text-slate-400">
          Connect Withings OAuth2 and enable the automatic 10:00 daily sync directly from here, or
          trigger an on-demand pull anytime:
        </p>
        <div className="grid grid-cols-2 gap-2">
          {withingsAuthUrl ? (
            <a
              href={withingsAuthUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex min-h-10 min-w-0 items-center justify-center gap-1.5 rounded-xl border border-sky-400/25 bg-sky-500/10 px-2.5 py-2 text-center text-xs font-semibold leading-tight text-sky-200 hover:bg-sky-500/20"
            >
              <ExternalLink className="h-3.5 w-3.5 shrink-0" />
              <span>Connect Withings</span>
            </a>
          ) : (
            <button
              type="button"
              disabled
              className="flex min-h-10 min-w-0 items-center justify-center gap-1.5 rounded-xl border border-sky-400/25 bg-sky-500/10 px-2.5 py-2 text-center text-xs font-semibold leading-tight text-sky-200 disabled:opacity-40"
            >
              <ExternalLink className="h-3.5 w-3.5 shrink-0" />
              <span>Connect Withings</span>
            </button>
          )}
          <button
            type="button"
            disabled={installingTrigger || withingsDisabled}
            onClick={() => void handleInstallWithingsTrigger()}
            className="flex min-h-10 min-w-0 items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-2.5 py-2 text-center text-xs font-semibold leading-tight text-slate-100 hover:bg-white/10 disabled:opacity-40"
          >
            {installingTrigger ? (
              <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin" />
            ) : (
              <Clock className="h-3.5 w-3.5 shrink-0" />
            )}
            <span>{installingTrigger ? 'Enabling…' : 'Enable 10:00 Daily Sync'}</span>
          </button>
          <button
            type="button"
            disabled={syncingScale || withingsDisabled}
            onClick={() => void handleWithings(false)}
            className="flex min-h-10 min-w-0 items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-2.5 py-2 text-center text-xs font-semibold leading-tight text-slate-100 hover:bg-white/10 disabled:opacity-40"
          >
            <RefreshCw className={`h-3.5 w-3.5 shrink-0 ${syncingScale ? 'animate-spin' : ''}`} />
            <span>Sync 14 Days</span>
          </button>
          <button
            type="button"
            disabled={syncingScale || withingsDisabled}
            onClick={() => void handleWithings(true)}
            className="flex min-h-10 min-w-0 items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-2.5 py-2 text-center text-xs font-semibold leading-tight text-slate-100 hover:bg-white/10 disabled:opacity-40"
          >
            <History className="h-3.5 w-3.5 shrink-0" />
            <span>Backfill All</span>
          </button>
        </div>
      </section>

      {/* Lean Bulk & App Config Editor */}
      <form onSubmit={handleSaveConfig} className="surface-card space-y-3 rounded-2xl p-4">
        <div className="flex items-center gap-2">
          <Sliders className="h-4 w-4 text-amber-400" />
          <h2 className="text-sm font-semibold text-slate-100">Lean Bulk Targets &amp; Config</h2>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <label className="block">
            <span className="text-[11px] text-slate-400">Goal Mode</span>
            <select
              value={cfg.goal_mode}
              onChange={(e) => setCfg({ ...cfg, goal_mode: e.target.value as GoalMode })}
              className="mt-1 h-10 w-full rounded-xl border border-white/10 bg-[#0B0D10] px-2.5 text-xs text-slate-100"
            >
              <option value="lean_bulk">Lean Bulk</option>
              <option value="maintain">Maintain</option>
              <option value="cut">Cut</option>
            </select>
          </label>

          <label className="block">
            <span className="text-[11px] text-slate-400">Daily Calories (kcal)</span>
            <input
              type="number"
              step="25"
              value={cfg.daily_calories_target}
              onChange={(e) =>
                setCfg({ ...cfg, daily_calories_target: Number(e.target.value) })
              }
              className="mt-1 h-10 w-full rounded-xl border border-white/10 bg-[#0B0D10] px-3 font-mono-num text-xs text-slate-100"
            />
          </label>

          <label className="block">
            <span className="text-[11px] text-slate-400">Protein (g / kg)</span>
            <input
              type="number"
              step="0.1"
              value={cfg.protein_per_kg}
              onChange={(e) => setCfg({ ...cfg, protein_per_kg: Number(e.target.value) })}
              className="mt-1 h-10 w-full rounded-xl border border-white/10 bg-[#0B0D10] px-3 font-mono-num text-xs text-slate-100"
            />
          </label>

          <div className="block">
            <span className="text-[11px] text-slate-400">Protein Target (auto)</span>
            <div className="mt-1 flex h-10 items-center rounded-xl border border-white/6 bg-white/[0.03] px-3 font-mono-num text-xs text-slate-400">
              {data.config.daily_protein_target} g/day (Sheet B8)
            </div>
          </div>

          <label className="block">
            <span className="text-[11px] text-slate-400">Target Gain (kg/wk)</span>
            <input
              type="number"
              step="0.05"
              value={cfg.target_weekly_gain_kg}
              onChange={(e) =>
                setCfg({ ...cfg, target_weekly_gain_kg: Number(e.target.value) })
              }
              className="mt-1 h-10 w-full rounded-xl border border-white/10 bg-[#0B0D10] px-3 font-mono-num text-xs text-slate-100"
            />
          </label>

          <label className="block">
            <span className="text-[11px] text-slate-400">Max Step (±kcal/wk)</span>
            <input
              type="number"
              step="25"
              value={cfg.max_weekly_kcal_step}
              onChange={(e) =>
                setCfg({ ...cfg, max_weekly_kcal_step: Number(e.target.value) })
              }
              className="mt-1 h-10 w-full rounded-xl border border-white/10 bg-[#0B0D10] px-3 font-mono-num text-xs text-slate-100"
            />
          </label>

          <label className="block">
            <span className="text-[11px] text-slate-400">Band Min (kg/wk)</span>
            <input
              type="number"
              step="0.05"
              value={cfg.target_gain_min_kg}
              onChange={(e) => setCfg({ ...cfg, target_gain_min_kg: Number(e.target.value) })}
              className="mt-1 h-10 w-full rounded-xl border border-white/10 bg-[#0B0D10] px-3 font-mono-num text-xs text-slate-100"
            />
          </label>

          <label className="block">
            <span className="text-[11px] text-slate-400">Band Max (kg/wk)</span>
            <input
              type="number"
              step="0.05"
              value={cfg.target_gain_max_kg}
              onChange={(e) => setCfg({ ...cfg, target_gain_max_kg: Number(e.target.value) })}
              className="mt-1 h-10 w-full rounded-xl border border-white/10 bg-[#0B0D10] px-3 font-mono-num text-xs text-slate-100"
            />
          </label>

          <label className="block">
            <span className="text-[11px] text-slate-400">Default Rest (sec)</span>
            <input
              type="number"
              step="15"
              value={cfg.default_rest_sec}
              onChange={(e) => setCfg({ ...cfg, default_rest_sec: Number(e.target.value) })}
              className="mt-1 h-10 w-full rounded-xl border border-white/10 bg-[#0B0D10] px-3 font-mono-num text-xs text-slate-100"
            />
          </label>

          <label className="block">
            <span className="text-[11px] text-slate-400">Min Weigh-ins / Wk</span>
            <input
              type="number"
              min="1"
              max="7"
              value={cfg.min_weighins_per_week}
              onChange={(e) =>
                setCfg({ ...cfg, min_weighins_per_week: Number(e.target.value) })
              }
              className="mt-1 h-10 w-full rounded-xl border border-white/10 bg-[#0B0D10] px-3 font-mono-num text-xs text-slate-100"
            />
          </label>
        </div>

        <label className="block">
          <span className="text-[11px] text-slate-400">Antigravity Chat / Project URL</span>
          <input
            type="url"
            value={cfg.ag_chat_url}
            onChange={(e) => setCfg({ ...cfg, ag_chat_url: e.target.value })}
            placeholder="https://antigravity.google"
            className="mt-1 h-10 w-full rounded-xl border border-white/10 bg-[#0B0D10] px-3 text-xs text-slate-100 focus:border-emerald-500/60 focus:outline-none"
          />
        </label>

        <button
          type="submit"
          disabled={savingCfg}
          className="flex h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-white/10 text-xs font-bold text-slate-100 transition hover:bg-white/15 disabled:opacity-50"
        >
          <Save className="h-3.5 w-3.5" />
          {savingCfg ? 'Saving Config…' : 'Save Config to Sheet'}
        </button>
      </form>
    </div>
  );
};
