/**
 * Erkennt, dass es eine neuere Version des Spiels gibt. Ein Tab, der schon lange offen ist (oder den der Browser aus
 * dem Zwischenspeicher holt), läuft sonst unbemerkt mit altem Code. Beim Bauen entsteht `version.json`; weicht die
 * Nummer dort von der eingebauten ab, wird `onNew` aufgerufen.
 */

const CHECK_EVERY_MS = 5 * 60 * 1000;

export function watchForUpdates(onNew: () => void): void {
  const mine = __APP_VERSION__;
  if (mine === 'dev') return; // Dev-Server: kein version.json
  let done = false;
  let last = 0;

  const check = async (): Promise<void> => {
    if (done || Date.now() - last < 30_000) return;
    last = Date.now();
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}version.json?t=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) return;
      const data: unknown = await res.json();
      const latest = data && typeof data === 'object' ? (data as { version?: unknown }).version : undefined;
      if (typeof latest === 'string' && latest !== mine) {
        done = true;
        onNew();
      }
    } catch {
      /* offline o. Ä.: später nochmal */
    }
  };

  window.setInterval(() => void check(), CHECK_EVERY_MS);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) void check();
  });
  window.addEventListener('focus', () => void check());
  void check();
}
