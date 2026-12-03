import {
  AmbientLight,
  Color,
  DirectionalLight,
  AdditiveBlending,
  DodecahedronGeometry,
  Mesh,
  Ray,
  Sphere,
  SphereGeometry,
  HemisphereLight,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Scene,
  TetrahedronGeometry,
  Vector3,
  WebGLRenderer,
} from 'three';
import { GroundFx } from '../entities/GroundFx';
import { Meteors, type ImpactEvent } from '../entities/Meteors';
import { Particles } from '../entities/Particles';
import { Animals, type Animal } from '../entities/Animals';
import { Plates, tangentFor, type PlateFrame } from '../entities/Plates';
import { VIEWS, type ViewId } from './settings';
import { Resources, type ResourceNode } from '../entities/Resources';
import { Planet } from '../entities/Planet';
import { Player } from '../entities/Player';
import { Sky } from '../entities/Sky';
import type { AudioManager } from './AudioManager';
import { CameraRig } from './CameraRig';
import {
  ANIMALS,
  ANIMAL_KINDS,
  BUILD,
  CONFIG,
  PLANET,
  type AnimalKind,
  animalSellValue,
  TOOLS,
  TOOL_DEFS,
  TOOL_IDS,
  type PlateType,
  type ToolId,
  type ToolLevels,
  defaultToolLevels,
  plateCost,
  planetRadius,
  planetUpgradeCost,
  plateUnlocked,
  toolBonus,
  toolTime,
  toolUpgradeCost,
  toolValue,
} from './config';
import { type SaveData, type SaveInfo, clearSave, loadSave, num, saveInfo, vec, writeSave } from './save';
import { Emitter } from './Emitter';
import type { RemoteCommand } from './commands';
import type { Input } from './Input';
import { PerformanceGovernor } from './PerformanceGovernor';
import { angleBetween, clamp, groundRadius, mulberry32, randomUnitVector } from './sphere';

export type GameState = 'menu' | 'playing' | 'paused';

export interface GameEvents {
  state: [GameState];
  /** Anzahl gekaufter Platten (schaltet Platten-Typen frei und verändert die Preise) */
  plates: [number];
  /** Perspektive gewechselt */
  view: [ViewId];
  /** Meteoriten an (true) oder aus (false, Standard) */
  meteors: [boolean];
  /** Holz und Stein im Inventar */
  inventory: [number, number];
  toast: [string];
  /** Schwebender Text an Bildschirmposition (z. B. "+3 Holz") */
  popup: [string, number, number];
  /** Upgrade-Stufen aller Werkzeuge */
  tools: [ToolLevels];
  /** Tiere: Anzahl je Art, belegte und verfügbare Tierplätze */
  animals: [Record<AnimalKind, number>, number, number];
  /** Planetengröße (Stufe), ob sich der Planet vergrößern lässt, Belegung in Prozent und Anzahl freier Plätze */
  planet: [number, boolean, number, number];
  /** Abbau-Modus an/aus (Platte ist rot markiert, nochmal drücken entfernt sie) */
  removeMode: [boolean];
  /** Schild am Abbau-Ziel: Text und Bildschirmposition (leerer Text = ausblenden) */
  removeTag: [string, number, number];
  /** Hack-Fortschritt 0..1 an Bildschirmposition; -1 = ausblenden */
  chop: [number, number, number];
  /** Uhrzeit ("14:30") und ob gerade Tag ist */
  clock: [string, boolean];
  /** Besuch einer fremden Insel beginnt (Name, Admin-Bearbeitung?) bzw. endet (null) */
  visit: [string | null, boolean];
  /** Der eigene Spielstand wurde gespeichert (für den Cloud-Abgleich) */
  saved: [SaveData];
}

/** own = eigene Partie, visit = fremde Insel nur ansehen, edit = Admin bearbeitet eine fremde Insel */
type PlayMode = 'own' | 'visit' | 'edit';

const _a = new Vector3();
const _b = new Vector3();
const _c = new Vector3();
const _d = new Vector3();
const DEBRIS_COLORS = [0x6b4a3a, 0x8a5a3a, 0x4a3a35, 0x9a7a5a, 0x5a5a62];
const SPARK_COLORS = [0xffe08a, 0xffa23a, 0xff6a1a, 0xffffff];
const WOOD_CHIPS = [0x8a5a2b, 0xb98a56, 0x5a8f3a, 0x3f7a35];
const STONE_CHIPS = [0x8d95a3, 0xb5bcc9, 0x6c7587];
const PLAYER_RADIUS = 0.38;
/** Sekunden zwischen zwei automatischen Speicherungen */
const SAVE_INTERVAL = 8;
/** Sekunden, nach denen der Abbau-Modus ohne Eingabe endet */
const REMOVE_TIMEOUT = 15;
const _sunWhite = new Color(0xfff0dc);
const _hemiDay = new Color(0xb8d4ff);
const _hemiGround = new Color(0x5a4a88);

