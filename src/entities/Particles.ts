import {
  BufferGeometry,
  Color,
  DynamicDrawUsage,
  InstancedMesh,
  Material,
  Matrix4,
  Object3D,
  Vector3,
} from 'three';

/**
 * Gepoolte Partikel (ein InstancedMesh = ein Draw-Call). Die Schwerkraft zieht
 * zum Planetenmittelpunkt.
 */
export class Particles {
  readonly mesh: InstancedMesh;

  private readonly capacity: number;
  private readonly pos: Float32Array;
  private readonly vel: Float32Array;
  private readonly rot: Float32Array;
  private readonly spin: Float32Array;
  private readonly life: Float32Array;
  private readonly maxLife: Float32Array;
  private readonly size: Float32Array;
  private next = 0;
  private alive = 0;
  private readonly dummy = new Object3D();
  private readonly zero = new Matrix4().makeScale(0, 0, 0);
  private readonly tmp = new Vector3();
  private readonly color = new Color();

  constructor(
    geometry: BufferGeometry,
    material: Material,
    capacity: number,
    private readonly gravity: number,
    private readonly bounce: number,
  ) {
    this.capacity = capacity;
    this.mesh = new InstancedMesh(geometry, material, capacity);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.pos = new Float32Array(capacity * 3);
    this.vel = new Float32Array(capacity * 3);
    this.rot = new Float32Array(capacity * 3);
    this.spin = new Float32Array(capacity * 3);
    this.life = new Float32Array(capacity);
    this.maxLife = new Float32Array(capacity);
    this.size = new Float32Array(capacity);
    for (let i = 0; i < capacity; i++) {
      this.mesh.setMatrixAt(i, this.zero);
      this.mesh.setColorAt(i, this.color.set(0xffffff));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  emit(position: Vector3, velocity: Vector3, size: number, life: number, color: Color | number): void {
    const i = this.next;
    this.next = (this.next + 1) % this.capacity;
    if (this.life[i] <= 0) this.alive++;
    this.pos[i * 3] = position.x;
    this.pos[i * 3 + 1] = position.y;
    this.pos[i * 3 + 2] = position.z;
    this.vel[i * 3] = velocity.x;
    this.vel[i * 3 + 1] = velocity.y;
    this.vel[i * 3 + 2] = velocity.z;
    this.rot[i * 3] = Math.random() * 6.28;
    this.rot[i * 3 + 1] = Math.random() * 6.28;
    this.rot[i * 3 + 2] = Math.random() * 6.28;
    this.spin[i * 3] = (Math.random() - 0.5) * 14;
    this.spin[i * 3 + 1] = (Math.random() - 0.5) * 14;
    this.spin[i * 3 + 2] = (Math.random() - 0.5) * 14;
    this.life[i] = life;
    this.maxLife[i] = life;
    this.size[i] = size;
    this.mesh.setColorAt(i, typeof color === 'number' ? this.color.set(color) : color);
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  /**
   * Streut `count` Partikel kegelförmig um `normal` (z. B. Einschlag oder Kristall-Funken).
   */
  burst(
    origin: Vector3,
    normal: Vector3,
    count: number,
    speed: number,
    spread: number,
    sizeRange: [number, number],
    lifeRange: [number, number],
    colors: Array<Color | number>,
  ): void {
    for (let n = 0; n < count; n++) {
      this.tmp
        .set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5)
        .normalize()
        .multiplyScalar(spread)
        .addScaledVector(normal, 1);
      const sp = speed * (0.45 + Math.random() * 0.75);
      this.tmp.normalize().multiplyScalar(sp);
      const size = sizeRange[0] + Math.random() * (sizeRange[1] - sizeRange[0]);
      const life = lifeRange[0] + Math.random() * (lifeRange[1] - lifeRange[0]);
      this.emit(origin, this.tmp, size, life, colors[Math.floor(Math.random() * colors.length)]);
    }
  }

  clear(): void {
    for (let i = 0; i < this.capacity; i++) {
      this.life[i] = 0;
      this.mesh.setMatrixAt(i, this.zero);
    }
    this.alive = 0;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  update(dt: number, groundRadius: number): void {
    if (this.alive === 0) return;
    const d = this.dummy;
    for (let i = 0; i < this.capacity; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        this.alive--;
        this.mesh.setMatrixAt(i, this.zero);
        continue;
      }
      const i3 = i * 3;
      let px = this.pos[i3];
      let py = this.pos[i3 + 1];
      let pz = this.pos[i3 + 2];
      const len = Math.hypot(px, py, pz) || 1;
      const g = this.gravity / len;
      this.vel[i3] -= px * g * dt;
      this.vel[i3 + 1] -= py * g * dt;
      this.vel[i3 + 2] -= pz * g * dt;
      px += this.vel[i3] * dt;
      py += this.vel[i3 + 1] * dt;
      pz += this.vel[i3 + 2] * dt;

      const nlen = Math.hypot(px, py, pz) || 1;
      if (nlen < groundRadius) {
        if (this.bounce <= 0) {
          this.life[i] = 0;
          this.alive--;
          this.mesh.setMatrixAt(i, this.zero);
          continue;
        }
        const s = groundRadius / nlen;
        px *= s;
        py *= s;
        pz *= s;
        // Geschwindigkeit an der Oberflächennormalen reflektieren
        const nx = px / groundRadius;
        const ny = py / groundRadius;
        const nz = pz / groundRadius;
        const vn = this.vel[i3] * nx + this.vel[i3 + 1] * ny + this.vel[i3 + 2] * nz;
        if (vn < 0) {
          this.vel[i3] -= (1 + this.bounce) * vn * nx;
          this.vel[i3 + 1] -= (1 + this.bounce) * vn * ny;
          this.vel[i3 + 2] -= (1 + this.bounce) * vn * nz;
          this.vel[i3] *= 0.7;
          this.vel[i3 + 1] *= 0.7;
          this.vel[i3 + 2] *= 0.7;
        }
      }
      this.pos[i3] = px;
      this.pos[i3 + 1] = py;
      this.pos[i3 + 2] = pz;

      this.rot[i3] += this.spin[i3] * dt;
      this.rot[i3 + 1] += this.spin[i3 + 1] * dt;
      this.rot[i3 + 2] += this.spin[i3 + 2] * dt;

      const k = Math.min(1, (this.life[i] / this.maxLife[i]) * 2.2);
      d.position.set(px, py, pz);
      d.rotation.set(this.rot[i3], this.rot[i3 + 1], this.rot[i3 + 2]);
      d.scale.setScalar(this.size[i] * k);
      d.updateMatrix();
      this.mesh.setMatrixAt(i, d.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
