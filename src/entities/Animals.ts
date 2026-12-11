import {
  BufferAttribute,
  BoxGeometry,
  BufferGeometry,
  ConeGeometry,
  CylinderGeometry,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  MeshLambertMaterial,
  Quaternion,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ANIMALS, ANIMAL_KINDS, type AnimalKind } from '../game/config';
import { clamp, mulberry32 } from '../game/sphere';
import type { Plates } from './Plates';

export interface Animal {
  id: number;
  kind: AnimalKind;
  /** Platte, auf der das Tier lebt */
  plate: number;
  dir: Vector3;
  /** Blickrichtung (Drehung um die Hochachse) */
  yaw: number;
  /** Wohin es gerade läuft (null = steht) */
  target: Vector3 | null;
  wait: number;
  /** Sekunden bis zum nächsten Ertrag */
  timer: number;
  seed: number;
  /** Laufphase für das Wippen */
  phase: number;
}

const Y = new Vector3(0, 1, 0);
const Z = new Vector3(0, 0, 1);
const _q = new Quaternion();
const _qYaw = new Quaternion();
const _m = new Matrix4();
const _p = new Vector3();
const _s = new Vector3();
const _f = new Vector3();
const _t = new Vector3();
const _x = new Vector3();

/** Ein eingefärbter Körperteil (Welteinheiten, +Z ist vorn, +Y oben). */
function part(geo: BufferGeometry, color: number, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, rotX = 0): BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  g.deleteAttribute('uv');
  g.scale(sx, sy, sz);
  if (rotX) g.rotateX(rotX);
  g.translate(x, y, z);
  const n = g.getAttribute('position').count;
  const col = new Float32Array(n * 3);
  const r = ((color >> 16) & 255) / 255;
  const gr = ((color >> 8) & 255) / 255;
  const b = (color & 255) / 255;
  for (let i = 0; i < n; i++) {
    col[i * 3] = r;
    col[i * 3 + 1] = gr;
    col[i * 3 + 2] = b;
  }
  g.setAttribute('color', new BufferAttribute(col, 3));
  return g;
}

function merged(parts: BufferGeometry[]): BufferGeometry {
  const geo = mergeGeometries(parts) as BufferGeometry;
  geo.computeVertexNormals();
  return geo;
}

function chickenGeometry(): BufferGeometry {
  const ico = new IcosahedronGeometry(1, 0);
  const box = new BoxGeometry(1, 1, 1);
  const cone = new ConeGeometry(1, 1, 5);
  const leg = new CylinderGeometry(1, 1, 1, 4);
  return merged([
    part(ico, 0xf6f1e4, 0, 0.3, 0, 0.22, 0.2, 0.28), // Körper
    part(ico, 0xf6f1e4, 0, 0.5, 0.2, 0.12, 0.12, 0.12), // Kopf
    part(cone, 0xf2a03a, 0, 0.49, 0.34, 0.045, 0.1, 0.045, Math.PI / 2), // Schnabel
    part(box, 0xd8322c, 0, 0.64, 0.2, 0.03, 0.06, 0.1), // Kamm
    part(cone, 0xeadfc8, 0, 0.38, -0.3, 0.1, 0.22, 0.06, -Math.PI / 2.4), // Schwanz
    part(leg, 0xf2a03a, -0.07, 0.1, 0, 0.018, 0.2, 0.018),
    part(leg, 0xf2a03a, 0.07, 0.1, 0, 0.018, 0.2, 0.018),
  ]);
}

function sheepGeometry(): BufferGeometry {
  const ico = new IcosahedronGeometry(1, 1);
  const box = new BoxGeometry(1, 1, 1);
  const leg = new CylinderGeometry(1, 1, 1, 5);
  const legs: BufferGeometry[] = [];
  for (const [x, z] of [[-0.17, 0.2], [0.17, 0.2], [-0.17, -0.2], [0.17, -0.2]]) legs.push(part(leg, 0x3b3633, x, 0.13, z, 0.04, 0.26, 0.04));
  return merged([
    part(ico, 0xf4f0e6, 0, 0.5, 0, 0.3, 0.27, 0.4), // Wolle
    part(box, 0x3b3633, 0, 0.58, 0.42, 0.17, 0.19, 0.2), // Kopf
    part(box, 0x2a2624, -0.11, 0.62, 0.38, 0.05, 0.05, 0.12), // Ohren
    part(box, 0x2a2624, 0.11, 0.62, 0.38, 0.05, 0.05, 0.12),
    ...legs,
  ]);
}

