import {
  AdditiveBlending,
  BackSide,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  Group,
  IcosahedronGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Points,
  RingGeometry,
  ShaderMaterial,
  SphereGeometry,
  SRGBColorSpace,
  DoubleSide,
} from 'three';
import { mulberry32 } from '../game/sphere';

const STAR_VERT = /* glsl */ `
  attribute float aSize;
  attribute float aPhase;
  attribute vec3 aColor;
  uniform float uTime;
  uniform float uScale;
  uniform float uFade;
  varying float vAlpha;
  varying vec3 vColor;
  void main() {
    vColor = aColor;
    vAlpha = (0.7 + 0.3 * sin(uTime * (0.6 + aPhase * 0.4) + aPhase * 40.0)) * uFade;
    gl_PointSize = aSize * uScale;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const STAR_FRAG = /* glsl */ `
  varying float vAlpha;
  varying vec3 vColor;
  void main() {
    vec2 d = gl_PointCoord - 0.5;
    float r = length(d);
    float a = smoothstep(0.5, 0.05, r) * vAlpha;
    gl_FragColor = vec4(vColor * a, a);
  }
`;

const _dusk = new Color(0xf08a5a);

function makeSkyTexture(): CanvasTexture {
  const w = 1024;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#070a1f');
    grad.addColorStop(0.5, '#150f38');
    grad.addColorStop(1, '#070a1f');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    const rnd = mulberry32(2024);
    const blobs = [
      'rgba(120, 70, 220, ALPHA)',
      'rgba(40, 150, 220, ALPHA)',
      'rgba(220, 70, 170, ALPHA)',
      'rgba(60, 200, 170, ALPHA)',
    ];
    for (let i = 0; i < 22; i++) {
      const x = rnd() * w;
      const y = h * (0.2 + rnd() * 0.6);
      const r = 50 + rnd() * 140;
      const col = blobs[Math.floor(rnd() * blobs.length)];
      for (const dx of [-w, 0, w]) {
        const g = ctx.createRadialGradient(x + dx, y, 0, x + dx, y, r);
        g.addColorStop(0, col.replace('ALPHA', (0.1 + rnd() * 0.09).toFixed(3)));
        g.addColorStop(1, col.replace('ALPHA', '0'));
        ctx.fillStyle = g;
        ctx.fillRect(x + dx - r, y - r, r * 2, r * 2);
      }
    }
  }
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

/** Sternenhimmel: Nebel-Kuppel, funkelnde Sterne, ein Mond und ein Ringplanet. */
export class Sky {
  readonly group = new Group();
  private readonly stars: Points;
  private readonly starMaterial: ShaderMaterial;
  private readonly ringPlanet: Group;
  private readonly dayDome: Mesh;
  private time = 0;

  constructor(pixelRatio: number) {
    const dome = new Mesh(
      new SphereGeometry(900, 32, 16),
      new MeshBasicMaterial({ map: makeSkyTexture(), side: BackSide, depthWrite: false }),
    );
    dome.renderOrder = -3;
    dome.frustumCulled = false;
    this.group.add(dome);

    // --- Sterne
    const count = 1600;
    const rnd = mulberry32(7);
    const positions = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const phases = new Float32Array(count);
    const colors = new Float32Array(count * 3);
    const tint = new Color();
    const tints = [0xffffff, 0xcfe4ff, 0xfff1c9, 0xffd6e8];
    for (let i = 0; i < count; i++) {
      const z = rnd() * 2 - 1;
      const a = rnd() * Math.PI * 2;
      const r = Math.sqrt(1 - z * z);
      const dist = 700;
      positions[i * 3] = r * Math.cos(a) * dist;
      positions[i * 3 + 1] = z * dist;
      positions[i * 3 + 2] = r * Math.sin(a) * dist;
      const big = rnd() > 0.93;
      sizes[i] = big ? 3 + rnd() * 2.2 : 1.1 + rnd() * 1.6;
      phases[i] = rnd();
      tint.set(tints[Math.floor(rnd() * tints.length)]);
      colors[i * 3] = tint.r;
      colors[i * 3 + 1] = tint.g;
      colors[i * 3 + 2] = tint.b;
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(positions, 3));
    geo.setAttribute('aSize', new BufferAttribute(sizes, 1));
    geo.setAttribute('aPhase', new BufferAttribute(phases, 1));
    geo.setAttribute('aColor', new BufferAttribute(colors, 3));
    this.starMaterial = new ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uScale: { value: pixelRatio }, uFade: { value: 1 } },
      vertexShader: STAR_VERT,
      fragmentShader: STAR_FRAG,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
    });
    this.stars = new Points(geo, this.starMaterial);
    this.stars.frustumCulled = false;
    this.stars.renderOrder = -2;
    this.group.add(this.stars);

    // --- Tageshimmel: blaue Kuppel, die tagsüber die Sterne überdeckt (Mond und Sonne setzt das Spiel)
    this.dayDome = new Mesh(
      new SphereGeometry(880, 32, 16),
      new MeshBasicMaterial({ color: 0x5aa8e8, side: BackSide, transparent: true, opacity: 0, depthWrite: false, fog: false }),
    );
    this.dayDome.renderOrder = -2;
    this.dayDome.frustumCulled = false;
    this.group.add(this.dayDome);

    // --- Ringplanet
    this.ringPlanet = new Group();
    const gas = new Mesh(
      new IcosahedronGeometry(62, 2),
      new MeshLambertMaterial({ color: 0xe0975a, flatShading: true, emissive: 0x2a1408 }),
    );
    const ring = new Mesh(
      new RingGeometry(88, 132, 48),
      new MeshBasicMaterial({ color: 0xf3d9a8, transparent: true, opacity: 0.55, side: DoubleSide, depthWrite: false }),
    );
    ring.rotation.x = Math.PI / 2 - 0.35;
    this.ringPlanet.add(gas, ring);
    this.ringPlanet.position.set(520, -140, 330);
    this.ringPlanet.rotation.z = 0.25;
    this.group.add(this.ringPlanet);
  }

  setPixelRatio(pr: number): void {
    this.starMaterial.uniforms.uScale.value = pr;
  }

  /** `day` 0 (Nacht) .. 1 (Tag); `warm` 0..1 färbt den Himmel bei tiefem Sonnenstand orange. */
  setDaylight(day: number, warm: number): void {
    const mat = this.dayDome.material as MeshBasicMaterial;
    mat.opacity = day * 0.96;
    mat.color.setHex(0x5aa8e8).lerp(_dusk, warm * Math.min(1, day * 1.6));
    this.starMaterial.uniforms.uFade.value = 1 - day;
    this.ringPlanet.visible = day < 0.6;
  }

  update(dt: number): void {
    this.time += dt;
    this.starMaterial.uniforms.uTime.value = this.time;
    this.stars.rotation.y += dt * 0.004;
    this.ringPlanet.rotation.y += dt * 0.02;
  }
}
