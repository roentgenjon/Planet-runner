import {
  AdditiveBlending,
  Color,
  Group,
  IcosahedronGeometry,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshLambertMaterial,
  OctahedronGeometry,
  Quaternion,
  ConeGeometry,
  DodecahedronGeometry,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
  BufferAttribute,
  FrontSide,
} from 'three';
import { CONFIG } from '../game/config';
import { groundRadius, mulberry32, noise3, smoothstep } from '../game/sphere';

type Biome = 'water' | 'sand' | 'grass' | 'forest' | 'rock' | 'snow';

const PALETTE: Record<Biome, string[]> = {
  water: ['#2f86b5', '#3a97c4', '#2a78a6'],
  sand: ['#e8d68f', '#dcc77e'],
  grass: ['#64c15b', '#58b552', '#74cf68', '#4fa84d'],
  forest: ['#2f8f4e', '#27824a', '#37a057'],
  rock: ['#8b909c', '#7b808c', '#9aa0ab'],
  snow: ['#f3f8ff', '#e3eefc'],
};

const NOISE_OFFSET = new Vector3(3.7, -1.3, 8.1);
const _p = new Vector3();

/** Biom an einer Richtung auf dem Planeten (deterministisch). */
export function biomeAt(dir: Vector3): { biome: Biome; n: number } {
  _p.copy(dir).multiplyScalar(2.1).add(NOISE_OFFSET);
  const continent = noise3(_p.x, _p.y, _p.z, 7) * 0.7 + noise3(_p.x * 2.3, _p.y * 2.3, _p.z * 2.3, 11) * 0.3;
  const detail = noise3(dir.x * 6, dir.y * 6, dir.z * 6, 3);
  const lat = Math.abs(dir.y);
  if (lat > 0.86 + (detail - 0.5) * 0.08) return { biome: 'snow', n: detail };
  if (continent < 0.36) return { biome: 'water', n: detail };
  if (continent < 0.4) return { biome: 'sand', n: detail };
  if (continent > 0.74) return { biome: 'rock', n: detail };
  if (continent > 0.6) return { biome: 'forest', n: detail };
  return { biome: 'grass', n: detail };
}

const ATMOSPHERE_VERT = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vViewDir;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vNormal = normalize(normalMatrix * normal);
    vViewDir = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;
const ATMOSPHERE_FRAG = /* glsl */ `
  uniform vec3 uColor;
  varying vec3 vNormal;
  varying vec3 vViewDir;
  void main() {
    float rim = 1.0 - max(dot(normalize(vNormal), normalize(vViewDir)), 0.0);
    float a = pow(rim, 2.6) * 0.95;
    gl_FragColor = vec4(uColor * a, a);
  }
`;

interface DecorSet {
  mesh: InstancedMesh;
  /** Richtung, Skalierung, Yaw pro Instanz */
  dirs: Vector3[];
  scales: number[];
  yaws: number[];
  /** Instanzen pro Flächeneinheit */
  density: number;
  /** Abstand der Instanz-Basis über dem Boden in Einheiten der Skalierung */
  lift: number;
}

/**
 * Der Planet: Low-Poly-Icosphere mit Facettenfarben, Atmosphäre und Deko
 * (Steine, Gras, Blumen). Der Radius kann animiert wachsen.
 */
export class Planet {
  readonly group = new Group();

  private _radius: number;
  private growFrom: number;
  private growTo: number;
  private growT = 1;
  private growing = false;
  private readonly body: Mesh;
  private readonly atmosphere: Mesh;
  private readonly decor: DecorSet[] = [];
  private readonly tmpMatrix = new Matrix4();
  private readonly tmpQuat = new Quaternion();
  private readonly tmpQuat2 = new Quaternion();
  private readonly tmpScale = new Vector3();
  private readonly tmpPos = new Vector3();
  private readonly yAxis = new Vector3(0, 1, 0);

