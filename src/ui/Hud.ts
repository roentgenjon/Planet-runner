import {
  ANIMALS,
  ANIMAL_KINDS,
  BUILD,
  PLANET,
  TOOLS,
  TOOL_DEFS,
  TOOL_IDS,
  animalSellValue,
  defaultToolLevels,
  planetRadius,
  planetUpgradeCost,
  plateCost,
  plateUnlocked,
  toolUpgradeCost,
  type AnimalKind,
  type PlateType,
  type ToolId,
  type ToolLevels,
} from '../game/config';
import { $ } from './dom';

const ICON_SOUND_ON = `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M3 9v6h4l5 4V5L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 7.97v8.05A4.5 4.5 0 0 0 16.5 12zM14 3.23v2.06a7 7 0 0 1 0 13.42v2.06a9 9 0 0 0 0-17.54z"/></svg>`;
const ICON_SOUND_OFF = `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M16.5 12A4.5 4.5 0 0 0 14 7.97v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51A8.8 8.8 0 0 0 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3L3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06a8.99 8.99 0 0 0 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4L9.91 6.09 12 8.18V4z"/></svg>`;

export class Hud {
  private readonly root = $('hud');
  private readonly clock = $('hud-clock');
  private readonly clockIcon = $('clock-icon');
  private readonly muteBtn = $('btn-mute');
  private readonly pauseBtn = $('btn-pause');
  private readonly viewBtn = $('btn-view');
  private readonly resWood = $('res-wood');
  private readonly resStone = $('res-stone');
  private readonly buildBar = $('build-bar');
  private readonly buildButtons: Record<PlateType, HTMLElement> = {
    wood: $('build-wood'),
    rock: $('build-rock'),
    stone: $('build-stone'),
  };
  private readonly removeBtn = $('build-remove');
  private readonly removeHint = $('remove-hint');
  private readonly removeNav = $('remove-nav');
  private readonly toolsBtn = $('btn-tools');
  private readonly toolsPanel = $('tools-panel');
  private readonly animalsBtn = $('btn-animals');
  private readonly animalsPanel = $('animals-panel');
  private readonly animalsInfo = $('animals-info');
  private readonly animalRows = {} as Record<AnimalKind, { name: HTMLElement; buy: HTMLButtonElement; sell: HTMLButtonElement }>;
  private animalCounts: Record<AnimalKind, number> = { chicken: 0, sheep: 0, cow: 0 };
  private animalUsed = 0;
  private animalCapacity = 0;
  private readonly toolRows = {} as Record<ToolId, { name: HTMLElement; desc: HTMLElement; btn: HTMLButtonElement }>;
  private toolLevels: ToolLevels = defaultToolLevels();
  private readonly planetBtn = $('build-planet');
  private planetRow: { name: HTMLElement; desc: HTMLElement; btn: HTMLButtonElement } | null = null;
  private planetLevel = 0;
  private planetFull = false;
  private planetFree = 0;
  private planetPercent = 0;
  private readonly removeTagEl = $('remove-tag');
  private readonly chopBar = $('chop-bar');
  private readonly chopFill = $('chop-fill');
  private readonly popups = $('popups');
  private readonly toastEl = $('toast');
  private lastInv = { wood: 0, stone: 0 };
  private extraPlates = 0;
  private readonly visitBar = $('visit-bar');
  private readonly visitText = $('visit-text');
  private readonly visitSave = $('visit-save');
  private buildWanted = false;
  private visit: { name: string; edit: boolean } | null = null;

  onVisitBack: (() => void) | null = null;
  onVisitSave: (() => void) | null = null;
  onPause: (() => void) | null = null;
  onMute: (() => void) | null = null;
  onView: (() => void) | null = null;
  onBuild: ((type: PlateType) => void) | null = null;
  onRemove: (() => void) | null = null;
  onUpgrade: ((tool: ToolId) => void) | null = null;
  onEnlarge: (() => void) | null = null;
  onBuyAnimal: ((kind: AnimalKind) => void) | null = null;
  onSellAnimal: ((kind: AnimalKind) => void) | null = null;
  onRemoveCycle: ((step: 1 | -1) => void) | null = null;

