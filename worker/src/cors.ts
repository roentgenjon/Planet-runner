const LOCALHOST_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/;

/** Liefert die Origin zurück, wenn sie erlaubt ist (konfigurierte Origins oder localhost), sonst null. */
export function resolveAllowedOrigin(origin: string | null, allowedOriginVar: string | undefined): string | null {
  if (!origin) return null;
  const allowed = (allowedOriginVar ?? '')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  if (allowed.includes(origin)) return origin;
  if (LOCALHOST_ORIGIN.test(origin)) return origin;
  return null;
}

export function corsHeaders(allowedOrigin: string | null): Record<string, string> {
  const headers: Record<string, string> = { Vary: 'Origin' };
  if (allowedOrigin) {
    headers['Access-Control-Allow-Origin'] = allowedOrigin;
    headers['Access-Control-Allow-Methods'] = 'GET, POST, PUT, DELETE, OPTIONS';
    headers['Access-Control-Allow-Headers'] = 'Content-Type, Authorization';
    headers['Access-Control-Max-Age'] = '86400';
  }
  return headers;
}
