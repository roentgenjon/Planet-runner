/** Lokaler Highscore und letzter Spielername (localStorage, alles in try/catch). */

const KEY_BEST = 'tpr.best';
const KEY_NAME = 'tpr.name';

export interface LocalBest {
  score: number;
  round: number;
}

export function loadBest(): LocalBest | null {
  try {
    const raw = localStorage.getItem(KEY_BEST);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LocalBest>;
    if (typeof parsed.score === 'number' && Number.isFinite(parsed.score) && parsed.score > 0) {
      return { score: parsed.score, round: Number(parsed.round) || 1 };
    }
  } catch {
    /* kaputt oder nicht verfügbar */
  }
  return null;
}

/** Speichert den Score, falls er besser ist. Gibt true zurück, wenn es ein neuer Rekord ist. */
export function saveBestIfHigher(score: number, round: number): boolean {
  const current = loadBest();
  if (current && current.score >= score) return false;
  try {
    localStorage.setItem(KEY_BEST, JSON.stringify({ score, round }));
  } catch {
    /* ignorieren */
  }
  return true;
}

export function loadName(): string {
  try {
    return localStorage.getItem(KEY_NAME) ?? '';
  } catch {
    return '';
  }
}

export function saveName(name: string): void {
  try {
    localStorage.setItem(KEY_NAME, name);
  } catch {
    /* ignorieren */
  }
}
