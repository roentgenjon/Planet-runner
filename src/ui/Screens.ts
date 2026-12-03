import type { SaveInfo } from '../game/save';
import { $ } from './dom';

type ScreenId = 'menu' | 'pause';

/** Startmenü und Pause. */
export class Screens {
  onPlay: (() => void) | null = null;
  onContinue: (() => void) | null = null;
  onResume: (() => void) | null = null;
  onQuitToMenu: (() => void) | null = null;
  onToggleMute: (() => void) | null = null;
  onToggleMeteors: (() => void) | null = null;
  onUiClick: (() => void) | null = null;

  private readonly screens: Record<ScreenId, HTMLElement> = {
    menu: $('screen-menu'),
    pause: $('screen-pause'),
  };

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
  }

  setTouchDevice(isTouch: boolean): void {
    this.controlsHint.textContent = isTouch
      ? 'Links wischen: Joystick · Rechts: Sprung & Bauen'
      : 'WASD / Pfeiltasten: Laufen · Leertaste: Springen · 1/2/3: Platte kaufen · X: Platte abbauen · U: Werkzeuge · C: Ansicht · P: Pause · M: Ton';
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
    this.show('menu');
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
  }

  private show(id: ScreenId): void {
    (Object.keys(this.screens) as ScreenId[]).forEach((key) => {
      this.screens[key].classList.toggle('hidden', key !== id);
    });
  }

  private click(fn: () => void): void {
    this.onUiClick?.();
    // Fokus vom Button nehmen, damit Leertaste im Spiel nicht erneut klickt
    (document.activeElement as HTMLElement | null)?.blur?.();
    fn();
  }
}
