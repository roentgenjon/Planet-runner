/**
 * Online-API: Konten (nur Name, eindeutig), eigene Inseln, Besuche und Admin-Befehle.
 *
 * Identität: Beim Registrieren erzeugt der Server einen geheimen Geräte-Code (64 Hex-Zeichen), speichert nur
 * dessen SHA-256 und gibt den Code einmalig zurück. Jeder weitere Request trägt ihn als `Authorization: Bearer`.
 * Admin ist das Konto, dessen Name `ADMIN_NAME` entspricht (der Name ist nur einmal vergebbar).
 */
import { hashIp, json } from './http.ts';
import {
  type Command,
  MAX_SAVE_BYTES,
  TOKEN_PATTERN,
  isReservedKey,
  nameKey,
  newToken,
  parseGive,
  parseMessage,
  parseTool,
  sanitizeSave,
  sha256Hex,
  summarize,
  validateName,
} from './players.ts';

export interface ApiEnv {
  DB: D1Database;
  /** Name des Admin-Kontos (z. B. "Entity_2806") */
  ADMIN_NAME?: string;
}

interface PlayerRow {
  id: number;
  name: string;
  name_key: string;
  token_hash: string;
  banned: number;
  created_at: number;
  last_seen: number;
  rev: number;
  save: string | null;
  save_at: number | null;
  plates: number;
  wood: number;
  stone: number;
}

interface Ctx {
  request: Request;
  env: ApiEnv;
  cors: Record<string, string>;
  now: number;
  url: URL;
}

const SMALL_BODY = 2048;
const MAX_PLAYERS = 500;
/** Registrierungsversuche pro IP und Zeitfenster (Zeilen werden nach 10 Minuten aufgeräumt) */
const REGISTER_MAX = 12;
const REGISTER_WINDOW_MS = 10 * 60_000;
const LIMIT_RETENTION_MS = 10 * 60_000;
/** Mindestabstand zwischen zwei Spielstand-Uploads eines Spielers */
const MIN_PUSH_GAP_MS = 4000;
/** last_seen wird höchstens alle 30 s geschrieben; „online“ = in den letzten 90 s gesehen */
const TOUCH_MS = 30_000;
const ONLINE_MS = 90_000;
const MAX_PENDING = 100;

const err = (ctx: Ctx, status: number, message: string, extra: Record<string, unknown> = {}, headers: Record<string, string> = {}): Response =>
  json({ error: message, ...extra }, status, { ...ctx.cors, ...headers });
const ok = (ctx: Ctx, data: unknown, status = 200): Response => json(data, status, ctx.cors);
const notAllowed = (ctx: Ctx, allow: string): Response => err(ctx, 405, 'Methode nicht erlaubt.', {}, { Allow: `${allow}, OPTIONS` });

async function readBody(ctx: Ctx, limit: number): Promise<Record<string, unknown> | Response> {
  const type = ctx.request.headers.get('Content-Type') ?? '';
  if (!type.toLowerCase().startsWith('application/json')) return err(ctx, 415, 'Content-Type muss application/json sein.');
  if (Number(ctx.request.headers.get('Content-Length') ?? '0') > limit) return err(ctx, 413, 'Request zu groß.');
  const text = await ctx.request.text();
  if (text.length > limit) return err(ctx, 413, 'Request zu groß.');
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return err(ctx, 400, 'Ungültiges JSON.');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return err(ctx, 400, 'Ungültiger Request.');
  return body as Record<string, unknown>;
}

const adminKey = (env: ApiEnv): string => nameKey(env.ADMIN_NAME ?? '');
const isAdmin = (env: ApiEnv, p: PlayerRow): boolean => adminKey(env) !== '' && p.name_key === adminKey(env);

function parseSave(text: string | null) {
  if (!text) return null;
  try {
    return sanitizeSave(JSON.parse(text));
  } catch {
    return null;
  }
}

