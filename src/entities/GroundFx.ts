import { Mesh, ShaderMaterial, SphereGeometry, Vector3, Vector4 } from 'three';

/**
 * Bodeneffekte (Warnkreise, Krater, Schockwellen, Spielerschatten) werden per Shader
 * auf eine transparente Kugelhülle knapp über dem Planeten gezeichnet. Dadurch liegen
 * sie auf der gekrümmten Oberfläche (statt als flache Scheiben darüber zu schweben)
 * und kosten nur einen einzigen Draw-Call.
 */

const MAX = 28;

export enum FxType {
  Warning = 0,
  Crater = 1,
  Shockwave = 2,
  Shadow = 3,
}

const VERT = /* glsl */ `
  varying vec3 vWorld;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vWorld = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;

const FRAG = /* glsl */ `
  #define MAX_DECALS ${MAX}
  uniform vec4 uPos[MAX_DECALS];
  uniform vec4 uInfo[MAX_DECALS];
  uniform float uTime;
  varying vec3 vWorld;

  void main() {
    vec4 acc = vec4(0.0);
    for (int i = 0; i < MAX_DECALS; i++) {
      float alpha = uInfo[i].z;
      if (alpha <= 0.001) continue;
      float r = uPos[i].w;
      float u = distance(vWorld, uPos[i].xyz) / r;
      if (u > 1.9) continue;
      float type = uInfo[i].x;
      float prog = uInfo[i].y;
      vec4 c = vec4(0.0);

      if (type < 0.5) {
        // Warnkreis: Ring + von innen wachsende Füllung
        float pulse = 0.5 + 0.5 * sin(uTime * 18.0);
        float ring = smoothstep(0.075, 0.0, abs(u - 1.0));
        float glow = smoothstep(0.4, 0.0, abs(u - 1.0)) * 0.22;
        float base = u < 1.0 ? 0.13 : 0.0;
        float fill = u < prog ? 0.34 : 0.0;
        float a = ring * (0.7 + 0.3 * pulse) + glow + base + fill;
        vec3 col = mix(vec3(1.0, 0.2, 0.1), vec3(1.0, 0.62, 0.28), prog);
        c = vec4(col, clamp(a, 0.0, 1.0) * alpha);
      } else if (type < 1.5) {
        // Krater: dunkle Scheibe mit abklingender Glut
        float dark = smoothstep(1.0, 0.45, u) * 0.62;
        float ember = smoothstep(0.85, 0.0, u) * (1.0 - prog) * (1.0 - prog) * 0.8;
        vec3 col = mix(vec3(0.035, 0.025, 0.025), vec3(1.0, 0.4, 0.1), ember / max(ember + dark, 0.001));
        c = vec4(col, max(dark, ember) * alpha);
      } else if (type < 2.5) {
        // Schockwelle: expandierender Ring
        float radius = prog * 1.55;
        float w = 0.2 * (1.0 - prog * 0.5);
        float a = smoothstep(w, 0.0, abs(u - radius)) * (1.0 - prog) * 0.95;
        c = vec4(vec3(1.0, 0.82, 0.55), a * alpha);
      } else {
        // Weicher Schatten
        float a = smoothstep(1.0, 0.0, u);
        c = vec4(vec3(0.0), a * a * 0.5 * alpha);
      }

      acc.rgb = c.rgb * c.a + acc.rgb * (1.0 - c.a);
      acc.a = c.a + acc.a * (1.0 - c.a);
    }
    if (acc.a < 0.004) discard;
    gl_FragColor = vec4(acc.rgb / acc.a, acc.a);
  }
