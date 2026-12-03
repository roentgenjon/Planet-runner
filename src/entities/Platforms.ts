import {
  Color,
  CylinderGeometry,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshLambertMaterial,
  Quaternion,
  Vector3,
} from 'three';
import { BUILD, type PlatformType } from '../game/config';

export interface Platform {
  type: PlatformType;
  dir: Vector3;
  yaw: number;
  /** Höhe der Oberseite über dem Boden */
  level: number;
  hp: number;
  maxHp: number;
  age: number;
}

const MAX = 48;
const Y = new Vector3(0, 1, 0);
export const STEP_UP = 0.45;

const WOOD_COLOR = new Color(0xc08a52);
const STONE_COLOR = new Color(0x9aa5b8);
const PILLAR_WOOD = new Color(0x6e4a2a);
const PILLAR_STONE = new Color(0x6c7587);

/**
 * Vom Spieler gebaute, schwebende Plattformen auf Stelzen. Man springt hinauf, baut die
 * nächste Ebene darüber und kommt so Stufe für Stufe höher. Meteoriten beschädigen sie.
 */
export class Platforms {
  readonly group = new Group();
  readonly list: Platform[] = [];

  private readonly woodSlabs: InstancedMesh;
  private readonly stoneSlabs: InstancedMesh;
  private readonly pillars: InstancedMesh;
  private readonly m = new Matrix4();
  private readonly qA = new Quaternion();
  private readonly qB = new Quaternion();
  private readonly pos = new Vector3();
  private readonly scl = new Vector3();
  private readonly tmpColor = new Color();

  constructor() {
    const { radius, thickness } = BUILD.platform;
    const slabGeo = new CylinderGeometry(radius, radius * 0.92, thickness, 6);
    slabGeo.translate(0, -thickness / 2, 0); // Ursprung = Mitte der Oberseite
    const pillarGeo = new CylinderGeometry(0.17, 0.24, 1, 6);
    pillarGeo.translate(0, -0.5, 0); // hängt nach unten

    const slabMat = (color: Color) => new MeshLambertMaterial({ color, flatShading: true });
    this.woodSlabs = new InstancedMesh(slabGeo, slabMat(WOOD_COLOR), MAX);
    this.stoneSlabs = new InstancedMesh(slabGeo, slabMat(STONE_COLOR), MAX);
    this.pillars = new InstancedMesh(pillarGeo, slabMat(new Color(0xffffff)), MAX);
    this.pillars.instanceColor = new InstancedBufferAttribute(new Float32Array(MAX * 3), 3);
    for (const mesh of [this.woodSlabs, this.stoneSlabs, this.pillars]) {
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.count = 0;
      this.group.add(mesh);
    }
    // Stein-Platten bekommen pro Instanz eine Farbe (Schadensanzeige)
    this.stoneSlabs.instanceColor = new InstancedBufferAttribute(new Float32Array(MAX * 3), 3);
    (this.stoneSlabs.material as MeshLambertMaterial).color.set(0xffffff);
  }

  get count(): number {
    return this.list.length;
  }

  add(type: PlatformType, dir: Vector3, level: number): Platform | null {
    if (this.list.length >= MAX) return null;
    const hp = BUILD.recipes[type].hp;
    const p: Platform = { type, dir: dir.clone().normalize(), yaw: Math.random() * Math.PI, level, hp, maxHp: hp, age: 0 };
    this.list.push(p);
    return p;
  }

  remove(p: Platform): void {
    const i = this.list.indexOf(p);
    if (i >= 0) this.list.splice(i, 1);
  }

  clear(): void {
    this.list.length = 0;
    this.woodSlabs.count = 0;
    this.stoneSlabs.count = 0;
    this.pillars.count = 0;
  }

