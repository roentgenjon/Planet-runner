import {
  AmbientLight,
  Color,
  DirectionalLight,
  DodecahedronGeometry,
  HemisphereLight,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Quaternion,
  Scene,
  TetrahedronGeometry,
  Vector3,
  WebGLRenderer,
} from 'three';
import { Crystals } from '../entities/Crystals';
import { GroundFx } from '../entities/GroundFx';
import { Meteors, type ImpactEvent } from '../entities/Meteors';
import { Particles } from '../entities/Particles';
import { Plates, tangentFor } from '../entities/Plates';
import { VIEWS, type ViewId } from './settings';
import { Resources, type ResourceNode } from '../entities/Resources';
import { Planet } from '../entities/Planet';
import { Player } from '../entities/Player';
import { Sky } from '../entities/Sky';
import type { AudioManager } from './AudioManager';
import { CameraRig } from './CameraRig';
import {
  BUILD,
  CONFIG,
  type PlateType,
  activeCrystals,
  crystalPoints,
  crystalsForRound,
  meteorAimChance,
  meteorBlastRadius,
  meteorInterval,
  meteorWarnTime,
  planetRadiusForRound,
  plateCost,
  plateUnlocked,
} from './config';
import { Emitter } from './Emitter';
import type { Input } from './Input';
import { PerformanceGovernor } from './PerformanceGovernor';
import { angleBetween, clamp, groundRadius, mulberry32, randomUnitVector } from './sphere';

export type GameState = 'menu' | 'playing' | 'paused' | 'gameover';

export interface GameResult {
  score: number;
  round: number;
  durationMs: number;
  crystals: number;
}

export interface GameEvents {
  state: [GameState];
  score: [number];
  /** aktuelle Leben, `lost` = true wenn gerade ein Leben verloren wurde */
  lives: [number, boolean];
  /** neue Rundennummer, `announce` = true bei Rundenwechsel (nicht beim Start) */
  round: [number, boolean];
  progress: [number, number];
  gameover: [GameResult];
  /** Anzahl gekaufter Platten (schaltet Platten-Typen frei und verändert die Preise) */
  plates: [number];
  /** Perspektive gewechselt */
  view: [ViewId];
  /** Meteoriten an (true) oder friedlicher Bau-Modus (false) */
  meteors: [boolean];
  /** Holz und Stein im Inventar */
  inventory: [number, number];
  toast: [string];
  /** Schwebender Text an Bildschirmposition (z. B. "+3 Holz") */
  popup: [string, number, number];
  /** Hack-Fortschritt 0..1 an Bildschirmposition; -1 = ausblenden */
  chop: [number, number, number];
}

const _a = new Vector3();
const _b = new Vector3();
const _c = new Vector3();
const _d = new Vector3();
const _quat = new Quaternion();
const _axis = new Vector3();
const DEBRIS_COLORS = [0x6b4a3a, 0x8a5a3a, 0x4a3a35, 0x9a7a5a, 0x5a5a62];
const SPARK_COLORS = [0xffe08a, 0xffa23a, 0xff6a1a, 0xffffff];
const SUIT_COLORS = [0xff7a45, 0xf3f6fb, 0x7dffd9];
const WOOD_CHIPS = [0x8a5a2b, 0xb98a56, 0x5a8f3a, 0x3f7a35];
const STONE_CHIPS = [0x8d95a3, 0xb5bcc9, 0x6c7587];
const PLAYER_RADIUS = 0.38;

/** Verschiebt eine Richtung `dir` um den Tangentenvektor `d` (Länge = Strecke auf dem Boden). */
function displaceOnSphere(dir: Vector3, d: Vector3, ground: number): void {
  const len = d.length();
  if (len < 1e-6) return;
  _axis.crossVectors(dir, d).normalize();
  _quat.setFromAxisAngle(_axis, len / ground);
  dir.applyQuaternion(_quat).normalize();
}

export class Game {
  readonly events = new Emitter<GameEvents>();
  state: GameState = 'menu';

  // Spielstand
  score = 0;
  lives: number = CONFIG.lives;
  round = 1;
  collectedInRound = 0;
  totalCrystals = 0;
  /** Reine Spielzeit in Sekunden (ohne Pausen) */
  playTime = 0;

  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  private readonly rig: CameraRig;
  private readonly planet: Planet;
  private readonly sky: Sky;
  private readonly fx = new GroundFx();
  private readonly player = new Player();
  private readonly crystals = new Crystals(9);
  private readonly meteors: Meteors;
  private readonly resources = new Resources();
  private readonly plates = new Plates(groundRadius(planetRadiusForRound(1)));
  private readonly debris: Particles;
  private readonly sparks: Particles;
  private readonly sun: DirectionalLight;
  private readonly governor: PerformanceGovernor;