/** Findet das Konto zum Bearer-Code; liefert sonst die fertige Fehlerantwort. */
async function authenticate(ctx: Ctx): Promise<PlayerRow | Response> {
  const m = /^Bearer ([0-9a-f]{64})$/.exec(ctx.request.headers.get('Authorization') ?? '');
  if (!m || !TOKEN_PATTERN.test(m[1])) return err(ctx, 401, 'Nicht angemeldet.', { code: 'unauthorized' });
  const row = await ctx.env.DB.prepare('SELECT * FROM players WHERE token_hash = ?1').bind(await sha256Hex(m[1])).first<PlayerRow>();
  if (!row) return err(ctx, 401, 'Dieses Konto gibt es nicht (mehr).', { code: 'unknown' });
  if (row.banned) return err(ctx, 403, 'Dein Konto wurde gesperrt.', { code: 'banned' });
  if (ctx.now - row.last_seen > TOUCH_MS) {
    await ctx.env.DB.prepare('UPDATE players SET last_seen = ?1 WHERE id = ?2').bind(ctx.now, row.id).run();
    row.last_seen = ctx.now;
  }
  return row;
}

async function authenticateAdmin(ctx: Ctx): Promise<PlayerRow | Response> {
  const me = await authenticate(ctx);
  if (me instanceof Response) return me;
  if (!isAdmin(ctx.env, me)) return err(ctx, 403, 'Nur für den Admin.', { code: 'forbidden' });
  return me;
}

async function findByName(ctx: Ctx, name: string): Promise<PlayerRow | null> {
  return ctx.env.DB.prepare('SELECT * FROM players WHERE name_key = ?1').bind(nameKey(name)).first<PlayerRow>();
}

// ------------------------------------------------------------------ Öffentlich

async function register(ctx: Ctx): Promise<Response> {
  const body = await readBody(ctx, SMALL_BODY);
  if (body instanceof Response) return body;
  const parsed = validateName(body.name);
  if (!parsed.ok) return err(ctx, 400, parsed.error);
  const { name, key } = parsed;
  const isAdminName = key === adminKey(ctx.env);
  if (!isAdminName && isReservedKey(key)) return err(ctx, 400, 'Dieser Name ist reserviert.');

  const ipHash = await hashIp(ctx.request.headers.get('CF-Connecting-IP') ?? 'unknown');
  const [, count] = await ctx.env.DB.batch<{ c: number; oldest: number | null }>([
    ctx.env.DB.prepare('DELETE FROM api_limits WHERE ts < ?1').bind(ctx.now - LIMIT_RETENTION_MS),
    ctx.env.DB.prepare('SELECT COUNT(*) AS c, MIN(ts) AS oldest FROM api_limits WHERE ip_hash = ?1 AND kind = ?2 AND ts > ?3').bind(
      ipHash,
      'register',
      ctx.now - REGISTER_WINDOW_MS,
    ),
  ]);
  const row = count.results?.[0];
  if (row && row.c >= REGISTER_MAX) {
    const retry = Math.max(1, Math.ceil(((row.oldest ?? ctx.now) + REGISTER_WINDOW_MS - ctx.now) / 1000));
    return err(ctx, 429, 'Zu viele Versuche. Bitte kurz warten.', {}, { 'Retry-After': String(retry) });
  }
  await ctx.env.DB.prepare('INSERT INTO api_limits (ip_hash, kind, ts) VALUES (?1, ?2, ?3)').bind(ipHash, 'register', ctx.now).run();

  const total = await ctx.env.DB.prepare('SELECT COUNT(*) AS c FROM players').first<{ c: number }>();
  if ((total?.c ?? 0) >= MAX_PLAYERS) return err(ctx, 503, 'Der Server ist voll.');

  const token = newToken();
  try {
    await ctx.env.DB.prepare('INSERT INTO players (name, name_key, token_hash, created_at, last_seen) VALUES (?1, ?2, ?3, ?4, ?4)')
      .bind(name, key, await sha256Hex(token), ctx.now)
      .run();
  } catch (e) {
    if (/UNIQUE/i.test(String(e))) return err(ctx, 409, 'Dieser Name ist schon vergeben.', { code: 'name_taken' });
    throw e;
  }
  return ok(ctx, { name, token, admin: isAdminName, rev: 0 }, 201);
}