`;

interface Slot {
  used: boolean;
  type: FxType;
  dir: Vector3;
  radius: number;
  progress: number;
  alpha: number;
  age: number;
  life: number;
}

export class GroundFx {
  readonly mesh: Mesh;
  private readonly slots: Slot[] = [];
  private readonly material: ShaderMaterial;
  private readonly uPos: Vector4[] = [];
  private readonly uInfo: Vector4[] = [];
  private time = 0;
  /** Slot 0 ist fest für den Spielerschatten reserviert. */
  private static readonly SHADOW = 0;

  constructor() {
    for (let i = 0; i < MAX; i++) {
      this.slots.push({
        used: false,
        type: FxType.Warning,
        dir: new Vector3(0, 1, 0),
        radius: 1,
        progress: 0,
        alpha: 0,
        age: 0,
        life: 1,
      });
      this.uPos.push(new Vector4());
      this.uInfo.push(new Vector4());
    }
    this.material = new ShaderMaterial({
      uniforms: {
        uPos: { value: this.uPos },
        uInfo: { value: this.uInfo },
        uTime: { value: 0 },
      },
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
    });
    this.mesh = new Mesh(new SphereGeometry(1, 72, 44), this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 0;
  }

  // ------------------------------------------------------------ Warnkreise

  addWarning(dir: Vector3, radius: number): number {
    const i = this.allocate();
    if (i < 0) return -1;
    const s = this.slots[i];
    s.type = FxType.Warning;
    s.dir.copy(dir);
    s.radius = radius;
    s.progress = 0;
    s.alpha = 1;
    s.age = 0;
    s.life = Infinity;
    return i;
  }

  setWarningProgress(index: number, progress: number): void {
    if (index >= 0 && this.slots[index].used) this.slots[index].progress = progress;
  }

  release(index: number): void {
    if (index > 0) this.slots[index].used = false;
  }

  // ------------------------------------------------------- Einmal-Effekte

  addCrater(dir: Vector3, radius: number): void {
    let i = this.allocate();
    if (i < 0) {
      // Pool voll: ältesten Krater überschreiben
      let oldest = -1;
      let oldestAge = -1;
      for (let k = 1; k < MAX; k++) {
        const s = this.slots[k];
        if (s.used && s.type === FxType.Crater && s.age > oldestAge) {
          oldest = k;
          oldestAge = s.age;
        }
      }
      i = oldest;
    }
    if (i < 0) return;
    const s = this.slots[i];
    s.type = FxType.Crater;
    s.dir.copy(dir);
    s.radius = radius * 0.8;
    s.progress = 0;
    s.alpha = 1;
    s.age = 0;
    s.life = 9;
  }

  addShockwave(dir: Vector3, radius: number): void {
    const i = this.allocate();
    if (i < 0) return;
    const s = this.slots[i];
    s.type = FxType.Shockwave;
    s.dir.copy(dir);
    s.radius = radius * 1.35;
    s.progress = 0;
    s.alpha = 1;
    s.age = 0;
    s.life = 0.75;
  }

  // ------------------------------------------------------------ Schatten

  setShadow(dir: Vector3, radius: number, alpha: number): void {
    const s = this.slots[GroundFx.SHADOW];
    s.used = true;
    s.type = FxType.Shadow;
    s.dir.copy(dir);
    s.radius = radius;
    s.alpha = alpha;
    s.life = Infinity;
  }

  hideShadow(): void {
    this.slots[GroundFx.SHADOW].alpha = 0;
  }

  /** Entfernt alle Warnungen, Krater und Wellen (Neustart). */
  clear(): void {
    for (let i = 1; i < MAX; i++) this.slots[i].used = false;
  }

  update(dt: number, groundRadius: number, planetRadius: number): void {
    this.time += dt;
    this.material.uniforms.uTime.value = this.time;
    const shell = groundRadius + 0.14 + 0.006 * planetRadius;
    this.mesh.scale.setScalar(shell);

    for (let i = 0; i < MAX; i++) {
      const s = this.slots[i];
      const pos = this.uPos[i];
      const info = this.uInfo[i];
      if (!s.used) {
        info.z = 0;
        continue;
      }
      if (i > 0 && s.life !== Infinity) {
        s.age += dt;
        if (s.age >= s.life) {
          s.used = false;
          info.z = 0;
          continue;
        }
        s.progress = s.age / s.life;
        if (s.type === FxType.Crater) {
          const fadeStart = 0.7;
          s.alpha = s.progress < fadeStart ? 1 : 1 - (s.progress - fadeStart) / (1 - fadeStart);
        }
      }
      pos.set(s.dir.x * shell, s.dir.y * shell, s.dir.z * shell, s.radius);
      info.set(s.type, s.progress, s.alpha, 0);
    }
  }

  private allocate(): number {
    for (let i = 1; i < MAX; i++) {
      if (!this.slots[i].used) {
        this.slots[i].used = true;
        return i;
      }
    }
    return -1;
  }
}