  constructor() {
    this.pauseBtn.addEventListener('click', () => this.onPause?.());
    this.muteBtn.addEventListener('click', () => this.onMute?.());
    this.viewBtn.addEventListener('click', () => {
      this.viewBtn.blur();
      this.onView?.();
    });
    this.setMuted(false);
    for (const type of Object.keys(this.buildButtons) as PlateType[]) {
      this.buildButtons[type].addEventListener('click', () => this.onBuild?.(type));
    }
    this.removeBtn.addEventListener('click', () => this.onRemove?.());
    this.planetBtn.addEventListener('click', () => this.onEnlarge?.());
    $('visit-back').addEventListener('click', () => this.onVisitBack?.());
    this.visitSave.addEventListener('click', () => this.onVisitSave?.());
    this.toolsBtn.addEventListener('click', () => {
      this.toolsBtn.blur();
      this.toggleTools();
    });
    this.animalsBtn.addEventListener('click', () => {
      this.animalsBtn.blur();
      this.toggleAnimals();
    });
    this.buildToolRows();
    this.buildAnimalRows();
    this.refreshTools();
    this.refreshAnimals();
    $('remove-prev').addEventListener('click', () => this.onRemoveCycle?.(-1));
    $('remove-next').addEventListener('click', () => this.onRemoveCycle?.(1));
    this.setInventory(0, 0);
  }

  /** Erzeugt für jedes Upgrade eine Zeile im Werkzeug-Fenster. */
  private buildToolRows(): void {
    const list = $('tools-list');
    const planet = document.createElement('div');
    planet.className = 'tool-row';
    planet.innerHTML =
      '<span class="tool-icon" aria-hidden="true">🌍</span>' +
      '<div class="tool-info"><b class="tool-name"></b><span class="tool-desc"></span></div>' +
      '<button class="tool-btn" type="button"></button>';
    const pbtn = planet.querySelector('.tool-btn') as HTMLButtonElement;
    pbtn.addEventListener('click', () => this.onEnlarge?.());
    this.planetRow = { name: planet.querySelector('.tool-name') as HTMLElement, desc: planet.querySelector('.tool-desc') as HTMLElement, btn: pbtn };
    list.appendChild(planet);
    for (const tool of TOOL_IDS) {
      const row = document.createElement('div');
      row.className = 'tool-row';
      row.innerHTML =
        `<span class="tool-icon" aria-hidden="true">${TOOL_DEFS[tool].icon}</span>` +
        '<div class="tool-info"><b class="tool-name"></b><span class="tool-desc"></span></div>' +
        '<button class="tool-btn" type="button"></button>';
      const btn = row.querySelector('.tool-btn') as HTMLButtonElement;
      btn.addEventListener('click', () => this.onUpgrade?.(tool));
      this.toolRows[tool] = { name: row.querySelector('.tool-name') as HTMLElement, desc: row.querySelector('.tool-desc') as HTMLElement, btn };
      list.appendChild(row);
    }
  }

  /** Erzeugt für jede Tierart eine Zeile (kaufen / verkaufen) im Tier-Fenster. */
  private buildAnimalRows(): void {
    const list = $('animals-list');
    for (const kind of ANIMAL_KINDS) {
      const def = ANIMALS.kinds[kind];
      const cost = [def.cost.wood > 0 ? `${def.cost.wood} Holz` : '', def.cost.stone > 0 ? `${def.cost.stone} Stein` : ''].filter(Boolean).join(' + ');
      const gain = def.yield.wood > 0 ? `${def.yield.wood} Holz` : `${def.yield.stone} Stein`;
      const row = document.createElement('div');
      row.className = 'tool-row animal-row';
      row.innerHTML =
        `<span class="tool-icon" aria-hidden="true">${def.icon}</span>` +
        '<div class="tool-info"><b class="tool-name"></b>' +
        `<span class="tool-desc">Kostet ${cost} · bringt alle ${def.every} s ${gain}</span></div>` +
        '<div class="animal-actions">' +
        `<button class="tool-btn animal-sell" type="button" aria-label="${def.label} verkaufen" title="Verkaufen (halber Preis)">−</button>` +
        `<button class="tool-btn animal-buy" type="button">Kaufen</button></div>`;
      const buy = row.querySelector('.animal-buy') as HTMLButtonElement;
      const sell = row.querySelector('.animal-sell') as HTMLButtonElement;
      buy.addEventListener('click', () => this.onBuyAnimal?.(kind));
      sell.addEventListener('click', () => this.onSellAnimal?.(kind));
      this.animalRows[kind] = { name: row.querySelector('.tool-name') as HTMLElement, buy, sell };
      list.appendChild(row);
    }
  }