/** Meldet ein Gerät mit einem vorhandenen Code an (z. B. auf einem zweiten Gerät). */
async function login(ctx: Ctx): Promise<Response> {
  const body = await readBody(ctx, SMALL_BODY);
  if (body instanceof Response) return body;
  const token = typeof body.token === 'string' ? body.token.trim().toLowerCase() : '';
  if (!TOKEN_PATTERN.test(token)) return err(ctx, 400, 'Der Code ist ungültig.');
  const row = await ctx.env.DB.prepare('SELECT * FROM players WHERE token_hash = ?1').bind(await sha256Hex(token)).first<PlayerRow>();
  if (!row) return err(ctx, 404, 'Diesen Code kenne ich nicht.');
  if (row.banned) return err(ctx, 403, 'Dein Konto wurde gesperrt.', { code: 'banned' });
  return ok(ctx, { name: row.name, token, admin: isAdmin(ctx.env, row), rev: row.rev });
}

async function me(ctx: Ctx): Promise<Response> {
  const player = await authenticate(ctx);
  if (player instanceof Response) return player;
  const revParam = ctx.url.searchParams.get('rev');
  // Ohne (oder mit ungültiger) Revision schickt der Server den Spielstand immer mit
  const changed = revParam === null || !/^\d+$/.test(revParam) || Number(revParam) !== player.rev;
  const { results } = await ctx.env.DB.prepare('SELECT id, data FROM commands WHERE player_id = ?1 ORDER BY id LIMIT 50')
    .bind(player.id)
    .all<{ id: number; data: string }>();
  const commands = (results ?? []).flatMap((c) => {
    try {
      return [{ id: c.id, ...(JSON.parse(c.data) as Command) }];
    } catch {
      return [];
    }
  });
  return ok(ctx, {
    name: player.name,
    admin: isAdmin(ctx.env, player),
    rev: player.rev,
    save: changed ? parseSave(player.save) : undefined,
    commands,
  });
}

async function putSave(ctx: Ctx): Promise<Response> {
  const player = await authenticate(ctx);
  if (player instanceof Response) return player;
  const body = await readBody(ctx, MAX_SAVE_BYTES + 2000);
  if (body instanceof Response) return body;
  const conflict = (p: PlayerRow): Response => err(ctx, 409, 'Deine Insel wurde vom Admin verändert.', { code: 'conflict', rev: p.rev, save: parseSave(p.save) });
  if (!Number.isInteger(body.rev)) return err(ctx, 400, 'Revision fehlt.');
  if (body.rev !== player.rev) return conflict(player);
  const save = sanitizeSave(body.save);
  if (!save) return err(ctx, 400, 'Ungültiger Spielstand.');
  const text = JSON.stringify(save);
  if (text.length > MAX_SAVE_BYTES) return err(ctx, 413, 'Spielstand zu groß.');
  if (player.save_at && ctx.now - player.save_at < MIN_PUSH_GAP_MS) {
    return err(ctx, 429, 'Zu schnell gespeichert.', {}, { 'Retry-After': '5' });
  }
  const s = summarize(save);
  const res = await ctx.env.DB.prepare(
    'UPDATE players SET save = ?1, save_at = ?2, plates = ?3, wood = ?4, stone = ?5, last_seen = ?2 WHERE id = ?6 AND rev = ?7',
  )
    .bind(text, ctx.now, s.plates, s.wood, s.stone, player.id, player.rev)
    .run();
  if (res.meta.changes === 0) {
    // Der Admin war schneller: aktuellen Stand erneut lesen
    const fresh = await ctx.env.DB.prepare('SELECT * FROM players WHERE id = ?1').bind(player.id).first<PlayerRow>();
    return fresh ? conflict(fresh) : err(ctx, 404, 'Konto nicht gefunden.');
  }
  return ok(ctx, { rev: player.rev });
}

