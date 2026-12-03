import {
  ConeGeometry,
  Color,
  CylinderGeometry,
  DynamicDrawUsage,
  Group,
  IcosahedronGeometry,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshLambertMaterial,
  Quaternion,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BUILD } from '../game/config';
import { mulberry32, smoothstep } from '../game/sphere';

export type ResourceKind = 'tree' | 'rock';
type NodeState = 'idle' | 'falling' | 'cut';

export interface ResourceNode {
  kind: ResourceKind;
  /** Platte, auf der der Knoten steht */
  plate: number;
  dir: Vector3;
  yaw: number;
  scale: number;
  /** Index im InstancedMesh seiner Art (wird beim Neuaufbau vergeben) */
  inst: number;
  state: NodeState;
  /** Hack-Fortschritt 0..1 */
  progress: number;
  /** Wachstum 0..1 (Respawn-Animation) */
  grow: number;
  /** Fallanimation 0..1 */
  fall: number;
  respawnT: number;
  chopped: boolean;
  seed: number;
}

const Y = new Vector3(0, 1, 0);
const X = new Vector3(1, 0, 0);
const Z = new Vector3(0, 0, 1);

const MAX_TREES = 1000;
const MAX_ROCKS = 600;

/**
 * Bäume (Holz) und Felsen (Stein) auf den Platten. Knoten werden mit einer Platte angelegt
 * und verschwinden mit ihr. Gerendert wird per InstancedMesh (3 Draw-Calls insgesamt).
 */
export class Resources {
  readonly group = new Group();
  readonly nodes: ResourceNode[] = [];
  /** Wachstumsgeschwindigkeit (Dünger-Upgrade); 1 = normal */
  growSpeed = 1;

  private dirty = true;
  private seq = 1;
  private readonly trunks: InstancedMesh;
  private readonly foliage: InstancedMesh;
  private readonly boulders: InstancedMesh;
  private time = 0;
  private lastGround = -1;
  private lastTop = -1;

  private readonly m = new Matrix4();
  private readonly qAlign = new Quaternion();
  private readonly qYaw = new Quaternion();
  private readonly qTilt = new Quaternion();
  private readonly pos = new Vector3();
  private readonly scl = new Vector3();

  constructor() {
    // --- Geometrien & Materialien
    const trunkGeo = new CylinderGeometry(0.12, 0.2, 0.9, 6);
    trunkGeo.translate(0, 0.45, 0);
    const coneA = new ConeGeometry(0.9, 1.5, 7);
    coneA.translate(0, 1.5, 0);
    const coneB = new ConeGeometry(0.65, 1.2, 7);
    coneB.translate(0, 2.2, 0);
    const foliageGeo = mergeGeometries([coneA, coneB]);
    const rockGeo = new IcosahedronGeometry(0.95, 0);
    const rp = rockGeo.getAttribute('position');
    const jitter = mulberry32(31);
    const seen = new Map<string, number>();
    const v = new Vector3();
    for (let i = 0; i < rp.count; i++) {
      v.fromBufferAttribute(rp, i);
      const key = `${v.x.toFixed(3)},${v.y.toFixed(3)},${v.z.toFixed(3)}`;
      let k = seen.get(key);
      if (k === undefined) {
        k = 0.82 + jitter() * 0.32;
        seen.set(key, k);
      }
      rp.setXYZ(i, v.x * k, v.y * k * 0.85, v.z * k);
    }
    rockGeo.computeVertexNormals();

    const make = (geo: ConstructorParameters<typeof InstancedMesh>[0], count: number, color: number, tint?: (i: number) => Color) => {
      const mesh = new InstancedMesh(geo, new MeshLambertMaterial({ color: tint ? 0xffffff : color, flatShading: true }), Math.max(1, count));
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.count = 0;
      if (tint) {
        const arr = new Float32Array(Math.max(1, count) * 3);
        for (let i = 0; i < count; i++) {
          const c = tint(i);
          arr[i * 3] = c.r;
          arr[i * 3 + 1] = c.g;
          arr[i * 3 + 2] = c.b;
        }
        mesh.instanceColor = new InstancedBufferAttribute(arr, 3);
      }
      this.group.add(mesh);
      return mesh;
    };
    const colorRnd = mulberry32(77);
    this.trunks = make(trunkGeo, MAX_TREES, 0x7a5230);
    this.foliage = make(foliageGeo, MAX_TREES, 0xffffff, () => new Color().setHSL(0.34 + colorRnd() * 0.05, 0.55, 0.2 + colorRnd() * 0.1));
    this.boulders = make(rockGeo, MAX_ROCKS, 0xffffff, () => new Color().setHSL(0.6 + colorRnd() * 0.05, 0.1, 0.42 + colorRnd() * 0.14));
  }

