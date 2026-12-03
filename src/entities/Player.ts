import {
  BoxGeometry,
  CapsuleGeometry,
  CylinderGeometry,
  Group,
  IcosahedronGeometry,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Quaternion,
  SphereGeometry,
  Vector3,
} from 'three';
import { CONFIG } from '../game/config';
import type { Input } from '../game/Input';
import { clamp, damp, signedAngle, smoothstep, toTangent } from '../game/sphere';

const _right = new Vector3();
const _desired = new Vector3();
const _delta = new Vector3();
const _axis = new Vector3();
const _quat = new Quaternion();
const _basis = new Matrix4();
const _back = new Vector3();

/**
 * Der Spieler läuft auf der Kugeloberfläche. Der Zustand besteht aus:
 *  - `up`:      Einheitsvektor Mittelpunkt -> Spieler (Position = up * (Boden + Höhe))
 *  - `heading`: Tangente, die der Kamera als "vorwärts" dient
 *  - `facing`:  Tangente, in die das Modell schaut
 *  - `vel`:     Tangentiale Geschwindigkeit (m/s)
 * Bewegung = Rotation aller Frame-Vektoren um die Achse up × Bewegungsrichtung
 * (Paralleltransport entlang des Großkreises).
 */
export class Player {
  readonly root = new Group();
  readonly up = new Vector3(0, 1, 0);
  readonly heading = new Vector3(0, 0, -1);
  readonly facing = new Vector3(0, 0, -1);
  readonly vel = new Vector3();

  height = 0;
  vVert = 0;
  grounded = true;
  /** Verbleibende Unverwundbarkeit in Sekunden */
  invulnerable = 0;

  onJump: (() => void) | null = null;
  onLand: ((strength: number) => void) | null = null;

  private coyote = 0;
  private runPhase = 0;
  private squash = 0;
  private stretch = 0;
  private hurtT = 0;
  private idleT = 0;

  private readonly body = new Group();
  private readonly legL = new Group();
  private readonly legR = new Group();
  private readonly armL = new Group();
  private readonly armR = new Group();
  private readonly suit = new MeshLambertMaterial({ color: 0xff7a45, flatShading: true });
  private readonly antennaBall: Mesh;

  constructor() {
    const white = new MeshLambertMaterial({ color: 0xf3f6fb, flatShading: true });
    const dark = new MeshLambertMaterial({ color: 0x2a3550, flatShading: true });
    const visor = new MeshLambertMaterial({
      color: 0x16233f,
      emissive: 0x2ad4ff,
      emissiveIntensity: 0.6,
      flatShading: true,
    });
    const glow = new MeshBasicMaterial({ color: 0x7dffd9 });

    // Torso
    const torso = new Mesh(new CapsuleGeometry(0.3, 0.32, 2, 7), this.suit);
    torso.position.y = 0.72;
    // Gürtel
    const belt = new Mesh(new CylinderGeometry(0.33, 0.33, 0.09, 8), dark);
    belt.position.y = 0.52;
    // Helm
    const helmet = new Mesh(new IcosahedronGeometry(0.4, 1), white);
    helmet.position.y = 1.32;
    const visorMesh = new Mesh(new IcosahedronGeometry(0.28, 1), visor);
    visorMesh.scale.set(1.05, 0.78, 0.7);
    visorMesh.position.set(0, 1.33, -0.24);
    // Rucksack
    const pack = new Mesh(new BoxGeometry(0.42, 0.52, 0.24), dark);
    pack.position.set(0, 0.8, 0.34);
    const packLight = new Mesh(new SphereGeometry(0.05, 6, 4), glow);
    packLight.position.set(0.1, 0.95, 0.47);
    // Antenne
    const antenna = new Mesh(new CylinderGeometry(0.018, 0.018, 0.28, 5), dark);
    antenna.position.set(0.13, 1.78, 0.04);
    antenna.rotation.z = -0.25;
    this.antennaBall = new Mesh(new SphereGeometry(0.058, 6, 4), glow);
    this.antennaBall.position.set(0.18, 1.93, 0.04);

    // Beine (Pivot an der Hüfte)
    const legGeo = new CapsuleGeometry(0.11, 0.2, 2, 6);
    for (const [leg, x] of [
      [this.legL, -0.16],
      [this.legR, 0.16],
    ] as const) {
      leg.position.set(x, 0.46, 0);
      const m = new Mesh(legGeo, white);
      m.position.y = -0.22;
      const boot = new Mesh(new BoxGeometry(0.22, 0.1, 0.3), dark);
      boot.position.set(0, -0.4, -0.03);
      leg.add(m, boot);
      this.body.add(leg);
    }
    // Arme (Pivot an der Schulter)
    const armGeo = new CapsuleGeometry(0.085, 0.24, 2, 6);
    for (const [arm, x] of [
      [this.armL, -0.4],
      [this.armR, 0.4],
    ] as const) {
      arm.position.set(x, 0.98, 0);
      const m = new Mesh(armGeo, this.suit);
      m.position.y = -0.2;
      arm.add(m);
      this.body.add(arm);
    }

    this.body.add(torso, belt, helmet, visorMesh, pack, packLight, antenna, this.antennaBall);
    this.root.add(this.body);
  }