function cowGeometry(): BufferGeometry {
  const box = new BoxGeometry(1, 1, 1);
  const cone = new ConeGeometry(1, 1, 4);
  const legs: BufferGeometry[] = [];
  for (const [x, z] of [[-0.2, 0.3], [0.2, 0.3], [-0.2, -0.3], [0.2, -0.3]]) legs.push(part(box, 0xefe9de, x, 0.17, z, 0.12, 0.34, 0.12));
  return merged([
    part(box, 0xf4efe6, 0, 0.55, 0, 0.55, 0.45, 0.95), // Körper
    part(box, 0x4a3426, 0.08, 0.57, 0.15, 0.58, 0.3, 0.32), // Flecken (ragen etwas heraus)
    part(box, 0x4a3426, -0.09, 0.62, -0.25, 0.57, 0.26, 0.26),
    part(box, 0xf4efe6, 0, 0.7, 0.58, 0.3, 0.3, 0.34), // Kopf
    part(box, 0xe9a3a0, 0, 0.62, 0.76, 0.22, 0.14, 0.06), // Schnauze
    part(cone, 0xefe3b8, -0.12, 0.88, 0.55, 0.05, 0.12, 0.05), // Hörner
    part(cone, 0xefe3b8, 0.12, 0.88, 0.55, 0.05, 0.12, 0.05),
    part(box, 0xe9a3a0, 0, 0.3, -0.12, 0.14, 0.08, 0.2), // Euter
    ...legs,
  ]);
}

/**
 * Die Tiere: Hühner, Schafe und Kühe laufen auf ihren Platten umher und bringen in Abständen Holz oder Stein.
 * Gerendert wird je Art ein InstancedMesh.
 */
export class Animals {
  readonly group = new Group();
  readonly list: Animal[] = [];

  private seq = 1;
  private readonly rnd = mulberry32(9157);
  private readonly meshes = {} as Record<AnimalKind, InstancedMesh>;
  private time = 0;

  constructor() {
    const material = new MeshLambertMaterial({ vertexColors: true, flatShading: true });
    const geos: Record<AnimalKind, BufferGeometry> = { chicken: chickenGeometry(), sheep: sheepGeometry(), cow: cowGeometry() };
    for (const kind of ANIMAL_KINDS) {
      const mesh = new InstancedMesh(geos[kind], material, ANIMALS.max);
      mesh.frustumCulled = false;
      mesh.count = 0;
      this.meshes[kind] = mesh;
      this.group.add(mesh);
    }
  }

  clear(): void {
    this.list.length = 0;
    this.sync();
  }

  count(kind?: AnimalKind): number {
    if (!kind) return this.list.length;
    let n = 0;
    for (const a of this.list) if (a.kind === kind) n++;
    return n;
  }

  countOnPlate(plate: number): number {
    let n = 0;
    for (const a of this.list) if (a.plate === plate) n++;
    return n;
  }

  /** Fügt ein Tier hinzu (null, wenn die Höchstzahl erreicht ist). `timer`: Sekunden bis zum nächsten Ertrag. */
  add(kind: AnimalKind, plate: number, dir: Vector3, yaw = this.rnd() * Math.PI * 2, timer?: number): Animal | null {
    if (this.list.length >= ANIMALS.max) return null;
    const def = ANIMALS.kinds[kind];
    const a: Animal = {
      id: this.seq++,
      kind,
      plate,
      dir: dir.clone().normalize(),
      yaw,
      target: null,
      wait: 0.5 + this.rnd() * 3,
      timer: timer !== undefined && Number.isFinite(timer) ? clamp(timer, 0, def.every * 2) : def.every * (0.6 + this.rnd() * 0.4),
      seed: this.rnd() * 100,
      phase: this.rnd() * 6,
    };
    this.list.push(a);
    this.sync();
    return a;
  }

  remove(a: Animal): void {
    const i = this.list.indexOf(a);
    if (i >= 0) this.list.splice(i, 1);
    this.sync();
  }

