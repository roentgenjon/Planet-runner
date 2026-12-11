/** Zentrale Spiel-Konfiguration und Balancing. */
export const CONFIG = {
  planet: {
    /** Radius des Anfangsplaneten (Stufe 0); größer wird er nur durch „Planet vergrößern“, siehe PLANET */
    radius: 22,
  },

  player: {
    maxSpeed: 9.5,
    accel: 60,
    airAccelFactor: 0.65,
    jumpSpeed: 9.4,
    /** Beim frühen Loslassen wird die Aufwärtsgeschwindigkeit auf diesen Wert begrenzt (Tap ≈ 0,9 Höhe) */
    jumpCutSpeed: 6.4,
    gravity: 27,
    coyoteTime: 0.09,
    jumpBuffer: 0.12,
  },

  /** Optionale Meteoriten (im Menü einschaltbar): zerstören nur Platten. */
  meteor: {
    /** Vorwarnzeit (Sekunden) zwischen rotem Kreis und Einschlag */
    warnTime: 2.4,
    /** Mittlerer Abstand (Sekunden) zwischen zwei Einschlägen */
    interval: 14,
    /** Radius des Einschlagsbereichs */
    blastRadius: 3.2,
  },

  /** Tag-und-Nacht-Zyklus */
  day: {
    /** Dauer eines vollen Tages in Sekunden */
    length: 300,
    /** Uhrzeit beim Start */
    startHour: 9,
  },

  camera: {
    fov: 62,
    near: 0.1,
    far: 1500,
  },
} as const;

/** Ressourcen sammeln & Platten im Ozean kaufen. */
export const BUILD = {
  /** Innerhalb dieses Abstands (Bodenstrecke) schlägt die Axt automatisch zu. */
  chopRange: 2.3,
  /** Nur wenn der Spieler langsamer ist (kein Vorbeirennen). */
  chopMaxSpeed: 3.2,
  /**
   * Nachwachsen: Nach dem Fällen bleibt kurz ein Stumpf, dann sprießt ein Setzling, der in `grow`
   * Sekunden zur vollen Größe wächst. Geerntet wird erst ab 85 % Größe.
   */
  tree: { wood: 3, chopTime: 1.1, stump: 8, grow: 70, radius: 0.55 },
  rock: { stone: 2, chopTime: 1.6, stump: 12, grow: 100, radius: 0.95 },
  /** Neue Setzlinge auf Platten, die Platz haben (Sekunden zwischen zwei Versuchen) */
  seeding: { interval: 22, maxTreesPerPlate: 3, maxRocksPerPlate: 3 },
  /** Wachstumsstand (0..1) von Bäumen/Felsen auf frisch gekauften Platten */
  newPlateGrowth: 0.55,
  plate: {
    /** Umkreisradius einer Sechseck-Platte (Welteinheiten bei Startgröße; wächst mit dem Planeten) */
    radius: 3.2,
    /** Höhe der Oberseite über dem Wasser */
    top: 0.12,
    /** Dicke: so tief ragt die Platte ins Wasser */
    depth: 0.7,
    /**
     * Obergrenze nur für die Grafikpuffer (der größte Planet fasst rund 2000 Platten). „Voll“ heißt: Es gibt keinen
     * freien Platz mehr (der Anfangsozean fasst gut 250 Platten); dann lässt sich der Planet vergrößern, siehe PLANET.
     */
    max: 2400,
    /** Wie weit (Bodenstrecke) die Mitte einer neuen Platte vom Spieler entfernt sein darf */
    reach: 9.5,
    /** Bäume auf den Startplatten */
    startTrees: 4,
  },
  recipes: {
    wood: { label: 'Holzplatte', wood: 4, stone: 0, hp: 2, trees: 1, rocks: 0, unlockAt: 0 },
    rock: { label: 'Felsplatte', wood: 8, stone: 0, hp: 3, trees: 0, rocks: 2, unlockAt: 3 },
    stone: { label: 'Steinplatte', wood: 2, stone: 5, hp: 5, trees: 0, rocks: 0, unlockAt: 3 },
  },
  /** Alle so viele gekaufte Platten wird das Holz jeder Platte um 1 teurer */
  priceStep: 2,
} as const;

export type PlateType = keyof typeof BUILD.recipes;

/**
 * Tiere halten: Tiere leben auf den Platten, laufen dort herum und bringen mit der Zeit Holz oder Stein.
 * `every` = Sekunden zwischen zwei Erträgen (Dünger beschleunigt das), `speed` = Lauftempo in Welteinheiten pro Sekunde,
 * `edge` = Mindestabstand zum Plattenrand in Welteinheiten (große Tiere brauchen mehr Platz).
 */
export type AnimalKind = 'chicken' | 'sheep' | 'cow';

export const ANIMAL_KINDS: readonly AnimalKind[] = ['chicken', 'sheep', 'cow'];