async function ack(ctx: Ctx): Promise<Response> {
  const player = await authenticate(ctx);
  if (player instanceof Response) return player;
  const body = await readBody(ctx, SMALL_BODY);
  if (body instanceof Response) return body;
  if (!Number.isInteger(body.upTo) || (body.upTo as number) < 0) return err(ctx, 400, 'upTo fehlt.');
  await ctx.env.DB.prepare('DELETE FROM commands WHERE player_id = ?1 AND id <= ?2').bind(player.id, body.upTo).run();
  return ok(ctx, { ok: true });
}

async function listPlayers(ctx: Ctx): Promise<Response> {
  const me = await authenticate(ctx);
  if (me instanceof Response) return me;
  const admin = isAdmin(ctx.env, me);
  const { results } = await ctx.env.DB.prepare('SELECT * FROM players ORDER BY plates DESC, name COLLATE NOCASE ASC LIMIT 200').all<PlayerRow>();
  const players = (results ?? [])
    .filter((p) => admin || !p.banned)
    .map((p) => ({
      name: p.name,
      plates: p.plates,
      hasIsland: p.save !== null,
      lastSeen: p.last_seen,
      online: ctx.now - p.last_seen < ONLINE_MS,
      admin: isAdmin(ctx.env, p),
      you: p.id === me.id,
      ...(admin ? { wood: p.wood, stone: p.stone, banned: p.banned === 1, createdAt: p.created_at } : {}),
    }));
  return ok(ctx, { players, admin });
}

async function getIsland(ctx: Ctx, name: string): Promise<Response> {
  const me = await authenticate(ctx);
  if (me instanceof Response) return me;
  const target = await findByName(ctx, name);
  if (!target || (target.banned && !isAdmin(ctx.env, me))) return err(ctx, 404, 'Spieler nicht gefunden.');
  const save = parseSave(target.save);
  if (!save) return err(ctx, 404, `${target.name} hat noch keine Insel gespeichert.`, { code: 'no_island' });
  return ok(ctx, { name: target.name, rev: target.rev, save });
}

// ------------------------------------------------------------------ Admin

async function queueCommand(ctx: Ctx, target: PlayerRow, cmd: Command | string): Promise<Response> {
  if (typeof cmd === 'string') return err(ctx, 400, cmd);
  const pending = await ctx.env.DB.prepare('SELECT COUNT(*) AS c FROM commands WHERE player_id = ?1').bind(target.id).first<{ c: number }>();
  if ((pending?.c ?? 0) >= MAX_PENDING) return err(ctx, 429, 'Bei diesem Spieler warten schon zu viele Befehle.');
  await ctx.env.DB.prepare('INSERT INTO commands (player_id, type, data, created_at) VALUES (?1, ?2, ?3, ?4)')
    .bind(target.id, cmd.type, JSON.stringify(cmd), ctx.now)
    .run();
  return ok(ctx, { ok: true, queued: true }, 201);
}