  /** Tier-Fenster ein-/ausblenden (Taste T, Knopf 🐾); ist mit dem Upgrade-Fenster nie gleichzeitig offen. */
  toggleAnimals(force?: boolean): void {
    if (this.visit && force !== false) return;
    const open = force ?? this.animalsPanel.classList.contains('hidden');
    if (open) this.toggleTools(false);
    this.animalsPanel.classList.toggle('hidden', !open);
    this.animalsBtn.classList.toggle('active', open);
    this.animalsBtn.setAttribute('aria-expanded', String(open));
  }

  /** Anzahl je Art, belegte und verfügbare Tierplätze. */
  setAnimals(counts: Record<AnimalKind, number>, used: number, capacity: number): void {
    this.animalCounts = { ...counts };
    this.animalUsed = used;
    this.animalCapacity = capacity;
    this.refreshAnimals();
  }

  private refreshAnimals(): void {
    const { wood, stone } = this.lastInv;
    const full = this.animalUsed >= this.animalCapacity;
    this.animalsInfo.textContent =
      `${this.animalUsed} von ${this.animalCapacity} Plätzen belegt · ${ANIMALS.perPlate} Tiere pro Platte` +
      (full && this.animalCapacity < ANIMALS.max ? ' – baue mehr Platten' : '');
    for (const kind of ANIMAL_KINDS) {
      const def = ANIMALS.kinds[kind];
      const row = this.animalRows[kind];
      const n = this.animalCounts[kind];
      row.name.textContent = `${def.label} · ${n}`;
      const affordable = wood >= def.cost.wood && stone >= def.cost.stone;
      row.buy.disabled = full;
      row.buy.classList.toggle('affordable', !full && affordable);
      const v = animalSellValue(kind);
      const back = [v.wood > 0 ? `+${v.wood} Holz` : '', v.stone > 0 ? `+${v.stone} Stein` : ''].filter(Boolean).join(' ');
      row.sell.title = `Verkaufen (${back})`;
      row.sell.disabled = n === 0;
    }
  }

  /** Werkzeug-Fenster ein-/ausblenden (Taste U, Knopf 🛠️). */
  toggleTools(force?: boolean): void {
    const open = force ?? this.toolsPanel.classList.contains('hidden');
    if (open) this.toggleAnimals(false);
    this.toolsPanel.classList.toggle('hidden', !open);
    this.toolsBtn.classList.toggle('active', open);
    this.toolsBtn.setAttribute('aria-expanded', String(open));
  }

  setTools(levels: ToolLevels): void {
    this.toolLevels = { ...levels };
    this.refreshTools();
    this.refreshBuild(); // Baumeister senkt die Plattenpreise
  }

  /** Planetengröße (Stufe) und ob der Ozean voll ist: zeigt den Knopf „Planet vergrößern“. */
  setPlanet(level: number, ready: boolean, percent: number, free: number): void {
    this.planetLevel = level;
    this.planetFull = ready;
    this.planetPercent = percent;
    this.planetFree = free;
    this.refreshPlanet();
  }

