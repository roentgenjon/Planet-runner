import { TOOLS, TOOL_DEFS, TOOL_IDS } from '../game/config';
import type { Game } from '../game/Game';
import { ApiError, type PlayerEntry } from '../net/api';
import type { Cloud, CloudStatus } from '../net/Cloud';
import { $ } from './dom';
import type { Screens } from './Screens';

type Tone = 'err' | 'ok' | '';

const STATUS_TEXT: Record<CloudStatus, string> = {
  local: 'Offline-Spiel (kein Konto)',
  connecting: 'verbinde …',
  online: 'online',
  unreachable: 'Server nicht erreichbar',
};

export function errorText(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.offline) return 'Der Server ist gerade nicht erreichbar. Offline spielen geht trotzdem.';
    if (e.status === 404 && !e.code && e.message === 'Nicht gefunden.') return 'Die Online-Funktionen sind auf dem Server noch nicht eingerichtet. Offline spielen geht trotzdem.';
    return e.message;
  }
  return e instanceof Error ? e.message : 'Unbekannter Fehler';
}

function ago(ts: number): string {
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (s < 90) return 'gerade eben';
  if (s < 3600) return `vor ${Math.round(s / 60)} Min`;
  if (s < 86400) return `vor ${Math.round(s / 3600)} Std`;
  return `vor ${Math.round(s / 86400)} Tagen`;
}

/** Fenster für Konto, Spielerliste/Besuch und das Admin-Panel. */
export class Online {
  private readonly cloud: Cloud;
  private readonly game: Game;
  private readonly screens: Screens;
  private readonly toast: (text: string) => void;

  private readonly accountLabel = $('account-label');
  private readonly accountBtn = $('btn-account');
  private readonly playersBtn = $('btn-players');
  private readonly pausePlayersBtn = $('btn-pause-players');

  private readonly loginForm = $('login-form');
  private readonly loginName = $<HTMLInputElement>('login-name');
  private readonly loginCodeBox = $('login-code-box');
  private readonly loginCode = $<HTMLInputElement>('login-code');
  private readonly accountInfo = $('account-info');
  private readonly accountCode = $('account-code');
  private readonly accountCodeShow = $('account-code-show');
  private readonly loginMsg = $('login-msg');

  private readonly playersList = $('players-list');
  private readonly playersSub = $('players-sub');
  private readonly playersMsg = $('players-msg');

  private readonly adminMsg = $('admin-msg');
  private readonly adminStats = $('admin-stats');
  private readonly admTool = $<HTMLSelectElement>('adm-tool');
  private readonly admLevel = $<HTMLSelectElement>('adm-level');
  private readonly admBan = $('adm-ban');

  private entries: PlayerEntry[] = [];
  private selected: PlayerEntry | null = null;
  private returnTo: 'players' | 'admin' | null = null;
  private visitedName: string | null = null;
  private codeShown = false;

  constructor(cloud: Cloud, game: Game, screens: Screens, toast: (text: string) => void) {
    this.cloud = cloud;
    this.game = game;
    this.screens = screens;
    this.toast = toast;

    // Menü
    screens.onAccount = () => this.openAccount();
    screens.onPlayers = () => this.openPlayers();
    cloud.events.on('account', () => this.refreshMenu());
    cloud.events.on('status', () => this.refreshMenu());
    cloud.events.on('message', (text) => this.toast(text));
    this.refreshMenu();

    // Konto
    $('login-register').addEventListener('click', () => void this.register());
    $('login-code-toggle').addEventListener('click', () => {
      this.loginCodeBox.classList.toggle('hidden');
      if (!this.loginCodeBox.classList.contains('hidden')) this.loginCode.focus();
    });
    $('login-code-btn').addEventListener('click', () => void this.loginWithCode());
    this.loginName.addEventListener('keydown', (e) => e.key === 'Enter' && void this.register());
    this.loginCode.addEventListener('keydown', (e) => e.key === 'Enter' && void this.loginWithCode());
    this.accountCodeShow.addEventListener('click', () => {
      this.codeShown = !this.codeShown;
      this.renderCode();
    });
    $('account-logout').addEventListener('click', () => void this.logout());
    $('login-close').addEventListener('click', () => screens.closeOverlay());

    // Spieler
    $('players-close').addEventListener('click', () => screens.closeOverlay());
    $('players-refresh').addEventListener('click', () => void this.loadPlayers());

    // Admin
    this.buildAdminControls();
    $('admin-back').addEventListener('click', () => {
      this.screens.openOverlay('players');
      void this.loadPlayers();
    });
  }

  // ------------------------------------------------------------ Menü

