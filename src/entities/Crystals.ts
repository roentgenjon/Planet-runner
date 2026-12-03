import {
  AdditiveBlending,
  CanvasTexture,
  Color,
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  OctahedronGeometry,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  Vector3,
} from 'three';
import { CONFIG } from '../game/config';

const PALETTE = [0x38e8ff, 0xff5ad9, 0xffe14a, 0x7dff6a, 0xb08bff];
const Y = new Vector3(0, 1, 0);

function makeGlowTexture(): CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.25, 'rgba(255,255,255,0.45)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

/** Vertikaler Verlauf (unten hell -> oben transparent) für die Lichtsäulen. */
function makeBeamTexture(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 4;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const g = ctx.createLinearGradient(0, 64, 0, 0); // canvas y=64 = Textur-v 0 = Zylinder unten
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(1, 'rgba(0,0,0,1)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 4, 64);
  }
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

interface CrystalItem {
  active: boolean;
  dir: Vector3;
  age: number;
  phase: number;
  color: Color;
  root: Group;
  core: Mesh;
  coreMat: MeshLambertMaterial;
  glow: Sprite;
  beam: Mesh;
  beamMat: MeshBasicMaterial;
}

/** Leuchtende, schwebende Kristalle mit Lichtsäule (auch über den Horizont sichtbar). */
export class Crystals {
  readonly group = new Group();
  readonly items: CrystalItem[] = [];
  private readonly coreGeo = new OctahedronGeometry(0.5, 0);
  private readonly beamGeo = new CylinderGeometry(0.03, 0.2, 8, 8, 1, true);
  private readonly glowTex = makeGlowTexture();
  private readonly beamTex = makeBeamTexture();

  constructor(capacity: number) {
    this.coreGeo.scale(0.8, 1.35, 0.8);
    for (let i = 0; i < capacity; i++) this.items.push(this.createItem());
  }

  private createItem(): CrystalItem {
    const root = new Group();
    root.visible = false;
    const coreMat = new MeshLambertMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.75, flatShading: true });
    const core = new Mesh(this.coreGeo, coreMat);
    const glow = new Sprite(
      new SpriteMaterial({ map: this.glowTex, blending: AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.9 }),
    );
    glow.scale.setScalar(2.6);
    const beamMat = new MeshBasicMaterial({
      map: this.beamTex,
      blending: AdditiveBlending,
      transparent: true,
      depthWrite: false,
      opacity: 0.3,
    });
    const beam = new Mesh(this.beamGeo, beamMat);
    beam.position.y = 3.8;
    root.add(beam, core, glow);
    this.group.add(root);
    return {
      active: false,
      dir: new Vector3(0, 1, 0),
      age: 0,
      phase: Math.random() * 6.28,
      color: new Color(),
      root,
      core,
      coreMat,
      glow,
      beam,
      beamMat,
    };
  }

  get activeCount(): number {
    let n = 0;
    for (const it of this.items) if (it.active) n++;
    return n;
  }

  spawn(dir: Vector3): CrystalItem | null {
    const it = this.items.find((c) => !c.active);
    if (!it) return null;
    it.active = true;
    it.age = 0;
    it.phase = Math.random() * 6.28;
    it.dir.copy(dir);
    it.color.set(PALETTE[Math.floor(Math.random() * PALETTE.length)]);
    it.coreMat.color.copy(it.color);
    it.coreMat.emissive.copy(it.color);
    (it.glow.material as SpriteMaterial).color.copy(it.color);
    it.beamMat.color.copy(it.color);
    it.root.visible = true;
    it.root.quaternion.setFromUnitVectors(Y, dir);
    return it;
  }

  collect(it: CrystalItem): void {
    it.active = false;
    it.root.visible = false;
  }

  clear(): void {
    for (const it of this.items) this.collect(it);
  }

  update(dt: number, time: number, groundRadius: number): void {
    for (const it of this.items) {
      if (!it.active) continue;
      it.age += dt;
      it.root.position.copy(it.dir).multiplyScalar(groundRadius);
      const appear = Math.min(1, it.age / 0.45);
      // easeOutBack
      const c1 = 1.70158;
      const c3 = c1 + 1;
      const s = 1 + c3 * Math.pow(appear - 1, 3) + c1 * Math.pow(appear - 1, 2);
      it.root.scale.setScalar(Math.max(0.001, s));
      it.core.position.y = CONFIG.crystal.hoverHeight + Math.sin(time * 2.2 + it.phase) * 0.14;
      it.core.rotation.y = time * 1.9 + it.phase;
      it.glow.position.y = it.core.position.y;
      const pulse = 0.85 + 0.15 * Math.sin(time * 4 + it.phase);
      it.glow.scale.setScalar(2.6 * pulse);
      it.beamMat.opacity = 0.3 + 0.1 * Math.sin(time * 3 + it.phase);
    }
  }
}

export type CrystalHandle = CrystalItem;