  /** Nimmt alle Tiere von einer Platte (Platte weg) und gibt sie zurück. */
  takeFromPlate(plate: number): Animal[] {
    const out: Animal[] = [];
    for (let i = this.list.length - 1; i >= 0; i--) {
      if (this.list[i].plate === plate) out.push(...this.list.splice(i, 1));
    }
    if (out.length) this.sync();
    return out;
  }

  /** Das zuletzt gekaufte Tier dieser Art (für den Verkauf). */
  last(kind: AnimalKind): Animal | null {
    for (let i = this.list.length - 1; i >= 0; i--) if (this.list[i].kind === kind) return this.list[i];
    return null;
  }

  /**
   * Bewegt die Tiere. `onYield` meldet einen Ertrag (nur wenn `produce`); `speed` beschleunigt die Erträge (Dünger).
   * Die Tiere bleiben auf ihrer Platte: Ziele liegen immer auf ihr.
   */
  update(dt: number, ground: number, topOffset: number, plates: Plates, produce: boolean, speed: number, onYield: (a: Animal) => void): void {
    this.time += dt;
    for (const a of this.list) {
      const def = ANIMALS.kinds[a.kind];
      const plate = plates.byId(a.plate);
      if (!a.target) {
        a.wait -= dt;
        // Steht ein Tier zu nah am Rand (alter Spielstand, Umzug), geht es sofort in die Mitte zurück
        if (plate && (a.wait <= 0 || !plates.insideMargin(plate, a.dir, def.edge * 0.9)) && plates.randomPoint(plate, this.rnd, def.edge, _x)) {
          a.target = _x.clone();
          a.wait = 1 + this.rnd() * 4;
        }
      } else {
        const d = Math.acos(clamp(a.dir.dot(a.target), -1, 1));
        const step = (def.speed * dt) / ground;
        // Blickrichtung zum Ziel (Tangente), Drehung weich nachführen
        _t.copy(a.target).addScaledVector(a.dir, -a.target.dot(a.dir));
        if (_t.lengthSq() > 1e-12) {
          _t.normalize();
          _q.setFromUnitVectors(Y, a.dir);
          _f.copy(Z).applyQuaternion(_q);
          const want = Math.atan2(_x.crossVectors(_f, _t).dot(a.dir), _f.dot(_t));
          let diff = want - a.yaw;
          diff = Math.atan2(Math.sin(diff), Math.cos(diff));
          const turn = 5 * dt;
          a.yaw += clamp(diff, -turn, turn);
          // Erst losgehen, wenn das Tier ungefähr in die Richtung schaut
          if (Math.abs(diff) < 0.9) {
            if (d <= step) {
              a.dir.copy(a.target);
              a.target = null;
            } else {
              a.dir.multiplyScalar(1 - step / d).addScaledVector(a.target, step / d).normalize();
            }
            a.phase += dt * 9;
          }
        } else a.target = null;
      }
      if (produce) {
        a.timer -= dt * speed;
        if (a.timer <= 0) {
          a.timer = def.every * (0.9 + this.rnd() * 0.2);
          onYield(a);
        }
      }
    }
    this.sync(ground, topOffset);
  }

  private lastGround = 0;
  private lastTop = 0;

  /** Schreibt Positionen und Ausrichtung in die Instanzen. */
  private sync(ground = this.lastGround, topOffset = this.lastTop): void {
    this.lastGround = ground;
    this.lastTop = topOffset;
    const idx: Record<AnimalKind, number> = { chicken: 0, sheep: 0, cow: 0 };
    for (const a of this.list) {
      const mesh = this.meshes[a.kind];
      const i = idx[a.kind]++;
      const walking = a.target ? 1 : 0;
      const bob = walking ? Math.abs(Math.sin(a.phase)) * 0.05 : Math.sin(this.time * 2 + a.seed) * 0.006;
      _q.setFromUnitVectors(Y, a.dir);
      _qYaw.setFromAxisAngle(Y, a.yaw);
      _q.multiply(_qYaw);
      _p.copy(a.dir).multiplyScalar(ground + topOffset + bob);
      _s.set(1, 1, 1);
      _m.compose(_p, _q, _s);
      mesh.setMatrixAt(i, _m);
    }
    for (const kind of ANIMAL_KINDS) {
      this.meshes[kind].count = idx[kind];
      this.meshes[kind].instanceMatrix.needsUpdate = true;
    }
  }
}
