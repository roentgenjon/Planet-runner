/**
 * Verbindet Konto und Spiel: Anmeldung (Name + geheimer Geräte-Code), Spielstand-Abgleich mit dem Server,
 * Befehle des Admins und Änderungen an der eigenen Insel.
 *
 * Regeln: Das lokale Spiel (localStorage) funktioniert immer – auch ohne Konto und ohne Netz. Mit Konto wird
 * jeder Spielstand zusätzlich (gedrosselt) hochgeladen. Der Server zählt eine Revision hoch, wenn der Admin die
 * Insel verändert; dann gewinnt der Serverstand.
 */
import { Emitter } from '../game/Emitter';
import type { Game } from '../game/Game';
import { type SaveData, clearSave, loadSave, writeSave } from '../game/save';
import { Api, ApiError, type MeResult, type RegisterResult } from './api';

const KEY = 'tpr.account.v1';
const PUSH_GAP_MS = 15_000;
const POLL_MS = 12_000;

interface Stored {
  name: string;
  token: string;
  admin: boolean;
  /** Letzte bekannte Server-Revision (null = noch nie abgeglichen) */
  rev: number | null;
  /** Höchste Befehls-ID, die auf diesem Gerät schon angewendet wurde */
  applied: number;
  /** Gehört der lokale Spielstand diesem Konto? */
  ownsSave: boolean;
}

export interface AccountInfo {
  name: string;
  admin: boolean;
}

export type CloudStatus = 'local' | 'connecting' | 'online' | 'unreachable';

interface CloudEvents {
  /** Anmeldung geändert (null = abgemeldet) */
  account: [AccountInfo | null];
  status: [CloudStatus];
  /** Der lokale Spielstand wurde durch den Serverstand ersetzt (Menü neu beschriften) */
  local: [];
  /** Meldung für den Spieler (Toast / Hinweis) */
  message: [string];
}

export class Cloud {
  readonly api = new Api();
  readonly events = new Emitter<CloudEvents>();
  status: CloudStatus = 'local';

  private readonly game: Game;
  private acct: Stored | null = null;
  private pending: SaveData | null = null;
  private pushTimer = 0;
  private lastPush = 0;
  private pushing = false;
  private syncing = false;
  /** Beim ersten Abgleich nach der Anmeldung darf ein anonymer lokaler Stand übernommen werden */
  private claimAnon = false;
  private deferred: { save: SaveData | null; adminChanged: boolean } | null = null;

  constructor(game: Game) {
    this.game = game;
  }

  get account(): AccountInfo | null {
    return this.acct ? { name: this.acct.name, admin: this.acct.admin } : null;
  }

  /** Der geheime Geräte-Code (wie ein Passwort behandeln). */
  get deviceCode(): string | null {
    return this.acct?.token ?? null;
  }

