import { MathUtils, PerspectiveCamera, Vector3 } from 'three';
import { CONFIG } from './config';
import type { Player } from '../entities/Player';
import { damp } from './sphere';

const _heading = new Vector3();
const _gamePos = new Vector3();
const _menuPos = new Vector3();
const _gameLook = new Vector3();
const _menuLook = new Vector3();
const _targetPos = new Vector3();
const _targetLook = new Vector3();

/**
 * Verfolgerkamera: sitzt hinter/über dem Spieler und richtet sich an der Planetennormale aus.
 * Im Menü/Game-Over blendet sie in eine weite, langsam kreisende Übersichtsansicht über.
 */
export class CameraRig {
  readonly camera: PerspectiveCamera;

  /** 0 = Übersicht (Menü), 1 = Spielansicht */
  private blend = 0;
  private blendTarget = 0;
  private orbit = 0;
  private trauma = 0;
  private readonly look = new Vector3();
  private readonly smoothUp = new Vector3(0, 1, 0);
  private baseFov: number = CONFIG.camera.fov;
  private speedFov = 0;

  constructor(aspect: number) {
    this.camera = new PerspectiveCamera(CONFIG.camera.fov, aspect, CONFIG.camera.near, CONFIG.camera.far);
    this.camera.position.set(0, 40, 40);
  }

  setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    // Auf schmalen Bildschirmen (Hochformat) das vertikale FOV vergrößern, damit die Sicht nicht zu eng wird
    const minHorizontal = 2 * Math.atan(Math.tan(MathUtils.degToRad(CONFIG.camera.fov) / 2) * 1.25);
    let fov: number = CONFIG.camera.fov;
    if (aspect < 1.25) {
      fov = MathUtils.radToDeg(2 * Math.atan(Math.tan(minHorizontal / 2) / aspect));
      fov = Math.min(fov, 95);
    }
    this.baseFov = fov;
    this.applyFov();
  }

  setMode(mode: 'overview' | 'game'): void {
    this.blendTarget = mode === 'game' ? 1 : 0;
  }

  shake(amount: number): void {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  /** Setzt die Kamera sofort auf die Zielposition (kein Übergang). */
  snap(player: Player, radius: number, ground: number): void {
    this.blend = this.blendTarget;
    this.orbit = 0;
    this.smoothUp.copy(player.up);
    this.compute(player, radius, ground);
    this.camera.position.copy(_targetPos);
    this.look.copy(_targetLook);
    this.camera.up.copy(this.smoothUp);
    this.camera.lookAt(this.look);
  }

  update(dt: number, player: Player, radius: number, ground: number, speedN: number, lift = 0): void {
    this.blend += (this.blendTarget - this.blend) * damp(2.4, dt);
    if (Math.abs(this.blendTarget - this.blend) < 0.0005) this.blend = this.blendTarget;
    // Orbit: im Übersichtsmodus kreist die Kamera, im Spiel klingt der Versatz ab
    if (this.blendTarget < 0.5) this.orbit += dt * 0.28;
    else this.orbit *= 1 - damp(3.2, dt);

    this.smoothUp.lerp(player.up, damp(14, dt)).normalize();
    this.compute(player, radius, ground, lift);

    const follow = damp(this.blendTarget > 0.5 ? 10 : 3.2, dt);
    this.camera.position.lerp(_targetPos, follow);
    this.look.lerp(_targetLook, damp(this.blendTarget > 0.5 ? 14 : 4, dt));
    this.camera.up.copy(this.smoothUp);
    this.camera.lookAt(this.look);

    // Kamera-Wackeln
    if (this.trauma > 0.001) {
      const s = this.trauma * this.trauma * 0.9;
      this.camera.position.x += (Math.random() - 0.5) * s;
      this.camera.position.y += (Math.random() - 0.5) * s;
      this.camera.position.z += (Math.random() - 0.5) * s;
      this.trauma = Math.max(0, this.trauma - dt * 1.8);
    }

    // Leichter FOV-Boost bei hoher Geschwindigkeit
    const targetSpeedFov = speedN * 4.5;
    this.speedFov += (targetSpeedFov - this.speedFov) * damp(5, dt);
    this.applyFov();
  }

  private applyFov(): void {
    const fov = this.baseFov + this.speedFov;
    if (Math.abs(this.camera.fov - fov) > 0.02) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
  }

  /** Berechnet Zielposition und Blickpunkt (gemischt aus Spiel- und Übersichtsansicht). */
  private compute(player: Player, radius: number, ground: number, lift = 0): void {
    const up = this.smoothUp;
    _heading.copy(player.heading).applyAxisAngle(player.up, this.orbit);

    // Spielansicht: hinter und über dem Spieler
    const back = 6.4 + radius * 0.2;
    const high = 4.2 + radius * 0.17;
    const ahead = 4.5 + radius * 0.1;
    _gamePos.copy(up).multiplyScalar(ground + high + lift * 0.9).addScaledVector(_heading, -back);
    _gameLook.copy(up).multiplyScalar(ground + 0.9 + lift).addScaledVector(_heading, ahead);

    // Übersicht: weit weg, Planet im Blick
    _menuPos.copy(up).multiplyScalar(radius * 2.15).addScaledVector(_heading, -radius * 1.15);
    _menuLook.copy(up).multiplyScalar(radius * 0.35).addScaledVector(_heading, radius * 0.05);

    const t = this.blend * this.blend * (3 - 2 * this.blend);
    _targetPos.lerpVectors(_menuPos, _gamePos, t);
    _targetLook.lerpVectors(_menuLook, _gameLook, t);
  }
}