  private refreshPlanet(): void {
    const row = this.planetRow;
    if (!row) return;
    const { wood, stone } = this.lastInv;
    const level = this.planetLevel;
    const free = this.visit?.edit === true;
    const cost = planetUpgradeCost(level);
    row.name.textContent = `Planet · Größe ${level + 1} von ${PLANET.sizes}`;
    if (!cost) {
      row.desc.textContent = `Radius ${planetRadius(level)} – größer geht es nicht`;
      row.btn.textContent = 'Max';
      row.btn.disabled = true;
      row.btn.classList.remove('affordable');
      this.planetBtn.classList.add('hidden');
      return;
    }
    const enough = free || (wood >= cost.wood && stone >= cost.stone);
    const ready = free || this.planetFull;
    const nf = (n: number): string => n.toLocaleString('de-DE');
    const parts = free ? ['gratis'] : [cost.wood > 0 ? `🪵 ${nf(cost.wood)}` : '', cost.stone > 0 ? `🪨 ${nf(cost.stone)}` : ''].filter(Boolean);
    const left = this.planetFree === 1 ? 'noch 1 freier Platz' : `noch ${this.planetFree} freie Plätze`;
    const state = free
      ? 'gratis'
      : this.planetFree === 0
        ? 'der Ozean ist voll'
        : ready
          ? `Ozean zu ${this.planetPercent} % gefüllt (${left})`
          : `ab 50 % gefüllt, jetzt ${this.planetPercent} % (${left})`;
    row.desc.textContent = `Radius ${planetRadius(level)} → ${planetRadius(level + 1)} · ${state}`;
    row.btn.textContent = parts.join(' ');
    row.btn.title = 'Planet vergrößern';
    row.btn.disabled = !ready;
    row.btn.classList.toggle('affordable', ready && enough);
    // In der Bauleiste erscheint der Knopf, sobald nichts mehr passt
    const show = ready && !(this.visit !== null && !this.visit.edit);
    this.planetBtn.classList.toggle('hidden', !show);
    (this.planetBtn.querySelector('.b-cost') as HTMLElement).innerHTML = parts.map((t) => `<span>${t}</span>`).join('');
    this.planetBtn.classList.toggle('affordable', ready && enough);
  }

  private refreshTools(): void {
    const { wood, stone } = this.lastInv;
    this.refreshPlanet();
    for (const tool of TOOL_IDS) {
      const level = this.toolLevels[tool];
      const row = this.toolRows[tool];
      const def = TOOL_DEFS[tool];
      const pips = '●'.repeat(level) + '○'.repeat(TOOLS.maxLevel - level);
      row.name.textContent = `${def.label} · ${TOOLS.materials[level - 1]}  ${pips}`;
      const cost = toolUpgradeCost(tool, level);
      const stat = def.stat ? `${def.stat}: ` : '';
      row.desc.textContent = cost ? `${stat}${def.describe(level)} → ${def.describe(level + 1)}` : `${stat}${def.describe(level)}`;
      if (!cost) {
        row.btn.textContent = 'Max';
        row.btn.disabled = true;
        row.btn.classList.remove('affordable');
      } else {
        const parts = [cost.wood > 0 ? `🪵 ${cost.wood}` : '', cost.stone > 0 ? `🪨 ${cost.stone}` : ''].filter(Boolean);
        row.btn.textContent = `Upgrade ${parts.join(' ')}`;
        row.btn.disabled = false;
        row.btn.classList.toggle('affordable', wood >= cost.wood && stone >= cost.stone);
      }
    }
  }

  /** Abbau-Modus: Knopf leuchtet, der nächste Druck entfernt die rot markierte Platte. */
  setRemoveMode(on: boolean): void {
    this.removeBtn.classList.toggle('active', on);
    this.removeHint.textContent = on ? 'Nochmal: entfernen' : 'Kosten zurück';
    this.removeNav.classList.toggle('hidden', !on);
    if (!on) this.setRemoveTag('', 0, 0);
  }

