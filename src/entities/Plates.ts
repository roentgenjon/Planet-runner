import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Vector3,
} from 'three';
import { BUILD, CONFIG, type PlateType } from '../game/config';
import { GROUND_FACTOR, clamp } from '../game/sphere';

/**
 * Begehbares Land gibt es nur in Form von Sechseck-Platten im Ozean. Sie liegen auf einem
 * Gitter (jede Platte hat bis zu sechs Nachbar-Plätze), die Spieler kaufen neue Platten
 * an freien Plätzen. Alles wird in Winkeln gerechnet: Die Platten wachsen mit dem Planeten.
 */

export type PlateKind = PlateType | 'start';

export interface Plate {
  id: number;
  kind: PlateKind;
  /** Mittelpunkt (Einheitsvektor) */
  dir: Vector3;
  /** Tangente zur ersten Ecke (Ausrichtung des Sechsecks) */
  axis: Vector3;
  /** dir × axis */
  side: Vector3;
  hp: number;
  maxHp: number;
  /** Auftauchen aus dem Wasser 0..1 */
  age: number;
  /** Treffer-Blinken 0..1 */
  hurt: number;
  /** Wird gerade abgebaut (versinkt kurz, dann verschwindet sie) */
  removing: boolean;
  /** Beim Kauf bezahlte Ressourcen; beim Abbauen gibt es sie zurück */
  paid: { wood: number; stone: number };
  /** Einheitsrichtungen der 19 Gitterpunkte (Mitte, 6 Ecken, 6 Kantenmitten, 6 halbe Ecken) */
  pts: Float32Array;
}

export interface Slot {
  dir: Vector3;
  axis: Vector3;
}

/** Lage einer Platte (Mitte und Achsen), z. B. vor dem Vergrößern des Planeten. */
export interface PlateFrame {
  dir: Vector3;
  axis: Vector3;
  side: Vector3;
}

const SQ3 = Math.sqrt(3);
/** So viele Platten passen etwa auf den Anfangsplaneten (gemessen beim Vollbauen) */
const BASE_CAPACITY = 255;
const MAX_VERTS = BUILD.plate.max * 144;

// Gitterpunkte in Einheiten des Umkreisradius
const LOCAL: number[] = [0, 0];
for (let i = 0; i < 6; i++) LOCAL.push(Math.cos((i * Math.PI) / 3), Math.sin((i * Math.PI) / 3));
for (let i = 0; i < 6; i++) {
  const a = ((i * 60 + 30) * Math.PI) / 180;
  LOCAL.push((Math.cos(a) * SQ3) / 2, (Math.sin(a) * SQ3) / 2);
}
for (let i = 0; i < 6; i++) LOCAL.push(0.5 * Math.cos((i * Math.PI) / 3), 0.5 * Math.sin((i * Math.PI) / 3));

const C = 0;
const corner = (i: number): number => 1 + (i % 6);
const mid = (i: number): number => 7 + (i % 6);
const half = (i: number): number => 13 + (i % 6);

// Kantennormalen (Winkel 30°, 90°, 150°) für den Sechseck-Test
const NORMALS: [number, number][] = [
  [Math.cos(Math.PI / 6), Math.sin(Math.PI / 6)],
  [0, 1],
  [-Math.cos(Math.PI / 6), Math.sin(Math.PI / 6)],
];

const PALETTE: Record<PlateKind, { top: number; wall: number }> = {
  start: { top: 0xdcc084, wall: 0x9c7c4c },
  wood: { top: 0xbe8a55, wall: 0x7b5230 },
  rock: { top: 0x8f98a6, wall: 0x5e6675 },
  stone: { top: 0xc9cfdb, wall: 0x8a93a4 },
};

/** Einfaches Raster über Einheitsvektoren: schnelle Nachbarschaftsabfrage ("liegt schon eine Platte hier?"). */
class DirGrid {
  private readonly cells = new Map<number, Vector3[]>();
  constructor(private readonly size: number) {}

  private key(ix: number, iy: number, iz: number): number {
    return (ix + 64) * 16384 + (iy + 64) * 128 + (iz + 64);
  }

  add(v: Vector3): void {
    const k = this.key(Math.floor(v.x / this.size), Math.floor(v.y / this.size), Math.floor(v.z / this.size));
    const cell = this.cells.get(k);
    if (cell) cell.push(v);
    else this.cells.set(k, [v]);
  }

