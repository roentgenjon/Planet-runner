import {
  AdditiveBlending,
  CanvasTexture,
  ConeGeometry,
  Group,
  IcosahedronGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  Vector3,
} from 'three';
import type { GroundFx } from './GroundFx';

const Y = new Vector3(0, 1, 0);
/** Startabstand über dem Einschlagspunkt */
const START_HEIGHT = 62;

function makeTrailTexture(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 4;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const g = ctx.createLinearGradient(0, 64, 0, 0);
    g.addColorStop(0, 'rgba(255,200,90,1)');
    g.addColorStop(0.35, 'rgba(255,100,20,0.85)');
    g.addColorStop(1, 'rgba(120,20,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 4, 64);
  }
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

function makeGlowTexture(): CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, 'rgba(255,230,160,1)');
    g.addColorStop(0.3, 'rgba(255,120,30,0.6)');
    g.addColorStop(1, 'rgba(255,60,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

interface MeteorSlot {
  active: boolean;
  dir: Vector3;
  incoming: Vector3;
  t: number;
  warn: number;
  radius: number;
  fx: number;
  group: Group;
  rock: Mesh;
  tumble: Vector3;
}

export interface ImpactEvent {
  dir: Vector3;
  radius: number;
}

/** Fallende Meteoriten mit Vorwarnung (roter Kreis am Boden). */
export class Meteors {
  readonly group = new Group();
  private readonly slots: MeteorSlot[] = [];
  private readonly tmp = new Vector3();
  private readonly tmp2 = new Vector3();

  constructor(
    private readonly fx: GroundFx,
    capacity = 16,
  ) {
    const rockGeo = new IcosahedronGeometry(0.95, 1);
    // Unregelmäßige Felsform
    const pos = rockGeo.getAttribute('position');
    const v = new Vector3();
    const seen = new Map<string, number>();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      const key = `${v.x.toFixed(3)},${v.y.toFixed(3)},${v.z.toFixed(3)}`;
      let k = seen.get(key);
      if (k === undefined) {
        k = 0.78 + Math.random() * 0.4;
        seen.set(key, k);
      }
      pos.setXYZ(i, v.x * k, v.y * k, v.z * k);
    }
    rockGeo.computeVertexNormals();
    const rockMat = new MeshLambertMaterial({ color: 0x4a3530, emissive: 0xff4a10, emissiveIntensity: 0.55, flatShading: true });
    const trailGeo = new ConeGeometry(0.85, 7, 10, 1, true);
    const trailMat = new MeshBasicMaterial({
      map: makeTrailTexture(),
      transparent: true,
      blending: AdditiveBlending,
      depthWrite: false,
      opacity: 0.85,
    });
    const glowMat = new SpriteMaterial({
      map: makeGlowTexture(),
      blending: AdditiveBlending,
      depthWrite: false,
      transparent: true,
    });

    for (let i = 0; i < capacity; i++) {
      const group = new Group();
      group.visible = false;
      const rock = new Mesh(rockGeo, rockMat);
      const trail = new Mesh(trailGeo, trailMat);
      trail.position.y = 3.6;
      const glow = new Sprite(glowMat);
      glow.scale.setScalar(5.5);
      const trailHolder = new Group();
      trailHolder.add(trail);
      group.add(trailHolder, rock, glow);
      this.group.add(group);
      this.slots.push({
        active: false,
        dir: new Vector3(0, 1, 0),
        incoming: new Vector3(0, 1, 0),
        t: 0,
        warn: 1,
        radius: 2,
        fx: -1,
        group,
        rock,
        tumble: new Vector3(),
      });
      // Referenz auf den Trail-Halter für spätere Ausrichtung
      (group.userData as { trailHolder: Group }).trailHolder = trailHolder;
    }
  }

  get activeCount(): number {
    let n = 0;
    for (const s of this.slots) if (s.active) n++;
    return n;
  }

  /** Ruft `fn` für jede aktive Warnung (Richtung, Radius) auf. */
  forEachActive(fn: (dir: Vector3, radius: number) => void): void {
    for (const s of this.slots) if (s.active) fn(s.dir, s.radius);
  }

  spawn(dir: Vector3, warnTime: number, blastRadius: number): boolean {
    const s = this.slots.find((m) => !m.active);
    if (!s) return false;
    s.fx = this.fx.addWarning(dir, blastRadius);
    s.active = true;
    s.dir.copy(dir);
    s.t = 0;
    s.warn = warnTime;
    s.radius = blastRadius;
    // Zufällig schräger Einfallswinkel
    this.tmp.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5);
    this.tmp.addScaledVector(dir, -this.tmp.dot(dir)).normalize();
    s.incoming.copy(dir).addScaledVector(this.tmp, 0.32).normalize();
    s.tumble.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    s.rock.scale.setScalar(0.85 + Math.random() * 0.5);
    const holder = (s.group.userData as { trailHolder: Group }).trailHolder;
    holder.quaternion.setFromUnitVectors(Y, s.incoming);
    s.group.visible = true;
    return true;
  }

  update(dt: number, groundRadius: number, onImpact: (e: ImpactEvent) => void): void {
    for (const s of this.slots) {
      if (!s.active) continue;
      s.t += dt;
      const p = Math.min(1, s.t / s.warn);
      this.fx.setWarningProgress(s.fx, p);
      if (s.t >= s.warn) {
        s.active = false;
        s.group.visible = false;
        this.fx.release(s.fx);
        s.fx = -1;
        onImpact({ dir: s.dir, radius: s.radius });
        continue;
      }
      const dist = START_HEIGHT * (1 - Math.pow(p, 1.7));
      this.tmp2.copy(s.dir).multiplyScalar(groundRadius).addScaledVector(s.incoming, dist + 0.8);
      s.group.position.copy(this.tmp2);
      s.rock.rotation.x += s.tumble.x * dt;
      s.rock.rotation.y += s.tumble.y * dt;
      s.rock.rotation.z += s.tumble.z * dt;
    }
  }

  clear(): void {
    for (const s of this.slots) {
      if (!s.active) continue;
      s.active = false;
      s.group.visible = false;
      this.fx.release(s.fx);
      s.fx = -1;
    }
  }
}