  private refreshMenu(): void {
    const acct = this.cloud.account;
    this.accountLabel.textContent = acct ? `👤 ${acct.name}${acct.admin ? ' 🛡️' : ''} · ${STATUS_TEXT[this.cloud.status]}` : STATUS_TEXT.local;
    this.accountBtn.textContent = acct ? 'Konto' : 'Anmelden';
    this.playersBtn.textContent = acct?.admin ? '🛡️ Spieler & Admin' : '🏝️ Spieler & Inseln';
    this.pausePlayersBtn.classList.toggle('hidden', !acct || this.visitedName !== null);
    this.pausePlayersBtn.textContent = acct?.admin ? '🛡️ Spieler & Admin' : '🏝️ Spieler';
    // Konto-Fenster nachführen, falls offen
    if (!$('screen-login').classList.contains('hidden')) this.renderAccount();
  }

  // ------------------------------------------------------------ Konto

  private setMsg(el: HTMLElement, text: string, tone: Tone = ''): void {
    el.textContent = text;
    el.classList.toggle('err', tone === 'err');
    el.classList.toggle('ok', tone === 'ok');
  }

  openAccount(note = ''): void {
    this.setMsg(this.loginMsg, note);
    this.codeShown = false;
    this.renderAccount();
    this.screens.openOverlay('login');
    if (!this.cloud.account && !window.matchMedia('(pointer: coarse)').matches) this.loginName.focus();
  }

  private renderAccount(): void {
    const acct = this.cloud.account;
    this.loginForm.classList.toggle('hidden', !!acct);
    this.accountInfo.classList.toggle('hidden', !acct);
    if (acct) {
      $('account-name').textContent = acct.name;
      $('account-badge').textContent = acct.admin ? '🛡️ Admin' : '';
      this.renderCode();
    }
  }

  private renderCode(): void {
    this.accountCode.textContent = this.codeShown ? (this.cloud.deviceCode ?? '') : '••••••••••••••••';
    this.accountCodeShow.textContent = this.codeShown ? 'Verbergen' : 'Anzeigen';
  }

  private async register(): Promise<void> {
    const name = this.loginName.value.trim();
    if (!name) return this.setMsg(this.loginMsg, 'Bitte gib einen Namen ein.', 'err');
    this.setMsg(this.loginMsg, 'Reserviere …');
    try {
      await this.cloud.register(name);
      this.codeShown = false;
      this.renderAccount();
      this.setMsg(this.loginMsg, `Willkommen, ${this.cloud.account?.name ?? name}! Der Name gehört jetzt dir.`, 'ok');
    } catch (e) {
      this.setMsg(this.loginMsg, e instanceof ApiError && e.status === 409 ? 'Dieser Name ist schon vergeben – probier einen anderen.' : errorText(e), 'err');
    }
  }

  private async loginWithCode(): Promise<void> {
    const code = this.loginCode.value.trim();
    if (!code) return this.setMsg(this.loginMsg, 'Bitte gib deinen Gerätecode ein.', 'err');
    this.setMsg(this.loginMsg, 'Melde an …');
    try {
      await this.cloud.loginWithCode(code);
      this.loginCode.value = '';
      this.codeShown = false;
      this.renderAccount();
      this.setMsg(this.loginMsg, `Angemeldet als ${this.cloud.account?.name ?? ''}.`, 'ok');
    } catch (e) {
      this.setMsg(this.loginMsg, errorText(e), 'err');
    }
  }

  private async logout(): Promise<void> {
    await this.cloud.logout();
    this.renderAccount();
    this.setMsg(this.loginMsg, 'Abgemeldet. Dein Spielstand bleibt online gespeichert.', 'ok');
  }

  // ------------------------------------------------------------ Spielerliste

  openPlayers(): void {
    if (!this.cloud.account) {
      this.openAccount('Melde dich an, um andere Inseln zu besuchen.');
      return;
    }
    this.setMsg(this.playersMsg, '');
    this.screens.openOverlay('players');
    void this.loadPlayers();
  }

  private async loadPlayers(): Promise<void> {
    this.setMsg(this.playersMsg, 'Lade …');
    try {
      const r = await this.cloud.api.players();
      this.entries = r.players;
      this.setMsg(this.playersMsg, '');
      this.renderPlayers(r.admin);
    } catch (e) {
      this.setMsg(this.playersMsg, errorText(e), 'err');
    }
  }

