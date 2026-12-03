/**
 * Dünner Client für den Highscore-Worker.
 * Die Basis-URL kommt aus `VITE_API_URL`. Ist sie leer oder der Worker nicht erreichbar,
 * läuft das Spiel trotzdem – Aufrufer bekommen dann einen `ApiError` und zeigen "offline".
 */

export interface ScoreEntry {
  id: number;
  name: string;
  score: number;
  round: number;
  duration_ms: number;
  created_at: number;
}

export interface SubmitPayload {
  name: string;
  score: number;
  round: number;
  duration_ms: number;
}

export interface SubmitResult {
  id: number;
  rank: number;
}

export type ApiErrorKind = 'not-configured' | 'network' | 'rate-limited' | 'rejected' | 'server';

export class ApiError extends Error {
  constructor(
    readonly kind: ApiErrorKind,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

const RAW_BASE = (import.meta.env.VITE_API_URL ?? '').trim();
const BASE = RAW_BASE.replace(/\/+$/, '');
const TIMEOUT_MS = 7000;

export function isApiConfigured(): boolean {
  return BASE.length > 0;
}

async function request(path: string, init?: RequestInit): Promise<Response> {
  if (!isApiConfigured()) throw new ApiError('not-configured', 'Keine API-URL konfiguriert');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    return await fetch(`${BASE}${path}`, { ...init, signal: controller.signal });
  } catch {
    throw new ApiError('network', 'Bestenliste nicht erreichbar');
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchScores(limit = 10): Promise<ScoreEntry[]> {
  const res = await request(`/scores?limit=${encodeURIComponent(String(limit))}`);
  if (!res.ok) throw new ApiError('server', `Serverfehler (${res.status})`);
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    throw new ApiError('server', 'Ungültige Antwort vom Server');
  }
  const list = (data as { scores?: unknown })?.scores;
  if (!Array.isArray(list)) throw new ApiError('server', 'Ungültige Antwort vom Server');
  return list
    .filter(
      (e): e is ScoreEntry =>
        !!e && typeof e.name === 'string' && Number.isFinite(e.score) && Number.isFinite(e.round),
    )
    .map((e) => ({
      id: Number(e.id) || 0,
      name: String(e.name),
      score: Number(e.score),
      round: Number(e.round),
      duration_ms: Number(e.duration_ms) || 0,
      created_at: Number(e.created_at) || 0,
    }));
}

export async function submitScore(payload: SubmitPayload): Promise<SubmitResult> {
  const res = await request('/scores', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (res.status === 429) throw new ApiError('rate-limited', 'Zu viele Einträge – bitte kurz warten.');
  if (res.status === 400 || res.status === 403 || res.status === 413) {
    let msg = 'Eintrag wurde abgelehnt.';
    try {
      const body = (await res.json()) as { error?: string };
      if (body?.error) msg = body.error;
    } catch {
      /* Standardtext */
    }
    throw new ApiError('rejected', msg);
  }
  if (!res.ok) throw new ApiError('server', `Serverfehler (${res.status})`);
  try {
    const body = (await res.json()) as Partial<SubmitResult>;
    return { id: Number(body.id) || 0, rank: Number(body.rank) || 0 };
  } catch {
    return { id: 0, rank: 0 };
  }
}
