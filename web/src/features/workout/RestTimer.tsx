import React, { useEffect, useRef, useState } from 'react';
import { Bell, Minus, Plus, Timer, X } from 'lucide-react';
import { loadRestTimerState, saveRestTimerState } from '../../lib/storage';

interface RestTimerProps {
  trigger: { endAtMs: number; totalSec: number; label?: string } | null;
  onDismiss: () => void;
}

function playRestChime(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const notes = [880, 1174.66]; // crisp A5 -> D6 chime
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.16);
      gain.gain.setValueAtTime(0.001, now + idx * 0.16);
      gain.gain.exponentialRampToValueAtTime(0.18, now + idx * 0.16 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.16 + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.16);
      osc.stop(now + idx * 0.16 + 0.3);
    });
    window.setTimeout(() => {
      ctx.close().catch(() => {});
    }, 700);
  } catch {
    // Audio playback blocked or unavailable
  }

  try {
    if (navigator.vibrate) {
      navigator.vibrate([180, 90, 180]);
    }
  } catch {
    // Vibration unavailable
  }
}

export const RestTimer: React.FC<RestTimerProps> = ({ trigger, onDismiss }) => {
  const [timer, setTimer] = useState<{ endAtMs: number; totalSec: number; label?: string } | null>(
    () => {
      const saved = loadRestTimerState();
      if (!saved || !Number.isFinite(saved.endAtMs)) return null;
      // Drop stale timers that expired over 10 minutes ago
      if (Date.now() - saved.endAtMs > 10 * 60 * 1000) {
        saveRestTimerState(null);
        return null;
      }
      return saved;
    },
  );
  const [remainingSec, setRemainingSec] = useState<number>(0);
  const [finished, setFinished] = useState(false);
  const alertedEndRef = useRef<number | null>(
    timer && timer.endAtMs <= Date.now() ? timer.endAtMs : null,
  );
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);

  useEffect(() => {
    if (trigger) {
      setTimer(trigger);
      setFinished(false);
      alertedEndRef.current = null;
      saveRestTimerState(trigger);
    }
  }, [trigger]);

  // Acquire Screen Wake Lock while timer is actively counting down
  useEffect(() => {
    if (!timer || finished) {
      if (wakeLockRef.current) {
        wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
      return;
    }

    let cancelled = false;
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
    };
    if (nav.wakeLock) {
      nav.wakeLock
        .request('screen')
        .then((lock) => {
          if (cancelled) {
            lock.release().catch(() => {});
          } else {
            wakeLockRef.current = lock;
          }
        })
        .catch(() => {});
    }

    return () => {
      cancelled = true;
      if (wakeLockRef.current) {
        wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
    };
  }, [timer, finished]);

  // Timestamp-based countdown (stays exact across phone screen locks)
  useEffect(() => {
    if (!timer) return;

    const tick = () => {
      const diffMs = timer.endAtMs - Date.now();
      if (diffMs <= 0) {
        setRemainingSec(0);
        setFinished(true);
        if (alertedEndRef.current !== timer.endAtMs) {
          alertedEndRef.current = timer.endAtMs;
          playRestChime();
        }
      } else {
        setRemainingSec(Math.ceil(diffMs / 1000));
        setFinished(false);
      }
    };

    tick();
    const interval = window.setInterval(tick, 250);
    const onVisible = () => tick();
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [timer]);

  if (!timer) return null;

  const adjust = (deltaSec: number) => {
    const base = Math.max(Date.now(), timer.endAtMs);
    const nextEnd = Math.max(Date.now() + 5000, base + deltaSec * 1000);
    const nextTotal = Math.max(timer.totalSec, Math.ceil((nextEnd - Date.now()) / 1000));
    const nextState = { ...timer, endAtMs: nextEnd, totalSec: nextTotal };
    setTimer(nextState);
    setFinished(false);
    alertedEndRef.current = null;
    saveRestTimerState(nextState);
  };

  const handleClose = () => {
    setTimer(null);
    setFinished(false);
    saveRestTimerState(null);
    onDismiss();
  };

  const mins = Math.floor(remainingSec / 60);
  const secs = remainingSec % 60;
  const formatted = `${mins}:${String(secs).padStart(2, '0')}`;
  const pct =
    timer.totalSec > 0
      ? Math.max(0, Math.min(100, ((timer.totalSec - remainingSec) / timer.totalSec) * 100))
      : 100;

  return (
    <div className="fixed inset-x-0 bottom-[74px] z-40 mx-auto max-w-lg px-3">
      <div
        className={`overflow-hidden rounded-2xl border shadow-2xl backdrop-blur-md transition ${
          finished
            ? 'border-emerald-400/50 bg-[#0F241D]/95'
            : 'border-white/12 bg-[#141922]/95'
        }`}
      >
        <div className="h-1 w-full bg-white/5">
          <div
            className={`h-full transition-all duration-300 ${finished ? 'bg-emerald-400' : 'bg-emerald-500'}`}
            style={{ width: `${pct}%` }}
          />
        </div>
        <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
          <div className="flex items-center gap-2.5">
            <div
              className={`flex h-9 w-9 items-center justify-center rounded-xl ${
                finished ? 'bg-emerald-400 text-slate-950' : 'bg-emerald-500/15 text-emerald-400'
              }`}
            >
              {finished ? <Bell className="h-4 w-4" /> : <Timer className="h-4 w-4" />}
            </div>
            <div>
              <div className="font-mono-num text-lg font-bold leading-none text-slate-50">
                {finished ? 'Rest Done' : formatted}
              </div>
              <div className="mt-0.5 max-w-[140px] truncate text-[11px] text-slate-400">
                {timer.label || 'Rest timer'}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => adjust(-15)}
              className="flex h-9 items-center gap-0.5 rounded-lg border border-white/10 bg-white/5 px-2 text-xs font-medium text-slate-200 active:scale-95"
              aria-label="Subtract 15 seconds"
            >
              <Minus className="h-3 w-3" />
              15s
            </button>
            <button
              type="button"
              onClick={() => adjust(30)}
              className="flex h-9 items-center gap-0.5 rounded-lg border border-white/10 bg-white/5 px-2 text-xs font-medium text-slate-200 active:scale-95"
              aria-label="Add 30 seconds"
            >
              <Plus className="h-3 w-3" />
              30s
            </button>
            <button
              type="button"
              onClick={handleClose}
              className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/10 text-slate-200 hover:bg-white/15 active:scale-95"
              aria-label="Dismiss rest timer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