function smoothstep(a: number, b: number, x: number): number {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

export class Game {
  readonly events = new Emitter<GameEvents>();
  state: GameState = 'menu';

  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  private readonly rig: CameraRig;
  private readonly planet: Planet;
  private readonly sky: Sky;
  private readonly fx = new GroundFx();
  private readonly player = new Player();
  private readonly meteors: Meteors;
  private readonly resources = new Resources();
  private readonly animals = new Animals();
  private readonly plates = new Plates(groundRadius(CONFIG.planet.radius));
  private readonly debris: Particles;
  private readonly sparks: Particles;
  private readonly sun: DirectionalLight;
  private readonly governor: PerformanceGovernor;

  private rafId = 0;
  private lastTime = 0;
  private animTime = 0;
  private meteorTimer = 3;
  private meteorsOn = false;
  private ambientTimer = 2;
  private wood = 0;
  private stone = 0;
  private chopNode: ResourceNode | null = null;
  private chopFxTimer = 0;
  private chopBarShown = false;
  private plateRnd = mulberry32(2024);
  private seedTimer: number = BUILD.seeding.interval;
  /** Läuft gerade eine echte Partie (kein Menü-Hintergrund)? Nur dann wird gespeichert. */
  private worldActive = false;
  private toolLevels: ToolLevels = defaultToolLevels();
  private planetLevel = 0;
  private lastFull = false;
  private lastFree = -1;
  private saveTimer = SAVE_INTERVAL;
  private removeMode = false;
  private removeTimer = 0;
  private removeTarget: ReturnType<Plates['add']> | null = null;
  private mode: PlayMode = 'own';
  /** Eigene Partie, solange man eine fremde Insel besucht (damit „Zurück“ dort weitermacht) */
  private ownBackup: SaveData | null = null;
  private ownWasPaused = false;
  /** Ausgangsstand der bearbeiteten Insel (Position, Vorräte, Werkzeuge bleiben beim Speichern unverändert) */
  private editBase: SaveData | null = null;
  /** Von Hand gewählte Platte (Tippen/Klicken, Durchschalten); hat Vorrang vor der automatischen Wahl */
  private removePick: ReturnType<Plates['add']> | null = null;
  private removeTagText = '';
  private readonly pickRay = new Ray();
  private readonly pickSphere = new Sphere();

  // Tag und Nacht
  private readonly moon: DirectionalLight;
  private readonly hemi: HemisphereLight;
  private readonly sunBall: Mesh;
  private readonly sunGlow: Mesh;
  private readonly moonBall: Mesh;
  /** Uhrzeit in Stunden (0..24); um 12 Uhr steht die Sonne im Zenit über der Startinsel */
  private dayTime: number = CONFIG.day.startHour;
  private readonly home = new Vector3(0, 0, 1);
  private readonly homeTangent = new Vector3(1, 0, 0);
  private readonly sunDir = new Vector3(0, 1, 0);
  private lastClock = '';
  private clockTimer = 0;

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

    this.planet = new Planet(CONFIG.planet.radius);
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

    // Licht: Sonne und Mond kreisen um den Planeten (Tag-und-Nacht-Zyklus), dazu Himmelslicht
    this.hemi = new HemisphereLight(0xb8d4ff, 0x4a3a78, 1.15);
    const ambient = new AmbientLight(0x404a70, 0.4);
    this.sun = new DirectionalLight(0xfff0dc, 2.3);
    this.moon = new DirectionalLight(0x7f96e0, 0);
    this.sunBall = new Mesh(new SphereGeometry(16, 20, 14), new MeshBasicMaterial({ color: 0xfff3c4, fog: false }));
    this.sunGlow = new Mesh(
      new SphereGeometry(34, 20, 14),
      new MeshBasicMaterial({ color: 0xffc46a, transparent: true, opacity: 0.2, depthWrite: false, blending: AdditiveBlending }),
    );
    this.moonBall = new Mesh(new SphereGeometry(8, 16, 12), new MeshBasicMaterial({ color: 0xc9d4ea }));
    this.scene.add(
      this.sky.group,
      this.planet.group,
      this.fx.mesh,
      this.player.root,
      this.resources.group,
      this.animals.group,
      this.plates.group,
      this.meteors.group,
      this.debris.mesh,
      this.sparks.mesh,
      this.sunBall,
      this.sunGlow,
      this.moonBall,
      this.hemi,
      ambient,
      this.sun,
      this.sun.target,
      this.moon,
      this.moon.target,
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
    window.addEventListener('pagehide', () => this.saveGame());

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

  /** Neues Spiel (ein vorhandener Spielstand wird überschrieben). */
  start(): void {
    clearSave();
    this.meteorTimer = 3.2;
    this.seedTimer = BUILD.seeding.interval;
    this.dayTime = CONFIG.day.startHour;

    this.clearWorld();
    this.applyPlanetLevel(0);
    const startDir = this.findStartDirection();
    this.createStartPlates(startDir);
    this.player.reset(startDir);
    this.wood = 0;
    this.stone = 0;
    this.toolLevels = defaultToolLevels();
    this.beginPlay();
  }

  /** Gibt es einen gespeicherten Spielstand? */
  savedInfo(): SaveInfo | null {
    return saveInfo();
  }

  /** Spielt den gespeicherten Stand weiter. Gibt false zurück, wenn keiner da (oder er unbrauchbar) ist. */
  continueGame(): boolean {
    const data = loadSave();
    if (!data) return false;
    try {
      this.restore(data);
    } catch (err) {
      console.error('Spielstand konnte nicht geladen werden:', err);
      clearSave();
      this.enterMenuScene();
      return false;
    }
    this.beginPlay();
    return true;
  }

  private beginPlay(): void {
    this.input.reset();
    this.input.clearJumpBuffer();
    this.worldActive = true;
    this.saveTimer = SAVE_INTERVAL;
    this.setState('playing');
    this.rig.setMode('game');
    this.rig.snap(this.player, this.planet.radius, this.planet.ground);
    this.audio.setMusic(true);
    this.applyTools();
    this.events.emit('inventory', this.wood, this.stone);
    this.notifyPlates();
    this.events.emit('tools', { ...this.toolLevels });
    this.lastFull = false;
    this.lastFree = -1;
    this.events.emit('planet', this.planetLevel, false, 0, 0);
    this.updateLight(0);
    this.saveGame();
  }

  private restore(d: SaveData): void {
    this.clearWorld();
    this.applyPlanetLevel(Math.round(d.planet ?? 0));
    this.meteorTimer = 3.2;
    this.seedTimer = BUILD.seeding.interval;
    this.setHome(new Vector3(...d.home).normalize());
    this.dayTime = ((d.dayTime % 24) + 24) % 24;
    this.wood = clamp(Math.round(d.wood), 0, 99999);
    this.stone = clamp(Math.round(d.stone), 0, 99999);
    this.toolLevels = defaultToolLevels();
    for (const id of TOOL_IDS) this.toolLevels[id] = clamp(Math.round(d.tools?.[id] ?? 1), 1, TOOLS.maxLevel);

    const ids = new Map<number, number>();
    for (const sp of d.plates) {
      const plate = this.plates.add(sp.kind, new Vector3(...sp.dir), new Vector3(...sp.axis), true);
      if (sp.kind !== 'start' && sp.hp > 0) plate.hp = Math.min(sp.hp, plate.maxHp);
      if (sp.kind !== 'start') {
        // Ältere Stände kennen den Kaufpreis nicht: Grundpreis des Rezepts erstatten
        const base = BUILD.recipes[sp.kind];
        plate.paid = sp.paid ? { wood: Math.max(0, Math.round(sp.paid.wood)), stone: Math.max(0, Math.round(sp.paid.stone)) } : { wood: base.wood, stone: base.stone };
      }
      ids.set(sp.id, plate.id);
    }
    for (const sn of d.nodes) {
      const pid = ids.get(sn.plate);
      if (pid === undefined) continue;
      const node = this.resources.add(sn.kind, pid, new Vector3(...sn.dir).normalize(), clamp(sn.grow, 0, 1));
      if (!node) continue;
      node.yaw = sn.yaw;
      node.scale = clamp(sn.scale, 0.5, 2);
      node.seed = sn.seed;
      if (sn.state === 'cut') {
        node.state = 'cut';
        node.respawnT = clamp(sn.respawnT, 0, 60);
      }
    }
    for (const sa of d.animals ?? []) {
      const pid = ids.get(sa.plate);
      if (pid === undefined || !ANIMAL_KINDS.includes(sa.kind)) continue;
      this.animals.add(sa.kind, pid, new Vector3(...sa.dir).normalize(), sa.yaw, sa.timer);
    }
    this.player.restore(
      new Vector3(...d.player.up).normalize(),
      new Vector3(...d.player.heading),
      new Vector3(...d.player.facing),
    );
  }

  private snapshot(): SaveData {
    const p = this.player;
    return {
      v: 1,
      savedAt: Date.now(),
      wood: this.wood,
      stone: this.stone,
      tools: { ...this.toolLevels },
      planet: this.planetLevel,
      animals: this.animals.list.map((a) => ({ kind: a.kind, plate: a.plate, dir: vec(a.dir), yaw: num(a.yaw), timer: num(a.timer) })),
      dayTime: num(this.dayTime),
      home: vec(this.home),
      player: { up: vec(p.up), heading: vec(p.heading), facing: vec(p.facing) },
      plates: this.plates.list.filter((pl) => !pl.removing).map((pl) => ({
        id: pl.id,
        kind: pl.kind,
        dir: vec(pl.dir),
        axis: vec(pl.axis),
        hp: Number.isFinite(pl.hp) ? num(pl.hp) : 0,
        paid: { wood: pl.paid.wood, stone: pl.paid.stone },
      })),
      nodes: this.resources.nodes.map((n) => {
        const idle = n.state === 'idle';
        const stump = n.kind === 'tree' ? BUILD.tree.stump : BUILD.rock.stump;
        return {
          kind: n.kind,
          plate: n.plate,
          dir: vec(n.dir),
          yaw: num(n.yaw),
          scale: num(n.scale),
          state: idle ? 'idle' : 'cut',
          grow: idle ? num(n.grow) : 1,
          respawnT: idle ? 0 : n.state === 'falling' ? stump : num(n.respawnT),
          seed: num(n.seed),
        };
      }),
    };
  }

  /** Speichert die laufende Partie (im Menü-Hintergrund passiert nichts). */
  saveGame(): void {
    if (this.mode !== 'own' || !this.worldActive || this.state === 'menu') return;
    const data = this.snapshot();
    writeSave(data);
    this.events.emit('saved', data);
  }

  // ------------------------------------------------------------ Online: Besuch, Admin, Fernsteuerung

  /** Läuft gerade ein Besuch (oder eine Admin-Bearbeitung) auf einer fremden Insel? */
  get visiting(): boolean {
    return this.mode !== 'own';
  }

  /** Läuft eine eigene Partie (spielend oder pausiert)? */
  get inOwnGame(): boolean {
    return this.mode === 'own' && this.worldActive && this.state !== 'menu';
  }

  /** Besucht eine fremde Insel. Mit `edit` (nur Admin) darf sie verändert werden. Die eigene Partie bleibt gesichert. */
  visit(name: string, save: SaveData, edit: boolean): boolean {
    if (this.mode !== 'own') return false;
    this.ownBackup = null;
    if (this.inOwnGame) {
      this.ownWasPaused = this.state === 'paused';
      this.saveGame();
      this.ownBackup = this.snapshot();
    }
    this.mode = edit ? 'edit' : 'visit';
    this.editBase = edit ? save : null;
    try {
      this.restore(save);
    } catch (err) {
      console.error('Insel konnte nicht geladen werden:', err);
      this.mode = 'own';
      this.editBase = null;
      if (this.ownBackup) {
        this.restore(this.ownBackup);
        this.ownBackup = null;
      } else {
        this.enterMenuScene();
      }
      return false;
    }
    this.beginPlay();
    this.events.emit('visit', name, edit);
    return true;
  }

  /** Beendet den Besuch: zurück zur eigenen Partie bzw. ins Menü. */
  leaveVisit(): void {
    if (this.mode === 'own') return;
    const backup = this.ownBackup;
    const wasPaused = this.ownWasPaused;
    this.clearVisit();
    if (backup) {
      this.restore(backup);
      this.beginPlay();
      if (wasPaused) this.pause();
    } else {
      this.enterMenuScene();
    }
  }

  private clearVisit(): void {
    this.mode = 'own';
    this.ownBackup = null;
    this.editBase = null;
    this.events.emit('visit', null, false);
  }

  /** Spielstand der bearbeiteten Insel: neue Platten/Pflanzen des Admins, alles andere wie vorher. */
  editedSave(): SaveData | null {
    const base = this.editBase;
    if (this.mode !== 'edit' || !base) return null;
    return { ...this.snapshot(), savedAt: Date.now(), wood: base.wood, stone: base.stone, tools: base.tools, dayTime: base.dayTime, home: base.home, player: base.player };
  }

  /** Ersetzt die laufende eigene Partie durch einen Stand vom Server (z. B. nach einer Admin-Änderung); null = neues Spiel. */
  reloadFrom(save: SaveData | null): void {
    if (!this.inOwnGame) return;
    const wasPaused = this.state === 'paused';
    if (save) {
      writeSave(save);
      this.continueGame();
    } else {
      this.start();
    }
    if (wasPaused) this.pause();
  }

  /** Wendet einen Admin-Befehl auf die laufende eigene Partie an. */
  applyCommand(cmd: RemoteCommand): void {
    if (!this.inOwnGame) return;
    switch (cmd.type) {
      case 'give': {
        this.wood = clamp(this.wood + cmd.wood, 0, 99999);
        this.stone = clamp(this.stone + cmd.stone, 0, 99999);
        this.events.emit('inventory', this.wood, this.stone);
        const parts = [cmd.wood ? `${cmd.wood > 0 ? '+' : ''}${cmd.wood} Holz` : '', cmd.stone ? `${cmd.stone > 0 ? '+' : ''}${cmd.stone} Stein` : ''].filter(Boolean);
        this.events.emit('toast', `Vom Admin: ${parts.join(', ')}`);
        this.audio.upgrade();
        break;
      }
      case 'tool':
      case 'tools': {
        const level = clamp(Math.round(cmd.level), 1, TOOLS.maxLevel);
        for (const id of TOOL_IDS) if (cmd.type === 'tools' || id === cmd.tool) this.toolLevels[id] = level;
        this.applyTools();
        this.events.emit('tools', { ...this.toolLevels });
        this.events.emit('toast', cmd.type === 'tools' ? `Der Admin hat alle Werkzeuge auf Stufe ${level} gesetzt` : `Der Admin hat ${TOOL_DEFS[cmd.tool].label} auf Stufe ${level} gesetzt`);
        this.audio.upgrade();
        break;
      }
      case 'message':
        this.events.emit('toast', `Admin: ${cmd.text}`);
        break;
    }
    this.saveGame();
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
    this.setRemoveMode(false);
    this.saveGame();
    this.setState('paused');
  }

  resume(): void {
    if (this.state !== 'paused') return;
    this.input.reset();
    this.setState('playing');
  }

  returnToMenu(): void {
    if (this.mode !== 'own') {
      this.clearVisit(); // die eigene Partie ist schon gespeichert
    } else {
      this.saveGame();
    }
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
        this.updateAttract(dt);
        break;
    }

    this.updateLight(this.state === 'paused' ? 0 : dt);
    this.renderer.render(this.scene, this.rig.camera);
  }

  private updatePlaying(dt: number): void {
    this.input.poll();
    const ground = this.planet.ground;

    this.player.update(dt, this.input, ground);
    this.resolveCollisions(ground);
    this.keepOnPlates(ground);
    this.updateChopping(dt, ground);
    this.plates.update(dt, ground);
    this.resources.update(dt, ground, this.plates.topOffset(ground));
    this.updateAnimals(dt, ground, this.mode === 'own');
    this.updateGhost(dt, ground);
    this.updateSeeding(dt, ground);
    this.saveTimer -= dt;
    if (this.saveTimer <= 0) {
      this.saveTimer = SAVE_INTERVAL;
      this.saveGame();
    }
    if (this.meteorsOn) this.updateMeteorSpawning(dt);
    this.meteors.update(dt, ground, (e) => this.handleImpact(e));
    this.player.hideBody = this.rig.getView() === 'first';

    this.debris.update(dt, ground);
    this.sparks.update(dt, ground);
    this.fx.update(dt, ground, this.planet.radius);
    this.updateShadow(ground);
    this.audio.updateMusic(dt);

    const speedN = this.player.vel.length() / (CONFIG.player.maxSpeed * this.player.speedMult);
    this.rig.update(dt, this.player, this.planet.radius, ground, speedN);
  }

  /** Menü: Welt lebt weiter (Bäume wachsen, Wellen, Tageslauf), Kamera kreist. */
  private updateAttract(dt: number): void {
    const ground = this.planet.ground;
    this.player.hideBody = false;
    this.player.idle(dt, ground);
    this.ambientTimer -= dt;
    if (this.ambientTimer <= 0 && this.meteorsOn) {
      this.ambientTimer = 1.8 + Math.random() * 1.8;
      randomUnitVector(_a);
      this.meteors.spawn(_a, 2.0, CONFIG.meteor.blastRadius);
    }
    this.plates.update(dt, ground);
    this.resources.update(dt, ground, this.plates.topOffset(ground));
    this.updateAnimals(dt, ground, false);
    this.plates.setGhost(null, 'ok');
    this.meteors.update(dt, ground, (e) => this.handleImpact(e));
    this.debris.update(dt, ground);
    this.sparks.update(dt, ground);
    this.fx.update(dt, ground, this.planet.radius);
    this.updateShadow(ground);
    this.audio.updateMusic(dt);
    this.rig.update(dt, this.player, this.planet.radius, ground, 0);
  }

  private updateShadow(ground: number): void {
    const h = this.player.height;
    const scale = 1 / (1 + h * 0.35);
    this.fx.setShadow(this.player.up, 0.75 * scale + 0.1, this.player.root.visible || this.state !== 'playing' ? 0.9 * scale : 0.4);
    void ground;
  }

  /**
   * Tag und Nacht: Sonne und Mond kreisen auf einer Bahn um den Planeten. Um 12 Uhr steht die Sonne im
   * Zenit über der Startinsel; läuft man weit weg, ist dort schon Abend – wie auf einem echten Planeten.
   */
  private updateLight(dt: number): void {
    this.dayTime = (this.dayTime + (dt * 24) / CONFIG.day.length) % 24;
    const a = ((this.dayTime - 12) / 24) * Math.PI * 2;
    this.sunDir.copy(this.home).multiplyScalar(Math.cos(a)).addScaledVector(this.homeTangent, Math.sin(a)).normalize();

    // Sonnenhöhe am Standort des Spielers (−1..1) bestimmt Tageslicht, Himmel und Lichtfarbe
    const elev = this.sunDir.dot(this.player.up);
    const day = smoothstep(-0.25, 0.35, elev);
    const high = smoothstep(0.0, 0.5, elev);

    const orbit = 430;
    this.sun.position.copy(this.sunDir).multiplyScalar(orbit);
    this.sun.target.position.set(0, 0, 0);
    this.sun.target.updateMatrixWorld();
    this.sun.intensity = 2.3 * smoothstep(-0.15, 0.3, elev) + 0.08;
    this.sun.color.setHex(0xff9660).lerp(_sunWhite, high);

    _a.copy(this.sunDir).negate();
    this.moon.position.copy(_a).multiplyScalar(orbit);
    this.moon.target.position.set(0, 0, 0);
    this.moon.target.updateMatrixWorld();
    this.moon.intensity = 1.05 * smoothstep(-0.15, 0.3, -elev) * (1 - day * 0.85);

    this.hemi.intensity = 0.5 + 0.7 * day;
    this.hemi.color.setHex(0x6f86c8).lerp(_hemiDay, day);
    this.hemi.groundColor.setHex(0x2a2a52).lerp(_hemiGround, day);

    this.sunBall.position.copy(this.sunDir).multiplyScalar(orbit);
    this.sunGlow.position.copy(this.sunBall.position);
    this.moonBall.position.copy(_a).multiplyScalar(orbit);
    this.sky.setDaylight(day, 1 - high);

    // Uhr in der HUD (nur bei Änderung der angezeigten Minute)
    this.clockTimer -= dt;
    if (this.clockTimer <= 0 || dt === 0) {
      this.clockTimer = 0.25;
      const h = Math.floor(this.dayTime);
      const m = Math.floor((this.dayTime - h) * 60 / 5) * 5;
      const text = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
      if (text !== this.lastClock) {
        this.lastClock = text;
        this.events.emit('clock', text, this.dayTime >= 6 && this.dayTime < 18);
      }
    }
  }

  // ------------------------------------------------------------ Nachwachsen

  /**
   * Neue Setzlinge: Alle paar Sekunden sprießt auf einer Platte mit Platz ein neuer Baum (Felsplatten
   * auch Felsen). Gefällte Bäume wachsen zusätzlich selbst nach (siehe Resources).
   */
  private updateSeeding(dt: number, ground: number): void {
    this.seedTimer -= dt * toolValue('grow', this.toolLevels.grow);
    if (this.seedTimer > 0) return;
    this.seedTimer = BUILD.seeding.interval * (0.7 + Math.random() * 0.6);
    const list = this.plates.list;
    if (list.length === 0) return;
    for (let attempt = 0; attempt < 8; attempt++) {
      const plate = list[Math.floor(Math.random() * list.length)];
      if (plate.age < 1 || plate.removing) continue;
      const kind: 'tree' | 'rock' = plate.kind === 'rock' && Math.random() < 0.35 ? 'rock' : 'tree';
      if (kind === 'tree' && plate.kind === 'stone') continue; // Steinplatten tragen keine Bäume
      const max = kind === 'tree' ? BUILD.seeding.maxTreesPerPlate : BUILD.seeding.maxRocksPerPlate;
      if (this.resources.countOnPlate(plate.id, kind) >= max) continue;
      if (this.scatter(plate, kind, 1, 0, ground) > 0) return;
    }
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
    if (this.mode !== 'own') {
      // Bei Besuchen wird nichts abgebaut (sonst würde der Besucher fremde Vorräte füllen)
      p.chopping = false;
      this.chopNode = null;
      if (this.chopBarShown) {
        this.chopBarShown = false;
        this.events.emit('chop', -1, 0, 0);
      }
      return;
    }
    let target: ResourceNode | null = null;
    if (p.grounded && p.vel.length() < BUILD.chopMaxSpeed) {
      target = this.resources.nearest(p.up, ground, BUILD.chopRange + toolValue('reach', this.toolLevels.reach));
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
    const tool: ToolId = isTree ? 'axe' : 'pick';
    p.chopTool = tool;
    const time = (isTree ? BUILD.tree.chopTime : BUILD.rock.chopTime) * toolTime(tool, this.toolLevels[tool]);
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
      const { kind, amount: base } = this.resources.harvest(target);
      const amount = base + toolBonus(kind === 'tree' ? 'axe' : 'pick', this.toolLevels[kind === 'tree' ? 'axe' : 'pick']);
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
  private updateGhost(dt: number, ground: number): void {
    this.splashCooldown = Math.max(0, this.splashCooldown - dt);
    if (this.mode !== 'visit') {
      const ready = this.plates.canEnlarge;
      const free = this.plates.freeSlots;
      const percent = Math.round(this.plates.filled * 100);
      if (ready !== this.lastFull || free !== this.lastFree) {
        // Beim Laden eines Stands (lastFree = -1) keine Meldung, nur beim Erreichen während des Spielens
        const becameReady = ready && !this.lastFull && this.lastFree !== -1;
        this.lastFull = ready;
        this.lastFree = free;
        this.events.emit('planet', this.planetLevel, ready, percent, free);
        if (becameReady && this.planetLevel < PLANET.maxLevel) {
          this.events.emit('toast', free === 0 ? 'Der Ozean ist voll! Vergrößere den Planeten (Taste R)' : 'Der Ozean ist halb gefüllt – du kannst den Planeten jetzt vergrößern (Taste R)');
        }
      }
    }
    if (this.removeMode) {
      this.removeTarget = this.currentRemoveTarget(ground);
      this.plates.setMarked(this.removeTarget);
      this.plates.setGhost(null, 'ok');
      this.updateRemoveTag(ground);
      this.removeTimer -= dt;
      if (this.removeTimer <= 0) this.setRemoveMode(false);
      return;
    }
    if (this.mode === 'visit') {
      this.plates.setGhost(null, 'ok');
      return;
    }
    const slot = this.plates.isFull ? null : this.plates.bestSlot(this.player.up, this.player.facing, ground);
    const extra = this.plates.extra;
    let affordable = this.mode === 'edit';
    for (const type of Object.keys(BUILD.recipes) as PlateType[]) {
      if (!plateUnlocked(type, extra)) continue;
      const c = plateCost(type, extra, this.toolLevels.builder);
      if (this.wood >= c.wood && this.stone >= c.stone) affordable = true;
    }
    this.plates.setGhost(slot, affordable ? 'ok' : 'poor');
  }

  /** Kauft eine Platte auf dem freien Platz in Blickrichtung des Spielers. */
  buildPlate(type: PlateType): void {
    if (this.state !== 'playing') return;
    if (this.mode === 'visit') return this.denyVisit();
    const free = this.mode === 'edit';
    const extra = this.plates.extra;
    if (!free && !plateUnlocked(type, extra)) {
      this.audio.deny();
      this.events.emit('toast', `${BUILD.recipes[type].label}: ab ${BUILD.recipes[type].unlockAt} gekauften Platten`);
      return;
    }
    const cost = free ? { wood: 0, stone: 0 } : plateCost(type, extra, this.toolLevels.builder);
    if (this.wood < cost.wood || this.stone < cost.stone) {
      this.audio.deny();
      this.events.emit('toast', 'Nicht genug Ressourcen');
      return;
    }
    if (this.plates.isFull) {
      this.audio.deny();
      this.events.emit(
        'toast',
        this.planetLevel < PLANET.maxLevel ? 'Der Ozean ist voll – vergrößere den Planeten (Taste R)' : 'Der Ozean ist voll – größer wird der Planet nicht mehr',
      );
      return;
    }
    const ground = this.planet.ground;
    const slot = this.plates.bestSlot(this.player.up, this.player.facing, ground);
    if (!slot) {
      this.audio.deny();
      this.events.emit('toast', 'Zu weit weg – lauf näher an den Rand');
      return;
    }
    this.setRemoveMode(false);
    const plate = this.plates.add(type, slot.dir, slot.axis);
    plate.paid = { wood: cost.wood, stone: cost.stone };
    this.wood -= cost.wood;
    this.stone -= cost.stone;
    this.populatePlate(plate);
    this.events.emit('inventory', this.wood, this.stone);
    this.notifyPlates();
    this.audio.build();
    this.saveGame();
    _b.copy(plate.dir).multiplyScalar(ground + 0.2);
    this.splash(plate.dir, ground);
    this.debris.burst(_b, plate.dir, 12, 5, 1.8, [0.12, 0.28], [0.4, 0.8], type === 'stone' || type === 'rock' ? STONE_CHIPS : WOOD_CHIPS);
    this.sparks.burst(_b, plate.dir, 10, 4, 1.8, [0.1, 0.2], [0.4, 0.8], [0xffe14a, 0xffffff]);
  }

  private denyVisit(): void {
    this.audio.deny();
    this.events.emit('toast', 'Bei einem Besuch kannst du nur zuschauen');
  }

  // ------------------------------------------------------------ Werkzeuge

  /** Überträgt die Upgrade-Stufen auf Spieler (Optik, Tempo, Sprung) und Pflanzen (Wachstum). */
  private applyTools(): void {
    const t = this.toolLevels;
    this.player.setToolLevels(t.axe, t.pick);
    this.player.speedMult = toolValue('boots', t.boots);
    this.player.jumpMult = toolValue('spring', t.spring);
    this.resources.growSpeed = toolValue('grow', t.grow);
  }

  /** Wertet ein Werkzeug um eine Stufe auf (kostet Holz/Stein). */
  upgradeTool(tool: ToolId): void {
    if (this.state !== 'playing') return;
    if (this.mode !== 'own') return this.denyVisit();
    const level = this.toolLevels[tool];
    const cost = toolUpgradeCost(tool, level);
    if (!cost) {
      this.audio.deny();
      this.events.emit('toast', `${TOOL_DEFS[tool].label} hat schon die höchste Stufe`);
      return;
    }
    if (this.wood < cost.wood || this.stone < cost.stone) {
      this.audio.deny();
      this.events.emit('toast', 'Nicht genug Ressourcen für das Upgrade');
      return;
    }
    this.wood -= cost.wood;
    this.stone -= cost.stone;
    this.toolLevels[tool] = level + 1;
    this.applyTools();
    this.events.emit('inventory', this.wood, this.stone);
    this.events.emit('tools', { ...this.toolLevels });
    this.events.emit('toast', `${TOOL_DEFS[tool].label} verbessert: ${TOOLS.materials[level]}!`);
    this.audio.upgrade();
    _a.copy(this.player.up).multiplyScalar(this.planet.ground + 1.2);
    this.sparks.burst(_a, this.player.up, 28, 7, 2.0, [0.15, 0.3], [0.6, 1.1], [0xffe14a, 0xffffff, 0x7dffe0]);
    this.rig.shake(0.08);
    this.saveGame();
  }

  // ------------------------------------------------------------ Planet vergrößern

  /** Stellt Planetengröße und Plattengitter auf eine Stufe ein (nur bei leerem Ozean: Neustart, Laden). */
  private applyPlanetLevel(level: number): void {
    this.planetLevel = clamp(Math.round(level), 0, PLANET.maxLevel);
    this.planet.setRadius(planetRadius(this.planetLevel));
    this.plates.setBase(this.planet.ground);
    this.lastFull = false;
    this.lastFree = -1;
    this.events.emit('planet', this.planetLevel, false, 0, 0);
  }

  get planetSize(): number {
    return this.planetLevel;
  }

  /**
   * Vergrößert den Planeten um eine Stufe, sobald der Ozean voll ist. Die Platten behalten ihre Größe und rücken auf
   * dem größeren Planeten dicht zusammen: Am Rand entsteht freies Wasser für neue Platten. Beim Admin-Bearbeiten
   * geht es jederzeit und gratis.
   */
  enlargePlanet(): void {
    if (this.state !== 'playing') return;
    if (this.mode === 'visit') return this.denyVisit();
    const free = this.mode === 'edit';
    const cost = planetUpgradeCost(this.planetLevel);
    if (!cost) {
      this.audio.deny();
      this.events.emit('toast', 'Der Planet hat schon die größte Stufe');
      return;
    }
    if (!free && !this.plates.canEnlarge) {
      this.audio.deny();
      this.events.emit('toast', `Der Planet lässt sich vergrößern, sobald der Ozean zur Hälfte gefüllt ist (jetzt ${Math.round(this.plates.filled * 100)} %)`);
      return;
    }
    if (!free && (this.wood < cost.wood || this.stone < cost.stone)) {
      this.audio.deny();
      this.events.emit('toast', `Nicht genug Ressourcen: ${cost.wood.toLocaleString('de-DE')} Holz und ${cost.stone.toLocaleString('de-DE')} Stein nötig`);
      return;
    }
    this.setRemoveMode(false);
    if (!free) {
      this.wood -= cost.wood;
      this.stone -= cost.stone;
    }

    // Die Platten (und alles darauf) ziehen auf das größere Gitter um
    const oldGround = this.planet.ground;
    this.planetLevel++;
    this.planet.setRadius(planetRadius(this.planetLevel));
    const newGround = this.planet.ground;
    const frames = this.plates.resize(newGround, this.home);
    const k = oldGround / newGround;

    const lost: ResourceNode[] = [];
    for (const n of this.resources.nodes) {
      const plate = this.plates.byId(n.plate);
      const old = frames.get(n.plate);
      if (!plate || !old) lost.push(n);
      else this.plates.carry(old, plate, n.dir, k, n.dir);
    }
    for (const n of lost) this.resources.removeByPlate(n.plate);
    for (const a of this.animals.list) {
      const plate = this.plates.byId(a.plate);
      const old = frames.get(a.plate);
      if (plate && old) this.plates.carry(old, plate, a.dir, k, a.dir);
      a.target = null;
    }
    this.rehomeAnimals();

    this.carryPlayer(frames, k);
    this.chopNode = null;
    this.player.chopping = false;
    this.rig.snap(this.player, this.planet.radius, newGround);
    this.rig.shake(0.35);
    this.audio.upgrade();
    this.audio.build();
    _a.copy(this.player.up).multiplyScalar(newGround + 1.4);
    this.sparks.burst(_a, this.player.up, 60, 9, 2.2, [0.15, 0.35], [0.8, 1.4], [0xffe14a, 0xffffff, 0x7dffe0, 0x7dd0ff]);
    this.events.emit('inventory', this.wood, this.stone);
    this.lastFull = false;
    this.lastFree = -1;
    this.events.emit('planet', this.planetLevel, false, 0, 0);
    this.events.emit('toast', `Der Planet ist gewachsen! Größe ${this.planetLevel + 1} von ${PLANET.sizes}: Platz für neue Platten`);
    this.saveGame();
  }

  /** Setzt den Spieler an dieselbe Stelle seiner Platte (und mit derselben Blickrichtung) auf den neuen Planeten. */
  private carryPlayer(frames: Map<number, PlateFrame>, k: number): void {
    const up = this.player.up.clone();
    let plate = this.plates.at(up);
    if (!plate) {
      let best = -2;
      for (const pl of this.plates.list) {
        const d = pl.dir.dot(up);
        if (d > best && frames.has(pl.id)) {
          best = d;
          plate = pl;
        }
      }
    }
    const old = plate ? frames.get(plate.id) : undefined;
    if (!plate || !old) return;
    const newUp = this.plates.carry(old, plate, up, k, new Vector3());
    const heading = this.plates.carryTangent(old, plate, this.player.heading, new Vector3());
    const facing = this.plates.carryTangent(old, plate, this.player.facing, new Vector3());
    this.player.restore(newUp, heading, facing);
  }

  // ------------------------------------------------------------ Abbauen

  private setRemoveMode(on: boolean): void {
    if (this.removeMode === on) return;
    this.removeMode = on;
    this.removeTimer = REMOVE_TIMEOUT;
    if (!on) {
      this.removeTarget = null;
      this.removePick = null;
      this.plates.setMarked(null);
      this.setRemoveTag('', 0, 0);
    }
    this.events.emit('removeMode', on);
  }

  private setRemoveTag(text: string, x: number, y: number): void {
    if (text === '' && this.removeTagText === '') return;
    this.removeTagText = text;
    this.events.emit('removeTag', text, x, y);
  }

  /** Die gewählte oder (ohne Auswahl) automatisch gefundene Platte. */
  private currentRemoveTarget(ground: number): ReturnType<Plates['add']> | null {
    const pick = this.removePick;
    if (pick && !pick.removing && this.plates.list.includes(pick)) return pick;
    this.removePick = null;
    return this.findRemoveTarget(ground);
  }

  /** Gekaufte Platten, nach Abstand zum Spieler sortiert (nächste zuerst). */
  private removable(): Array<ReturnType<Plates['add']>> {
    const up = this.player.up;
    return this.plates.list
      .filter((pl) => pl.kind !== 'start' && !pl.removing && pl.age >= 0.5)
      .sort((a, b) => angleBetween(a.dir, up) - angleBetween(b.dir, up));
  }

  /** Schaltet die Auswahl zur nächsten (+1) oder vorigen (−1) gekauften Platte weiter (Taste Q/E, Knöpfe ‹ ›). */
  cycleRemoveTarget(step: 1 | -1): void {
    if (this.state !== 'playing' || !this.removeMode) return;
    const list = this.removable();
    if (list.length === 0) return;
    const cur = this.currentRemoveTarget(this.planet.ground);
    const i = cur ? list.indexOf(cur) : -1;
    const next = i < 0 ? (step > 0 ? 0 : list.length - 1) : (i + step + list.length) % list.length;
    this.removePick = list[next];
    this.removeTimer = REMOVE_TIMEOUT;
    this.audio.ui();
  }

  /** Tippen/Klicken in die Welt: im Abbau-Modus wählt es die Platte unter dem Finger, erneutes Tippen bestätigt. */
  tapWorld(clientX: number, clientY: number): void {
    if (this.state !== 'playing' || !this.removeMode) return;
    const ground = this.planet.ground;
    const cam = this.rig.camera;
    cam.updateMatrixWorld();
    const nx = (clientX / Math.max(1, window.innerWidth)) * 2 - 1;
    const ny = -((clientY / Math.max(1, window.innerHeight)) * 2 - 1);
    this.pickRay.origin.setFromMatrixPosition(cam.matrixWorld);
    this.pickRay.direction.set(nx, ny, 0.5).unproject(cam).sub(this.pickRay.origin).normalize();
    this.pickSphere.set(_d.set(0, 0, 0), ground + BUILD.plate.top);
    const hit = this.pickRay.intersectSphere(this.pickSphere, _c);
    if (!hit) return; // Himmel
    _c.normalize();
    let plate = this.plates.at(_c);
    if (!plate) {
      // knapp daneben (Rand, Wand): die nächste Platte in Fingerbreite
      let bestD = this.plates.rho * 1.25;
      for (const pl of this.plates.list) {
        const d = angleBetween(pl.dir, _c);
        if (d < bestD) {
          bestD = d;
          plate = pl;
        }
      }
    }
    if (!plate || plate.removing) return;
    if (plate.kind === 'start') {
      this.audio.deny();
      this.events.emit('toast', 'Startplatten lassen sich nicht abbauen');
      return;
    }
    if (plate === this.removePick) {
      this.toggleRemove(); // zweites Tippen auf die von Hand gewählte Platte bestätigt
      return;
    }
    this.removePick = plate;
    this.removeTimer = REMOVE_TIMEOUT;
    this.audio.ui();
  }

  /**
   * Abbauen in zwei Schritten: Erster Druck schaltet den Abbau-Modus ein (die Platte vor dir leuchtet rot),
   * der zweite entfernt sie und erstattet die bezahlten Ressourcen. Startplatten bleiben.
   */
  toggleRemove(): void {
    if (this.state !== 'playing') return;
    if (this.mode === 'visit') return this.denyVisit();
    if (!this.removeMode) {
      if (this.plates.extra === 0) {
        this.audio.deny();
        this.events.emit('toast', 'Noch keine gekaufte Platte zum Abbauen (die Startplatten bleiben)');
        return;
      }
      this.setRemoveMode(true);
      this.events.emit('toast', 'Abbauen: Tippe eine Platte an (oder ‹ › / Q E) – rote Platte nochmal antippen oder X entfernt sie');
      return;
    }
    const target = this.removeTarget;
    this.setRemoveMode(false);
    if (!target) {
      this.audio.deny();
      this.events.emit('toast', 'Keine gekaufte Platte in der Nähe – dreh dich zu einer Platte');
      return;
    }
    this.removePlate(target);
  }

  /**
   * Die gekaufte Platte, die abgebaut werden soll: die, deren Mitte dem Punkt 3 Einheiten vor dem Spieler am
   * nächsten liegt. Die Platte unter den Füßen zählt auch (dann fällt man ins Wasser und wird zur nächsten
   * Platte geschoben), eine andere in Blickrichtung hat aber Vorrang. Startplatten bleiben immer.
   */
  private findRemoveTarget(ground: number): ReturnType<Plates['add']> | null {
    const p = this.player;
    const standing = this.plates.at(p.up);
    const a = 3 / ground;
    _c.copy(p.up).multiplyScalar(Math.cos(a)).addScaledVector(p.facing, Math.sin(a)).normalize();
    const reach = this.plates.rho * 1.7;
    let best: ReturnType<Plates['add']> | null = null;
    let bestScore = reach;
    for (const pl of this.plates.list) {
      if (pl.kind === 'start' || pl.removing || pl.age < 0.5) continue;
      const score = angleBetween(pl.dir, _c) + (pl === standing ? this.plates.rho * 0.35 : 0);
      if (score < bestScore) {
        bestScore = score;
        best = pl;
      }
    }
    if (best) return best;
    // Nichts in Blickrichtung: die nächste gekaufte Platte in Baureichweite nehmen
    let nearest = BUILD.plate.reach / ground;
    for (const pl of this.plates.list) {
      if (pl.kind === 'start' || pl.removing || pl.age < 0.5) continue;
      const d = angleBetween(pl.dir, p.up);
      if (d < nearest) {
        nearest = d;
        best = pl;
      }
    }
    return best;
  }

  private updateRemoveTag(ground: number): void {
    const t = this.removeTarget;
    if (!t) {
      this.setRemoveTag('', 0, 0);
      return;
    }
    const pos = this.projectToScreen(t.dir, 1.3, ground);
    const refund = [t.paid.wood > 0 ? `+${t.paid.wood} Holz` : '', t.paid.stone > 0 ? `+${t.paid.stone} Stein` : ''].filter(Boolean).join('  ');
    this.setRemoveTag(`${BUILD.recipes[t.kind as PlateType].label} · ${refund || 'nichts zurück'}`, pos.x, pos.y);
  }

  // ------------------------------------------------------------ Tiere

  /** Wie viele Tiere gerade auf den Platten Platz haben. */
  get animalCapacity(): number {
    let n = 0;
    for (const p of this.plates.list) if (!p.removing) n++;
    return Math.min(ANIMALS.max, n * ANIMALS.perPlate);
  }

  /** Anzahl je Art, belegte Plätze, verfügbare Plätze. */
  private notifyPlates(): void {
    this.events.emit('plates', this.plates.extra);
    this.events.emit('animals', this.animalCounts(), this.animals.count(), this.animalCapacity);
  }

  private animalCounts(): Record<AnimalKind, number> {
    const c = { chicken: 0, sheep: 0, cow: 0 } as Record<AnimalKind, number>;
    for (const a of this.animals.list) c[a.kind]++;
    return c;
  }

  /** Setzt ein Tier auf einen zufälligen Punkt der Platte. */
  private placeOnPlate(a: { dir: Vector3; plate: number; target: Vector3 | null }, plate: ReturnType<Plates['add']>): void {
    a.plate = plate.id;
    a.target = null;
    if (!this.plates.randomPoint(plate, Math.random, 0.9, a.dir)) a.dir.copy(plate.dir);
  }

  /** Die freie Platte (weniger als `perPlate` Tiere) mit der kleinsten Entfernung zu `near`. */
  private freeAnimalPlate(near: Vector3, counts: Map<number, number>): ReturnType<Plates['add']> | null {
    let best: ReturnType<Plates['add']> | null = null;
    let bestDot = -2;
    for (const p of this.plates.list) {
      if (p.removing || (counts.get(p.id) ?? 0) >= ANIMALS.perPlate) continue;
      const d = p.dir.dot(near);
      if (d > bestDot) {
        bestDot = d;
        best = p;
      }
    }
    return best;
  }

  /**
   * Tiere, deren Platte weg ist (abgebaut, zerstört, beim Vergrößern verloren), ziehen auf die nächste Platte mit
   * Platz um. Gibt es keine, werden sie verkauft.
   */
  private rehomeAnimals(): void {
    const counts = new Map<number, number>();
    const homeless: Animal[] = [];
    for (const a of this.animals.list) {
      const plate = this.plates.byId(a.plate);
      if (plate && !plate.removing && (counts.get(a.plate) ?? 0) < ANIMALS.perPlate) counts.set(a.plate, (counts.get(a.plate) ?? 0) + 1);
      else homeless.push(a);
    }
    let wood = 0;
    let stone = 0;
    let sold = 0;
    for (const a of homeless) {
      const plate = this.freeAnimalPlate(a.dir, counts);
      if (plate) {
        this.placeOnPlate(a, plate);
        counts.set(plate.id, (counts.get(plate.id) ?? 0) + 1);
      } else {
        const v = animalSellValue(a.kind);
        wood += v.wood;
        stone += v.stone;
        sold++;
        this.animals.remove(a);
      }
    }
    if (sold > 0) {
      if (this.mode !== 'edit') {
        this.wood = clamp(this.wood + wood, 0, 99999);
        this.stone = clamp(this.stone + stone, 0, 99999);
        this.events.emit('inventory', this.wood, this.stone);
      }
      this.events.emit('toast', sold === 1 ? 'Ein Tier hatte keinen Platz mehr und wurde verkauft' : `${sold} Tiere hatten keinen Platz mehr und wurden verkauft`);
    }
  }

  /** Kauft ein Tier: Es läuft auf der freien Platte, die dem Spieler am nächsten ist. */
  buyAnimal(kind: AnimalKind): void {
    if (this.state !== 'playing') return;
    if (this.mode === 'visit') return this.denyVisit();
    const def = ANIMALS.kinds[kind];
    const free = this.mode === 'edit';
    if (this.animals.count() >= this.animalCapacity) {
      this.audio.deny();
      this.events.emit('toast', this.animals.count() >= ANIMALS.max ? 'Mehr Tiere passen nicht auf den Planeten' : `Alle Plätze sind belegt: ${ANIMALS.perPlate} Tiere pro Platte`);
      return;
    }
    if (!free && (this.wood < def.cost.wood || this.stone < def.cost.stone)) {
      this.audio.deny();
      this.events.emit('toast', `Nicht genug Ressourcen für ${def.label}`);
      return;
    }
    const counts = new Map<number, number>();
    for (const a of this.animals.list) counts.set(a.plate, (counts.get(a.plate) ?? 0) + 1);
    const plate = this.freeAnimalPlate(this.player.up, counts);
    if (!plate) {
      this.audio.deny();
      this.events.emit('toast', 'Keine freie Platte für ein Tier');
      return;
    }
    const dir = new Vector3();
    if (!this.plates.randomPoint(plate, Math.random, 0.9, dir)) dir.copy(plate.dir);
    if (!this.animals.add(kind, plate.id, dir)) return;
    if (!free) {
      this.wood -= def.cost.wood;
      this.stone -= def.cost.stone;
    }
    this.audio.build();
    const ground = this.planet.ground;
    _b.copy(dir).multiplyScalar(ground + 0.6);
    this.sparks.burst(_b, dir, 12, 4, 1.2, [0.1, 0.25], [0.4, 0.8], [0xffe14a, 0xffffff, 0xfff1a8]);
    this.events.emit('inventory', this.wood, this.stone);
    this.notifyPlates();
    this.events.emit('toast', `${def.icon} ${def.label} gekauft`);
    this.saveGame();
  }

  /** Verkauft das zuletzt gekaufte Tier der Art zum halben Preis zurück. */
  sellAnimal(kind: AnimalKind): void {
    if (this.state !== 'playing') return;
    if (this.mode === 'visit') return this.denyVisit();
    const a = this.animals.last(kind);
    if (!a) {
      this.audio.deny();
      return;
    }
    const def = ANIMALS.kinds[kind];
    const v = this.mode === 'edit' ? { wood: 0, stone: 0 } : animalSellValue(kind);
    this.animals.remove(a);
    this.wood = clamp(this.wood + v.wood, 0, 99999);
    this.stone = clamp(this.stone + v.stone, 0, 99999);
    this.audio.harvest(true);
    this.events.emit('inventory', this.wood, this.stone);
    this.notifyPlates();
    const refund = [v.wood > 0 ? `+${v.wood} Holz` : '', v.stone > 0 ? `+${v.stone} Stein` : ''].filter(Boolean).join('  ');
    this.events.emit('toast', `${def.icon} ${def.label} verkauft${refund ? ` · ${refund}` : ''}`);
    this.saveGame();
  }

  /** Bewegt die Tiere; auf der eigenen Insel bringen sie in Abständen Holz oder Stein. */
  private updateAnimals(dt: number, ground: number, produce: boolean): void {
    if (this.animals.list.length === 0) return;
    this.animals.update(dt, ground, this.plates.topOffset(ground), this.plates, produce, toolValue('grow', this.toolLevels.grow), (a) => {
      const y = ANIMALS.kinds[a.kind].yield;
      this.wood = clamp(this.wood + y.wood, 0, 99999);
      this.stone = clamp(this.stone + y.stone, 0, 99999);
      this.events.emit('inventory', this.wood, this.stone);
      // Nur in der Nähe des Spielers zeigen, sonst wäre der Bildschirm voller Zahlen
      if (angleBetween(a.dir, this.player.up) * ground < 16) {
        const pos = this.projectToScreen(a.dir, 1.4, ground);
        this.events.emit('popup', y.wood > 0 ? `+${y.wood} Holz` : `+${y.stone} Stein`, pos.x, pos.y);
      }
    });
  }

  private removePlate(plate: ReturnType<Plates['add']>): void {
    const ground = this.planet.ground;
    const { wood, stone } = this.mode === 'edit' ? { wood: 0, stone: 0 } : plate.paid;
    this.resources.removeByPlate(plate.id);
    this.plates.sink(plate);
    this.wood += wood;
    this.stone += stone;
    this.rehomeAnimals();
    this.events.emit('inventory', this.wood, this.stone);
    this.notifyPlates();
    const pos = this.projectToScreen(plate.dir, 1.2, ground);
    const parts = [wood > 0 ? `+${wood} Holz` : '', stone > 0 ? `+${stone} Stein` : ''].filter(Boolean);
    if (parts.length) this.events.emit('popup', parts.join('  '), pos.x, pos.y);
    this.audio.harvest(true);
    this.splash(plate.dir, ground);
    _b.copy(plate.dir).multiplyScalar(ground + 0.3);
    this.debris.burst(_b, plate.dir, 18, 6, 1.6, [0.15, 0.4], [0.5, 1.0], plate.kind === 'wood' ? WOOD_CHIPS : STONE_CHIPS);
    this.rig.shake(0.08);
    this.saveGame();
  }

  /** Setzt Bäume bzw. Felsen auf eine neue Platte (frische Platten starten mit Jungwuchs). */
  private populatePlate(plate: ReturnType<Plates['add']>): void {
    if (plate.kind === 'start') return;
    const recipe = BUILD.recipes[plate.kind];
    this.scatter(plate, 'tree', recipe.trees, BUILD.newPlateGrowth);
    this.scatter(plate, 'rock', recipe.rocks, BUILD.newPlateGrowth);
  }

  /** Platziert bis zu `count` Bäume/Felsen mit Wachstumsstand `grow`; liefert die Anzahl der gesetzten. */
  private scatter(plate: ReturnType<Plates['add']>, kind: 'tree' | 'rock', count: number, grow: number, ground = this.planet.ground): number {
    const dir = new Vector3();
    const centerClear = kind === 'tree' ? 1.6 : 2.0;
    let placed = 0;
    for (let i = 0; i < count; i++) {
      for (let tries = 0; tries < 40; tries++) {
        if (!this.plates.randomPoint(plate, this.plateRnd, 1.1, dir)) continue;
        if (plate.kind === 'start' && angleBetween(dir, plate.dir) * ground < centerClear) continue;
        // nicht direkt vor die Füße des Spielers setzen
        if (grow < 1 && angleBetween(dir, this.player.up) * ground < 2.4) continue;
        let ok = true;
        this.resources.forEachSolid((nd, radius) => {
          if (angleBetween(dir, nd) * ground < radius + 1.5) ok = false;
        });
        if (ok) {
          // Stümpfe und Setzlinge belegen den Platz ebenfalls
          this.resources.forEachNode((nd) => {
            if (angleBetween(dir, nd) * ground < 1.6) ok = false;
          });
        }
        if (!ok) continue;
        if (this.resources.add(kind, plate.id, dir, grow)) placed++;
        break;
      }
    }
    return placed;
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
      this.scatter(pl, 'tree', n, 1);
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
    this.meteorTimer = CONFIG.meteor.interval * (0.7 + Math.random() * 0.6);
    this.spawnMeteor();
  }

  private spawnMeteor(): void {
    const dir = _c;
    if (this.plates.count > 0 && Math.random() < 0.85) {
      // Einschläge landen meist auf den Platten (dort ist ja etwas zu zerstören)
      const plate = this.plates.list[Math.floor(Math.random() * this.plates.count)];
      if (!this.plates.randomPoint(plate, Math.random, 0, dir)) dir.copy(plate.dir);
    } else {
      randomUnitVector(dir);
    }
    this.meteors.spawn(dir, CONFIG.meteor.warnTime, CONFIG.meteor.blastRadius);
    this.audio.warning();
  }

  /** Einschlag: Krater, Funken, Platten im Bereich nehmen Schaden. Der Spieler bleibt unverletzt. */
  private handleImpact(e: ImpactEvent): void {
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
        this.rehomeAnimals();
        this.notifyPlates();
        this.events.emit('toast', destroyed.length > 1 ? 'Platten zerstört!' : 'Eine Platte ist untergegangen!');
      }
      if (hit.length > 0) this.audio.chop();
    }

    const dist = angleBetween(this.player.up, e.dir) * ground;
    const proximity = clamp(1 - dist / 32, 0, 1);
    this.audio.impact(proximity);
    this.rig.shake(0.1 + 0.55 * proximity);
  }

  // ------------------------------------------------------------ Hilfen

  private burstDust(strength: number): void {
    _a.copy(this.player.up).multiplyScalar(this.planet.ground + 0.1);
    this.debris.burst(_a, this.player.up, Math.round(4 * strength), 3.2, 1.7, [0.1, 0.2], [0.3, 0.55], [0xcfd8c0, 0xb8c4a8]);
  }

  private clearWorld(): void {
    this.setRemoveMode(false);
    this.meteors.clear();
    this.fx.clear();
    this.debris.clear();
    this.sparks.clear();
    this.resources.clear();
    this.animals.clear();
    this.plates.clear();
    this.chopNode = null;
    this.player.chopping = false;
  }

  private enterMenuScene(): void {
    this.worldActive = false;
    this.clearWorld();
    this.applyPlanetLevel(0);
    const startDir = this.findStartDirection();
    this.createStartPlates(startDir);
    this.player.reset(startDir);
    this.rig.setMode('overview');
    this.rig.snap(this.player, this.planet.radius, this.planet.ground);
    this.ambientTimer = 1.2;
    this.audio.setMusic(true);
    this.setState('menu');
  }

  private findStartDirection(): Vector3 {
    const dir = new Vector3();
    for (let i = 0; i < 100; i++) {
      randomUnitVector(dir);
      if (Math.abs(dir.y) < 0.6) return this.setHome(dir); // nicht an den Polen (Kamera/Hex-Gitter)
    }
    return this.setHome(dir.set(0.3, 0.2, 0.93).normalize());
  }

  /** Merkt die Startrichtung; die Sonnenbahn führt im Zenit direkt darüber hinweg. */
  private setHome(dir: Vector3): Vector3 {
    this.home.copy(dir);
    // Bahn leicht gegen den Äquator geneigt: Tangente = Nordrichtung mit etwas Drehung
    _a.set(0, 1, 0).addScaledVector(dir, -dir.y).normalize();
    _b.crossVectors(dir, _a).normalize();
    this.homeTangent.copy(_a).multiplyScalar(0.82).addScaledVector(_b, 0.57).normalize();
    return dir;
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
