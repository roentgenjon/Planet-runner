import { $ } from './dom';

type ScreenId = 'menu' | 'pause';

/** Startmenü und Pause. */
export class Screens {
  onPlay: (() => void) | null = null;
  onResume: (() => void) | null = null;
  onQuitToMenu: (() => void) | null = null;
  onToggleMute: (() => void) | null = null;
  onToggleMeteors: (() => void) | null = null;
  onUiClick: (() => void) | null = null;

  private readonly screens: Record<ScreenId, HTMLElement> = {
    menu: $('screen-menu'),
    pause: $('screen-pause'),
  };

  private readonly controlsHint = $('controls-hint');
  private readonly muteMenuBtn = $('btn-mute-menu');
  private readonly meteorsBtn = $('btn-meteors');

  constructor() {
    $('btn-play').addEventListener('click', () => this.click(() => this.onPlay?.()));
    $('btn-resume').addEventListener('click', () => this.click(() => this.onResume?.()));
    $('btn-pause-menu').addEventListener('click', () => this.click(() => this.onQuitToMenu?.()));
    this.muteMenuBtn.addEventListener('click', () => this.onToggleMute?.());
    this.meteorsBtn.addEventListener('click', () => this.click(() => this.onToggleMeteors?.()));
  }

  setTouchDevice(isTouch: boolean): void {
    this.controlsHint.textContent = isTouch
      ? 'Links wischen: Joystick · Rechts: Sprung & Bauen'
      : 'WASD / Pfeiltasten: Laufen · Leertaste: Springen · 1/2/3: Platte kaufen · C: Ansicht · P: Pause · M: Ton';
  }

  /** Meteoriten sind optional (Standard: aus) und zerstören nur Platten. */
  setMeteors(on: boolean): void {
    this.meteorsBtn.textContent = on ? 'Meteoriten: an' : 'Meteoriten: aus';
    this.meteorsBtn.setAttribute('aria-pressed', String(on));
  }

  setMuted(muted: boolean): void {
    this.muteMenuBtn.textContent = muted ? 'Ton: aus' : 'Ton: an';
  }

  showMenu(): void {
    this.show('menu');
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