  /** Entfernt alle Knoten (Neustart). */
  clear(): void {
    this.nodes.length = 0;
    this.dirty = true;
  }

  /** Legt einen Baum bzw. Felsen an `dir` an. `grow`: Wachstumsstand 0..1 (1 = ausgewachsen). */
  add(kind: ResourceKind, plate: number, dir: Vector3, grow = 1): ResourceNode | null {
    const count = this.nodes.filter((n) => n.kind === kind).length;
    if (count >= (kind === 'tree' ? MAX_TREES : MAX_ROCKS)) return null;
    const rnd = mulberry32(555 + this.seq * 97);
    const node: ResourceNode = {
      kind,
      plate,
      dir: dir.clone(),
      yaw: rnd() * Math.PI * 2,
      scale: kind === 'tree' ? 0.9 + rnd() * 0.4 : 0.85 + rnd() * 0.45,
      inst: 0,
      state: 'idle',
      progress: 0,
      grow,
      fall: 0,
      respawnT: 0,
      chopped: false,
      seed: rnd() * 100,
    };
    this.seq++;
    this.nodes.push(node);
    this.dirty = true;
    return node;
  }

  /** Anzahl der Knoten einer Art auf einer Platte (auch Stümpfe/Setzlinge). */
  countOnPlate(plate: number, kind: ResourceKind): number {
    let c = 0;
    for (const n of this.nodes) if (n.plate === plate && n.kind === kind) c++;
    return c;
  }

  /** Entfernt alle Knoten einer Platte (Platte zerstört). Gibt die Anzahl zurück. */
  removeByPlate(plate: number): number {
    const before = this.nodes.length;
    for (let i = this.nodes.length - 1; i >= 0; i--) if (this.nodes[i].plate === plate) this.nodes.splice(i, 1);
    this.dirty = true;
    return before - this.nodes.length;
  }

  /** Nächster erntbarer Knoten in Reichweite (Abstand auf dem Boden). */
  nearest(up: Vector3, ground: number, range: number): ResourceNode | null {
    let best: ResourceNode | null = null;
    let bestD = range;
    for (const n of this.nodes) {
      if (n.state !== 'idle' || n.grow < 0.85) continue;
      const d = n.dir.distanceTo(up) * ground - this.radiusOf(n);
      if (d < bestD) {
        bestD = d;
        best = n;
      }
    }
    return best;
  }

  radiusOf(n: ResourceNode): number {
    return (n.kind === 'tree' ? BUILD.tree.radius : BUILD.rock.radius) * n.scale;
  }

  /** Alle festen, aktiven Knoten (für Kollision/Platzierung). */
  forEachSolid(fn: (dir: Vector3, radius: number, kind: ResourceKind) => void): void {
    for (const n of this.nodes) {
      if (n.state === 'cut' || n.grow < 0.5) continue;
      fn(n.dir, this.radiusOf(n), n.kind);
    }
  }

  /** Alle Knoten inklusive Stümpfen und Setzlingen (belegen Platz). */
  forEachNode(fn: (dir: Vector3, kind: ResourceKind) => void): void {
    for (const n of this.nodes) fn(n.dir, n.kind);
  }

  /** Erhöht den Fortschritt (0..1) und markiert den Knoten als "wird gerade bearbeitet". */
  hit(n: ResourceNode, amount: number): void {
    n.progress = Math.min(1, n.progress + amount);
    n.chopped = true;
  }

  /** Ernte: Knoten fällt um bzw. zerbricht. Gibt Art und Menge zurück. */
  harvest(n: ResourceNode): { kind: ResourceKind; amount: number } {
    n.state = 'falling';
    n.fall = 0;
    n.progress = 0;
    return { kind: n.kind, amount: n.kind === 'tree' ? BUILD.tree.wood : BUILD.rock.stone };
  }