  /** Liegt irgendein Eintrag näher als `minDot` (Skalarprodukt) an `v`? */
  near(v: Vector3, minDot: number): boolean {
    const cx = Math.floor(v.x / this.size);
    const cy = Math.floor(v.y / this.size);
    const cz = Math.floor(v.z / this.size);
    for (let x = cx - 1; x <= cx + 1; x++) {
      for (let y = cy - 1; y <= cy + 1; y++) {
        for (let z = cz - 1; z <= cz + 1; z++) {
          const cell = this.cells.get(this.key(x, y, z));
          if (!cell) continue;
          for (const o of cell) if (o.dot(v) > minDot) return true;
        }
      }
    }
    return false;
  }
}

const _u = new Vector3();
const _r = new Vector3();
const _v1 = new Vector3();
const _v2 = new Vector3();
const _v3 = new Vector3();
const _hint = new Vector3();
const _k1 = new Vector3();
const _k2 = new Vector3();
const _k3 = new Vector3();
const _topC = new Color();
const _wallC = new Color();
const _rimC = new Color();
const _midC = new Color();
const _t0 = new Vector3();
const _t1 = new Vector3();
const _b0 = new Vector3();
const _b1 = new Vector3();
const _wallTopC = new Color();
const _wallBotC = new Color();
const _hurt = new Color(0xff6a5a);
const _mark = new Color(0xff2b2b);
const _white = new Color(0xffffff);

/** Exponentialabbildung: Tangentialversatz (x entlang a, y entlang b, im Bogenmaß) -> Richtung. */
function expDir(n: Vector3, a: Vector3, b: Vector3, x: number, y: number, out: Vector3): Vector3 {
  const len = Math.hypot(x, y);
  if (len < 1e-9) return out.copy(n);
  _u.set(0, 0, 0).addScaledVector(a, x / len).addScaledVector(b, y / len);
  return out.copy(n).multiplyScalar(Math.cos(len)).addScaledVector(_u, Math.sin(len));
}

