/**
 * Client für die Online-API (Cloudflare Worker + D1, siehe worker/).
 * Der Geräte-Code (Token) wird nur als `Authorization: Bearer` gesendet.
 */
import type { SaveData } from '../game/save';
import type { RemoteCommand } from '../game/commands';

/** Öffentliche Adresse des Workers (kein Geheimnis). Per VITE_API_URL überschreibbar, z. B. für lokale Tests. */
export const API_URL: string = (import.meta.env.VITE_API_URL as string | undefined) || 'https://tiny-planet-runner-api.entityavodb.workers.dev';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string | undefined;
  readonly data: Record<string, unknown>;
  constructor(status: number, message: string, data: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.code = typeof data.code === 'string' ? data.code : undefined;
    this.data = data;
  }
  /** Kein Netz / Server nicht erreichbar */
  get offline(): boolean {
    return this.status === 0;
  }
}

export interface RegisterResult {
  name: string;
  token: string;
  admin: boolean;
  rev: number;
}

export interface MeResult {
  name: string;
  admin: boolean;
  rev: number;
  /** Fehlt, wenn sich die Revision nicht geändert hat; null = der Spieler hat (noch) keine Insel */
  save?: SaveData | null;
  commands: Array<RemoteCommand & { id: number }>;
}

export interface PlayerEntry {
  name: string;
  plates: number;
  hasIsland: boolean;
  lastSeen: number;
  online: boolean;
  admin: boolean;
  you: boolean;
  /** Nur für den Admin */
  wood?: number;
  stone?: number;
  banned?: boolean;
  createdAt?: number;
}

export class Api {
  token: string | null = null;

  private async request<T>(method: string, path: string, body?: unknown, keepalive = false): Promise<T> {
    const headers: Record<string, string> = {};
    if (this.token) headers.Authorization = `Bearer ${this.token}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 12000);
    let res: Response;
    try {
      res = await fetch(`${API_URL}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: ctrl.signal, keepalive });
    } catch {
      throw new ApiError(0, 'Server nicht erreichbar');
    } finally {
      window.clearTimeout(timer);
    }
    let data: Record<string, unknown> = {};
    try {
      data = (await res.json()) as Record<string, unknown>;
    } catch {
      /* leere oder ungültige Antwort */
    }
    if (!res.ok) throw new ApiError(res.status, typeof data.error === 'string' ? data.error : `Fehler ${res.status}`, data);
    return data as T;
  }

  register(name: string): Promise<RegisterResult> {
    return this.request('POST', '/api/register', { name });
  }
  loginWithCode(token: string): Promise<RegisterResult> {
    return this.request('POST', '/api/login', { token });
  }
  me(rev: number | null): Promise<MeResult> {
    return this.request('GET', `/api/me${rev === null ? '' : `?rev=${rev}`}`);
  }
  putSave(rev: number, save: SaveData, keepalive = false): Promise<{ rev: number }> {
    return this.request('PUT', '/api/save', { rev, save }, keepalive);
  }
  ack(upTo: number): Promise<unknown> {
    return this.request('POST', '/api/ack', { upTo });
  }
  players(): Promise<{ players: PlayerEntry[]; admin: boolean }> {
    return this.request('GET', '/api/players');
  }
  island(name: string): Promise<{ name: string; rev: number; save: SaveData }> {
    return this.request('GET', `/api/players/${encodeURIComponent(name)}/island`);
  }

  // --- Admin
  private admin<T>(method: string, name: string, action: string, body?: unknown): Promise<T> {
    return this.request(method, `/api/admin/players/${encodeURIComponent(name)}${action ? `/${action}` : ''}`, body);
  }
  give(name: string, wood: number, stone: number): Promise<unknown> {
    return this.admin('POST', name, 'give', { wood, stone });
  }
  setTool(name: string, tool: string, level: number): Promise<unknown> {
    return this.admin('POST', name, 'tools', { tool, level });
  }
  message(name: string, text: string): Promise<unknown> {
    return this.admin('POST', name, 'message', { text });
  }
  setBanned(name: string, banned: boolean): Promise<unknown> {
    return this.admin('POST', name, 'ban', { banned });
  }
  resetIsland(name: string): Promise<unknown> {
    return this.admin('POST', name, 'reset');
  }
  putIsland(name: string, save: SaveData): Promise<{ rev: number }> {
    return this.admin('PUT', name, 'island', { save });
  }
  deletePlayer(name: string): Promise<unknown> {
    return this.admin('DELETE', name, '');
  }
}