  /** `groundR`: Wasseroberfläche; `topOffset`: Höhe der Platten-Oberseite darüber. */
  update(dt: number, groundR: number, topOffset: number): void {
    this.time += dt;
    let dirty = this.dirty || Math.abs(groundR - this.lastGround) > 1e-4 || Math.abs(topOffset - this.lastTop) > 1e-4;
    this.dirty = false;
    this.lastGround = groundR;
    this.lastTop = topOffset;

    for (const n of this.nodes) {
      const tree = n.kind === 'tree';
      if (n.state === 'falling') {
        n.fall = Math.min(1, n.fall + dt / (tree ? 0.5 : 0.3));
        dirty = true;
        if (n.fall >= 1) {
          n.state = 'cut';
          n.respawnT = tree ? BUILD.tree.stump : BUILD.rock.stump;
        }
      } else if (n.state === 'cut') {
        // Stumpf bleibt eine Weile stehen, dann sprießt ein Setzling
        n.respawnT -= dt * this.growSpeed;
        if (n.respawnT <= 0) {
          n.state = 'idle';
          n.grow = 0;
          n.fall = 0;
          dirty = true;
        }
      } else if (n.grow < 1) {
        n.grow = Math.min(1, n.grow + (dt * this.growSpeed) / (tree ? BUILD.tree.grow : BUILD.rock.grow));
        dirty = true;
      }
      if (n.state === 'idle') {
        if (!n.chopped && n.progress > 0) {
          n.progress = Math.max(0, n.progress - dt * 1.2);
          dirty = true;
        }
        if (n.chopped) dirty = true;
      }
      n.chopped = false;
    }

    if (!dirty) return;

    let trees = 0;
    let rocks = 0;
    for (const n of this.nodes) {
      // Größe: Setzling wächst von 15 % auf 100 %; beim Fällen schrumpft die Krone
      let s = n.scale;
      let stump = false;
      if (n.state === 'cut') {
        stump = n.kind === 'tree';
        s = stump ? n.scale : 0;
      } else if (n.state === 'falling') s *= Math.max(0, 1 - n.fall * n.fall * n.fall);
      else if (n.grow < 1) s *= 0.15 + 0.85 * smoothstep(0, 1, n.grow);
      this.qAlign.setFromUnitVectors(Y, n.dir);
      this.qYaw.setFromAxisAngle(Y, n.yaw);
      this.qAlign.multiply(this.qYaw);
      // Wackeln beim Hacken, Umfallen bei Bäumen
      let tilt = 0;
      let wobble = 0;
      if (n.state === 'falling' && n.kind === 'tree') tilt = n.fall * 1.5;
      if (n.state === 'idle' && n.progress > 0) wobble = Math.sin(this.time * 42 + n.seed) * 0.05 * Math.min(1, n.progress * 3);
      if (tilt !== 0) {
        this.qTilt.setFromAxisAngle(X, tilt);
        this.qAlign.multiply(this.qTilt);
      }
      if (wobble !== 0) {
        this.qTilt.setFromAxisAngle(Z, wobble);
        this.qAlign.multiply(this.qTilt);
      }
      // Beim Hacken leicht "eindrücken"
      const squash = n.state === 'idle' ? 1 - Math.min(1, n.progress) * 0.06 : 1;
      this.pos.copy(n.dir).multiplyScalar(groundR + topOffset - (n.kind === 'rock' ? 0.12 * n.scale : 0));
      this.scl.set(s, s * squash, s);
      this.m.compose(this.pos, this.qAlign, this.scl);
      if (n.kind === 'tree') {
        n.inst = trees++;
        if (stump) {
          // Nur ein niedriger Baumstumpf, keine Krone
          this.scl.set(s, s * 0.28, s);
          this.m.compose(this.pos, this.qAlign, this.scl);
          this.trunks.setMatrixAt(n.inst, this.m);
          this.scl.set(0.0001, 0.0001, 0.0001);
          this.m.compose(this.pos, this.qAlign, this.scl);
          this.foliage.setMatrixAt(n.inst, this.m);
        } else {
          this.trunks.setMatrixAt(n.inst, this.m);
          this.foliage.setMatrixAt(n.inst, this.m);
        }
      } else {
        n.inst = rocks++;
        this.boulders.setMatrixAt(n.inst, this.m);
      }
    }
    this.trunks.count = trees;
    this.foliage.count = trees;
    this.boulders.count = rocks;
    this.trunks.instanceMatrix.needsUpdate = true;
    this.foliage.instanceMatrix.needsUpdate = true;
    this.boulders.instanceMatrix.needsUpdate = true;
  }
}

/** Hilfsfunktion für Hack-Fortschritt -> weicher Verlauf (z. B. für UI). */
export function easeProgress(p: number): number {
  return smoothstep(0, 1, p);
}

