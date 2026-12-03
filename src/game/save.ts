/**
 * Spielstand (localStorage, alles in try/catch): Platten, Bäume/Felsen mit Wachstum, Inventar,
 * Uhrzeit und Spielerposition. Daten aus dem Speicher werden vor der Nutzung streng geprüft.
 */

export type Vec3 = [number, number, number];

export interface SavedPlate {
  id: number;
  kind: 'start' | 'wood' | 'rock' | 'stone';
  dir: Vec3;
  axis: Vec3;
  hp: number;
  /** Bezahlte Ressourcen (für die Rückerstattung beim Abbau); fehlt in älteren Ständen */
  paid?: { wood: number; stone: number };
}

export interface SavedNode {
  kind: 'tree' | 'rock';
  plate: number;
  dir: Vec3;
  yaw: number;
  scale: number;
  /** Gefällte Knoten (Stumpf) werden als `cut` gespeichert, alles andere als `idle` */
  state: 'idle' | 'cut';
  grow: number;
  respawnT: number;
  seed: number;
}

export interface SavedAnimal {
  kind: 'chicken' | 'sheep' | 'cow';
  plate: number;
  dir: Vec3;
  yaw: number;
  /** Sekunden bis zum nächsten Ertrag */
  timer: number;
}

export interface SaveData {
  v: 1;
  savedAt: number;
  wood: number;
  stone: number;
  dayTime: number;
  home: Vec3;
  player: { up: Vec3; heading: Vec3; facing: Vec3 };
  plates: SavedPlate[];
  nodes: SavedNode[];
  /** Werkzeugstufen (1..4); fehlt in älteren Ständen */
  tools?: Partial<Record<string, number>>;
  /** Planetengröße (Stufe 0 = Anfangsplanet); fehlt in älteren Ständen */
  planet?: number;
  /** Tiere auf den Platten; fehlt in älteren Ständen */
  animals?: SavedAnimal[];
}

export interface SaveInfo {
  plates: number;
  wood: number;
  stone: number;
  savedAt: number;
}

const KEY = 'tpr.save.v1';
/** Muss mindestens BUILD.plate.max sein (und zu worker/src/players.ts passen) */
const MAX_PLATES = 2600;
const MAX_NODES = 2000;
const MAX_ANIMALS = 300;
const KINDS = ['start', 'wood', 'rock', 'stone'];
const ANIMAL_KINDS = ['chicken', 'sheep', 'cow'];

const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const isVec = (x: unknown): x is Vec3 => Array.isArray(x) && x.length === 3 && x.every(isNum);
const round = (x: number): number => Math.round(x * 1e5) / 1e5;
export const num = (x: number): number => Math.round(x * 1e4) / 1e4;
export const vec = (v: { x: number; y: number; z: number }): Vec3 => [round(v.x), round(v.y), round(v.z)];

function valid(d: unknown): d is SaveData {
  if (!d || typeof d !== 'object') return false;
  const s = d as Partial<SaveData>;
  if (s.v !== 1 || !isNum(s.savedAt) || !isNum(s.wood) || !isNum(s.stone) || !isNum(s.dayTime) || !isVec(s.home)) return false;
  const p = s.player;
  if (!p || !isVec(p.up) || !isVec(p.heading) || !isVec(p.facing)) return false;
  if (!Array.isArray(s.plates) || s.plates.length < 1 || s.plates.length > MAX_PLATES) return false;
  if (!Array.isArray(s.nodes) || s.nodes.length > MAX_NODES) return false;
  if (s.planet !== undefined && !isNum(s.planet)) return false;
  if (s.animals !== undefined) {
    if (!Array.isArray(s.animals) || s.animals.length > MAX_ANIMALS) return false;
    for (const a of s.animals) {
      if (!a || !ANIMAL_KINDS.includes(a.kind) || !isNum(a.plate) || !isVec(a.dir) || !isNum(a.yaw) || !isNum(a.timer)) return false;
    }
  }
  if (s.tools !== undefined && (typeof s.tools !== 'object' || s.tools === null || !Object.values(s.tools).every(isNum))) return false;
  for (const pl of s.plates) {
    if (!pl || !isNum(pl.id) || !KINDS.includes(pl.kind) || !isVec(pl.dir) || !isVec(pl.axis)) return false;
    if (!isNum(pl.hp)) return false;
    if (pl.paid !== undefined && !(isNum(pl.paid.wood) && isNum(pl.paid.stone))) return false;
  }
  for (const n of s.nodes) {
    if (!n || (n.kind !== 'tree' && n.kind !== 'rock') || !isNum(n.plate) || !isVec(n.dir)) return false;
    if (!isNum(n.yaw) || !isNum(n.scale) || !isNum(n.grow) || !isNum(n.respawnT) || !isNum(n.seed)) return false;
    if (n.state !== 'idle' && n.state !== 'cut') return false;
  }
  return true;
}

export function loadSave(): SaveData | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return valid(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function saveInfo(): SaveInfo | null {
  const d = loadSave();
  if (!d) return null;
  return { plates: d.plates.filter((p) => p.kind !== 'start').length, wood: d.wood, stone: d.stone, savedAt: d.savedAt };
}

export function writeSave(data: SaveData): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}

export function clearSave(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignorieren */
  }
}
