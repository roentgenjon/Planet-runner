import { ApiError, isApiConfigured, submitScore } from '../api/client';
import { loadBest, loadName, saveBestIfHigher, saveName } from '../api/localScore';
import type { GameResult } from '../game/Game';
import { $, formatDuration, formatScore, isValidName, sanitizeName } from './dom';
import { LeaderboardView } from './Leaderboard';

type ScreenId = 'menu' | 'pause' | 'gameover' | 'leaderboard';

/** Startmenü, Pause, Game Over (mit Namenseingabe + Top 10) und Bestenliste. */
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
    gameover: $('screen-gameover'),
    leaderboard: $('screen-leaderboard'),
  };

  private readonly menuBest = $('menu-best');
  private readonly controlsHint = $('controls-hint');
  private readonly muteMenuBtn = $('btn-mute-menu');
  private readonly meteorsBtn = $('btn-meteors');

  private readonly goScore = $('go-score');
  private readonly goRound = $('go-round');
  private readonly goTime = $('go-time');
  private readonly goRecord = $('go-record');
  private readonly goForm = $<HTMLFormElement>('go-form');
  private readonly goName = $<HTMLInputElement>('go-name');
  private readonly goSubmit = $<HTMLButtonElement>('go-submit');
  private readonly goStatus = $('go-status');

  private readonly goBoard = new LeaderboardView($('go-leaderboard'));
  private readonly lbBoard = new LeaderboardView($('lb-leaderboard'));

  private result: GameResult | null = null;
  private submitting = false;
  private saved = false;
  private gameOverTimer = 0;

  constructor() {
    $('btn-play').addEventListener('click', () => this.click(() => this.onPlay?.()));
    $('btn-open-leaderboard').addEventListener('click', () =>
      this.click(() => {
        this.show('leaderboard');
        void this.lbBoard.load();
      }),
    );
    $('btn-lb-back').addEventListener('click', () => this.click(() => this.show('menu')));
    $('btn-resume').addEventListener('click', () => this.click(() => this.onResume?.()));
    $('btn-pause-menu').addEventListener('click', () => this.click(() => this.onQuitToMenu?.()));
    $('btn-again').addEventListener('click', () => this.click(() => this.onPlay?.()));
    $('btn-go-menu').addEventListener('click', () => this.click(() => this.onQuitToMenu?.()));
    this.muteMenuBtn.addEventListener('click', () => this.onToggleMute?.());
    this.meteorsBtn.addEventListener('click', () => this.click(() => this.onToggleMeteors?.()));

    this.goName.addEventListener('input', () => {
      const cleaned = sanitizeName(this.goName.value);
      if (cleaned !== this.goName.value) this.goName.value = cleaned;
    });
    this.goForm.addEventListener('submit', (e) => {
      e.preventDefault();
      void this.submit();
    });

    this.refreshMenuInfo();
  }

  setTouchDevice(isTouch: boolean): void {
    this.controlsHint.textContent = isTouch
      ? 'Links wischen: Joystick · Rechts: Sprung & Bauen'
      : 'WASD / Pfeiltasten: Laufen · Leertaste: Springen · 1/2: Plattform bauen · C: Ansicht · P: Pause · M: Ton';
  }

  /** Menütext passend zum Modus (Meteoriten an = Abenteuer, aus = friedlicher Bau-Modus). */
  setMeteors(on: boolean): void {
    this.meteorsBtn.textContent = on ? 'Meteoriten: an' : 'Meteoriten: aus';
    this.meteorsBtn.setAttribute('aria-pressed', String(on));
    document.querySelectorAll('.only-meteors').forEach((el) => el.classList.toggle('hidden', !on));
    document.querySelectorAll('.only-peaceful').forEach((el) => el.classList.toggle('hidden', on));
  }

  setMuted(muted: boolean): void {
    this.muteMenuBtn.textContent = muted ? 'Ton: aus' : 'Ton: an';
  }

  showMenu(): void {
    window.clearTimeout(this.gameOverTimer);
    this.refreshMenuInfo();
    this.show('menu');
  }

  showPause(): void {
    this.show('pause');
  }

  hideAll(): void {
    window.clearTimeout(this.gameOverTimer);
    (Object.keys(this.screens) as ScreenId[]).forEach((id) => this.screens[id].classList.add('hidden'));
  }

  /** Zeigt Game Over nach kurzer Verzögerung (Explosion soll sichtbar bleiben). */
  showGameOver(result: GameResult, delayMs = 1100): void {
    this.result = result;
    this.saved = false;
    this.submitting = false;
    const isRecord = saveBestIfHigher(result.score, result.round);

    this.goScore.textContent = formatScore(result.score);
    this.goRound.textContent = String(result.round);
    this.goTime.textContent = formatDuration(result.durationMs);
    this.goRecord.classList.toggle('hidden', !isRecord);
    this.goName.value = sanitizeName(loadName());
    this.goName.disabled = false;
    this.goSubmit.disabled = false;
    this.goSubmit.textContent = 'Eintragen';
    this.setStatus('', '');

    const apiOn = isApiConfigured();
    this.goForm.classList.toggle('hidden', !apiOn || result.score <= 0);
    if (!apiOn) this.setStatus('', '');

    window.clearTimeout(this.gameOverTimer);
    this.gameOverTimer = window.setTimeout(() => {
      this.show('gameover');
      void this.goBoard.load();
    }, delayMs);
  }

  private refreshMenuInfo(): void {
    const best = loadBest();
    this.menuBest.textContent = best ? `Dein Rekord: ${formatScore(best.score)} Punkte (Runde ${best.round})` : '';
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

  private setStatus(text: string, kind: '' | 'ok' | 'error'): void {
    this.goStatus.textContent = text;
    this.goStatus.className = `status${kind ? ` ${kind}` : ''}`;
  }

  private async submit(): Promise<void> {
    if (this.submitting || this.saved || !this.result) return;
    const name = sanitizeName(this.goName.value).trim();
    if (!isValidName(name)) {
      this.setStatus('Bitte einen Namen eingeben (1–16 Zeichen: Buchstaben, Zahlen, Leerzeichen, _ und -).', 'error');
      this.goName.focus();
      return;
    }
    this.submitting = true;
    this.goSubmit.disabled = true;
    this.goSubmit.textContent = 'Speichere …';
    this.setStatus('', '');
    saveName(name);
    try {
      const res = await submitScore({
        name,
        score: this.result.score,
        round: this.result.round,
        duration_ms: this.result.durationMs,
      });
      this.saved = true;
      this.goName.disabled = true;
      this.goSubmit.textContent = 'Eingetragen ✓';
      this.setStatus(res.rank > 0 ? `Gespeichert! Du bist auf Platz ${res.rank}.` : 'Gespeichert!', 'ok');
      void this.goBoard.load(res.id);
    } catch (err) {
      this.goSubmit.disabled = false;
      this.goSubmit.textContent = 'Erneut versuchen';
      if (err instanceof ApiError) {
        const text =
          err.kind === 'network' || err.kind === 'server'
            ? 'Eintrag nicht möglich – Bestenliste offline. Dein Rekord bleibt lokal gespeichert.'
            : err.message;
        this.setStatus(text, 'error');
      } else {
        this.setStatus('Unbekannter Fehler beim Speichern.', 'error');
      }
    } finally {
      this.submitting = false;
    }
  }
}
