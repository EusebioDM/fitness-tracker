import type {
  ActiveWorkoutSession,
  BootstrapData,
  ConnectionSettings,
  PendingMutation,
} from '../types/fitness';

const KEYS = {
  SETTINGS: 'ironledger:settings:v1',
  CACHE: 'ironledger:cache:v1',
  QUEUE: 'ironledger:queue:v1',
  ACTIVE_SESSION: 'ironledger:active_session:v1',
  REST_TIMER_END: 'ironledger:rest_timer_end:v1',
} as const;

function safeReadJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWriteJson(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function loadConnectionSettings(): ConnectionSettings {
  return safeReadJson<ConnectionSettings>(KEYS.SETTINGS, {
    apiUrl: '',
    apiToken: '',
    demoMode: true,
  });
}

export function saveConnectionSettings(settings: ConnectionSettings): void {
  safeWriteJson(KEYS.SETTINGS, settings);
}

export function loadCachedBootstrap(): BootstrapData | null {
  return safeReadJson<BootstrapData | null>(KEYS.CACHE, null);
}

export function saveCachedBootstrap(data: BootstrapData): void {
  safeWriteJson(KEYS.CACHE, data);
}

export function loadPendingQueue(): PendingMutation[] {
  return safeReadJson<PendingMutation[]>(KEYS.QUEUE, []);
}

export function savePendingQueue(queue: PendingMutation[]): void {
  safeWriteJson(KEYS.QUEUE, queue);
}

export function loadActiveWorkoutSession(): ActiveWorkoutSession | null {
  return safeReadJson<ActiveWorkoutSession | null>(KEYS.ACTIVE_SESSION, null);
}

export function saveActiveWorkoutSession(session: ActiveWorkoutSession | null): void {
  if (!session) {
    try {
      window.localStorage.removeItem(KEYS.ACTIVE_SESSION);
    } catch {
      // ignore
    }
    return;
  }
  safeWriteJson(KEYS.ACTIVE_SESSION, session);
}

export interface PersistedTimerState {
  endAtMs: number;
  totalSec: number;
  label?: string;
}

export function loadRestTimerState(): PersistedTimerState | null {
  return safeReadJson<PersistedTimerState | null>(KEYS.REST_TIMER_END, null);
}

export function saveRestTimerState(state: PersistedTimerState | null): void {
  if (!state) {
    try {
      window.localStorage.removeItem(KEYS.REST_TIMER_END);
    } catch {
      // ignore
    }
    return;
  }
  safeWriteJson(KEYS.REST_TIMER_END, state);
}
