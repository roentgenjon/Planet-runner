import {
  AdditiveBlending,
  BackSide,
  BufferAttribute,
  Color,
  Group,
  IcosahedronGeometry,
  Mesh,
  MeshLambertMaterial,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
} from 'three';
import { CONFIG } from '../game/config';
import { groundRadius, mulberry32, noise3, smoothstep } from '../game/sphere';

/** Meerestöne: tief -> flach, pro Facette per Rauschen gemischt. */
const OCEAN_DEEP = new Color('#1c5f93');
const OCEAN_SHALLOW = new Color('#3a9ccf');

const NOISE_OFFSET = new Vector3(3.7, -1.3, 8.1);
const _p = new Vector3();

/** Wellen-/Tiefenwert 0..1 an einer Richtung (deterministisch). */
export function oceanDepthAt(dir: Vector3): number {
  _p.copy(dir).multiplyScalar(2.6).add(NOISE_OFFSET);
  return noise3(_p.x, _p.y, _p.z, 7) * 0.65 + noise3(dir.x * 7, dir.y * 7, dir.z * 7, 3) * 0.35;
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
    // Rückseiten der Hülle: Halo nur hinter dem Planeten-Rand, Objekte davor bleiben unverfärbt
    float d = clamp(-dot(normalize(vNormal), normalize(vViewDir)), 0.0, 1.0);
    float a = pow(d, 1.35) * 0.85;
    gl_FragColor = vec4(uColor * a, a);
  }
`;

/**
 * Der Planet: ein Low-Poly-Ozean (Icosphere mit Facettenfarben) mit Atmosphäre.
 * Land gibt es nur in Form der gekauften Platten (siehe Plates). Der Radius kann animiert wachsen.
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
      const depth = smoothstep(0.3, 0.7, oceanDepthAt(centroid));
      c.copy(OCEAN_DEEP).lerp(OCEAN_SHALLOW, depth).multiplyScalar(0.94 + rnd() * 0.12);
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
        side: BackSide,
      }),
    );
    this.atmosphere.renderOrder = 1;
    this.group.add(this.atmosphere);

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
    this.atmosphere.scale.setScalar(r * 1.16);
  }
}