  private renderPlayers(admin: boolean): void {
    const online = this.entries.filter((p) => p.online).length;
    this.playersSub.textContent = `${this.entries.length} Spieler · ${online} online${admin ? ' · du bist Admin 🛡️' : ''}`;
    this.playersList.replaceChildren();
    for (const p of this.entries) {
      const row = document.createElement('div');
      row.className = `player-row${p.banned ? ' banned' : ''}`;

      const name = document.createElement('div');
      name.className = 'player-name';
      const dot = document.createElement('span');
      dot.className = `dot${p.online ? ' online' : ''}`;
      const label = document.createElement('span');
      label.textContent = `${p.name}${p.admin ? ' 🛡️' : ''}${p.you ? ' (du)' : ''}${p.banned ? ' 🚫' : ''}`;
      name.append(dot, label);

      const meta = document.createElement('div');
      meta.className = 'player-meta';
      const parts = [p.hasIsland ? `🏝️ ${p.plates} ${p.plates === 1 ? 'Platte' : 'Platten'}` : 'noch keine Insel', p.online ? 'online' : ago(p.lastSeen)];
      if (admin && p.wood !== undefined) parts.push(`🪵 ${p.wood} · 🪨 ${p.stone ?? 0}`);
      meta.textContent = parts.join(' · ');

      const actions = document.createElement('div');
      actions.className = 'player-actions';
      if (!p.you && p.hasIsland) actions.append(this.button('Besuchen', () => void this.visit(p.name, false, 'players', this.playersMsg)));
      if (admin) actions.append(this.button('Verwalten', () => this.openAdmin(p)));

      row.append(name, meta, actions);
      this.playersList.append(row);
    }
  }

