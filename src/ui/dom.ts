/** Holt ein Pflicht-Element aus dem DOM (wirft, wenn es fehlt – das wäre ein Programmierfehler). */
export function $<T extends HTMLElement = HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Element #${id} nicht gefunden`);
  return el as T;
}

export function formatScore(n: number): string {
  return Math.round(n).toLocaleString('de-DE');
}

export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/** Erlaubt Buchstaben, Ziffern, Leerzeichen, Unterstrich und Bindestrich (wie der Worker). */
export function sanitizeName(raw: string): string {
  const cleaned = raw.normalize('NFC').replace(/[^\p{L}\p{Nd} _-]/gu, '');
  return [...cleaned].slice(0, 16).join('');
}

export function isValidName(name: string): boolean {
  const trimmed = name.trim();
  const len = [...trimmed].length;
  return len >= 1 && len <= 16 && /^[\p{L}\p{Nd} _-]+$/u.test(trimmed);
}
