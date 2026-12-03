/** Zentrale Spiel-Konfiguration und Balancing. */
export const CONFIG = {
  planet: {
    /** Radius des Ozean-Planeten (fest; die Platten wachsen nicht mit, es gibt keine Runden mehr) */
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
    /** Maximal so viele Platten gleichzeitig */
    max: 70,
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
 * Werkzeug-Upgrades: Axt (Bäume) und Spitzhacke (Felsen) haben je 4 Stufen (Stein → Eisen → Gold → Diamant).
 * `time` ist der Faktor auf die Hackzeit, `bonus` die zusätzliche Menge je Ernte, `cost[i]` der Preis für Stufe i + 2.
 */
export const TOOLS = {
  maxLevel: 4,
  materials: ['Stein', 'Eisen', 'Gold', 'Diamant'],
  axe: {
    label: 'Axt',
    time: [1, 0.75, 0.55, 0.4],
    bonus: [0, 1, 2, 3],
    cost: [
      { wood: 14, stone: 0 },
      { wood: 24, stone: 6 },
      { wood: 36, stone: 16 },
    ],
  },
  pick: {
    label: 'Spitzhacke',
    time: [1, 0.75, 0.55, 0.4],
    bonus: [0, 1, 2, 3],
    cost: [
      { wood: 10, stone: 6 },
      { wood: 16, stone: 14 },
      { wood: 24, stone: 24 },
    ],
  },
} as const;

export type ToolId = 'axe' | 'pick';

/** Preis, um ein Werkzeug von `level` auf `level + 1` zu bringen (null = bereits auf Maximum). */
export function toolUpgradeCost(tool: ToolId, level: number): { wood: number; stone: number } | null {
  if (level >= TOOLS.maxLevel) return null;
  return TOOLS[tool].cost[level - 1];
}

/** Faktor auf die Hackzeit. */
export function toolTime(tool: ToolId, level: number): number {
  return TOOLS[tool].time[Math.min(level, TOOLS.maxLevel) - 1];
}

/** Zusätzliche Menge pro Ernte. */
export function toolBonus(tool: ToolId, level: number): number {
  return TOOLS[tool].bonus[Math.min(level, TOOLS.maxLevel) - 1];
}

/** Anzahl Holz/Stein für die nächste Platte, wenn schon `extra` Platten gekauft wurden. */
export function plateCost(type: PlateType, extra: number): { wood: number; stone: number } {
  const r = BUILD.recipes[type];
  return { wood: r.wood + Math.floor(extra / BUILD.priceStep), stone: r.stone };
}

/** Ab wie vielen gekauften Platten ein Typ freigeschaltet ist. */
export function plateUnlocked(type: PlateType, extra: number): boolean {
  return extra >= BUILD.recipes[type].unlockAt;
}