  private button(text: string, onClick: () => void): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn btn-ghost btn-compact';
    b.textContent = text;
    b.addEventListener('click', onClick);
    return b;
  }

  // ------------------------------------------------------------ Besuch

  private async visit(name: string, edit: boolean, returnTo: 'players' | 'admin', msgEl: HTMLElement): Promise<void> {
    this.setMsg(msgEl, 'Lade Insel …');
    try {
      const r = await this.cloud.api.island(name);
      this.returnTo = returnTo;
      if (!this.game.visit(r.name, r.save, edit)) throw new Error('Die Insel konnte nicht geladen werden.');
    } catch (e) {
      this.setMsg(msgEl, errorText(e), 'err');
    }
  }

  /** Das Spiel hat einen Besuch begonnen (oder beendet). */
  setVisit(name: string | null): void {
    this.visitedName = name;
    this.refreshMenu();
  }

  /** Nach „Zurück“ in der Besuchsleiste: wieder die Liste (oder das Admin-Fenster) zeigen. */
  afterVisit(): void {
    const to = this.returnTo;
    this.returnTo = null;
    if (to === 'admin' && this.selected) {
      this.openAdmin(this.selected);
    } else if (to === 'players') {
      this.openPlayers();
    }
  }

  /** Admin: bearbeitete Insel auf den Server schreiben. */
  async saveEdit(): Promise<void> {
    const save = this.game.editedSave();
    if (!save || !this.visitedName) return;
    try {
      await this.cloud.api.putIsland(this.visitedName, save);
      this.toast(`Gespeichert – ${this.visitedName} lädt die Insel neu`);
    } catch (e) {
      this.toast(errorText(e));
    }
  }

  // ------------------------------------------------------------ Admin

  private buildAdminControls(): void {
    const all = document.createElement('option');
    all.value = 'all';
    all.textContent = 'Alle Werkzeuge';
    this.admTool.append(all);
    for (const id of TOOL_IDS) {
      const o = document.createElement('option');
      o.value = id;
      o.textContent = `${TOOL_DEFS[id].icon} ${TOOL_DEFS[id].label}`;
      this.admTool.append(o);
    }
    for (let l = 1; l <= TOOLS.maxLevel; l++) {
      const o = document.createElement('option');
      o.value = String(l);
      o.textContent = `${l} · ${TOOLS.materials[l - 1]}`;
      this.admLevel.append(o);
    }
    this.admLevel.value = String(TOOLS.maxLevel);

    const num = (id: string): number => Math.trunc(Number($<HTMLInputElement>(id).value || '0'));
    $('adm-give').addEventListener('click', () => {
      const wood = num('adm-wood');
      const stone = num('adm-stone');
      this.act(() => this.cloud.api.give(this.target().name, wood, stone), `Geschenk (🪵 ${wood}, 🪨 ${stone}) liegt bereit`);
    });
    $('adm-tool-set').addEventListener('click', () => {
      const tool = this.admTool.value;
      const level = Number(this.admLevel.value);
      this.act(() => this.cloud.api.setTool(this.target().name, tool, level), `Werkzeug-Stufe ${level} liegt bereit`);
    });
    $('adm-msg').addEventListener('click', () => {
      const field = $<HTMLInputElement>('adm-text');
      const text = field.value.trim();
      if (!text) return this.setMsg(this.adminMsg, 'Schreib erst einen Text.', 'err');
      this.act(async () => {
        await this.cloud.api.message(this.target().name, text);
        field.value = '';
      }, 'Nachricht liegt bereit');
    });
    $('adm-visit').addEventListener('click', () => void this.visitSelected(false));
    $('adm-edit').addEventListener('click', () => void this.visitSelected(true));
    this.confirmable($('adm-reset'), 'Wirklich zurücksetzen?', () =>
      this.act(() => this.cloud.api.resetIsland(this.target().name), 'Insel zurückgesetzt – der Spieler startet neu', true),
    );
    this.admBan.addEventListener('click', () => {
      const p = this.target();
      this.act(() => this.cloud.api.setBanned(p.name, !p.banned), p.banned ? 'Entsperrt' : 'Gesperrt', true);
    });
    this.confirmable($('adm-del'), 'Wirklich löschen?', () => {
      const p = this.target();
      this.act(async () => {
        await this.cloud.api.deletePlayer(p.name);
        this.screens.openOverlay('players');
        await this.loadPlayers();
        this.setMsg(this.playersMsg, `${p.name} gelöscht – der Name ist wieder frei`, 'ok');
      }, '');
    });
  }

  private target(): PlayerEntry {
    if (!this.selected) throw new Error('Kein Spieler gewählt.');
    return this.selected;
  }

  /** Zwei-Tipp-Sicherheit: erster Tipp „Wirklich?“, zweiter führt aus. */
  private confirmable(btn: HTMLElement, armedLabel: string, run: () => void): void {
    const label = btn.textContent ?? '';
    let timer = 0;
    const reset = (): void => {
      window.clearTimeout(timer);
      timer = 0;
      btn.textContent = label;
      btn.classList.remove('armed');
    };
    btn.addEventListener('click', () => {
      if (timer === 0) {
        btn.textContent = armedLabel;
        btn.classList.add('armed');
        timer = window.setTimeout(reset, 3500);
        return;
      }
      reset();
      run();
    });
  }

  private act(fn: () => Promise<unknown>, okText: string, refresh = false): void {
    this.setMsg(this.adminMsg, '…');
    fn().then(
      async () => {
        if (okText) this.setMsg(this.adminMsg, okText, 'ok');
        if (refresh && this.selected) await this.refreshSelected();
      },
      (e) => this.setMsg(this.adminMsg, errorText(e), 'err'),
    );
  }

  private async visitSelected(edit: boolean): Promise<void> {
    const p = this.target();
    if (!p.hasIsland) return this.setMsg(this.adminMsg, `${p.name} hat noch keine Insel gespeichert.`, 'err');
    await this.visit(p.name, edit, 'admin', this.adminMsg);
  }

  openAdmin(entry: PlayerEntry): void {
    this.selected = entry;
    $('admin-title').textContent = `🛡️ ${entry.name}`;
    this.setMsg(this.adminMsg, '');
    this.screens.openOverlay('admin');
    void this.refreshSelected();
  }

  /** Frische Zahlen (Liste + Insel) für den gewählten Spieler. */
  private async refreshSelected(): Promise<void> {
    const sel = this.selected;
    if (!sel) return;
    this.adminStats.textContent = 'Lade …';
    try {
      const list = await this.cloud.api.players();
      this.entries = list.players;
      const fresh = list.players.find((p) => p.name === sel.name);
      if (!fresh) return;
      this.selected = fresh;
      this.admBan.textContent = fresh.banned ? 'Entsperren' : 'Sperren';
      const lines = [`${fresh.online ? '🟢 online' : `zuletzt ${ago(fresh.lastSeen)}`}${fresh.banned ? ' · 🚫 gesperrt' : ''}`];
      if (fresh.hasIsland) {
        lines.push(`🏝️ ${fresh.plates} ${fresh.plates === 1 ? 'Platte' : 'Platten'} · 🪵 ${fresh.wood ?? 0} · 🪨 ${fresh.stone ?? 0}`);
        try {
          const isl = await this.cloud.api.island(fresh.name);
          const tools = isl.save.tools ?? {};
          lines.push(`Werkzeuge: ${TOOL_IDS.map((id) => `${TOOL_DEFS[id].icon}${tools[id] ?? 1}`).join('  ')}`);
        } catch {
          /* ohne Werkzeug-Zeile */
        }
      } else {
        lines.push('Noch keine Insel gespeichert.');
      }
      this.adminStats.textContent = lines.join('\n');
    } catch (e) {
      this.adminStats.textContent = '';
      this.setMsg(this.adminMsg, errorText(e), 'err');
    }
  }
}