async function adminAction(ctx: Ctx, name: string, action: string): Promise<Response> {
  const admin = await authenticateAdmin(ctx);
  if (admin instanceof Response) return admin;
  const target = await findByName(ctx, name);
  if (!target) return err(ctx, 404, 'Spieler nicht gefunden.');
  const method = ctx.request.method;

  if (action === '' && method === 'DELETE') {
    if (target.id === admin.id) return err(ctx, 400, 'Das Admin-Konto lässt sich nicht löschen.');
    await ctx.env.DB.batch([
      ctx.env.DB.prepare('DELETE FROM commands WHERE player_id = ?1').bind(target.id),
      ctx.env.DB.prepare('DELETE FROM players WHERE id = ?1').bind(target.id),
    ]);
    return ok(ctx, { ok: true });
  }
  if (method !== 'POST' && method !== 'PUT') return notAllowed(ctx, 'POST');

  if (action === 'reset') {
    const res = await ctx.env.DB.prepare(
      'UPDATE players SET save = NULL, save_at = NULL, plates = 0, wood = 0, stone = 0, rev = rev + 1 WHERE id = ?1',
    )
      .bind(target.id)
      .run();
    return ok(ctx, { ok: res.meta.changes === 1 });
  }

  const body = await readBody(ctx, action === 'island' ? MAX_SAVE_BYTES + 2000 : SMALL_BODY);
  if (body instanceof Response) return body;

  switch (action) {
    case 'give':
      return queueCommand(ctx, target, parseGive(body));
    case 'tools':
      return queueCommand(ctx, target, parseTool(body));
    case 'message':
      return queueCommand(ctx, target, parseMessage(body));
    case 'ban': {
      if (typeof body.banned !== 'boolean') return err(ctx, 400, 'banned fehlt.');
      if (target.id === admin.id) return err(ctx, 400, 'Das Admin-Konto lässt sich nicht sperren.');
      await ctx.env.DB.prepare('UPDATE players SET banned = ?1 WHERE id = ?2').bind(body.banned ? 1 : 0, target.id).run();
      return ok(ctx, { ok: true, banned: body.banned });
    }
    case 'island': {
      const edited = sanitizeSave(body.save);
      if (!edited) return err(ctx, 400, 'Ungültiger Spielstand.');
      // Der Admin ändert nur die Insel (Platten, Pflanzen). Vorräte, Werkzeuge, Uhrzeit und Position bleiben beim
      // Spieler – sonst gingen Geschenke und Fortschritt seit dem Besuchsbeginn verloren.
      const current = parseSave(target.save);
      const save = current ? { ...edited, wood: current.wood, stone: current.stone, dayTime: current.dayTime, player: current.player, tools: current.tools } : edited;
      if (!save.tools) delete save.tools;
      const text = JSON.stringify(save);
      if (text.length > MAX_SAVE_BYTES) return err(ctx, 413, 'Spielstand zu groß.');
      const s = summarize(save);
      await ctx.env.DB.prepare(
        'UPDATE players SET save = ?1, save_at = ?2, plates = ?3, wood = ?4, stone = ?5, rev = rev + 1 WHERE id = ?6',
      )
        .bind(text, ctx.now, s.plates, s.wood, s.stone, target.id)
        .run();
      return ok(ctx, { ok: true, rev: target.rev + 1 });
    }
    default:
      return err(ctx, 404, 'Nicht gefunden.');
  }
}

// ------------------------------------------------------------------ Routing

/** Antwortet auf `/api/...`; gibt `null` zurück, wenn der Pfad nicht zur API gehört. */
export async function handleApi(request: Request, env: ApiEnv, cors: Record<string, string>, path: string): Promise<Response | null> {
  if (!path.startsWith('/api/')) return null;
  const ctx: Ctx = { request, env, cors, now: Date.now(), url: new URL(request.url) };
  const seg = path
    .slice(5)
    .split('/')
    .map((s) => {
      try {
        return decodeURIComponent(s);
      } catch {
        return s;
      }
    });
  const method = request.method;

  if (seg.length === 1) {
    switch (seg[0]) {
      case 'register':
        return method === 'POST' ? register(ctx) : notAllowed(ctx, 'POST');
      case 'login':
        return method === 'POST' ? login(ctx) : notAllowed(ctx, 'POST');
      case 'me':
        return method === 'GET' ? me(ctx) : notAllowed(ctx, 'GET');
      case 'save':
        return method === 'PUT' ? putSave(ctx) : notAllowed(ctx, 'PUT');
      case 'ack':
        return method === 'POST' ? ack(ctx) : notAllowed(ctx, 'POST');
      case 'players':
        return method === 'GET' ? listPlayers(ctx) : notAllowed(ctx, 'GET');
    }
  }
  if (seg[0] === 'players' && seg.length === 3 && seg[2] === 'island') {
    return method === 'GET' ? getIsland(ctx, seg[1]) : notAllowed(ctx, 'GET');
  }
  if (seg[0] === 'admin' && seg[1] === 'players' && (seg.length === 3 || seg.length === 4)) {
    return adminAction(ctx, seg[2], seg[3] ?? '');
  }
  return err(ctx, 404, 'Nicht gefunden.');
}
