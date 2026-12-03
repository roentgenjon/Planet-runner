import { handleApi } from './api.ts';
import { corsHeaders, resolveAllowedOrigin } from './cors.ts';
import { hashIp, json } from './http.ts';
import { validateSubmission } from './validation.ts';

export interface Env {
  DB: D1Database;
  /** Erlaubte Origin(s) für CORS, z. B. "https://<user>.github.io" (kommagetrennt) */
  ALLOWED_ORIGIN: string;
  /** Name des Admin-Kontos der Online-API */
  ADMIN_NAME?: string;
}

const MAX_BODY_BYTES = 1024;
const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 50;
const RATE_LIMIT_MAX = 5;
const RATE_LIMIT_WINDOW_MS = 60_000;
/** Rate-Limit-Zeilen, die älter sind, werden beim Schreiben aufgeräumt. */
const RATE_LIMIT_RETENTION_MS = 10 * 60_000;

interface ScoreRow {
  id: number;
  name: string;
  score: number;
  round: number;
  duration_ms: number;
  created_at: number;
}

async function handleGetScores(url: URL, env: Env, cors: Record<string, string>): Promise<Response> {
  const raw = Number.parseInt(url.searchParams.get('limit') ?? '', 10);
  const limit = Number.isFinite(raw) ? Math.min(MAX_LIMIT, Math.max(1, raw)) : DEFAULT_LIMIT;
  const { results } = await env.DB.prepare(
    'SELECT id, name, score, round, duration_ms, created_at FROM scores ORDER BY score DESC, created_at ASC, id ASC LIMIT ?1',
  )
    .bind(limit)
    .all<ScoreRow>();
  return json({ scores: results ?? [] }, 200, cors);
}

async function handlePostScore(request: Request, env: Env, cors: Record<string, string>): Promise<Response> {
  const contentType = request.headers.get('Content-Type') ?? '';
  if (!contentType.toLowerCase().startsWith('application/json')) {
    return json({ error: 'Content-Type muss application/json sein.' }, 415, cors);
  }
  const declared = Number(request.headers.get('Content-Length') ?? '0');
  if (declared > MAX_BODY_BYTES) return json({ error: 'Request zu groß.' }, 413, cors);
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) return json({ error: 'Request zu groß.' }, 413, cors);

  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return json({ error: 'Ungültiges JSON.' }, 400, cors);
  }

  const result = validateSubmission(body);
  if (!result.ok) return json({ error: result.error }, 400, cors);
  const { name, score, round, duration_ms } = result.value;

  // --- Rate Limiting pro IP (gleitendes Fenster, max. 5 Submits pro Minute)
  const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown';
  const ipHash = await hashIp(ip);
  const now = Date.now();
  const [, countRes] = await env.DB.batch<{ c: number; oldest: number | null }>([
    env.DB.prepare('DELETE FROM rate_limits WHERE ts < ?1').bind(now - RATE_LIMIT_RETENTION_MS),
    env.DB.prepare('SELECT COUNT(*) AS c, MIN(ts) AS oldest FROM rate_limits WHERE ip_hash = ?1 AND ts > ?2').bind(
      ipHash,
      now - RATE_LIMIT_WINDOW_MS,
    ),
  ]);
  const row = countRes.results?.[0];
  if (row && row.c >= RATE_LIMIT_MAX) {
    const retryAfter = Math.max(1, Math.ceil(((row.oldest ?? now) + RATE_LIMIT_WINDOW_MS - now) / 1000));
    return json({ error: 'Zu viele Einträge. Bitte kurz warten.' }, 429, { ...cors, 'Retry-After': String(retryAfter) });
  }

  // --- Speichern (Score + Rate-Limit-Eintrag atomar in einem Batch)
  const [insertRes] = await env.DB.batch([
    env.DB.prepare(
      'INSERT INTO scores (name, score, round, duration_ms, created_at) VALUES (?1, ?2, ?3, ?4, ?5)',
    ).bind(name, score, round, duration_ms, now),
    env.DB.prepare('INSERT INTO rate_limits (ip_hash, ts) VALUES (?1, ?2)').bind(ipHash, now),
  ]);
  const id = Number(insertRes.meta.last_row_id);
  const rankRow = await env.DB.prepare('SELECT COUNT(*) + 1 AS rank FROM scores WHERE score > ?1')
    .bind(score)
    .first<{ rank: number }>();

  return json({ id, rank: rankRow?.rank ?? null }, 201, cors);
}

async function route(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const origin = request.headers.get('Origin');
  const allowedOrigin = resolveAllowedOrigin(origin, env.ALLOWED_ORIGIN);
  const cors = corsHeaders(allowedOrigin);
  const path = url.pathname.replace(/\/+$/, '') || '/';

  if (path === '/' && request.method === 'GET') {
    return json({ ok: true, service: 'tiny-planet-runner-api' }, 200, cors);
  }

  if (path.startsWith('/api/')) {
    if (request.method === 'OPTIONS') {
      if (!allowedOrigin) return json({ error: 'Origin nicht erlaubt.' }, 403, cors);
      return new Response(null, { status: 204, headers: cors });
    }
    // Browser senden immer eine Origin mit: fremde Webseiten werden hart abgelehnt.
    if (origin && !allowedOrigin) return json({ error: 'Origin nicht erlaubt.' }, 403, cors);
    return (await handleApi(request, env, cors, path)) ?? json({ error: 'Nicht gefunden.' }, 404, cors);
  }

  if (path !== '/scores') return json({ error: 'Nicht gefunden.' }, 404, cors);

  if (request.method === 'OPTIONS') {
    if (!allowedOrigin) return json({ error: 'Origin nicht erlaubt.' }, 403, cors);
    return new Response(null, { status: 204, headers: cors });
  }

  if (request.method === 'GET') return handleGetScores(url, env, cors);

  if (request.method === 'POST') {
    // Browser senden immer eine Origin mit: fremde Webseiten werden hart abgelehnt.
    if (origin && !allowedOrigin) return json({ error: 'Origin nicht erlaubt.' }, 403, cors);
    return handlePostScore(request, env, cors);
  }

  return json({ error: 'Methode nicht erlaubt.' }, 405, { ...cors, Allow: 'GET, POST, OPTIONS' });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      return await route(request, env);
    } catch (err) {
      console.error('Unbehandelter Fehler:', err);
      return json({ error: 'Interner Serverfehler.' }, 500);
    }
  },
} satisfies ExportedHandler<Env>;