  constructor(initialRadius: number) {
    this._radius = initialRadius;
    this.growFrom = initialRadius;
    this.growTo = initialRadius;

    // --- Körper
    const geo = new IcosahedronGeometry(1, 5); // nicht-indiziert -> flache Facetten pro Dreieck
    const pos = geo.getAttribute('position');
    const colors = new Float32Array(pos.count * 3);
    const rnd = mulberry32(1234);
    const c = new Color();
    const centroid = new Vector3();
    for (let i = 0; i < pos.count; i += 3) {
      centroid
        .set(
          pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2),
          pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2),
          pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2),
        )
        .normalize();
      const { biome } = biomeAt(centroid);
      const list = PALETTE[biome];
      c.set(list[Math.floor(rnd() * list.length)]);
      const jitter = 0.93 + rnd() * 0.12;
      c.multiplyScalar(jitter);
      for (let k = 0; k < 3; k++) {
        colors[(i + k) * 3] = c.r;
        colors[(i + k) * 3 + 1] = c.g;
        colors[(i + k) * 3 + 2] = c.b;
      }
    }
    geo.setAttribute('color', new BufferAttribute(colors, 3));
    this.body = new Mesh(geo, new MeshLambertMaterial({ vertexColors: true, flatShading: true }));
    this.group.add(this.body);

    // --- Atmosphäre
    this.atmosphere = new Mesh(
      new SphereGeometry(1, 48, 32),
      new ShaderMaterial({
        uniforms: { uColor: { value: new Color(0x5aa8ff) } },
        vertexShader: ATMOSPHERE_VERT,
        fragmentShader: ATMOSPHERE_FRAG,
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        side: FrontSide,
      }),
    );
    this.atmosphere.renderOrder = 1;
    this.group.add(this.atmosphere);

    this.buildDecor();
    this.applyRadius();
  }

  get radius(): number {
    return this._radius;
  }

  get ground(): number {
    return groundRadius(this._radius);
  }

  get isGrowing(): boolean {
    return this.growing;
  }

  /** Startet die Wachstumsanimation auf den neuen Radius. */
  growTowards(target: number): void {
    this.growFrom = this._radius;
    this.growTo = target;
    this.growT = 0;
    this.growing = true;
  }

  /** Setzt den Radius sofort (z. B. beim Neustart). */
  setRadius(r: number): void {
    this.growing = false;
    this._radius = r;
    this.growFrom = r;
    this.growTo = r;
    this.growT = 1;
    this.applyRadius();
  }

  /** Gibt true zurück, wenn die Animation in diesem Frame beendet wurde. */
  update(dt: number): boolean {
    if (!this.growing) return false;
    this.growT = Math.min(1, this.growT + dt / CONFIG.planet.growDuration);
    const e = smoothstep(0, 1, this.growT);
    this._radius = this.growFrom + (this.growTo - this.growFrom) * e;
    this.applyRadius();
    if (this.growT >= 1) {
      this.growing = false;
      return true;
    }
    return false;
  }

  private applyRadius(): void {
    const r = this._radius;
    this.body.scale.setScalar(r);
    this.atmosphere.scale.setScalar(r * 1.085);
    this.updateDecor();
  }

  // ------------------------------------------------------------------ Deko

  private buildDecor(): void {
    const maxArea = 4 * Math.PI * CONFIG.planet.maxRadius * CONFIG.planet.maxRadius;
    const rnd = mulberry32(99);

    const makeSet = (
      geometry: ConstructorParameters<typeof InstancedMesh>[0],
      material: MeshLambertMaterial,
      density: number,
      scaleRange: [number, number],
      lift: number,
      allowed: (b: Biome) => boolean,
      colorFn?: (rnd: () => number) => Color,
    ): void => {
      const maxCount = Math.ceil(maxArea * density);
      const mesh = new InstancedMesh(geometry, material, maxCount);
      mesh.frustumCulled = false;
      const dirs: Vector3[] = [];
      const scales: number[] = [];
      const yaws: number[] = [];
      const dir = new Vector3();
      let guard = 0;
      while (dirs.length < maxCount && guard++ < maxCount * 20) {
        const z = rnd() * 2 - 1;
        const a = rnd() * Math.PI * 2;
        const rr = Math.sqrt(1 - z * z);
        dir.set(rr * Math.cos(a), z, rr * Math.sin(a));
        if (!allowed(biomeAt(dir).biome)) continue;
        dirs.push(dir.clone());
        scales.push(scaleRange[0] + rnd() * (scaleRange[1] - scaleRange[0]));
        yaws.push(rnd() * Math.PI * 2);
      }
      if (colorFn) {
        const colorAttr = new Float32Array(maxCount * 3);
        for (let i = 0; i < maxCount; i++) {
          const col = colorFn(rnd);
          colorAttr[i * 3] = col.r;
          colorAttr[i * 3 + 1] = col.g;
          colorAttr[i * 3 + 2] = col.b;
        }
        mesh.instanceColor = new InstancedBufferAttribute(colorAttr, 3);
      }
      mesh.count = 0;
      this.group.add(mesh);
      this.decor.push({ mesh, dirs, scales, yaws, density, lift });
    };

    const land = (b: Biome) => b === 'grass' || b === 'forest' || b === 'sand';
    const notWater = (b: Biome) => b !== 'water';

    // Steine
    makeSet(
      new DodecahedronGeometry(0.5, 0),
      new MeshLambertMaterial({ color: 0x9aa0ab, flatShading: true }),
      0.012,
      [0.28, 0.7],
      0.12,
      notWater,
    );
    // Büsche (flache Low-Poly-Kugeln)
    const bushGeo = new IcosahedronGeometry(0.3, 0);
    bushGeo.scale(1.15, 0.7, 1.15);
    makeSet(
      bushGeo,
      new MeshLambertMaterial({ color: 0xffffff, flatShading: true }),
      0.07,
      [0.6, 1.25],
      0.12,
      land,
      (r) => new Color().setHSL(0.27 + r() * 0.06, 0.5, 0.3 + r() * 0.14),
    );
    // Kleine Bäumchen: Kegel auf Stamm (selten, klein)
    const treeGeo = new ConeGeometry(0.28, 0.85, 5);
    treeGeo.translate(0, 0.55, 0);
    makeSet(
      treeGeo,
      new MeshLambertMaterial({ color: 0xffffff, flatShading: true }),
      0.012,
      [0.8, 1.3],
      0,
      (b) => b === 'forest' || b === 'grass',
      (r) => new Color().setHSL(0.36 + r() * 0.04, 0.55, 0.26 + r() * 0.08),
    );
    // Blumen
    makeSet(
      new OctahedronGeometry(0.17, 0),
      new MeshLambertMaterial({ color: 0xffffff, flatShading: true, emissive: 0x222222 }),
      0.02,
      [0.8, 1.3],
      0.5,
      (b) => b === 'grass',
      (r) => {
        const palette = [0xff6b9d, 0xffd166, 0xffffff, 0xc77dff, 0xff9e5e];
        return new Color(palette[Math.floor(r() * palette.length)]);
      },
    );
  }

  private updateDecor(): void {
    const ground = this.ground;
    const area = 4 * Math.PI * this._radius * this._radius;
    for (const set of this.decor) {
      const count = Math.min(set.dirs.length, Math.floor(area * set.density));
      set.mesh.count = count;
      for (let i = 0; i < count; i++) {
        const dir = set.dirs[i];
        const s = set.scales[i];
        this.tmpQuat.setFromUnitVectors(this.yAxis, dir);
        this.tmpQuat2.setFromAxisAngle(this.yAxis, set.yaws[i]);
        this.tmpQuat.multiply(this.tmpQuat2);
        this.tmpPos.copy(dir).multiplyScalar(ground + set.lift * s);
        this.tmpScale.setScalar(s);
        this.tmpMatrix.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
        set.mesh.setMatrixAt(i, this.tmpMatrix);
      }
      set.mesh.instanceMatrix.needsUpdate = true;
    }
  }
}
