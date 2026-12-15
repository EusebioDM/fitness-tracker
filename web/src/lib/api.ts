import type { MutationAction, RawBootstrapData } from '../types/fitness';

export interface ApiResponse<T = unknown> {
  ok: boolean;
  error?: string;
  result?: T;
  serverTime?: string;
}

function buildUrl(baseUrl: string, params: Record<string, string>): string {
  const url = new URL(baseUrl.trim());
  for (const [k, v] of Object.entries(params)) {
    url.searchParams.set(k, v);
  }
  return url.toString();
}

async function fetchWithTimeout(
  input: string,
  init: RequestInit,
  timeoutMs = 25000,
): Promise<Response> {
  const controller = new AbortController();
  const id = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(input, { ...init, signal: controller.signal, redirect: 'follow' });
  } finally {
    window.clearTimeout(id);
  }
}

export async function pingApi(apiUrl: string, apiToken: string): Promise<{ ok: boolean; serverTime?: string; error?: string }> {
  const url = buildUrl(apiUrl, { action: 'ping', token: apiToken });
  const resp = await fetchWithTimeout(url, { method: 'GET' }, 15000);
  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status}: ${resp.statusText}`);
  }
  const data = (await resp.json()) as { ok: boolean; serverTime?: string; error?: string };
  if (!data.ok) {
    throw new Error(data.error || 'Ping failed');
  }
  return data;
}

export async function fetchBootstrap(apiUrl: string, apiToken: string): Promise<RawBootstrapData> {
  const url = buildUrl(apiUrl, { action: 'bootstrap', token: apiToken });
  const resp = await fetchWithTimeout(url, { method: 'GET' }, 25000);
  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status}: ${resp.statusText}`);
  }
  const data = (await resp.json()) as RawBootstrapData & { ok: boolean; error?: string };
  if (!data.ok) {
    throw new Error(data.error || 'Bootstrap failed');
  }
  return data;
}

/**
 * CORS-safe POST to Google Apps Script:
 * Uses Content-Type: text/plain;charset=utf-8 so browsers never trigger a preflight OPTIONS
 * request across script.google.com -> script.googleusercontent.com redirects.
 */
export async function postMutation<T = unknown>(
  apiUrl: string,
  apiToken: string,
  action: MutationAction,
  payload: Record<string, unknown>,
): Promise<ApiResponse<T>> {
  const resp = await fetchWithTimeout(
    apiUrl.trim(),
    {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8',
      },
      body: JSON.stringify({
        action,
        payload,
        token: apiToken,
      }),
    },
    30000,
  );
  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status}: ${resp.statusText}`);
  }
  const data = (await resp.json()) as ApiResponse<T>;
  if (!data.ok) {
    throw new Error(data.error || `Action ${action} failed`);
  }
  return data;
}
