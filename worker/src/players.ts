/**
 * Reine Hilfsfunktionen für Konten und Spielstände (ohne Datenbankzugriff, daher gut testbar).
 *
 * Die Spielstand-Struktur spiegelt src/game/save.ts im Frontend, die Werkzeug-IDs src/game/config.ts.
 */

export const NAME_MIN = 3;
export const NAME_MAX = 16;
export const MAX_SAVE_BYTES = 1_200_000;
/** Muss mindestens BUILD.plate.max im Frontend sein */
export const MAX_PLATES = 2600;
export const MAX_NODES = 2000;
export const MAX_ANIMALS = 300;
/** Höchste Planetengröße (Stufe), siehe PLANET in src/game/config.ts */
export const MAX_PLANET_LEVEL = 99;
export const TOOL_IDS = ['axe', 'pick', 'boots', 'spring', 'reach', 'grow', 'builder'] as const;
export const MAX_TOOL_LEVEL = 4;
export const MAX_AMOUNT = 99_999;

/** Nur lateinische Buchstaben, Ziffern, Umlaute, Leerzeichen, Unterstrich, Bindestrich (verhindert Lookalike-Zeichen anderer Schriften). */
const NAME_PATTERN = /^[A-Za-z0-9ÄÖÜäöüß _-]+$/;
/** Namen, die nach Rollen klingen, sind für normale Konten gesperrt. */
const RESERVED_KEYS = new Set(['admin', 'administrator', 'system', 'server', 'moderator', 'support', 'mod']);

export function normalizeName(raw: string): string {
  return raw.normalize('NFC').trim().replace(/\s+/g, ' ');
}

/** Eindeutigkeits-Schlüssel: "Entity_2806", "entity 2806" und "ENTITY-2806" sind derselbe Name. */
export function nameKey(name: string): string {
  return normalizeName(name).toLowerCase().replace(/[ _-]+/g, '');
}

export type NameResult = { ok: true; name: string; key: string } | { ok: false; error: string };

export function validateName(raw: unknown): NameResult {
  if (typeof raw !== 'string') return { ok: false, error: 'Name fehlt.' };
  const name = normalizeName(raw);
  if (name.length < NAME_MIN || name.length > NAME_MAX) {
    return { ok: false, error: `Der Name braucht ${NAME_MIN}–${NAME_MAX} Zeichen.` };
  }
  if (!NAME_PATTERN.test(name)) {
    return { ok: false, error: 'Erlaubt sind Buchstaben, Ziffern, Leerzeichen, _ und -.' };
  }
  const key = nameKey(name);
  if (key.length < NAME_MIN) return { ok: false, error: 'Der Name braucht mindestens 3 Buchstaben oder Ziffern.' };
  return { ok: true, name, key };
}

export function isReservedKey(key: string): boolean {
  return RESERVED_KEYS.has(key);
}

export const TOKEN_PATTERN = /^[0-9a-f]{64}$/;

export function newToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// ---------------------------------------------------------------- Spielstand

type Vec3 = [number, number, number];

export interface SaveData {
  v: 1;
  savedAt: number;
  wood: number;
  stone: number;
  dayTime: number;
  home: Vec3;
  player: { up: Vec3; heading: Vec3; facing: Vec3 };
  plates: Array<{
    id: number;
    kind: 'start' | 'wood' | 'rock' | 'stone';
    dir: Vec3;
    axis: Vec3;
    hp: number;
    paid?: { wood: number; stone: number };
  }>;
  nodes: Array<{
    kind: 'tree' | 'rock';
    plate: number;
    dir: Vec3;
    yaw: number;
    scale: number;
    state: 'idle' | 'cut';
    grow: number;
    respawnT: number;
    seed: number;
  }>;
  tools?: Record<string, number>;
  /** Planetengröße (Stufe 0 = Anfangsplanet) */
  planet?: number;
  /** Tiere auf den Platten */
  animals?: Array<{ kind: 'chicken' | 'sheep' | 'cow'; plate: number; dir: Vec3; yaw: number; timer: number }>;
}

const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const isVec = (x: unknown): x is Vec3 => Array.isArray(x) && x.length === 3 && x.every(isNum);
const clampInt = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, Math.round(x)));
const PLATE_KINDS = ['start', 'wood', 'rock', 'stone'];
const ANIMAL_KINDS = ['chicken', 'sheep', 'cow'];

/**
 * Prüft einen eingehenden Spielstand streng und baut ein sauberes Objekt nur aus bekannten Feldern.
 * Andere Spieler (und der Admin) laden diese Daten später in ihr Spiel – es darf nichts Fremdes durchrutschen.
 */
