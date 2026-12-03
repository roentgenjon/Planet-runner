import type { SaveInfo } from '../game/save';
import { $ } from './dom';

export type ScreenId = 'menu' | 'pause' | 'login' | 'players' | 'admin';
const OVERLAYS: ScreenId[] = ['login', 'players', 'admin'];

/** Startmenü und Pause. */
export class Screens {
  onPlay: (() => void) | null = null;
  onContinue: (() => void) | null = null;
  onResume: (() => void) | null = null;
  onQuitToMenu: (() => void) | null = null;
  onToggleMute: (() => void) | null = null;
  onToggleMeteors: (() => void) | null = null;
  onUiClick: (() => void) | null = null;
  /** Ein Fenster über Menü/Pause (Konto, Spieler, Admin) wurde geöffnet bzw. geschlossen */
  onOverlay: ((open: boolean) => void) | null = null;
  onPlayers: (() => void) | null = null;
  onAccount: (() => void) | null = null;

  private readonly screens: Record<ScreenId, HTMLElement> = {
    menu: $('screen-menu'),
    pause: $('screen-pause'),
    login: $('screen-login'),
    players: $('screen-players'),
    admin: $('screen-admin'),
  };
  private base: 'menu' | 'pause' = 'menu';
  private overlayOpen = false;

  private readonly playBtn = $('btn-play');
  private readonly continueBtn = $('btn-continue');
  private readonly saveLabel = $('menu-save');
  private hasSave = false;
  private confirmTimer = 0;
  private readonly controlsHint = $('controls-hint');
  private readonly muteMenuBtn = $('btn-mute-menu');
  private readonly meteorsBtn = $('btn-meteors');

  constructor() {
    this.continueBtn.addEventListener('click', () => this.click(() => this.onContinue?.()));
    this.playBtn.addEventListener('click', () =>
      this.click(() => {
        if (!this.hasSave) return this.onPlay?.();
        // Neues Spiel überschreibt den Spielstand: erst ein zweiter Tipp startet wirklich
        if (this.confirmTimer === 0) {
          this.playBtn.textContent = 'Wirklich? Nochmal tippen';
          this.confirmTimer = window.setTimeout(() => this.resetPlayLabel(), 3500);
        } else {
          this.resetPlayLabel();
          this.onPlay?.();
        }
      }),
    );
    $('btn-resume').addEventListener('click', () => this.click(() => this.onResume?.()));
    $('btn-pause-menu').addEventListener('click', () => this.click(() => this.onQuitToMenu?.()));
    this.muteMenuBtn.addEventListener('click', () => this.onToggleMute?.());
    this.meteorsBtn.addEventListener('click', () => this.click(() => this.onToggleMeteors?.()));
    $('btn-players').addEventListener('click', () => this.click(() => this.onPlayers?.()));
    $('btn-pause-players').addEventListener('click', () => this.click(() => this.onPlayers?.()));
    $('btn-account').addEventListener('click', () => this.click(() => this.onAccount?.()));
  }

  /** Öffnet ein Fenster über dem Menü bzw. der Pause. */
  openOverlay(id: ScreenId): void {
    this.show(id);
  }

  /** Schließt das Fenster und zeigt wieder Menü bzw. Pause. */
  closeOverlay(): void {
    this.show(this.base);
  }

  setTouchDevice(isTouch: boolean): void {
    this.controlsHint.textContent = isTouch
      ? 'Links wischen: Joystick · Rechts: Sprung & Bauen'
      : 'WASD / Pfeiltasten: Laufen · Leertaste: Springen · 1/2/3: Platte kaufen · X: Platte abbauen · U: Upgrades · T: Tiere · R: Planet vergrößern · C: Ansicht · P: Pause · M: Ton';
  }

  /** Meteoriten sind optional (Standard: aus) und zerstören nur Platten. */
  setMeteors(on: boolean): void {
    this.meteorsBtn.textContent = on ? 'Meteoriten: an' : 'Meteoriten: aus';
    this.meteorsBtn.setAttribute('aria-pressed', String(on));
  }

  setMuted(muted: boolean): void {
    this.muteMenuBtn.textContent = muted ? 'Ton: aus' : 'Ton: an';
  }

  /** Menü anzeigen; mit Spielstand erscheint „Weiterspielen“, „Spielen“ wird zu „Neues Spiel“. */
  showMenu(save: SaveInfo | null): void {
    this.setSave(save);
    this.show('menu');
  }

  /** Beschriftung von „Weiterspielen“/„Neues Spiel“ und Spielstand-Zeile aktualisieren (ohne den Bildschirm zu wechseln). */
  setSave(save: SaveInfo | null): void {
    this.hasSave = save !== null;
    this.resetPlayLabel();
    this.continueBtn.classList.toggle('hidden', !save);
    this.playBtn.classList.toggle('btn-primary', !save);
    this.playBtn.classList.toggle('btn-ghost', !!save);
    this.saveLabel.classList.toggle('hidden', !save);
    if (save) {
      const when = new Date(save.savedAt).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
      this.saveLabel.textContent = `Gespeichert (${when}): ${save.plates} ${save.plates === 1 ? 'Platte' : 'Platten'} gebaut · ${save.wood} Holz · ${save.stone} Stein`;
    }
  }

  private resetPlayLabel(): void {
    window.clearTimeout(this.confirmTimer);
    this.confirmTimer = 0;
    this.playBtn.textContent = this.hasSave ? 'Neues Spiel' : 'Spielen';
  }

  showPause(): void {
    this.show('pause');
  }

  hideAll(): void {
    (Object.keys(this.screens) as ScreenId[]).forEach((id) => this.screens[id].classList.add('hidden'));
    this.setOverlay(false);
  }

  private show(id: ScreenId): void {
    if (id === 'menu' || id === 'pause') this.base = id;
    (Object.keys(this.screens) as ScreenId[]).forEach((key) => {
      this.screens[key].classList.toggle('hidden', key !== id);
    });
    this.setOverlay(OVERLAYS.includes(id));
  }

  private setOverlay(open: boolean): void {
    if (this.overlayOpen === open) return;
    this.overlayOpen = open;
    this.onOverlay?.(open);
  }

  private click(fn: () => void): void {
    this.onUiClick?.();
    // Fokus vom Button nehmen, damit Leertaste im Spiel nicht erneut klickt
    (document.activeElement as HTMLElement | null)?.blur?.();
    fn();
  }
}
