/**
 * Spieleinstellungen (localStorage, alles in try/catch).
 * Standard: friedlicher Modus ohne Meteoriten. Der Schlüssel trägt eine Version, damit
 * ältere gespeicherte Werte den neuen Standard nicht überschreiben.
 */

export type ViewId = 'chase' | 'far' | 'top' | 'first';

export const VIEWS: readonly ViewId[] = ['chase', 'far', 'top', 'first'];

export const VIEW_LABELS: Record<ViewId, string> = {
  chase: 'Verfolger',
  far: 'Weit',
  top: 'Vogelperspektive',
  first: 'Ego-Ansicht',
};

export interface Settings {
  /** false (Standard): keine Meteoriten. An: Meteoriten zerstören Platten (der Spieler bleibt unverletzt) */
  meteors: boolean;
  view: ViewId;
}

const KEY = 'tpr.settings.v2';

export function loadSettings(): Settings {
  const fallback: Settings = { meteors: false, view: 'chase' };
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<Settings>;
    return {
      meteors: typeof parsed.meteors === 'boolean' ? parsed.meteors : fallback.meteors,
      view: VIEWS.includes(parsed.view as ViewId) ? (parsed.view as ViewId) : fallback.view,
    };
  } catch {
    return fallback;
  }
}

export function saveSettings(settings: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    /* ignorieren */
  }
}