  /**
   * Höhe der Oberseite der höchsten Plattform unter den Füßen (0 = Boden).
   * Plattformen deutlich über den Füßen zählen nicht (man springt von unten hindurch).
   */
  floorAt(up: Vector3, height: number, ground: number): number {
    let floor = 0;
    const r = BUILD.platform.radius * 0.92;
    for (const p of this.list) {
      if (p.level > height + STEP_UP || p.level <= floor) continue;
      if (up.distanceTo(p.dir) * ground < r) floor = p.level;
    }
    return floor;
  }

  /** Feste Säulen (Boden bis Oberseite) für die Seitenkollision. */
  forEachColumn(fn: (dir: Vector3, radius: number, top: number) => void): void {
    for (const p of this.list) fn(p.dir, BUILD.platform.radius * 0.95, p.level);
  }

  /** Schaden durch einen Einschlag. Gibt zerstörte und nur beschädigte Plattformen zurück. */
  damageNear(dir: Vector3, radius: number, ground: number): { destroyed: Platform[]; hit: Platform[] } {
    const destroyed: Platform[] = [];
    const hit: Platform[] = [];
    for (const p of [...this.list]) {
      if (p.dir.distanceTo(dir) * ground > radius + BUILD.platform.radius) continue;
      p.hp--;
      if (p.hp <= 0) {
        destroyed.push(p);
        this.remove(p);
      } else hit.push(p);
    }
    return { destroyed, hit };
  }

  /** Mittelpunkt der Oberseite in Weltkoordinaten. */
  topPosition(p: Platform, ground: number, out: Vector3): Vector3 {
    return out.copy(p.dir).multiplyScalar(ground + p.level);
  }

  update(dt: number, ground: number): void {
    let w = 0;
    let s = 0;
    const T = BUILD.platform.thickness;
    for (let i = 0; i < this.list.length; i++) {
      const p = this.list[i];
      p.age += dt;
      const t = Math.min(1, p.age / 0.4);
      // easeOutBack: Plattform "ploppt" auf
      const k = t - 1;
      const pop = Math.max(0.001, 1 + 2.70158 * k * k * k + 1.70158 * k * k);

      this.qA.setFromUnitVectors(Y, p.dir);
      this.qB.setFromAxisAngle(Y, p.yaw);
      this.qA.multiply(this.qB);

      // Platte
      this.pos.copy(p.dir).multiplyScalar(ground + p.level);
      this.scl.setScalar(pop);
      this.m.compose(this.pos, this.qA, this.scl);
      if (p.type === 'wood') {
        this.woodSlabs.setMatrixAt(w, this.m);
        w++;
      } else {
        this.stoneSlabs.setMatrixAt(s, this.m);
        const dmg = 1 - p.hp / p.maxHp; // 0..<1
        this.tmpColor.copy(STONE_COLOR).multiplyScalar(1 - dmg * 0.45);
        (this.stoneSlabs.instanceColor as InstancedBufferAttribute).setXYZ(s, this.tmpColor.r, this.tmpColor.g, this.tmpColor.b);
        s++;
      }

      // Stelze
      this.pos.copy(p.dir).multiplyScalar(ground + p.level - T);
      this.scl.set(pop, Math.max(0.01, (p.level - T + 0.1) * pop), pop);
      this.m.compose(this.pos, this.qA, this.scl);
      this.pillars.setMatrixAt(i, this.m);
      const pc = p.type === 'wood' ? PILLAR_WOOD : PILLAR_STONE;
      (this.pillars.instanceColor as InstancedBufferAttribute).setXYZ(i, pc.r, pc.g, pc.b);
    }
    this.woodSlabs.count = w;
    this.stoneSlabs.count = s;
    this.pillars.count = this.list.length;
    this.woodSlabs.instanceMatrix.needsUpdate = true;
    this.stoneSlabs.instanceMatrix.needsUpdate = true;
    this.pillars.instanceMatrix.needsUpdate = true;
    if (this.stoneSlabs.instanceColor) this.stoneSlabs.instanceColor.needsUpdate = true;
    if (this.pillars.instanceColor) this.pillars.instanceColor.needsUpdate = true;
  }
}