  private rafId = 0;
  private lastTime = 0;
  private animTime = 0;
  private pendingSpawns: number[] = [];
  private meteorTimer = 3;
  private meteorsOn = true;
  private ambientTimer = 2;
  private wood = 0;
  private stone = 0;
  private chopNode: ResourceNode | null = null;
  private chopFxTimer = 0;
  private chopBarShown = false;
  private plateRnd = mulberry32(2024);

  constructor(
    canvas: HTMLCanvasElement,
    private readonly input: Input,
    private readonly audio: AudioManager,
  ) {
    const dpr = window.devicePixelRatio || 1;
    this.renderer = new WebGLRenderer({
      canvas,
      antialias: dpr < 2,
      powerPreference: 'high-performance',
    });
    const maxPr = Math.min(dpr, 2);
    this.renderer.setPixelRatio(maxPr);
    this.renderer.setClearColor(new Color(0x050816));
    this.governor = new PerformanceGovernor(maxPr, (pr) => {
      this.renderer.setPixelRatio(pr);
      this.sky.setPixelRatio(pr);
      this.resize();
    });

    this.planet = new Planet(planetRadiusForRound(1));
    this.sky = new Sky(maxPr);
    this.rig = new CameraRig(window.innerWidth / Math.max(1, window.innerHeight));
    this.meteors = new Meteors(this.fx);

    this.debris = new Particles(
      new DodecahedronGeometry(0.5, 0),
      new MeshLambertMaterial({ color: 0xffffff, flatShading: true }),
      240,
      15,
      0.35,
    );
    this.sparks = new Particles(new TetrahedronGeometry(0.5, 0), new MeshBasicMaterial({ color: 0xffffff }), 360, 5, 0);

    // Licht: Hemisphärenlicht + "Sonne", die der Kamera folgt (Spieler sieht den Planeten immer beleuchtet)
    const hemi = new HemisphereLight(0xb8d4ff, 0x4a3a78, 1.15);
    const ambient = new AmbientLight(0x404a70, 0.4);
    this.sun = new DirectionalLight(0xfff0dc, 2.3);
    this.scene.add(
      this.sky.group,
      this.planet.group,
      this.fx.mesh,
      this.player.root,
      this.resources.group,
      this.plates.group,
      this.crystals.group,
      this.meteors.group,
      this.debris.mesh,
      this.sparks.mesh,
      hemi,
      ambient,
      this.sun,
      this.sun.target,
    );

    this.player.floorAt = (up) => this.plates.floorAt(up, this.planet.ground);
    this.player.onJump = () => {
      this.audio.jump();
      this.burstDust(0.7);
    };
    this.player.onLand = (strength) => {
      this.audio.land();
      this.burstDust(0.8 + strength);
    };

    this.resize();
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('orientationchange', () => setTimeout(this.handleResize, 250));
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.pause();
    });
    window.addEventListener('blur', () => this.pause());

    this.enterMenuScene();
  }

  // ------------------------------------------------------------ Lifecycle

  run(): void {
    this.lastTime = performance.now();
    const loop = (now: number) => {
      this.rafId = requestAnimationFrame(loop);
      const raw = (now - this.lastTime) / 1000;
      this.lastTime = now;
      this.governor.sample(raw);
      this.step(clamp(raw, 0, 0.05));
    };
    this.rafId = requestAnimationFrame(loop);
  }

  dispose(): void {
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.handleResize);
    this.renderer.dispose();
  }

  start(): void {
    this.score = 0;
    this.lives = CONFIG.lives;
    this.round = 1;
    this.collectedInRound = 0;
    this.totalCrystals = 0;
    this.playTime = 0;
    this.meteorTimer = 3.2;

    this.clearWorld();
    this.planet.setRadius(planetRadiusForRound(1));
    const startDir = this.findStartDirection();
    this.createStartPlates(startDir);
    this.player.reset(startDir);
    this.input.reset();
    this.input.clearJumpBuffer();

    this.wood = 0;
    this.stone = 0;
    this.pendingSpawns = [];
    const want = activeCrystals(1);
    for (let i = 0; i < want; i++) this.pendingSpawns.push(0.25 + i * 0.18);

    this.setState('playing');
    this.rig.setMode('game');
    this.rig.snap(this.player, this.planet.radius, this.planet.ground);
    this.audio.setMusic(true);
    this.audio.setMusicLevel(0);
    this.events.emit('score', this.score);
    this.events.emit('inventory', this.wood, this.stone);
    this.events.emit('plates', this.plates.extra);
    this.events.emit('lives', this.lives, false);
    this.events.emit('round', this.round, false);
    this.events.emit('progress', this.collectedInRound, crystalsForRound(this.round));
  }

  get meteorsEnabled(): boolean {
    return this.meteorsOn;
  }

  /** Meteoriten ein-/ausschalten (Aus = friedlicher Bau-Modus). Nur außerhalb einer laufenden Partie sinnvoll. */
  setMeteors(on: boolean): void {
    if (this.meteorsOn === on) return;
    this.meteorsOn = on;
    this.events.emit('meteors', on);
  }

  get view(): ViewId {
    return this.rig.getView();
  }

  setView(view: ViewId): void {
    if (this.rig.getView() === view) return;
    this.rig.setView(view);
    this.events.emit('view', view);
  }

  cycleView(): void {
    const next = VIEWS[(VIEWS.indexOf(this.rig.getView()) + 1) % VIEWS.length];
    this.setView(next);
  }

  pause(): void {
    if (this.state !== 'playing') return;
    this.input.reset();
    this.setState('paused');
  }

  resume(): void {
    if (this.state !== 'paused') return;
    this.input.reset();
    this.setState('playing');
  }

  returnToMenu(): void {
    this.enterMenuScene();
  }

  // ------------------------------------------------------------ Main loop

  private step(dt: number): void {
    this.animTime += dt;
    this.sky.update(dt);

    switch (this.state) {
      case 'playing':
        this.updatePlaying(dt);
        break;
      case 'paused':
        break;
      case 'menu':
      case 'gameover':
        this.updateAttract(dt);
        break;
    }

    this.updateLight();
    this.renderer.render(this.scene, this.rig.camera);
  }

  private updatePlaying(dt: number): void {
    this.input.poll();
    this.playTime += dt;
    this.planet.update(dt);
    const ground = this.planet.ground;

    this.player.update(dt, this.input, ground);
    this.resolveCollisions(ground);
    this.keepOnPlates(ground);
    this.updateChopping(dt, ground);
    this.plates.update(dt, ground);
    this.resources.update(dt, ground, this.plates.topOffset(ground));
    this.updateGhost(ground);
    this.updateCrystals(dt, ground);
    if (this.meteorsOn) this.updateMeteorSpawning(dt);
    this.meteors.update(dt, ground, (e) => this.handleImpact(e, true));
    this.player.hideBody = this.rig.getView() === 'first';

    this.debris.update(dt, ground);
    this.sparks.update(dt, ground);
    this.fx.update(dt, ground, this.planet.radius);
    this.updateShadow(ground);
    this.crystals.update(dt, this.animTime, ground);
    this.audio.updateMusic(dt);

    const speedN = this.player.vel.length() / CONFIG.player.maxSpeed;
    this.rig.update(dt, this.player, this.planet.radius, ground, speedN);
  }

  /** Menü & Game-Over: Welt lebt weiter, Kamera kreist. */
  private updateAttract(dt: number): void {
    const ground = this.planet.ground;
    this.planet.update(dt);
    this.player.hideBody = false;
    if (this.state === 'menu') this.player.idle(dt, ground);
    this.ambientTimer -= dt;
    if (this.ambientTimer <= 0 && this.meteorsOn) {
      this.ambientTimer = 1.8 + Math.random() * 1.8;
      randomUnitVector(_a);
      this.meteors.spawn(_a, 2.0, meteorBlastRadius(2));
    }
    this.plates.update(dt, ground);
    this.resources.update(dt, ground, this.plates.topOffset(ground));
    this.plates.setGhost(null, 'ok');
    this.meteors.update(dt, ground, (e) => this.handleImpact(e, false));
    this.debris.update(dt, ground);
    this.sparks.update(dt, ground);
    this.fx.update(dt, ground, this.planet.radius);
    if (this.state === 'menu') this.updateShadow(ground);
    else this.fx.hideShadow();
    this.crystals.update(dt, this.animTime, ground);
    this.audio.updateMusic(dt);
    this.rig.update(dt, this.player, this.planet.radius, ground, 0);
  }

  private updateShadow(ground: number): void {
    const h = this.player.height;
    const scale = 1 / (1 + h * 0.35);
    this.fx.setShadow(this.player.up, 0.75 * scale + 0.1, this.player.root.visible || this.state !== 'playing' ? 0.9 * scale : 0.4);
    void ground;
  }

  private updateLight(): void {
    const cam = this.rig.camera;
    // Sonne seitlich/oberhalb der Kamera, zielt auf den Spieler
    _a.setFromMatrixColumn(cam.matrixWorld, 0); // Kamera-rechts
    _b.setFromMatrixColumn(cam.matrixWorld, 1); // Kamera-oben
    this.sun.position
      .copy(cam.position)
      .addScaledVector(_a, -24)
      .addScaledVector(_b, 34);
    this.sun.target.position.copy(this.player.root.position);
    this.sun.target.updateMatrixWorld();
  }

  // ------------------------------------------------------------ Kristalle

  private updateCrystals(dt: number, ground: number): void {
    // Spawns abarbeiten
    for (let i = this.pendingSpawns.length - 1; i >= 0; i--) {
      this.pendingSpawns[i] -= dt;
      if (this.pendingSpawns[i] <= 0) {
        this.pendingSpawns.splice(i, 1);
        this.spawnCrystal(ground);
      }
    }
    // Auffüllen, falls weniger aktiv als gewünscht (z. B. nach Rundenwechsel)
    const want = activeCrystals(this.round);
    while (this.crystals.activeCount + this.pendingSpawns.length < want) {
      this.pendingSpawns.push(0.4 + this.pendingSpawns.length * 0.25);
    }

    // Einsammeln: Abstand Spielermitte <-> Kristallkern
    _a.copy(this.player.up).multiplyScalar(ground + this.player.height + 0.85);
    const pr = CONFIG.crystal.pickupRadius;
    for (const it of this.crystals.items) {
      if (!it.active || it.age < 0.25) continue;
      _b.copy(it.dir).multiplyScalar(ground + CONFIG.crystal.hoverHeight);
      if (_a.distanceToSquared(_b) <= pr * pr) this.collectCrystal(it, ground);
    }
  }

  private spawnCrystal(ground: number): void {
    const minPlayer = CONFIG.crystal.minDistanceFromPlayer / ground;
    const minBetween = CONFIG.crystal.minDistanceBetween / ground;
    const list = this.plates.list;
    if (list.length === 0) return;
    const dir = new Vector3();
    let best: Vector3 | null = null;
    let fallback: Vector3 | null = null;
    for (let tries = 0; tries < 40; tries++) {
      const plate = list[Math.floor(Math.random() * list.length)];
      if (plate.age < 1 || !this.plates.randomPoint(plate, Math.random, 0.9, dir)) continue;
      let ok = true;
      this.resources.forEachSolid((nd, radius) => {
        if (angleBetween(dir, nd) * ground < radius + 0.8) ok = false;
      });
      if (!ok) continue;
      for (const it of this.crystals.items) {
        if (it.active && angleBetween(dir, it.dir) < minBetween * 0.6) ok = false;
      }
      if (!ok) continue;
      this.meteors.forEachActive((md, radius) => {
        if (angleBetween(dir, md) < (radius + 1.5) / ground) ok = false;
      });
      if (!ok) continue;
      fallback = fallback ?? dir.clone();
      if (angleBetween(dir, this.player.up) < minPlayer) continue; // zu nah beim Spieler
      best = dir.clone();
      break;
    }
    const spot = best ?? fallback;
    if (spot) this.crystals.spawn(spot);
  }

  private collectCrystal(it: ReturnType<Crystals['spawn']> & object, ground: number): void {
    const pos = _b.copy(it.dir).multiplyScalar(ground + CONFIG.crystal.hoverHeight).clone();
    this.sparks.burst(pos, it.dir, 16, 7.5, 1.4, [0.16, 0.34], [0.35, 0.75], [it.color, 0xffffff]);
    this.crystals.collect(it);
    this.audio.crystal();

    this.score += crystalPoints(this.round);
    this.collectedInRound++;
    this.totalCrystals++;
    this.events.emit('score', this.score);
    this.events.emit('progress', this.collectedInRound, crystalsForRound(this.round));

    this.pendingSpawns.push(CONFIG.crystal.respawnDelay);
    if (this.collectedInRound >= crystalsForRound(this.round)) this.completeRound();
  }

  private completeRound(): void {
    this.round++;
    this.collectedInRound = 0;
    const target = planetRadiusForRound(this.round);
    if (target > this.planet.radius + 0.01) this.planet.growTowards(target);
    this.meteorTimer = Math.max(this.meteorTimer, CONFIG.planet.growDuration + 0.8);
    this.audio.roundUp();
    this.audio.setMusicLevel(this.round - 1);
    this.rig.shake(0.35);
    // Konfetti aus Funken um den Spieler
    _a.copy(this.player.up).multiplyScalar(this.planet.ground + 1);
    this.sparks.burst(_a, this.player.up, 40, 9, 2.2, [0.15, 0.3], [0.7, 1.3], [0x38e8ff, 0xff5ad9, 0xffe14a, 0x7dff6a]);
    this.events.emit('round', this.round, true);
    this.events.emit('progress', this.collectedInRound, crystalsForRound(this.round));
  }

  // ------------------------------------------------------------ Ressourcen & Bauen

  /** Schiebt den Spieler aus Bäumen und Felsen heraus. */
  private resolveCollisions(ground: number): void {
    const p = this.player;
    this.resources.forEachSolid((dir, radius, kind) => {
      if (kind === 'rock' && p.height > 1.0) return; // über Felsen kann man springen
      this.pushOut(dir, radius + PLAYER_RADIUS, ground);
    });
  }

  private pushOut(dir: Vector3, minDist: number, ground: number): void {
    const p = this.player;
    const d = p.up.distanceTo(dir) * ground;
    if (d >= minDist) return;
    _a.copy(p.up).sub(dir);
    _a.addScaledVector(p.up, -_a.dot(p.up));
    if (_a.lengthSq() < 1e-8) _a.copy(p.heading);
    else _a.normalize();
    const vn = p.vel.dot(_a);
    if (vn < 0) p.vel.addScaledVector(_a, -vn);
    p.nudge(_a.multiplyScalar(minDist - d), ground);
  }

  /** Automatisches Hacken: Spieler steht nah genug an einem Baum/Felsen. */
  private updateChopping(dt: number, ground: number): void {
    const p = this.player;
    let target: ResourceNode | null = null;
    if (p.grounded && p.vel.length() < BUILD.chopMaxSpeed) {
      target = this.resources.nearest(p.up, ground, BUILD.chopRange);
    }
    if (target !== this.chopNode) {
      this.chopNode = target;
      this.chopFxTimer = 0;
    }
    p.chopping = target !== null;

    if (!target) {
      if (this.chopBarShown) {
        this.chopBarShown = false;
        this.events.emit('chop', -1, 0, 0);
      }
      return;
    }

    const isTree = target.kind === 'tree';
    const time = isTree ? BUILD.tree.chopTime : BUILD.rock.chopTime;
    p.faceToward(target.dir, dt);
    this.resources.hit(target, dt / time);

    // Schlag-Effekte im Takt der Axt
    this.chopFxTimer -= dt;
    if (this.chopFxTimer <= 0) {
      this.chopFxTimer = 0.285;
      this.audio.chop();
      _a.copy(target.dir).multiplyScalar(ground + (isTree ? 0.9 : 0.6));
      this.debris.burst(_a, target.dir, 4, 4.2, 1.4, [0.1, 0.2], [0.35, 0.7], isTree ? WOOD_CHIPS : STONE_CHIPS);
      this.rig.shake(0.03);
    }

    const pos = this.projectToScreen(target.dir, isTree ? 2.2 : 1.6, ground);
    this.chopBarShown = true;
    this.events.emit('chop', target.progress, pos.x, pos.y);

    if (target.progress >= 1) {
      const { kind, amount } = this.resources.harvest(target);
      if (kind === 'tree') this.wood += amount;
      else this.stone += amount;
      this.events.emit('inventory', this.wood, this.stone);
      this.events.emit('popup', kind === 'tree' ? `+${amount} Holz` : `+${amount} Stein`, pos.x, pos.y);
      this.audio.harvest(kind === 'tree');
      this.rig.shake(0.1);
      _a.copy(target.dir).multiplyScalar(ground + 0.8);
      this.debris.burst(_a, target.dir, 16, 7, 1.6, [0.15, 0.35], [0.5, 1.0], kind === 'tree' ? WOOD_CHIPS : STONE_CHIPS);
      this.chopNode = null;
      this.chopBarShown = false;
      this.events.emit('chop', -1, 0, 0);
    }
  }

  /** Hält den Spieler auf den Platten: Wasser ist tabu (Landung im Wasser = Platsch). */
  private keepOnPlates(ground: number): void {
    const p = this.player;
    if (!p.grounded || p.height > 0.4) return;
    if (!this.plates.correct(p.up, _d)) return;
    // Verschiebung entlang der Oberfläche zur nächsten Plattenstelle
    _a.copy(_d).addScaledVector(p.up, -_d.dot(p.up));
    const len = _a.length();
    if (len < 1e-7) return;
    const dist = angleBetween(p.up, _d) * ground;
    _a.normalize();
    // nach außen gerichtete Geschwindigkeit entfernen
    const vOut = -p.vel.dot(_a);
    if (vOut > 0) p.vel.addScaledVector(_a, vOut);
    p.nudge(_a.multiplyScalar(dist), ground);
    if (dist > 0.6 && this.splashCooldown <= 0) {
      this.splashCooldown = 0.8;
      this.splash(p.up, ground);
    }
  }

  private splashCooldown = 0;

  private splash(dir: Vector3, ground: number): void {
    _b.copy(dir).multiplyScalar(ground + 0.1);
    this.debris.burst(_b, dir, 16, 5, 1.6, [0.25, 0.5], [0.4, 0.9], [0x7fd0ff, 0xbfe9ff, 0xffffff]);
    this.audio.splash();
  }

  /** Zeigt die Vorschau der nächsten Platte (freier Platz in Blickrichtung). */
  private updateGhost(ground: number): void {
    this.splashCooldown = Math.max(0, this.splashCooldown - 1 / 60);
    const slot = this.plates.isFull ? null : this.plates.bestSlot(this.player.up, this.player.facing, ground);
    const extra = this.plates.extra;
    let affordable = false;
    for (const type of Object.keys(BUILD.recipes) as PlateType[]) {
      if (!plateUnlocked(type, extra)) continue;
      const c = plateCost(type, extra);
      if (this.wood >= c.wood && this.stone >= c.stone) affordable = true;
    }
    this.plates.setGhost(slot, affordable ? 'ok' : 'poor');
  }

  /** Kauft eine Platte auf dem freien Platz in Blickrichtung des Spielers. */
  buildPlate(type: PlateType): void {
    if (this.state !== 'playing') return;
    const extra = this.plates.extra;
    if (!plateUnlocked(type, extra)) {
      this.audio.deny();
      this.events.emit('toast', `${BUILD.recipes[type].label}: ab ${BUILD.recipes[type].unlockAt} gekauften Platten`);
      return;
    }
    const cost = plateCost(type, extra);
    if (this.wood < cost.wood || this.stone < cost.stone) {
      this.audio.deny();
      this.events.emit('toast', 'Nicht genug Ressourcen');
      return;
    }
    if (this.plates.isFull) {
      this.audio.deny();
      this.events.emit('toast', 'Der Ozean ist voll – mehr Platten gehen nicht');
      return;
    }
    const ground = this.planet.ground;
    const slot = this.plates.bestSlot(this.player.up, this.player.facing, ground);
    if (!slot) {
      this.audio.deny();
      this.events.emit('toast', 'Zu weit weg – lauf näher an den Rand');
      return;
    }
    const plate = this.plates.add(type, slot.dir, slot.axis);
    this.wood -= cost.wood;
    this.stone -= cost.stone;
    this.populatePlate(plate, true);
    this.events.emit('inventory', this.wood, this.stone);
    this.events.emit('plates', this.plates.extra);
    this.audio.build();
    _b.copy(plate.dir).multiplyScalar(ground + 0.2);
    this.splash(plate.dir, ground);
    this.debris.burst(_b, plate.dir, 12, 5, 1.8, [0.12, 0.28], [0.4, 0.8], type === 'stone' || type === 'rock' ? STONE_CHIPS : WOOD_CHIPS);
    this.sparks.burst(_b, plate.dir, 10, 4, 1.8, [0.1, 0.2], [0.4, 0.8], [0xffe14a, 0xffffff]);
  }

  /** Setzt Bäume bzw. Felsen auf eine neue Platte. */
  private populatePlate(plate: ReturnType<Plates['add']>, animate: boolean): void {
    if (plate.kind === 'start') return;
    const recipe = BUILD.recipes[plate.kind];
    this.scatter(plate, 'tree', recipe.trees, animate);
    this.scatter(plate, 'rock', recipe.rocks, animate);
  }

  private scatter(plate: ReturnType<Plates['add']>, kind: 'tree' | 'rock', count: number, animate: boolean): void {
    const ground = this.planet.ground;
    const dir = new Vector3();
    const centerClear = kind === 'tree' ? 1.6 : 2.0;
    for (let i = 0; i < count; i++) {
      for (let tries = 0; tries < 40; tries++) {
        if (!this.plates.randomPoint(plate, this.plateRnd, 1.1, dir)) continue;
        if (plate.kind === 'start' && angleBetween(dir, plate.dir) * ground < centerClear) continue;
        let ok = true;
        this.resources.forEachSolid((nd, radius) => {
          if (angleBetween(dir, nd) * ground < radius + 1.5) ok = false;
        });
        if (!ok) continue;
        this.resources.add(kind, plate.id, dir, !animate);
        break;
      }
    }
  }

  /** Drei Startplatten mit ein paar Bäumen. */
  private createStartPlates(center: Vector3): void {
    this.plateRnd = mulberry32(((center.x * 1000) | 0) ^ 0x5bd1e995);
    const plates = this.plates.addStart(center, tangentFor(center, this.plateRnd));
    // Bäume gleichmäßig auf die Startplatten verteilen (nicht in die Mitte des Spielers)
    const per = Math.ceil(BUILD.plate.startTrees / plates.length);
    let left = BUILD.plate.startTrees;
    for (const pl of plates) {
      const n = Math.min(per, left);
      this.scatter(pl, 'tree', n, false);
      left -= n;
    }
  }

  private projectToScreen(dir: Vector3, height: number, ground: number): { x: number; y: number } {
    _c.copy(dir).multiplyScalar(ground + height).project(this.rig.camera);
    return { x: (_c.x * 0.5 + 0.5) * window.innerWidth, y: (-_c.y * 0.5 + 0.5) * window.innerHeight };
  }

  // ------------------------------------------------------------ Meteoriten

  private updateMeteorSpawning(dt: number): void {
    this.meteorTimer -= dt;
    if (this.meteorTimer > 0) return;
    const round = this.round;
    const interval = meteorInterval(round);
    this.meteorTimer = interval * (0.7 + Math.random() * 0.6);
    this.spawnMeteor(round);
  }

  private spawnMeteor(round: number): void {
    const ground = this.planet.ground;
    const warn = meteorWarnTime(round);
    const radius = meteorBlastRadius(round);
    const dir = _c;
    if (Math.random() < meteorAimChance(round)) {
      // Zielt in die Nähe des Spielers (mit leichtem Vorhalt)
      dir.copy(this.player.up);
      _a.copy(this.player.vel).multiplyScalar(warn * 0.45);
      // Zufälliger Versatz in der Tangentialebene
      _b.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5);
      _b.addScaledVector(this.player.up, -_b.dot(this.player.up));
      if (_b.lengthSq() > 1e-6) _a.addScaledVector(_b.normalize(), Math.random() * radius * 1.6);
      displaceOnSphere(dir, _a, ground);
    } else if (this.plates.count > 0 && Math.random() < 0.7) {
      // Einschläge landen meist auf den Platten (dort ist ja etwas zu zerstören)
      const plate = this.plates.list[Math.floor(Math.random() * this.plates.count)];
      if (!this.plates.randomPoint(plate, Math.random, 0, dir)) dir.copy(plate.dir);
    } else {
      randomUnitVector(dir);
    }
    this.meteors.spawn(dir, warn, radius);
    this.audio.warning();
  }

  private handleImpact(e: ImpactEvent, harmful: boolean): void {
    const ground = this.planet.ground;
    _a.copy(e.dir).multiplyScalar(ground);
    this.fx.addCrater(e.dir, e.radius);
    this.fx.addShockwave(e.dir, e.radius);
    this.debris.burst(_a, e.dir, 26, 11, 1.0, [0.22, 0.6], [0.9, 1.8], DEBRIS_COLORS);
    this.sparks.burst(_a, e.dir, 34, 17, 1.3, [0.14, 0.36], [0.35, 0.9], SPARK_COLORS);

    // Platten im Einschlagsbereich nehmen Schaden oder gehen unter
    if (this.plates.count > 0) {
      const { destroyed, hit } = this.plates.damageNear(e.dir, e.radius / ground);
      for (const p of destroyed) {
        this.resources.removeByPlate(p.id);
        _b.copy(p.dir).multiplyScalar(ground + 0.3);
        this.debris.burst(_b, p.dir, 26, 9, 1.6, [0.2, 0.55], [0.8, 1.6], p.kind === 'wood' ? WOOD_CHIPS : STONE_CHIPS);
        this.splash(p.dir, ground);
        this.audio.platformBreak();
      }
      if (destroyed.length > 0) {
        this.events.emit('plates', this.plates.extra);
        this.events.emit('toast', destroyed.length > 1 ? 'Platten zerstört!' : 'Eine Platte ist untergegangen!');
      }
      if (hit.length > 0) this.audio.chop();
    }

    const dist = angleBetween(this.player.up, e.dir) * ground;
    const proximity = clamp(1 - dist / 32, 0, 1);
    this.audio.impact(proximity);
    this.rig.shake(0.1 + 0.55 * proximity);

    if (!harmful) return;
    const hit = dist < e.radius + 0.5 && this.player.height < CONFIG.player.dodgeHeight;
    if (hit && this.player.invulnerable <= 0) this.damagePlayer();
  }

  private damagePlayer(): void {
    this.lives--;
    this.player.hurt();
    this.audio.hurt();
    this.rig.shake(0.6);
    this.events.emit('lives', this.lives, true);
    if (this.lives <= 0) this.gameOver();
  }

  private gameOver(): void {
    this.player.root.visible = false;
    _a.copy(this.player.up).multiplyScalar(this.planet.ground + 0.9);
    this.sparks.burst(_a, this.player.up, 46, 10, 2.4, [0.16, 0.34], [0.8, 1.5], SUIT_COLORS);
    this.audio.gameOver();
    this.audio.setMusic(false);
    this.fx.hideShadow();
    this.rig.setMode('overview');
    this.input.reset();
    this.ambientTimer = 2.5;
    this.setState('gameover');
    this.events.emit('gameover', {
      score: this.score,
      round: this.round,
      durationMs: Math.round(this.playTime * 1000),
      crystals: this.totalCrystals,
    });
  }

  // ------------------------------------------------------------ Hilfen

  private burstDust(strength: number): void {
    _a.copy(this.player.up).multiplyScalar(this.planet.ground + 0.1);
    this.debris.burst(_a, this.player.up, Math.round(4 * strength), 3.2, 1.7, [0.1, 0.2], [0.3, 0.55], [0xcfd8c0, 0xb8c4a8]);
  }

  private clearWorld(): void {
    this.meteors.clear();
    this.fx.clear();
    this.crystals.clear();
    this.debris.clear();
    this.sparks.clear();
    this.resources.clear();
    this.plates.clear();
    this.pendingSpawns = [];
    this.chopNode = null;
    this.player.chopping = false;
  }

  private enterMenuScene(): void {
    this.clearWorld();
    this.planet.setRadius(planetRadiusForRound(1));
    const startDir = this.findStartDirection();
    this.createStartPlates(startDir);
    this.player.reset(startDir);
    this.rig.setMode('overview');
    this.rig.snap(this.player, this.planet.radius, this.planet.ground);
    // Ein paar Kristalle als Deko im Menü
    for (let i = 0; i < 3; i++) this.spawnCrystal(this.planet.ground);
    this.ambientTimer = 1.2;
    this.audio.setMusic(true);
    this.audio.setMusicLevel(0);
    this.setState('menu');
  }

  private findStartDirection(): Vector3 {
    const dir = new Vector3();
    for (let i = 0; i < 100; i++) {
      randomUnitVector(dir);
      if (Math.abs(dir.y) < 0.6) return dir; // nicht an den Polen (Kamera/Hex-Gitter)
    }
    return dir.set(0.3, 0.2, 0.93).normalize();
  }

  private setState(state: GameState): void {
    if (this.state === state) return;
    this.state = state;
    this.events.emit('state', state);
  }

  private handleResize = (): void => this.resize();

  private resize(): void {
    const w = window.innerWidth;
    const h = Math.max(1, window.innerHeight);
    this.renderer.setSize(w, h, false);
    this.rig.setAspect(w / h);
  }
}