export function sanitizeSave(raw: unknown): SaveData | null {
  if (!raw || typeof raw !== 'object') return null;
  const s = raw as Record<string, unknown>;
  if (s.v !== 1 || !isNum(s.savedAt) || !isNum(s.wood) || !isNum(s.stone) || !isNum(s.dayTime) || !isVec(s.home)) return null;
  const p = s.player as Record<string, unknown> | undefined;
  if (!p || !isVec(p.up) || !isVec(p.heading) || !isVec(p.facing)) return null;
  if (!Array.isArray(s.plates) || s.plates.length < 1 || s.plates.length > MAX_PLATES) return null;
  if (!Array.isArray(s.nodes) || s.nodes.length > MAX_NODES) return null;

  const plates: SaveData['plates'] = [];
  for (const pl of s.plates as Array<Record<string, unknown>>) {
    if (!pl || !isNum(pl.id) || typeof pl.kind !== 'string' || !PLATE_KINDS.includes(pl.kind)) return null;
    if (!isVec(pl.dir) || !isVec(pl.axis) || !isNum(pl.hp)) return null;
    const out: SaveData['plates'][number] = { id: pl.id, kind: pl.kind as SaveData['plates'][number]['kind'], dir: pl.dir, axis: pl.axis, hp: pl.hp };
    if (pl.paid !== undefined) {
      const paid = pl.paid as Record<string, unknown> | null;
      if (!paid || !isNum(paid.wood) || !isNum(paid.stone)) return null;
      out.paid = { wood: clampInt(paid.wood, 0, MAX_AMOUNT), stone: clampInt(paid.stone, 0, MAX_AMOUNT) };
    }
    plates.push(out);
  }

  const nodes: SaveData['nodes'] = [];
  for (const n of s.nodes as Array<Record<string, unknown>>) {
    if (!n || (n.kind !== 'tree' && n.kind !== 'rock') || !isNum(n.plate) || !isVec(n.dir)) return null;
    if (!isNum(n.yaw) || !isNum(n.scale) || !isNum(n.grow) || !isNum(n.respawnT) || !isNum(n.seed)) return null;
    if (n.state !== 'idle' && n.state !== 'cut') return null;
    nodes.push({ kind: n.kind, plate: n.plate, dir: n.dir, yaw: n.yaw, scale: n.scale, state: n.state, grow: n.grow, respawnT: n.respawnT, seed: n.seed });
  }

  const out: SaveData = {
    v: 1,
    savedAt: s.savedAt,
    wood: clampInt(s.wood, 0, MAX_AMOUNT),
    stone: clampInt(s.stone, 0, MAX_AMOUNT),
    dayTime: s.dayTime,
    home: s.home,
    player: { up: p.up, heading: p.heading, facing: p.facing },
    plates,
    nodes,
  };
  if (s.planet !== undefined) {
    if (!isNum(s.planet)) return null;
    out.planet = clampInt(s.planet, 0, MAX_PLANET_LEVEL);
  }
  if (s.animals !== undefined) {
    if (!Array.isArray(s.animals) || s.animals.length > MAX_ANIMALS) return null;
    const animals: NonNullable<SaveData['animals']> = [];
    for (const a of s.animals as Array<Record<string, unknown>>) {
      if (!a || typeof a.kind !== 'string' || !ANIMAL_KINDS.includes(a.kind) || !isNum(a.plate) || !isVec(a.dir) || !isNum(a.yaw) || !isNum(a.timer)) return null;
      animals.push({ kind: a.kind as NonNullable<SaveData['animals']>[number]['kind'], plate: a.plate, dir: a.dir, yaw: a.yaw, timer: a.timer });
    }
    out.animals = animals;
  }
  if (s.tools !== undefined) {
    if (!s.tools || typeof s.tools !== 'object') return null;
    const tools: Record<string, number> = {};
    for (const id of TOOL_IDS) {
      const v = (s.tools as Record<string, unknown>)[id];
      if (v === undefined) continue;
      if (!isNum(v)) return null;
      tools[id] = clampInt(v, 1, MAX_TOOL_LEVEL);
    }
    out.tools = tools;
  }
  return out;
}

export interface SaveSummary {
  plates: number;
  wood: number;
  stone: number;
}

/** Zahlen für die Spielerliste: gekaufte Platten (ohne Startplatten), Holz, Stein. */
export function summarize(save: SaveData): SaveSummary {
  return { plates: save.plates.filter((p) => p.kind !== 'start').length, wood: save.wood, stone: save.stone };
}

// ---------------------------------------------------------------- Befehle des Admins

export type Command =
  | { type: 'give'; wood: number; stone: number }
  | { type: 'tool'; tool: (typeof TOOL_IDS)[number]; level: number }
  | { type: 'tools'; level: number }
  | { type: 'message'; text: string };

const isInt = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x);

/** Baut aus dem Admin-Request einen geprüften Befehl (oder liefert eine Fehlermeldung). */
export function parseGive(body: Record<string, unknown>): Command | string {
  const wood = body.wood === undefined ? 0 : body.wood;
  const stone = body.stone === undefined ? 0 : body.stone;
  if (!isInt(wood) || !isInt(stone) || Math.abs(wood) > MAX_AMOUNT || Math.abs(stone) > MAX_AMOUNT) {
    return `Holz und Stein müssen ganze Zahlen zwischen -${MAX_AMOUNT} und ${MAX_AMOUNT} sein.`;
  }
  if (wood === 0 && stone === 0) return 'Gib Holz oder Stein an.';
  return { type: 'give', wood, stone };
}

export function parseTool(body: Record<string, unknown>): Command | string {
  const level = body.level;
  if (!isInt(level) || level < 1 || level > MAX_TOOL_LEVEL) return `Die Stufe muss 1–${MAX_TOOL_LEVEL} sein.`;
  if (body.tool === 'all') return { type: 'tools', level };
  if (typeof body.tool !== 'string' || !(TOOL_IDS as readonly string[]).includes(body.tool)) return 'Unbekanntes Werkzeug.';
  return { type: 'tool', tool: body.tool as (typeof TOOL_IDS)[number], level };
}

export function parseMessage(body: Record<string, unknown>): Command | string {
  if (typeof body.text !== 'string') return 'Text fehlt.';
  // eslint-disable-next-line no-control-regex
  const text = body.text.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 120);
  if (!text) return 'Text fehlt.';
  return { type: 'message', text };
}
