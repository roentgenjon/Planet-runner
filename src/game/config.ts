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

/** Ressourcen sammeln & Plattformen bauen. */
export const BUILD = {
  /** Innerhalb dieses Abstands (Bodenstrecke) schlägt die Axt automatisch zu. */
  chopRange: 2.3,
  /** Nur wenn der Spieler langsamer ist (kein Vorbeirennen). */
  chopMaxSpeed: 3.2,
  tree: { wood: 3, chopTime: 1.1, respawn: 28, radius: 0.55 },
  rock: { stone: 2, chopTime: 1.6, respawn: 40, radius: 0.95 },
  /** Ressourcen-Knoten pro Flächeneinheit (Bäume + Felsen zusammen) */
  nodeDensity: 0.0135,
  platform: {
    radius: 1.7,
    thickness: 0.35,
    /** Höhenunterschied pro Ebene (kleiner als die Sprunghöhe) */
    step: 1.1,
    maxLevels: 6,
    /** Abstand zum Spieler beim Platzieren */
    spacing: 3.7,
    /** Mindestabstand zwischen zwei Plattform-Mittelpunkten */
    minGap: 3.5,
  },
  recipes: {
    wood: { wood: 6, stone: 0, hp: 1, label: 'Holzplattform' },
    stone: { wood: 2, stone: 5, hp: 3, label: 'Steinplattform' },
  },
} as const;

export type PlatformType = keyof typeof BUILD.recipes;