  start(): void {
    try {
      const raw = localStorage.getItem(KEY);
      const s = raw ? (JSON.parse(raw) as Partial<Stored>) : null;
      if (s && typeof s.name === 'string' && typeof s.token === 'string' && /^[0-9a-f]{64}$/.test(s.token)) {
        this.acct = {
          name: s.name,
          token: s.token,
          admin: s.admin === true,
          rev: typeof s.rev === 'number' ? s.rev : null,
          applied: typeof s.applied === 'number' ? s.applied : 0,
          ownsSave: s.ownsSave === true,
        };
        this.api.token = s.token;
      }
    } catch {
      /* ohne Konto weiter */
    }

    this.game.events.on('saved', (data) => {
      if (!this.acct) return;
      this.pending = data;
      this.schedulePush(false);
    });
    this.game.events.on('state', (state) => {
      if (!this.acct) return;
      if (state === 'paused' || state === 'menu') this.schedulePush(true);
      if (state === 'playing') window.setTimeout(() => void this.sync(), 600); // wartende Befehle anwenden
    });
    this.game.events.on('visit', (name) => {
      if (name !== null || !this.deferred) return;
      const d = this.deferred;
      this.deferred = null;
      window.setTimeout(() => this.reconcile(d.save, d.adminChanged), 0);
    });
    window.addEventListener('pagehide', () => void this.flush(true));
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) void this.flush(true);
      else void this.sync();
    });
    window.setInterval(() => {
      if (!document.hidden) void this.sync();
    }, POLL_MS);

    if (this.acct) {
      this.setStatus('connecting');
      void this.sync();
    }
  }

  // ------------------------------------------------------------ Konto

  async register(name: string): Promise<void> {
    this.begin(await this.api.register(name));
  }

  async loginWithCode(code: string): Promise<void> {
    this.begin(await this.api.loginWithCode(code.trim().toLowerCase()));
  }

  private begin(r: RegisterResult): void {
    this.acct = { name: r.name, token: r.token, admin: r.admin, rev: null, applied: 0, ownsSave: false };
    this.api.token = r.token;
    this.claimAnon = true;
    this.persist();
    this.events.emit('account', this.account);
    this.setStatus('connecting');
    void this.sync();
  }

  /** Abmelden: Der Spielstand bleibt online, lokal wird er entfernt (er gehört zum Konto). */
  async logout(): Promise<void> {
    if (!this.acct) return;
    await this.flush(false);
    this.forget();
    clearSave();
    this.events.emit('local');
  }

  private forget(): void {
    window.clearTimeout(this.pushTimer);
    this.pushTimer = 0;
    this.pending = null;
    this.acct = null;
    this.api.token = null;
    try {
      localStorage.removeItem(KEY);
    } catch {
      /* ignorieren */
    }
    this.setStatus('local');
    this.events.emit('account', null);
  }

  /** Konto ist serverseitig weg oder gesperrt: lokal weiterspielen. */
  private drop(message: string): void {
    this.forget();
    this.events.emit('message', message);
  }

  private persist(): void {
    if (!this.acct) return;
    try {
      localStorage.setItem(KEY, JSON.stringify(this.acct));
    } catch {
      /* ignorieren */
    }
  }

  private setStatus(status: CloudStatus): void {
    if (this.status === status) return;
    this.status = status;
    this.events.emit('status', status);
  }

  // ------------------------------------------------------------ Abgleich

  /** Fragt den Server (Revision, Admin-Befehle) und gleicht den Spielstand ab. */
  async sync(): Promise<void> {
    const a = this.acct;
    if (!a || this.syncing) return;
    this.syncing = true;
    try {
      const me = await this.api.me(a.rev);
      if (this.acct !== a) return; // zwischendurch abgemeldet
      this.setStatus('online');
      this.handleMe(a, me);
    } catch (e) {
      this.handleError(e);
    } finally {
      this.syncing = false;
    }
  }

  private handleMe(a: Stored, me: MeResult): void {
    a.name = me.name;
    a.admin = me.admin;
    const prevRev = a.rev;
    a.rev = me.rev;
    this.events.emit('account', this.account);
    if (me.save !== undefined) this.reconcile(me.save, prevRev !== null && prevRev !== me.rev);
    this.persist();
    this.applyCommands(a, me);
    if (this.pending) this.schedulePush(false);
  }

  /** Serverstand und lokaler Stand: Admin-Änderungen gewinnen, sonst der neuere Stand. */
  private reconcile(server: SaveData | null, adminChanged: boolean): void {
    const a = this.acct;
    if (!a) return;
    const g = this.game;
    if (g.visiting) {
      this.deferred = { save: server, adminChanged }; // nach dem Besuch anwenden
      return;
    }
    const live = g.inOwnGame;
    const local = loadSave();
    const usable = local !== null && (a.ownsSave || this.claimAnon);
    this.claimAnon = false;

    if (adminChanged || (server && live && (!usable || server.savedAt > local!.savedAt))) {
      // Serverstand übernehmen
      if (live) {
        g.reloadFrom(server);
        this.events.emit('message', adminChanged ? 'Der Admin hat deine Insel verändert' : 'Neuerer Spielstand von deinem Konto geladen');
      } else if (server) {
        writeSave(server);
      } else {
        clearSave();
      }
      this.pending = null;
      this.events.emit('local');
    } else if (server && (!usable || server.savedAt > local!.savedAt)) {
      writeSave(server);
      this.events.emit('local');
    } else if (!usable && local) {
      clearSave(); // Stand eines anderen Kontos, hier nicht verwenden
      this.events.emit('local');
    } else if (usable && (!server || local!.savedAt >= server.savedAt)) {
      this.pending = local; // lokaler Stand ist neuer: hochladen
    }
    a.ownsSave = true;
  }

  private applyCommands(a: Stored, me: MeResult): void {
    if (me.commands.length === 0 || !this.game.inOwnGame) return; // warten, bis eine Partie läuft
    const maxId = Math.max(...me.commands.map((c) => c.id));
    for (const c of me.commands) {
      if (c.id > a.applied) this.game.applyCommand(c);
    }
    a.applied = Math.max(a.applied, maxId);
    this.persist();
    this.schedulePush(true);
    this.api.ack(maxId).catch(() => undefined);
  }

  private handleError(e: unknown): void {
    if (e instanceof ApiError && (e.status === 401 || (e.status === 403 && e.code === 'banned'))) {
      this.drop(e.code === 'banned' ? 'Dein Konto wurde gesperrt – du spielst ohne Konto weiter.' : 'Dieses Konto gibt es nicht mehr – du spielst ohne Konto weiter.');
      return;
    }
    this.setStatus('unreachable');
  }

  // ------------------------------------------------------------ Hochladen

  private schedulePush(immediate: boolean): void {
    if (!this.acct) return;
    if (this.pushTimer && !immediate) return;
    window.clearTimeout(this.pushTimer);
    const wait = immediate ? 0 : Math.max(500, this.lastPush + PUSH_GAP_MS - Date.now());
    this.pushTimer = window.setTimeout(() => {
      this.pushTimer = 0;
      void this.flush(false);
    }, wait);
  }

  /** Lädt den neuesten Spielstand hoch (keepalive: überlebt das Schließen der Seite). */
  private async flush(keepalive: boolean): Promise<void> {
    const a = this.acct;
    const data = this.pending;
    if (!a || !data || this.pushing || a.rev === null) return;
    this.pending = null;
    this.pushing = true;
    try {
      const res = await this.api.putSave(a.rev, data, keepalive);
      a.rev = res.rev;
      this.lastPush = Date.now();
      this.persist();
      this.setStatus('online');
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        a.rev = typeof e.data.rev === 'number' ? e.data.rev : a.rev;
        this.persist();
        this.reconcile((e.data.save as SaveData | null | undefined) ?? null, true);
      } else if (e instanceof ApiError && (e.status === 401 || e.code === 'banned')) {
        this.handleError(e);
      } else {
        this.pending ??= data;
        if (e instanceof ApiError && e.status === 429) {
          this.lastPush = Date.now() - PUSH_GAP_MS + 5000; // zu schnell: in ~5 s erneut
        } else {
          this.lastPush = Date.now() + PUSH_GAP_MS; // Pause nach Fehlern
          this.setStatus('unreachable');
        }
      }
    } finally {
      this.pushing = false;
      if (this.pending && this.acct && !this.pushTimer) this.schedulePush(false);
    }
  }
}