  /** Schild über der zum Abbau gewählten Platte (Typ und Rückgabe); leerer Text blendet aus. */
  setRemoveTag(text: string, x: number, y: number): void {
    if (!text) {
      this.removeTagEl.classList.add('hidden');
      return;
    }
    if (this.removeTagEl.textContent !== text) this.removeTagEl.textContent = text;
    this.removeTagEl.classList.remove('hidden');
    this.removeTagEl.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px) translate(-50%, -100%)`;
  }

  /** Uhrzeit auf der Startinsel; Sonne am Tag, Mond in der Nacht. */
  setClock(text: string, isDay: boolean): void {
    this.clock.textContent = text;
    this.clockIcon.textContent = isDay ? '☀️' : '🌙';
  }

  showBuildBar(visible: boolean): void {
    this.buildWanted = visible;
    this.refreshBar();
  }

  /** Besuch (nur ansehen) bzw. Admin-Bearbeitung einer fremden Insel: eigene Leiste, Bauen nur beim Admin (gratis). */
  setVisit(name: string | null, edit: boolean): void {
    this.visit = name === null ? null : { name, edit };
    this.visitBar.classList.toggle('hidden', name === null);
    this.visitSave.classList.toggle('hidden', !edit);
    if (name !== null) {
      this.visitText.textContent = edit ? `✏️ Admin-Bearbeitung: ${name}` : `👁️ Besuch bei ${name} – nur zuschauen`;
      this.toggleTools(false);
      this.toggleAnimals(false);
    }
    this.toolsBtn.classList.toggle('hidden', name !== null);
    this.animalsBtn.classList.toggle('hidden', name !== null);
    this.refreshBar();
    this.refreshBuild();
    this.refreshPlanet();
  }

  private refreshBar(): void {
    const v = this.visit;
    this.buildBar.classList.toggle('hidden', !this.buildWanted || (v !== null && !v.edit));
  }

  setInventory(wood: number, stone: number): void {
    this.resWood.textContent = String(wood);
    this.resStone.textContent = String(stone);
    if (wood !== this.lastInv.wood) this.bump(this.resWood);
    if (stone !== this.lastInv.stone) this.bump(this.resStone);
    this.lastInv = { wood, stone };
    this.refreshBuild();
    this.refreshTools();
    this.refreshAnimals();
  }

  /** Anzahl gekaufter Platten: schaltet Typen frei und verändert die Preise. */
  setExtraPlates(extra: number): void {
    this.extraPlates = extra;
    this.refreshBuild();
  }

  private refreshBuild(): void {
    const { wood, stone } = this.lastInv;
    const free = this.visit?.edit === true;
    for (const type of Object.keys(this.buildButtons) as PlateType[]) {
      const btn = this.buildButtons[type];
      if (free) {
        (btn.querySelector('.b-cost') as HTMLElement).innerHTML = '<span>gratis</span>';
        btn.classList.remove('locked');
        btn.classList.add('affordable');
        continue;
      }
      const unlocked = plateUnlocked(type, this.extraPlates);
      const cost = plateCost(type, this.extraPlates, this.toolLevels.builder);
      const parts: string[] = [];
      if (!unlocked) {
        parts.push(`🔒 ab ${BUILD.recipes[type].unlockAt} Platten`);
      } else {
        if (cost.stone > 0) parts.push(`🪨 ${cost.stone}`);
        if (cost.wood > 0) parts.push(`🪵 ${cost.wood}`);
      }
      const costEl = btn.querySelector('.b-cost') as HTMLElement;
      costEl.innerHTML = parts.map((t) => `<span>${t}</span>`).join('');
      btn.classList.toggle('locked', !unlocked);
      btn.classList.toggle('affordable', unlocked && wood >= cost.wood && stone >= cost.stone);
    }
  }

  /** Hack-Fortschritt über dem Baum/Felsen; progress < 0 blendet aus. */
  setChop(progress: number, x: number, y: number): void {
    if (progress < 0) {
      this.chopBar.classList.add('hidden');
      return;
    }
    this.chopBar.classList.remove('hidden');
    this.chopBar.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    this.chopFill.style.width = `${Math.min(100, progress * 100)}%`;
  }

  popup(text: string, x: number, y: number): void {
    const el = document.createElement('div');
    el.className = 'popup';
    el.textContent = text;
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    el.addEventListener('animationend', () => el.remove());
    this.popups.appendChild(el);
  }

  toast(text: string): void {
    this.toastEl.textContent = text;
    this.toastEl.classList.remove('show');
    void this.toastEl.offsetWidth;
    this.toastEl.classList.add('show');
  }

  private bump(el: HTMLElement): void {
    el.classList.remove('bump');
    void el.offsetWidth;
    el.classList.add('bump');
  }

  show(visible: boolean): void {
    this.root.classList.toggle('hidden', !visible);
  }

  setMuted(muted: boolean): void {
    this.muteBtn.innerHTML = muted ? ICON_SOUND_OFF : ICON_SOUND_ON;
    this.muteBtn.setAttribute('aria-pressed', String(muted));
  }
}
