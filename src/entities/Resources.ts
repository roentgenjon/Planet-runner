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
import { BUILD, CONFIG } from '../game/config';
import { mulberry32, smoothstep } from '../game/sphere';
import { biomeAt } from './Planet';

export type ResourceKind = 'tree' | 'rock';
type NodeState = 'idle' | 'falling' | 'cut';

export interface ResourceNode {
  kind: ResourceKind;
  dir: Vector3;
  yaw: number;
  scale: number;
  /** Index im InstancedMesh seiner Art */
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

/**
 * Bäume (Holz) und Felsen (Stein) auf dem Planeten. Die Knoten sind ein fester, zufällig
 * sortierter Satz Positionen; je größer der Planet, desto mehr davon sind aktiv.
 * Gerendert wird per InstancedMesh (3 Draw-Calls insgesamt).
 */
export class Resources {
  readonly group = new Group();
  readonly nodes: ResourceNode[] = [];

  private activeTotal = 0;
  private readonly trunks: InstancedMesh;
  private readonly foliage: InstancedMesh;
  private readonly boulders: InstancedMesh;
  private readonly counts: Record<ResourceKind, number> = { tree: 0, rock: 0 };
  private time = 0;
  private lastGround = -1;

  private readonly m = new Matrix4();
  private readonly qAlign = new Quaternion();
  private readonly qYaw = new Quaternion();
  private readonly qTilt = new Quaternion();
  private readonly pos = new Vector3();
  private readonly scl = new Vector3();

  constructor() {
    const maxArea = 4 * Math.PI * CONFIG.planet.maxRadius * CONFIG.planet.maxRadius;
    const maxNodes = Math.ceil(maxArea * BUILD.nodeDensity);

    // --- Positionen (deterministisch, mit Mindestabstand relativ zum Start-Planeten)
    const rnd = mulberry32(555);
    const minSep = 2.7 / CONFIG.planet.baseRadius; // Winkel in Radiant
    const cosSep = Math.cos(minSep);
    const dir = new Vector3();
    let guard = 0;
    while (this.nodes.length < maxNodes && guard++ < maxNodes * 60) {
      const z = rnd() * 2 - 1;
      const a = rnd() * Math.PI * 2;
      const rr = Math.sqrt(1 - z * z);
      dir.set(rr * Math.cos(a), z, rr * Math.sin(a));
      const { biome } = biomeAt(dir);
      if (biome === 'water') continue;
      let tooClose = false;
      for (const n of this.nodes) {
        if (n.dir.dot(dir) > cosSep) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;
      // Bäume bevorzugt auf Gras/Wald, Felsen auch in Fels/Sand/Schnee
      const treeBiome = biome === 'grass' || biome === 'forest';
      const kind: ResourceKind = treeBiome && rnd() < 0.78 ? 'tree' : biome === 'sand' || biome === 'rock' || biome === 'snow' ? 'rock' : rnd() < 0.2 ? 'rock' : 'tree';
      this.nodes.push({
        kind,
        dir: dir.clone(),
        yaw: rnd() * Math.PI * 2,
        scale: kind === 'tree' ? 0.9 + rnd() * 0.4 : 0.85 + rnd() * 0.45,
        inst: 0,
        state: 'idle',
        progress: 0,
        grow: 1,
        fall: 0,
        respawnT: 0,
        chopped: false,
        seed: rnd() * 100,
      });
    }
    // Instanz-Index je Art (in Reihenfolge -> "die ersten N aktiven" ergibt kompakte Instanzen)
    const perKind: Record<ResourceKind, number> = { tree: 0, rock: 0 };
    for (const n of this.nodes) n.inst = perKind[n.kind]++;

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
    this.trunks = make(trunkGeo, perKind.tree, 0x7a5230);
    this.foliage = make(foliageGeo, perKind.tree, 0xffffff, () => new Color().setHSL(0.34 + colorRnd() * 0.05, 0.55, 0.2 + colorRnd() * 0.1));
    this.boulders = make(rockGeo, perKind.rock, 0xffffff, () => new Color().setHSL(0.6 + colorRnd() * 0.05, 0.1, 0.42 + colorRnd() * 0.14));
  }

  /** Setzt alle Knoten zurück (Neustart). */
  reset(): void {
    for (const n of this.nodes) {
      n.state = 'idle';
      n.progress = 0;
      n.grow = 1;
      n.fall = 0;
      n.respawnT = 0;
      n.chopped = false;
    }
    this.lastGround = -1;
  }

  /** Nächster erntbarer Knoten in Reichweite (Abstand auf dem Boden). */
  nearest(up: Vector3, ground: number, range: number): ResourceNode | null {
    let best: ResourceNode | null = null;
    let bestD = range;
    for (let i = 0; i < this.activeTotal; i++) {
      const n = this.nodes[i];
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
    for (let i = 0; i < this.activeTotal; i++) {
      const n = this.nodes[i];
      if (n.state === 'cut' || n.grow < 0.5) continue;
      fn(n.dir, this.radiusOf(n), n.kind);
    }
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

  update(dt: number, groundR: number, planetRadius: number): void {
    this.time += dt;
    const area = 4 * Math.PI * planetRadius * planetRadius;
    const active = Math.min(this.nodes.length, Math.floor(area * BUILD.nodeDensity));
    let dirty = active !== this.activeTotal || Math.abs(groundR - this.lastGround) > 1e-4;
    this.activeTotal = active;
    this.lastGround = groundR;

    for (let i = 0; i < active; i++) {
      const n = this.nodes[i];
      if (n.state === 'falling') {
        n.fall = Math.min(1, n.fall + dt / (n.kind === 'tree' ? 0.5 : 0.3));
        dirty = true;
        if (n.fall >= 1) {
          n.state = 'cut';
          n.respawnT = n.kind === 'tree' ? BUILD.tree.respawn : BUILD.rock.respawn;
        }
      } else if (n.state === 'cut') {
        n.respawnT -= dt;
        if (n.respawnT <= 0) {
          n.state = 'idle';
          n.grow = 0;
          n.fall = 0;
        }
      } else if (n.grow < 1) {
        n.grow = Math.min(1, n.grow + dt / 1.2);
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
    for (let i = 0; i < active; i++) {
      const n = this.nodes[i];
      // Skalierung: Respawn (easeOutBack), Fall/Zerbrechen
      let s = n.scale;
      if (n.state === 'cut') s = 0;
      else if (n.state === 'falling') s *= Math.max(0, 1 - n.fall * n.fall * n.fall);
      else if (n.grow < 1) {
        const t = n.grow - 1;
        s *= Math.max(0.001, 1 + 2.70158 * t * t * t + 1.70158 * t * t);
      }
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
      this.pos.copy(n.dir).multiplyScalar(groundR - (n.kind === 'rock' ? 0.12 * n.scale : 0));
      this.scl.set(s, s * squash, s);
      this.m.compose(this.pos, this.qAlign, this.scl);
      if (n.kind === 'tree') {
        this.trunks.setMatrixAt(n.inst, this.m);
        this.foliage.setMatrixAt(n.inst, this.m);
        trees = Math.max(trees, n.inst + 1);
      } else {
        this.boulders.setMatrixAt(n.inst, this.m);
        rocks = Math.max(rocks, n.inst + 1);
      }
    }
    this.counts.tree = trees;
    this.counts.rock = rocks;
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

