/** Holt ein Pflicht-Element aus dem DOM (wirft, wenn es fehlt – das wäre ein Programmierfehler). */
export function $<T extends HTMLElement = HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Element #${id} nicht gefunden`);
  return el as T;
}