function hash2(a: number, b: number): number {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/** Schreibt Dreiecke mit Flat-Normalen in vorbelegte Puffer. */
class Writer {
  n = 0;
  constructor(
    readonly pos: Float32Array,
    readonly col: Float32Array | null,
    readonly nor: Float32Array,
  ) {}

  tri(a: Vector3, b: Vector3, c: Vector3, ca: Color | null, cb: Color | null, cc: Color | null, hint: Vector3): void {
    if (this.n + 3 > this.pos.length / 3) return;
    _k1.subVectors(b, a);
    _k2.subVectors(c, a);
    _k3.crossVectors(_k1, _k2);
    if (_k3.lengthSq() < 1e-14) return;
    _k3.normalize();
    if (_k3.dot(hint) < 0) _k3.negate();
    this.put(0, a, ca);
    this.put(1, b, cb);
    this.put(2, c, cc);
    this.n += 3;
  }

  private put(k: number, v: Vector3, col: Color | null): void {
    const i = (this.n + k) * 3;
    this.pos[i] = v.x;
    this.pos[i + 1] = v.y;
    this.pos[i + 2] = v.z;
    this.nor[i] = _k3.x;
    this.nor[i + 1] = _k3.y;
    this.nor[i + 2] = _k3.z;
    if (this.col && col) {
      this.col[i] = col.r;
      this.col[i + 1] = col.g;
      this.col[i + 2] = col.b;
    }
  }
}

function makeGeometry(maxVerts: number, withColor: boolean): { geo: BufferGeometry; writer: Writer } {
  const pos = new Float32Array(maxVerts * 3);
  const nor = new Float32Array(maxVerts * 3);
  const col = withColor ? new Float32Array(maxVerts * 3) : null;
  const geo = new BufferGeometry();
  const pa = new BufferAttribute(pos, 3).setUsage(DynamicDrawUsage);
  const na = new BufferAttribute(nor, 3).setUsage(DynamicDrawUsage);
  geo.setAttribute('position', pa);
  geo.setAttribute('normal', na);
  if (col) geo.setAttribute('color', new BufferAttribute(col, 3).setUsage(DynamicDrawUsage));
  geo.setDrawRange(0, 0);
  return { geo, writer: new Writer(pos, col, nor) };
}

export class Plates {
  readonly group = new Group();
  readonly list: Plate[] = [];

  /** Umkreisradius und Apothem im Bogenmaß (werden kleiner, wenn der Planet wächst) */
  rho = 0;
  apothem = 0;
  /** Abstand zweier Nachbar-Mittelpunkte im Bogenmaß */
  step = 0;

  private nextId = 1;
  private baseGround = 0;
  private readonly mesh: Mesh;
  private readonly geo: BufferGeometry;
  private readonly writer: Writer;
  private readonly ghostMesh: Mesh;
  private readonly ghostGeo: BufferGeometry;
  private readonly ghostWriter: Writer;
  private readonly ghostPlate: Plate;
  private ghostSlot: Slot | null = null;
  private ghostState: 'ok' | 'poor' = 'ok';
  private ghostDirty = false;
  private slots: Slot[] = [];
  private slotsDirty = true;
  private dirty = true;
  private time = 0;
  private pulseT = 0;
  /** Für den Abbau vorgemerkte Platte (rot pulsierend) */
  private marked: Plate | null = null;

  constructor(baseGround: number) {
    this.applyBase(baseGround);

    const { geo, writer } = makeGeometry(MAX_VERTS, true);
    this.geo = geo;
    this.writer = writer;
    this.mesh = new Mesh(geo, new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }));
    this.mesh.frustumCulled = false;
    this.group.add(this.mesh);

    const g = makeGeometry(24 * 3, false);
    this.ghostGeo = g.geo;
    this.ghostWriter = g.writer;
    this.ghostMesh = new Mesh(
      g.geo,
      new MeshBasicMaterial({ color: 0x7dffb0, transparent: true, opacity: 0.4, depthWrite: false, side: DoubleSide }),
    );
    this.ghostMesh.frustumCulled = false;
    this.ghostMesh.renderOrder = 2;
    this.ghostMesh.visible = false;
    this.group.add(this.ghostMesh);
    this.ghostPlate = this.makePlate('wood', new Vector3(0, 1, 0), new Vector3(1, 0, 0));
  }

  // ------------------------------------------------------------ Verwaltung

  get count(): number {
    return this.list.length;
  }

  /** Anzahl der gekauften Platten (ohne Startplatten). */
  get extra(): number {
    let n = 0;
    for (const p of this.list) if (p.kind !== 'start' && !p.removing) n++;
    return n;
  }

  /** Voll = es gibt keinen freien Platz mehr (oder die Grafikpuffer sind aufgebraucht). */
  get isFull(): boolean {
    if (this.list.length >= BUILD.plate.max) return true;
    if (this.list.length === 0) return false;
    if (this.slotsDirty) this.rebuildSlots();
    return this.slots.length === 0;
  }

  /** Anzahl freier Plätze auf dem ganzen Planeten (0 = voll). */
  get freeSlots(): number {
    if (this.list.length >= BUILD.plate.max) return 0;
    if (this.list.length === 0) return 0;
    if (this.slotsDirty) this.rebuildSlots();
    return this.slots.length;
  }

  /** Grobe Kapazität des Ozeans in Platten bei der aktuellen Planetengröße (wächst mit der Fläche). */
  get capacity(): number {
    const g0 = CONFIG.planet.radius * GROUND_FACTOR;
    return Math.round(BASE_CAPACITY * (this.baseGround / g0) ** 2);
  }

  /** Wie voll der Ozean ist (0..1), geschätzt aus der Plattenzahl. */
  get filled(): number {
    return clamp(this.list.length / this.capacity, 0, 1);
  }

  /** Ab so viel Belegung lässt sich der Planet vergrößern (auch wenn noch Lücken frei sind). */
  static readonly ENLARGE_AT = 0.5;

  /** Darf der Planet vergrößert werden? Ab halber Belegung oder wenn er fast voll ist. */
  get canEnlarge(): boolean {
    return this.filled >= Plates.ENLARGE_AT || this.nearlyFull;
  }

  /**
   * Fast voll: Es sind nur noch wenige Plätze frei (einzelne Lücken, die man leicht übersieht). Ab hier lässt sich der
   * Planet vergrößern – man muss nicht jede Lücke einzeln suchen und füllen.
   */
  get nearlyFull(): boolean {
    if (this.list.length < 40) return false; // eine kleine Insel hat immer noch viel Platz
    return this.freeSlots <= Math.max(8, Math.round(this.list.length * 0.05));
  }

  private applyBase(ground: number): void {
    this.baseGround = ground;
    this.rho = BUILD.plate.radius / ground;
    this.apothem = (this.rho * SQ3) / 2;
    this.step = this.rho * SQ3;
  }

  /** Neue Planetengröße bei leerem Ozean (Neustart, Laden): Platten behalten ihre Weltgröße. */
  setBase(ground: number): void {
    this.applyBase(ground);
    for (const p of this.list) this.computePts(p);
    this.computePts(this.ghostPlate);
    this.group.scale.setScalar(1);
    this.slotsDirty = true;
    this.dirty = true;
    this.setGhost(null, 'ok');
  }

  /** Platte mit dieser Nummer (oder null). */
  byId(id: number): Plate | null {
    for (const p of this.list) if (p.id === id) return p;
    return null;
  }

  /**
   * Der Planet wächst auf den Bodenradius `newGround`: Die Platten behalten ihre Weltgröße, ihre Plätze werden neu
   * vergeben. Sie werden in der Reihenfolge ihres Abstands zur Startinsel (`home`) dicht auf das neue Gitter gepackt;
   * jede nimmt den freien Platz, der ihrer mitgeführten alten Position am nächsten liegt. So bleibt die Insel zusammen
   * und das gewonnene Wasser liegt als zusammenhängende Fläche am Rand. Liefert die alten Rahmen (nach Nummer), um
   * Bäume und Spieler mitzunehmen.
   */
  resize(newGround: number, home: Vector3): Map<number, PlateFrame> {
    const oldBase = this.baseGround;
    const frames = new Map<number, PlateFrame>();
    for (const p of this.list) frames.set(p.id, { dir: p.dir.clone(), axis: p.axis.clone(), side: p.side.clone() });
    this.applyBase(newGround);
    this.group.scale.setScalar(1);

    const h = home.clone().normalize();
    const ratio = oldBase / newGround;
    const order = [...this.list].sort((a, b) => {
      const da = Math.acos(clamp(a.dir.dot(h), -1, 1));
      const db = Math.acos(clamp(b.dir.dot(h), -1, 1));
      return da - db || a.id - b.id;
    });

    // Beim Umsetzen strenger als beim Kaufen: Platten sollen sich möglichst nicht überlappen
    const minDot = Math.cos(this.step * 0.8);
    const cell = Math.max(this.step, 0.02);
    const placed = new DirGrid(cell);
    let slots: Slot[] = [];
    const target = new Vector3();
    const perp = new Vector3();
    const claim = (p: Plate): void => {
      placed.add(p.dir);
      slots = slots.filter((s) => s.dir.dot(p.dir) <= minDot);
      const fresh = new DirGrid(cell);
      for (const o of slots) fresh.add(o.dir);
      for (let k = 0; k < 6; k++) {
        const s = this.neighbor(p, k);
        if (placed.near(s.dir, minDot) || fresh.near(s.dir, minDot)) continue;
        slots.push(s);
        fresh.add(s.dir);
      }
    };

    for (const p of order) {
      const old = frames.get(p.id) as PlateFrame;
      let slot: Slot | null = null;
      if (slots.length > 0) {
        // Alte Position entlang des Großkreises zur Startinsel heranziehen: der Weg bleibt so lang wie vorher
        const theta = Math.acos(clamp(old.dir.dot(h), -1, 1));
        if (theta < 1e-6) target.copy(old.dir);
        else {
          perp.copy(old.dir).addScaledVector(h, -old.dir.dot(h)).normalize();
          target.copy(h).multiplyScalar(Math.cos(theta * ratio)).addScaledVector(perp, Math.sin(theta * ratio));
        }
        let bestDot = -2;
        for (const s of slots) {
          const d = s.dir.dot(target);
          if (d > bestDot) {
            bestDot = d;
            slot = s;
          }
        }
      }
      if (slot) {
        p.dir.copy(slot.dir);
        p.axis.copy(slot.axis);
      } else {
        p.dir.copy(old.dir);
        p.axis.copy(old.axis);
      }
      p.side.crossVectors(p.dir, p.axis);
      this.computePts(p);
      claim(p);
    }

    this.computePts(this.ghostPlate);
    this.slotsDirty = true;
    this.dirty = true;
    this.setGhost(null, 'ok');
    return frames;
  }

  /**
   * Rechnet einen Punkt (Richtung) aus dem alten Rahmen einer Platte in ihren neuen um: gleicher Versatz in Welteinheiten
   * (`k` = alter Radius / neuer Radius).
   */
  carry(old: PlateFrame, plate: Plate, dir: Vector3, k: number, out: Vector3): Vector3 {
    const d = clamp(dir.dot(old.dir), -1, 1);
    const ang = Math.acos(d);
    _u.copy(dir).addScaledVector(old.dir, -d);
    const len = _u.length();
    if (len < 1e-9) return out.copy(plate.dir);
    const x = (ang * _u.dot(old.axis)) / len;
    const y = (ang * _u.dot(old.side)) / len;
    return expDir(plate.dir, plate.axis, plate.side, x * k, y * k, out);
  }

  /** Rechnet eine Tangente (z. B. Blickrichtung) aus dem alten Rahmen einer Platte in den neuen um. */
  carryTangent(old: PlateFrame, plate: Plate, v: Vector3, out: Vector3): Vector3 {
    const a = v.dot(old.axis);
    const b = v.dot(old.side);
    return out.copy(plate.axis).multiplyScalar(a).addScaledVector(plate.side, b);
  }

  clear(): void {
    this.list.length = 0;
    this.slotsDirty = true;
    this.dirty = true;
    this.setGhost(null, 'ok');
  }

  /** Erzeugt die drei Startplatten (Mitte plus zwei Nachbarn) rund um `dir`. */
  addStart(dir: Vector3, axis: Vector3): Plate[] {
    const first = this.add('start', dir, axis, true);
    const out = [first];
    for (let k = 0; k < 2; k++) {
      const s = this.neighbor(first, k);
      out.push(this.add('start', s.dir, s.axis, true));
    }
    return out;
  }

  add(kind: PlateKind, dir: Vector3, axis: Vector3, instant = false): Plate {
    const p = this.makePlate(kind, dir, axis);
    p.age = instant ? 1 : 0;
    this.list.push(p);
    this.slotsDirty = true;
    this.dirty = true;
    return p;
  }

  /** Platte versinkt und wird dann entfernt (Abbau durch den Spieler). */
  sink(p: Plate): void {
    if (p.kind === 'start' || p.removing) return;
    p.removing = true;
    if (this.marked === p) this.marked = null;
    this.dirty = true;
  }

  /** Markiert eine Platte als Abbau-Ziel (null = keine). */
  setMarked(p: Plate | null): void {
    if (p === this.marked) return;
    this.marked = p;
    this.dirty = true;
  }

  remove(p: Plate): void {
    const i = this.list.indexOf(p);
    if (i >= 0) this.list.splice(i, 1);
    this.slotsDirty = true;
    this.dirty = true;
  }

  private makePlate(kind: PlateKind, dir: Vector3, axis: Vector3): Plate {
    const n = dir.clone().normalize();
    const a = axis.clone().addScaledVector(n, -axis.dot(n)).normalize();
    const b = new Vector3().crossVectors(n, a);
    const hp = kind === 'start' ? Infinity : BUILD.recipes[kind].hp;
    const p: Plate = { id: this.nextId++, kind, dir: n, axis: a, side: b, hp, maxHp: hp, age: 1, hurt: 0, removing: false, paid: { wood: 0, stone: 0 }, pts: new Float32Array(19 * 3) };
    this.computePts(p);
    return p;
  }

  /** Richtungen der Gitterpunkte (etwas größer als das Gitter, damit keine Spalten bleiben). */
  private computePts(p: Plate): void {
    const r = this.rho * 1.012;
    for (let i = 0; i < 19; i++) {
      expDir(p.dir, p.axis, p.side, LOCAL[i * 2] * r, LOCAL[i * 2 + 1] * r, _v1);
      p.pts[i * 3] = _v1.x;
      p.pts[i * 3 + 1] = _v1.y;
      p.pts[i * 3 + 2] = _v1.z;
    }
  }

  // ------------------------------------------------------------ Geometrie-Abfragen

  /** Versatz von `up` im Rahmen der Platte, im Bogenmaß. Gibt false zurück, wenn zu weit weg. */
  private local(p: Plate, up: Vector3, maxAngle: number, out: { x: number; y: number }): boolean {
    const d = clamp(up.dot(p.dir), -1, 1);
    const ang = Math.acos(d);
    if (ang > maxAngle) return false;
    _u.copy(up).addScaledVector(p.dir, -d);
    const len = _u.length();
    if (len < 1e-9) {
      out.x = 0;
      out.y = 0;
      return true;
    }
    out.x = (ang * _u.dot(p.axis)) / len;
    out.y = (ang * _u.dot(p.side)) / len;
    return true;
  }

  private readonly lc = { x: 0, y: 0 };

  /** Liegt `up` auf der Platte? */
  inside(p: Plate, up: Vector3, tol = 1.003): boolean {
    if (!this.local(p, up, this.rho * 1.3, this.lc)) return false;
    const lim = this.apothem * tol;
    for (const [nx, ny] of NORMALS) {
      if (Math.abs(this.lc.x * nx + this.lc.y * ny) > lim) return false;
    }
    return true;
  }

  /** Liegt `up` auf der Platte und mindestens `margin` (Welteinheiten bei Startgröße) vom Rand entfernt? */
  insideMargin(p: Plate, up: Vector3, margin: number): boolean {
    return this.inside(p, up, 1 - margin / this.baseGround / this.apothem);
  }

  /** Die Platte unter `up` (oder null = Wasser). */
  at(up: Vector3): Plate | null {
    for (const p of this.list) if (p.age > 0.5 && this.inside(p, up)) return p;
    return null;
  }

  /** Höhe der Oberseite über dem Wasser an dieser Stelle (0 = Wasser). */
  floorAt(up: Vector3, ground: number): number {
    return this.at(up) ? BUILD.plate.top * (ground / this.baseGround) : 0;
  }

  /** Höhe der Oberseite über dem Wasser (immer, unabhängig von der Position). */
  topOffset(ground: number): number {
    return BUILD.plate.top * (ground / this.baseGround);
  }

  /**
   * Wenn `up` im Wasser liegt: liefert die nächstgelegene Stelle auf einer Platte in `out`
   * und gibt true zurück. Liegt `up` auf einer Platte, passiert nichts (false).
   */
  correct(up: Vector3, out: Vector3): boolean {
    if (this.list.length === 0) return false;
    let best = Infinity;
    let found = false;
    const lc = { x: 0, y: 0 };
    for (const p of this.list) {
      if (p.age < 0.5) continue;
      if (!this.local(p, up, this.rho * 6, lc)) continue;
      // auf das Sechseck begrenzen (Projektion auf die drei Streifen)
      let x = lc.x;
      let y = lc.y;
      let moved = false;
      for (let pass = 0; pass < 2; pass++) {
        for (const [nx, ny] of NORMALS) {
          const d = x * nx + y * ny;
          const over = Math.abs(d) - this.apothem * 0.985;
          if (over > 0) {
            const sg = d > 0 ? 1 : -1;
            x -= sg * over * nx;
            y -= sg * over * ny;
            moved = true;
          }
        }
      }
      if (!moved) return false; // liegt schon auf dieser Platte
      const dist = Math.hypot(x - lc.x, y - lc.y);
      if (dist < best) {
        best = dist;
        expDir(p.dir, p.axis, p.side, x, y, out);
        found = true;
      }
    }
    return found;
  }

  /** Zufälliger Punkt auf der Platte mit Randabstand `margin` (Welteinheiten bei Startgröße). */
  randomPoint(p: Plate, rnd: () => number, margin: number, out: Vector3): boolean {
    const lim = this.apothem - margin / this.baseGround;
    if (lim <= 0) return false;
    for (let i = 0; i < 30; i++) {
      const x = (rnd() * 2 - 1) * this.rho;
      const y = (rnd() * 2 - 1) * this.rho;
      let ok = true;
      for (const [nx, ny] of NORMALS) {
        if (Math.abs(x * nx + y * ny) > lim) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      expDir(p.dir, p.axis, p.side, x, y, out);
      return true;
    }
    return false;
  }

  // ------------------------------------------------------------ Nachbarplätze & Kaufen

  /** Nachbarplatz k (0..5) einer Platte. */
  neighbor(p: Plate, k: number): Slot {
    const phi = ((30 + 60 * k) * Math.PI) / 180;
    _u.set(0, 0, 0).addScaledVector(p.axis, Math.cos(phi)).addScaledVector(p.side, Math.sin(phi));
    const dir = p.dir.clone().multiplyScalar(Math.cos(this.step)).addScaledVector(_u, Math.sin(this.step)).normalize();
    // Ausrichtung entlang des Großkreises mittransportieren
    _r.crossVectors(p.dir, _u).normalize();
    const axis = p.axis.clone().applyAxisAngle(_r, this.step);
    axis.addScaledVector(dir, -axis.dot(dir)).normalize();
    return { dir, axis };
  }

  private rebuildSlots(): void {
    this.slots = [];
    const minDot = Math.cos(this.step * 0.55);
    // Raster mit Zellen so groß wie ein Plattenabstand: Nachbarn stecken immer in den 27 umliegenden Zellen
    const cell = Math.max(this.step, 0.02);
    const plates = new DirGrid(cell);
    for (const p of this.list) plates.add(p.dir);
    const found = new DirGrid(cell);
    for (const p of this.list) {
      for (let k = 0; k < 6; k++) {
        const s = this.neighbor(p, k);
        if (plates.near(s.dir, minDot) || found.near(s.dir, minDot)) continue;
        this.slots.push(s);
        found.add(s.dir);
      }
    }
    this.slotsDirty = false;
  }

  /**
   * Freier Platz, auf den der Spieler zielt (in Blickrichtung `facing`, ca. 4 Einheiten voraus).
   * Ist in `BUILD.plate.reach` kein Platz frei, zeigt die Vorschau auf den freien Platz, der am besten in
   * Blickrichtung liegt – auch weit weg: Man muss nicht bis zum Inselrand laufen, um eine Platte zu setzen.
   */
  bestSlot(up: Vector3, facing: Vector3, ground: number): Slot | null {
    if (this.slotsDirty) this.rebuildSlots();
    const aimT = 4.2 / ground;
    _v1.copy(up).multiplyScalar(Math.cos(aimT)).addScaledVector(facing, Math.sin(aimT));
    const maxAng = BUILD.plate.reach / this.baseGround;
    let best: Slot | null = null;
    let bestAng = Infinity;
    for (const s of this.slots) {
      const toPlayer = Math.acos(clamp(s.dir.dot(up), -1, 1));
      if (toPlayer > maxAng) continue;
      const a = Math.acos(clamp(s.dir.dot(_v1), -1, 1));
      if (a < bestAng) {
        bestAng = a;
        best = s;
      }
    }
    if (best) return best;

    // Nichts in Reichweite: der freie Platz, der der Blickrichtung am nächsten liegt (seitlicher Versatz zählt
    // stärker als die Entfernung, damit der Platz vor einem vor dem Platz daneben gewählt wird)
    let bestScore = Infinity;
    let nearest: Slot | null = null;
    let nearestAng = Infinity;
    for (const s of this.slots) {
      const c = clamp(s.dir.dot(up), -1, 1);
      const d = Math.acos(c);
      if (d < nearestAng) {
        nearestAng = d;
        nearest = s;
      }
      const sin = Math.sqrt(1 - c * c);
      if (sin < 1e-6) continue;
      _v2.copy(s.dir).addScaledVector(up, -c);
      const along = _v2.dot(facing) / sin; // cos der Abweichung von der Blickrichtung
      if (along < 0.25) continue;
      const lateral = d * Math.sqrt(Math.max(0, 1 - along * along));
      const score = lateral + 0.25 * d * along;
      if (score < bestScore) {
        bestScore = score;
        best = s;
      }
    }
    return best ?? nearest;
  }

  /** Zeigt die Vorschau am Slot (null = ausblenden). `poor` = kann man sich nicht leisten. */
  setGhost(slot: Slot | null, state: 'ok' | 'poor'): void {
    if (slot === this.ghostSlot && state === this.ghostState) return;
    if (slot !== this.ghostSlot && slot) {
      this.ghostPlate.dir.copy(slot.dir);
      this.ghostPlate.axis.copy(slot.axis);
      this.ghostPlate.side.crossVectors(slot.dir, slot.axis);
      this.computePts(this.ghostPlate);
    }
    this.ghostSlot = slot;
    this.ghostState = state;
    this.ghostMesh.visible = slot !== null;
    (this.ghostMesh.material as MeshBasicMaterial).color.set(state === 'ok' ? 0x7dffb0 : 0xff9a8a);
    this.ghostDirty = true;
  }

  // ------------------------------------------------------------ Schaden

  /**
   * Einschlag bei `dir` mit Sprengwinkel `blastAngle`: Platten in der Nähe verlieren
   * Haltbarkeit. Startplatten sind unzerstörbar.
   */
  damageNear(dir: Vector3, blastAngle: number): { destroyed: Plate[]; hit: Plate[] } {
    const destroyed: Plate[] = [];
    const hit: Plate[] = [];
    for (const p of [...this.list]) {
      if (p.kind === 'start' || p.removing) continue;
      const ang = Math.acos(clamp(p.dir.dot(dir), -1, 1));
      if (ang > blastAngle + this.apothem * 0.9) continue;
      p.hp--;
      p.hurt = 1;
      if (p.hp <= 0) {
        destroyed.push(p);
        this.remove(p);
      } else hit.push(p);
    }
    if (hit.length) this.dirty = true;
    return { destroyed, hit };
  }

  // ------------------------------------------------------------ Rendering

  update(dt: number, ground: number): void {
    this.time += dt;
    const s = ground / this.baseGround;
    if (Math.abs(this.group.scale.x - s) > 1e-5) this.group.scale.setScalar(s);

    if (this.marked) {
      // Pulsieren der markierten Platte: nur etwa 15-mal pro Sekunde neu zeichnen (bei vielen Platten teuer)
      this.pulseT += dt;
      if (this.pulseT > 0.065) {
        this.pulseT = 0;
        this.dirty = true;
      }
    }
    for (const p of [...this.list]) {
      if (p.removing) {
        p.age -= dt / 0.45;
        this.dirty = true;
        if (p.age <= 0) this.remove(p);
        continue;
      }
      if (p.age < 1) {
        p.age = Math.min(1, p.age + dt / 0.55);
        this.dirty = true;
      }
      if (p.hurt > 0) {
        p.hurt = Math.max(0, p.hurt - dt * 2.4);
        this.dirty = true;
      }
    }
    if (this.dirty) this.rebuild();
    if (this.ghostSlot) {
      this.ghostDirty = true; // schwebt leicht auf und ab
    }
    if (this.ghostDirty) this.rebuildGhost();
  }

  private rebuild(): void {
    const w = this.writer;
    w.n = 0;
    const g0 = this.baseGround;
    for (const p of this.list) {
      const e = p.age;
      const eased = 1 + 2.70158 * Math.pow(e - 1, 3) + 1.70158 * Math.pow(e - 1, 2);
      const lift = (1 - clamp(eased, 0, 1.15)) * 1.5;
      const rTop = g0 + BUILD.plate.top - lift + (p.id % 3) * 0.004;
      const rBot = g0 - BUILD.plate.depth - lift;
      const pal = PALETTE[p.kind];
      _topC.set(pal.top).multiplyScalar(0.94 + hash2(p.id, 7) * 0.12);
      _wallC.set(pal.wall);
      _rimC.copy(_topC).lerp(_white, 0.12);
      _midC.copy(_topC).multiplyScalar(0.97);
      if (p.hp < p.maxHp) {
        const dmg = 1 - p.hp / p.maxHp;
        _topC.lerp(_hurt, dmg * 0.35);
        _rimC.lerp(_hurt, dmg * 0.35);
        _midC.lerp(_hurt, dmg * 0.35);
      }
      if (p === this.marked) {
        const k = 0.5 + 0.2 * Math.sin(this.time * 7);
        _topC.lerp(_mark, k);
        _rimC.lerp(_mark, k);
        _midC.lerp(_mark, k);
      }
      if (p.hurt > 0) {
        _topC.lerp(_hurt, p.hurt * 0.6);
        _rimC.lerp(_hurt, p.hurt * 0.6);
        _midC.lerp(_hurt, p.hurt * 0.6);
      }
      this.emit(w, p, rTop, rBot, true);
    }
    const geo = this.geo;
    geo.setDrawRange(0, w.n);
    (geo.getAttribute('position') as BufferAttribute).needsUpdate = true;
    (geo.getAttribute('normal') as BufferAttribute).needsUpdate = true;
    (geo.getAttribute('color') as BufferAttribute).needsUpdate = true;
    this.dirty = false;
  }

  private rebuildGhost(): void {
    const w = this.ghostWriter;
    w.n = 0;
    if (this.ghostSlot) {
      const bob = Math.sin(this.time * 3.2) * 0.04;
      this.emit(w, this.ghostPlate, this.baseGround + BUILD.plate.top + 0.07 + bob, 0, false);
    }
    this.ghostGeo.setDrawRange(0, w.n);
    (this.ghostGeo.getAttribute('position') as BufferAttribute).needsUpdate = true;
    (this.ghostGeo.getAttribute('normal') as BufferAttribute).needsUpdate = true;
    this.ghostDirty = false;
  }

  /** Oberseite und (optional) Wände einer Platte; Farben aus _topC/_wallC/_rimC/_midC. */
  private emit(w: Writer, p: Plate, rTop: number, rBot: number, withWalls: boolean): void {
    const pt = (k: number, r: number, out: Vector3): Vector3 =>
      out.set(p.pts[k * 3] * r, p.pts[k * 3 + 1] * r, p.pts[k * 3 + 2] * r);
    const colorOf = (k: number): Color => (k === C ? _topC : k >= 13 ? _midC : _rimC);
    const tops: [number, number, number][] = [];
    for (let i = 0; i < 6; i++) {
      const A = corner(i);
      const B = corner(i + 1);
      const M = mid(i);
      const a = half(i);
      const b = half(i + 1);
      tops.push([C, a, b], [a, A, M], [b, M, B], [a, M, b]);
    }
    for (const [i0, i1, i2] of tops) {
      pt(i0, rTop, _v1);
      pt(i1, rTop, _v2);
      pt(i2, rTop, _v3);
      _hint.copy(_v1).add(_v2).add(_v3);
      w.tri(_v1, _v2, _v3, colorOf(i0), colorOf(i1), colorOf(i2), _hint);
    }
    if (!withWalls) return;
    _wallTopC.copy(_wallC).multiplyScalar(1.1);
    _wallBotC.copy(_wallC).multiplyScalar(0.55);
    for (let i = 0; i < 6; i++) {
      for (let h = 0; h < 2; h++) {
        const k0 = h === 0 ? corner(i) : mid(i);
        const k1 = h === 0 ? mid(i) : corner(i + 1);
        pt(k0, rTop, _t0);
        pt(k1, rTop, _t1);
        pt(k0, rBot, _b0);
        pt(k1, rBot, _b1);
        // nach außen (seitlich weg von der Plattenmitte)
        _hint.copy(_t0).add(_t1);
        _hint.addScaledVector(p.dir, -_hint.dot(p.dir));
        w.tri(_t0, _b0, _t1, _wallTopC, _wallBotC, _wallTopC, _hint);
        w.tri(_t1, _b0, _b1, _wallTopC, _wallBotC, _wallBotC, _hint);
      }
    }
  }
}

/** Zufällige Tangente zu `dir` (für die Ausrichtung der ersten Platte). */
export function tangentFor(dir: Vector3, rnd: () => number): Vector3 {
  const ref = Math.abs(dir.y) < 0.9 ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0);
  const a = new Vector3().crossVectors(ref, dir).normalize();
  const b = new Vector3().crossVectors(dir, a);
  const t = rnd() * Math.PI * 2;
  return a.multiplyScalar(Math.cos(t)).addScaledVector(b, Math.sin(t)).normalize();
}
