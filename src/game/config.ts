/**
 * Zentrale Spiel-Konfiguration und Balancing.
 *
 * ACHTUNG: `crystalsForRound` und `crystalPoints` werden vom Highscore-Worker
 * (worker/src/validation.ts) für die Plausibilitätsprüfung gespiegelt.
 * Wer das Scoring ändert, muss beide Stellen anpassen.
 */
export const CONFIG = {
  lives: 3,

  planet: {
    baseRadius: 14,
    growPerRound: 2.5,
    maxRadius: 36,
    /** Dauer der Wachstumsanimation in Sekunden */
    growDuration: 1.8,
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
    invulnerableTime: 1.8,
    /** Ab dieser Höhe über dem Boden wird man von Einschlägen nicht getroffen */
    dodgeHeight: 1.0,
  },

  crystal: {
    pickupRadius: 1.9,
    hoverHeight: 1.35,
    respawnDelay: 0.5,
    minDistanceFromPlayer: 9,
    minDistanceBetween: 7,
  },

  camera: {
    fov: 62,
    near: 0.1,
    far: 1500,
  },
} as const;

/** Anzahl Kristalle, die für das Beenden der Runde `round` (1-basiert) nötig sind. */
export function crystalsForRound(round: number): number {
  return 5 + 2 * round;
}

/** Punkte pro Kristall in Runde `round`. */
export function crystalPoints(round: number): number {
  return 10 * round;
}

export function planetRadiusForRound(round: number): number {
  const { baseRadius, growPerRound, maxRadius } = CONFIG.planet;
  return Math.min(maxRadius, baseRadius + (round - 1) * growPerRound);
}

/** Wie viele Kristalle gleichzeitig auf dem Planeten liegen. */
export function activeCrystals(round: number): number {
  return Math.min(3 + Math.ceil(round / 2), 7);
}

/** Vorwarnzeit (Sekunden) zwischen rotem Kreis und Einschlag. */
export function meteorWarnTime(round: number): number {
  return Math.max(0.85, 2.1 - 0.16 * (round - 1));
}

/** Mittlerer Abstand (Sekunden) zwischen zwei Meteoriten-Spawns. */
export function meteorInterval(round: number): number {
  return Math.max(0.55, 2.4 - 0.3 * (round - 1));
}

/** Radius des Einschlagsbereichs. */
export function meteorBlastRadius(round: number): number {
  return 2.3 + 0.12 * Math.min(round, 8);
}

/** Wahrscheinlichkeit, dass ein Meteorit auf die Spielerposition zielt. */
export function meteorAimChance(round: number): number {
  return Math.min(0.75, 0.35 + 0.06 * (round - 1));
}

/** Ressourcen sammeln & Platten im Ozean kaufen. */
export const BUILD = {
  /** Innerhalb dieses Abstands (Bodenstrecke) schlägt die Axt automatisch zu. */
  chopRange: 2.3,
  /** Nur wenn der Spieler langsamer ist (kein Vorbeirennen). */
  chopMaxSpeed: 3.2,
  tree: { wood: 3, chopTime: 1.1, respawn: 28, radius: 0.55 },
  rock: { stone: 2, chopTime: 1.6, respawn: 40, radius: 0.95 },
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

/** Anzahl Holz/Stein für die nächste Platte, wenn schon `extra` Platten gekauft wurden. */
export function plateCost(type: PlateType, extra: number): { wood: number; stone: number } {
  const r = BUILD.recipes[type];
  return { wood: r.wood + Math.floor(extra / BUILD.priceStep), stone: r.stone };
}

/** Ab wie vielen gekauften Platten ein Typ freigeschaltet ist. */
export function plateUnlocked(type: PlateType, extra: number): boolean {
  return extra >= BUILD.recipes[type].unlockAt;
}