export const ANIMALS = {
  /** So viele Tiere passen auf eine Platte */
  perPlate: 2,
  /** Höchstzahl aller Tiere (Spielstand und Grafik) */
  max: 300,
  /** Beim Verkaufen gibt es diesen Anteil des Preises zurück */
  sellRatio: 0.5,
  kinds: {
    chicken: { label: 'Huhn', icon: '🐔', cost: { wood: 20, stone: 0 }, yield: { wood: 1, stone: 0 }, every: 15, speed: 1.1, edge: 1.2 },
    sheep: { label: 'Schaf', icon: '🐑', cost: { wood: 60, stone: 0 }, yield: { wood: 4, stone: 0 }, every: 40, speed: 0.7, edge: 1.5 },
    cow: { label: 'Kuh', icon: '🐄', cost: { wood: 100, stone: 30 }, yield: { wood: 0, stone: 3 }, every: 30, speed: 0.5, edge: 1.8 },
  },
} as const satisfies {
  perPlate: number;
  max: number;
  sellRatio: number;
  kinds: Record<AnimalKind, { label: string; icon: string; cost: Cost; yield: Cost; every: number; speed: number; edge: number }>;
};

/** Rückerstattung beim Verkauf eines Tiers. */
export function animalSellValue(kind: AnimalKind): Cost {
  const c = ANIMALS.kinds[kind].cost;
  return { wood: Math.floor(c.wood * ANIMALS.sellRatio), stone: Math.floor(c.stone * ANIMALS.sellRatio) };
}

/**
 * Planet vergrößern: Der Planet wächst in `sizes` Größen (Größe 1 = Anfangsplanet). Die Platten behalten ihre Größe,
 * auf der größeren Kugel entsteht freies Wasser für neue Platten. Stufe 0 ist die erste Größe.
 */
export const PLANET = {
  sizes: 100,
  /** Radiuszuwachs pro Stufe */
  radiusStep: 0.4,
  get maxLevel(): number {
    return this.sizes - 1;
  },
};

export function planetRadius(level: number): number {
  const l = Math.max(0, Math.min(PLANET.maxLevel, Math.round(level)));
  return Math.round((CONFIG.planet.radius + l * PLANET.radiusStep) * 100) / 100;
}

/** Preis für die nächste Größe (null = größter Planet): wird mit jeder Stufe teurer, Stein kostet halb so viel wie Holz. */
export function planetUpgradeCost(level: number): Cost | null {
  if (level >= PLANET.maxLevel) return null;
  const l = Math.max(0, Math.round(level));
  const wood = Math.round((300 + 120 * l + 3 * l * l) / 10) * 10;
  return { wood, stone: Math.round(wood / 20) * 10 };
}

/**
 * Upgrades: Jedes Werkzeug hat 4 Stufen (Stein → Eisen → Gold → Diamant). `values[level - 1]` ist der Wert
 * der Stufe, `cost[i]` der Preis für den Sprung auf Stufe i + 2.
 */
export type ToolId = 'axe' | 'pick' | 'boots' | 'spring' | 'reach' | 'grow' | 'builder';

export const TOOL_IDS: readonly ToolId[] = ['axe', 'pick', 'boots', 'spring', 'reach', 'grow', 'builder'];

export interface Cost {
  wood: number;
  stone: number;
}

interface ToolDef {
  label: string;
  icon: string;
  values: readonly number[];
  /** Zweiter Wert pro Stufe (nur Axt/Spitzhacke: Zusatzmenge je Ernte) */
  extra?: readonly number[];
  cost: readonly Cost[];
  /** Name der Kennzahl (leer = Wert beschreibt sich selbst, z. B. „3 Holz in 1,1 s“) */
  stat?: string;
  /** Wert der Kennzahl auf `level` als Text */
  describe: (level: number) => string;
}

const TOOL_AXE_TIME = [1, 0.75, 0.55, 0.4];
const TOOL_AXE_EXTRA = [0, 1, 2, 3];
const BUILDER_MULT = [1, 0.85, 0.7, 0.55];

const at = (arr: readonly number[], level: number): number => arr[Math.max(1, Math.min(arr.length, level)) - 1];
const pct = (x: number): number => Math.round(x * 100);

