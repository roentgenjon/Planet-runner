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
  /** Ego-Ansicht: eigenes Modell ausblenden */
  hideBody = false;
  grounded = true;
  /** Verbleibende Unverwundbarkeit in Sekunden */
  invulnerable = 0;

  onJump: (() => void) | null = null;
  onLand: ((strength: number) => void) | null = null;
  /** Liefert die Höhe des Bodens (Plattform-Oberseite) unter dem Spieler; 0 = Planetenoberfläche. */
  floorAt: ((up: Vector3, height: number) => number) | null = null;
  /** Wird gerade Holz/Stein abgebaut (Axt-Animation)? */
  chopping = false;
  /** Faktoren aus Upgrades (Laufstiefel, Sprungfedern) */
  speedMult = 1;
  jumpMult = 1;

  private coyote = 0;
  private runPhase = 0;
  private squash = 0;
  private stretch = 0;
  private hurtT = 0;
  private idleT = 0;
  private chopT = 0;
  private axeVisible = 0;
  private readonly axe = new Group();
  private readonly axeHead: Mesh;
  private readonly pickHead: Mesh;
  private readonly axeMat = new MeshLambertMaterial({ color: 0xb5bcc6, emissive: 0x111418, flatShading: true });
  private readonly pickMat = new MeshLambertMaterial({ color: 0xb5bcc6, emissive: 0x111418, flatShading: true });
  /** Welches Werkzeug gerade geschwungen wird (Axt für Bäume, Spitzhacke für Felsen) */
  chopTool: 'axe' | 'pick' = 'axe';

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

    // Axt (an der rechten Hand, nur beim Hacken sichtbar)
    const wood = new MeshLambertMaterial({ color: 0x8a5a2b, flatShading: true });
    const handle = new Mesh(new CylinderGeometry(0.035, 0.035, 0.75, 5), wood);
    handle.position.y = -0.2;
    this.axeHead = new Mesh(new BoxGeometry(0.06, 0.2, 0.34), this.axeMat);
    this.axeHead.position.set(0, -0.52, -0.1);
    // Spitzhacke: langer, schmaler Kopf quer zum Stiel
    this.pickHead = new Mesh(new BoxGeometry(0.06, 0.08, 0.62), this.pickMat);
    this.pickHead.position.set(0, -0.56, 0);
    this.pickHead.visible = false;
    this.axe.add(handle, this.axeHead, this.pickHead);
    this.axe.position.set(0, -0.42, 0);
    this.axe.visible = false;
    this.armR.add(this.axe);

    this.body.add(torso, belt, helmet, visorMesh, pack, packLight, antenna, this.antennaBall);
    this.root.add(this.body);
  }

  /** Farbe und Größe der Werkzeugköpfe nach Stufe (Stein, Eisen, Gold, Diamant). */
  setToolLevels(axe: number, pick: number): void {
    const look = [
      [0xb5bcc6, 0x111418],
      [0xe3e9f1, 0x2a313a],
      [0xffd24a, 0x4a3600],
      [0x7dffe0, 0x0a5a48],
    ];
    const apply = (mat: MeshLambertMaterial, head: Mesh, level: number): void => {
      const [color, emissive] = look[Math.max(0, Math.min(3, level - 1))];
      mat.color.setHex(color);
      mat.emissive.setHex(emissive);
      head.scale.setScalar(1 + 0.08 * (level - 1));
    };
    apply(this.axeMat, this.axeHead, axe);
    apply(this.pickMat, this.pickHead, pick);
  }

  /** Stellt Position und Blickrichtung aus einem Spielstand wieder her. */
  restore(up: Vector3, heading: Vector3, facing: Vector3): void {
    this.reset(up);
    if (heading.lengthSq() > 1e-4) {
      this.heading.copy(heading);
      toTangent(this.heading, this.up);
    }
    if (facing.lengthSq() > 1e-4) {
      this.facing.copy(facing);
      toTangent(this.facing, this.up);
    } else {
      this.facing.copy(this.heading);
    }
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
    _desired.multiplyScalar(p.maxSpeed * this.speedMult);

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
      this.rotateFrame(_axis, dist / (ground + this.height));
    }

    // --- Blickrichtung des Modells
    if (speed > 0.8) {
      _desired.copy(this.vel).divideScalar(speed);
      const a = signedAngle(this.facing, _desired, this.up);
      const maxStep = 17 * dt;
      this.facing.applyAxisAngle(this.up, clamp(a, -maxStep, maxStep));
    }

    // --- Springen & Schwerkraft (Plattform-Oberseiten zählen als Boden)
    const floor = this.floorAt ? this.floorAt(this.up, this.height) : 0;
    this.coyote = this.grounded ? p.coyoteTime : this.coyote - dt;
    if ((this.grounded || this.coyote > 0) && input.consumeJump(p.jumpBuffer * 1000)) {
      this.vVert = p.jumpSpeed * this.jumpMult;
      this.grounded = false;
      this.coyote = 0;
      this.stretch = 1;
      this.onJump?.();
    }
    if (this.grounded) {
      if (this.height - floor > 0.03) this.grounded = false; // Kante verlassen oder Plattform weg -> fallen
      else this.height = floor;
    }
    if (!this.grounded) {
      const cut = p.jumpCutSpeed * this.jumpMult;
      if (this.vVert > cut && input.jumpReleased) this.vVert = cut;
      this.vVert -= p.gravity * dt;
      this.height += this.vVert * dt;
      if (this.vVert <= 0 && this.height <= floor) {
        const impact = -this.vVert;
        this.height = floor;
        this.vVert = 0;
        this.grounded = true;
        this.squash = clamp(impact / 20, 0, 1);
        if (impact > 6) this.onLand?.(clamp(impact / 20, 0, 1));
      }
    }

    if (this.invulnerable > 0) this.invulnerable = Math.max(0, this.invulnerable - dt);
    this.animate(dt, speed, ground);
  }

  /** Dreht den gesamten Bezugsrahmen (Position, Kamera-/Blickrichtung, Geschwindigkeit) um `axis`. */
  private rotateFrame(axis: Vector3, angle: number): void {
    _quat.setFromAxisAngle(axis, angle);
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

  /** Verschiebt den Spieler um den Tangentenvektor `d` (Länge = Strecke), z. B. bei Kollisionen. */
  nudge(d: Vector3, ground: number): void {
    const len = d.length();
    if (len < 1e-6) return;
    _axis.crossVectors(this.up, d).normalize();
    this.rotateFrame(_axis, len / (ground + this.height));
  }

  /** Dreht das Modell zur Richtung `dir` (Punkt auf dem Planeten), z. B. beim Hacken. */
  faceToward(dir: Vector3, dt: number): void {
    _desired.copy(dir).addScaledVector(this.up, -dir.dot(this.up));
    if (_desired.lengthSq() < 1e-8) return;
    _desired.normalize();
    const a = signedAngle(this.facing, _desired, this.up);
    const maxStep = 14 * dt;
    this.facing.applyAxisAngle(this.up, clamp(a, -maxStep, maxStep));
  }

  private animate(dt: number, speed: number, ground: number): void {
    // Position & Ausrichtung auf der Kugel
    this.root.position.copy(this.up).multiplyScalar(ground + this.height);
    _back.copy(this.facing).negate();
    _right.crossVectors(this.facing, this.up);
    _basis.makeBasis(_right, this.up, _back);
    this.root.quaternion.setFromRotationMatrix(_basis);

    // Lauf-Zyklus
    const speedN = clamp(speed / (CONFIG.player.maxSpeed * this.speedMult), 0, 1);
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

    // Hacken: rechter Arm schwingt die Axt
    const chopping = this.chopping && this.grounded;
    if (chopping) this.chopT += dt * 11;
    this.axeVisible = Math.max(0, Math.min(1, this.axeVisible + (chopping ? dt * 8 : -dt * 3)));
    this.axe.visible = this.axeVisible > 0.01;
    this.axeHead.visible = this.chopTool === 'axe';
    this.pickHead.visible = this.chopTool === 'pick';
    if (chopping) {
      const swing = Math.sin(this.chopT);
      this.armR.rotation.x = 1.35 + swing * 0.95;
      this.armR.rotation.z = -0.1;
      this.armL.rotation.x = 0.4;
      this.legL.rotation.x = 0.12;
      this.legR.rotation.x = -0.12;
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
    this.body.rotation.x = -0.22 * speedN - (chopping ? 0.18 + Math.max(0, Math.sin(this.chopT)) * 0.12 : 0);
    this.antennaBall.position.y = 1.93 + Math.sin(this.idleT * 5) * 0.015;

    // Treffer-Blinken
    if (this.hurtT > 0) this.hurtT = Math.max(0, this.hurtT - dt);
    const flash = this.hurtT / 0.45;
    this.suit.emissive.setRGB(flash * 0.9, flash * 0.05, flash * 0.05);

    // Unverwundbar: schnelles Blinken
    this.root.visible = !this.hideBody && (this.invulnerable <= 0 || Math.floor(this.invulnerable * 14) % 2 === 0);
  }
}