  /** Setzt den Spieler auf die Richtung `dir` zurück. */
  reset(dir: Vector3): void {
    this.up.copy(dir).normalize();
    this.heading.set(0, 0, -1);
    toTangent(this.heading, this.up);
    this.facing.copy(this.heading);
    this.vel.set(0, 0, 0);
    this.height = 0;
    this.vVert = 0;
    this.grounded = true;
    this.invulnerable = 0;
    this.hurtT = 0;
    this.squash = 0;
    this.stretch = 0;
    this.root.visible = true;
  }

  hurt(): void {
    this.invulnerable = CONFIG.player.invulnerableTime;
    this.hurtT = 0.45;
    this.vVert = Math.max(this.vVert, 4);
    this.grounded = false;
  }

  /** Spieler im Menü-Idle: nur Animation, keine Eingabe. */
  idle(dt: number, ground: number): void {
    this.idleT += dt;
    this.vel.set(0, 0, 0);
    this.height = 0;
    this.animate(dt, 0, ground);
  }

  update(dt: number, input: Input, ground: number): void {
    const p = CONFIG.player;
    const ix = input.move.x;
    const iy = input.move.y;
    const mag = Math.min(1, Math.hypot(ix, iy));

    // --- Wunschgeschwindigkeit relativ zur Kamera
    _right.crossVectors(this.heading, this.up);
    _desired.set(0, 0, 0).addScaledVector(this.heading, iy).addScaledVector(_right, ix);
    if (_desired.lengthSq() > 1) _desired.normalize();
    _desired.multiplyScalar(p.maxSpeed);

    const accel = this.grounded ? p.accel : p.accel * p.airAccelFactor;
    _delta.subVectors(_desired, this.vel);
    const dl = _delta.length();
    const step = accel * dt;
    if (dl <= step) this.vel.copy(_desired);
    else this.vel.addScaledVector(_delta, step / dl);

    // --- Kamera-Heading folgt der Eingaberichtung (nicht beim Rückwärtsgehen)
    if (mag > 0.15) {
      const a = Math.atan2(ix, iy);
      const w = 1 - smoothstep(1.7, 2.4, Math.abs(a));
      const rate = clamp(-a * 1.7 * w * mag, -2.7, 2.7);
      this.heading.applyAxisAngle(this.up, rate * dt);
    }

    // --- Bewegung entlang des Großkreises
    const speed = this.vel.length();
    if (speed > 0.001) {
      const dist = speed * dt;
      _axis.crossVectors(this.up, this.vel).normalize();
      const angle = dist / (ground + this.height);
      _quat.setFromAxisAngle(_axis, angle);
      this.up.applyQuaternion(_quat).normalize();
      this.heading.applyQuaternion(_quat);
      this.facing.applyQuaternion(_quat);
      this.vel.applyQuaternion(_quat);
      toTangent(this.heading, this.up);
      toTangent(this.facing, this.up);
      const len = this.vel.length();
      this.vel.addScaledVector(this.up, -this.vel.dot(this.up));
      if (this.vel.lengthSq() > 1e-10) this.vel.setLength(len);
    }

    // --- Blickrichtung des Modells
    if (speed > 0.8) {
      _desired.copy(this.vel).divideScalar(speed);
      const a = signedAngle(this.facing, _desired, this.up);
      const maxStep = 17 * dt;
      this.facing.applyAxisAngle(this.up, clamp(a, -maxStep, maxStep));
    }

    // --- Springen & Schwerkraft
    this.coyote = this.grounded ? p.coyoteTime : this.coyote - dt;
    if ((this.grounded || this.coyote > 0) && input.consumeJump(p.jumpBuffer * 1000)) {
      this.vVert = p.jumpSpeed;
      this.grounded = false;
      this.coyote = 0;
      this.stretch = 1;
      this.onJump?.();
    }
    if (!this.grounded) {
      if (this.vVert > 0 && input.jumpReleased) this.vVert *= 0.5;
      this.vVert -= p.gravity * dt;
      this.height += this.vVert * dt;
      if (this.height <= 0) {
        const impact = -this.vVert;
        this.height = 0;
        this.vVert = 0;
        this.grounded = true;
        this.squash = clamp(impact / 20, 0, 1);
        if (impact > 6) this.onLand?.(clamp(impact / 20, 0, 1));
      }
    }

    if (this.invulnerable > 0) this.invulnerable = Math.max(0, this.invulnerable - dt);
    this.animate(dt, speed, ground);
  }