export const TOOL_DEFS: Record<ToolId, ToolDef> = {
  axe: {
    label: 'Axt',
    icon: '🪓',
    values: TOOL_AXE_TIME,
    extra: TOOL_AXE_EXTRA,
    cost: [
      { wood: 14, stone: 0 },
      { wood: 24, stone: 6 },
      { wood: 36, stone: 16 },
    ],
    describe: (l) =>
      `${BUILD.tree.wood + at(TOOL_AXE_EXTRA, l)} Holz in ${(BUILD.tree.chopTime * at(TOOL_AXE_TIME, l)).toFixed(1)} s`,
  },
  pick: {
    label: 'Spitzhacke',
    icon: '⛏️',
    values: TOOL_AXE_TIME,
    extra: TOOL_AXE_EXTRA,
    cost: [
      { wood: 10, stone: 6 },
      { wood: 16, stone: 14 },
      { wood: 24, stone: 24 },
    ],
    describe: (l) =>
      `${BUILD.rock.stone + at(TOOL_AXE_EXTRA, l)} Stein in ${(BUILD.rock.chopTime * at(TOOL_AXE_TIME, l)).toFixed(1)} s`,
  },
  boots: {
    label: 'Laufstiefel',
    icon: '🥾',
    values: [1, 1.1, 1.2, 1.3],
    cost: [
      { wood: 12, stone: 0 },
      { wood: 20, stone: 4 },
      { wood: 30, stone: 12 },
    ],
    stat: 'Lauftempo',
    describe: (l) => `${pct(at([1, 1.1, 1.2, 1.3], l))} %`,
  },
  spring: {
    label: 'Sprungfedern',
    icon: '🦘',
    values: [1, 1.08, 1.16, 1.24],
    cost: [
      { wood: 10, stone: 4 },
      { wood: 18, stone: 10 },
      { wood: 28, stone: 20 },
    ],
    // Sprunghöhe wächst mit dem Quadrat der Abfluggeschwindigkeit
    stat: 'Sprunghöhe',
    describe: (l) => `${pct(at([1, 1.08, 1.16, 1.24], l) ** 2)} %`,
  },
  reach: {
    label: 'Langer Stiel',
    icon: '📏',
    values: [0, 0.6, 1.2, 1.8],
    cost: [
      { wood: 12, stone: 0 },
      { wood: 22, stone: 6 },
      { wood: 34, stone: 14 },
    ],
    stat: 'Hackreichweite',
    describe: (l) => (BUILD.chopRange + at([0, 0.6, 1.2, 1.8], l)).toFixed(1),
  },
  grow: {
    label: 'Dünger',
    icon: '🧪',
    values: [1, 1.4, 1.8, 2.3],
    cost: [
      { wood: 16, stone: 0 },
      { wood: 26, stone: 8 },
      { wood: 40, stone: 18 },
    ],
    stat: 'Wachstum',
    describe: (l) => `${pct(at([1, 1.4, 1.8, 2.3], l))} %`,
  },
  builder: {
    label: 'Baumeister',
    icon: '🔨',
    values: BUILDER_MULT,
    cost: [
      { wood: 18, stone: 4 },
      { wood: 30, stone: 12 },
      { wood: 44, stone: 24 },
    ],
    stat: 'Plattenpreise',
    describe: (l) => `${pct(at(BUILDER_MULT, l))} %`,
  },
};

export const TOOLS = {
  maxLevel: 4,
  materials: ['Stein', 'Eisen', 'Gold', 'Diamant'],
} as const;

export type ToolLevels = Record<ToolId, number>;

export function defaultToolLevels(): ToolLevels {
  return { axe: 1, pick: 1, boots: 1, spring: 1, reach: 1, grow: 1, builder: 1 };
}

/** Preis, um ein Werkzeug von `level` auf `level + 1` zu bringen (null = bereits auf Maximum). */
export function toolUpgradeCost(tool: ToolId, level: number): Cost | null {
  if (level >= TOOLS.maxLevel) return null;
  return TOOL_DEFS[tool].cost[level - 1];
}

/** Wert der Stufe (Faktor bzw. Zuschlag, je nach Werkzeug). */
export function toolValue(tool: ToolId, level: number): number {
  return at(TOOL_DEFS[tool].values, level);
}

/** Faktor auf die Hackzeit (Axt/Spitzhacke). */
export function toolTime(tool: ToolId, level: number): number {
  return toolValue(tool, level);
}

/** Zusätzliche Menge pro Ernte (Axt/Spitzhacke). */
export function toolBonus(tool: ToolId, level: number): number {
  return at(TOOL_DEFS[tool].extra ?? [0], level);
}

/** Anzahl Holz/Stein für die nächste Platte, wenn schon `extra` Platten gekauft wurden (Baumeister senkt den Preis). */
export function plateCost(type: PlateType, extra: number, builderLevel = 1): Cost {
  const r = BUILD.recipes[type];
  const mult = at(BUILDER_MULT, builderLevel);
  const scale = (n: number): number => (n > 0 ? Math.max(1, Math.round(n * mult)) : 0);
  return { wood: scale(r.wood + Math.floor(extra / BUILD.priceStep)), stone: scale(r.stone) };
}

/** Ab wie vielen gekauften Platten ein Typ freigeschaltet ist. */
export function plateUnlocked(type: PlateType, extra: number): boolean {
  return extra >= BUILD.recipes[type].unlockAt;
}
