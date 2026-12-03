/**
 * Validierung und Plausibilitätsprüfung für eingereichte Scores.
 *
 * Die Spielregeln (Kristalle pro Runde, Punkte pro Kristall) spiegeln src/game/config.ts im
 * Frontend. Ändert sich das Scoring dort, muss es hier nachgezogen werden.
 */

export const NAME_MAX_LENGTH = 16;
export const MAX_ROUND = 40;
export const MAX_DURATION_MS = 2 * 60 * 60 * 1000; // 2 Stunden
export const MIN_DURATION_MS = 2000;
/** Schnellstmögliche Sammelrate (Kristalle pro Sekunde) – bewusst großzügig geschätzt. */
export const MAX_CRYSTALS_PER_SECOND = 2;
/** Toleranz für Messungenauigkeiten (z. B. Frame-Zeiten), in Millisekunden. */
export const GRACE_MS = 4000;

/** Erlaubt sind Buchstaben, Ziffern, Leerzeichen, Unterstrich und Bindestrich. */
const NAME_PATTERN = /^[\p{L}\p{Nd} _-]+$/u;

export function crystalsForRound(round: number): number {
  return 5 + 2 * round;
}

export function pointsPerCrystal(round: number): number {
  return 10 * round;
}

/** Punkte, die allein durch das vollständige Abschließen aller Runden vor `round` entstehen. */
export function minScoreForRound(round: number): number {
  let sum = 0;
  for (let r = 1; r < round; r++) sum += crystalsForRound(r) * pointsPerCrystal(r);
  return sum;
}

/** Maximal erreichbare Punkte, wenn das Spiel in `round` endet (Runde nicht abgeschlossen). */
export function maxScoreForRound(round: number): number {
  return minScoreForRound(round) + (crystalsForRound(round) - 1) * pointsPerCrystal(round);
}

/** Anzahl Kristalle, die für das Erreichen von `round` mindestens eingesammelt wurden. */
export function crystalsToReachRound(round: number): number {
  let n = 0;
  for (let r = 1; r < round; r++) n += crystalsForRound(r);
  return n;
}

export interface ScoreSubmission {
  name: string;
  score: number;
  round: number;
  duration_ms: number;
}

export type ValidationResult = { ok: true; value: ScoreSubmission } | { ok: false; error: string };

export function normalizeName(raw: string): string {
  return raw.normalize('NFC').trim();
}

export function isValidName(name: string): boolean {
  const len = [...name].length;
  return len >= 1 && len <= NAME_MAX_LENGTH && NAME_PATTERN.test(name);
}

function isInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isSafeInteger(v);
}

/** Prüft Form, Wertebereiche und Plausibilität. Gibt eine nutzerfreundliche Fehlermeldung zurück. */
export function validateSubmission(body: unknown): ValidationResult {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return { ok: false, error: 'Ungültiger Request-Body.' };
  }
  const b = body as Record<string, unknown>;

  if (typeof b.name !== 'string') return { ok: false, error: 'Name fehlt.' };
  const name = normalizeName(b.name);
  if (!isValidName(name)) {
    return { ok: false, error: 'Name muss 1–16 Zeichen lang sein (Buchstaben, Zahlen, Leerzeichen, _ und -).' };
  }

  if (!isInt(b.score) || b.score < 1 || b.score > 10_000_000) return { ok: false, error: 'Ungültiger Score.' };
  if (!isInt(b.round) || b.round < 1 || b.round > MAX_ROUND) return { ok: false, error: 'Ungültige Runde.' };
  if (!isInt(b.duration_ms) || b.duration_ms < MIN_DURATION_MS || b.duration_ms > MAX_DURATION_MS) {
    return { ok: false, error: 'Ungültige Spielzeit.' };
  }

  const { score, round } = b as { score: number; round: number };
  const durationMs = b.duration_ms as number;

  // 1) Struktur: Der Score muss zur Runde passen (Punkte aus abgeschlossenen Runden bis zum Rundenmaximum).
  if (score < minScoreForRound(round) || score > maxScoreForRound(round)) {
    return { ok: false, error: 'Score und Runde passen nicht zusammen.' };
  }

  // 2) Rate: Die Kristalle bis zu dieser Runde müssen in der Spielzeit machbar sein.
  const seconds = (durationMs + GRACE_MS) / 1000;
  const maxCrystals = Math.ceil(seconds * MAX_CRYSTALS_PER_SECOND);
  if (crystalsToReachRound(round) > maxCrystals) {
    return { ok: false, error: 'Spielzeit ist für diese Runde unplausibel kurz.' };
  }

  // 3) Punkte pro Sekunde: Score darf die theoretisch mögliche Rate nicht übersteigen.
  const maxScoreByRate = maxCrystals * pointsPerCrystal(round);
  if (score > maxScoreByRate) {
    return { ok: false, error: 'Score ist im Verhältnis zur Spielzeit unplausibel hoch.' };
  }

  return { ok: true, value: { name, score, round, duration_ms: durationMs } };
}