  private animate(dt: number, speed: number, ground: number): void {
    // Position & Ausrichtung auf der Kugel
    this.root.position.copy(this.up).multiplyScalar(ground + this.height);
    _back.copy(this.facing).negate();
    _right.crossVectors(this.facing, this.up);
    _basis.makeBasis(_right, this.up, _back);
    this.root.quaternion.setFromRotationMatrix(_basis);

    // Lauf-Zyklus
    const speedN = clamp(speed / CONFIG.player.maxSpeed, 0, 1);
    if (this.grounded) this.runPhase += dt * (6 + speed * 1.25);
    const swing = Math.sin(this.runPhase) * 0.95 * speedN;
    if (this.grounded) {
      this.legL.rotation.x = swing;
      this.legR.rotation.x = -swing;
      this.armL.rotation.x = -swing * 0.9;
      this.armR.rotation.x = swing * 0.9;
      this.armL.rotation.z = 0.12;
      this.armR.rotation.z = -0.12;
    } else {
      // Sprungpose: Beine nach hinten, Arme hoch
      const k = damp(18, dt);
      this.legL.rotation.x += (0.55 - this.legL.rotation.x) * k;
      this.legR.rotation.x += (-0.25 - this.legR.rotation.x) * k;
      this.armL.rotation.x += (-0.4 - this.armL.rotation.x) * k;
      this.armR.rotation.x += (-0.4 - this.armR.rotation.x) * k;
      this.armL.rotation.z += (0.75 - this.armL.rotation.z) * k;
      this.armR.rotation.z += (-0.75 - this.armR.rotation.z) * k;
    }

    // Körper: Wippen, Vorneigung, Squash & Stretch
    this.idleT += dt;
    const bob = this.grounded ? Math.abs(Math.sin(this.runPhase)) * 0.07 * speedN + Math.sin(this.idleT * 2.4) * 0.012 : 0;
    this.squash = Math.max(0, this.squash - dt * 4.5);
    this.stretch = Math.max(0, this.stretch - dt * 3.5);
    const sy = 1 - this.squash * 0.28 + this.stretch * 0.14;
    const sxz = 1 + this.squash * 0.18 - this.stretch * 0.08;
    this.body.scale.set(sxz, sy, sxz);
    this.body.position.y = bob;
    this.body.rotation.x = -0.22 * speedN;
    this.antennaBall.position.y = 1.93 + Math.sin(this.idleT * 5) * 0.015;

    // Treffer-Blinken
    if (this.hurtT > 0) this.hurtT = Math.max(0, this.hurtT - dt);
    const flash = this.hurtT / 0.45;
    this.suit.emissive.setRGB(flash * 0.9, flash * 0.05, flash * 0.05);

    // Unverwundbar: schnelles Blinken
    this.root.visible = this.invulnerable <= 0 || Math.floor(this.invulnerable * 14) % 2 === 0;
  }
}
