import { BUILD, CONFIG, plateCost, plateUnlocked, type PlateType } from '../game/config';
import { $, formatScore } from './dom';

const HEART_SVG = `<svg class="heart" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>`;

const ICON_SOUND_ON = `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M3 9v6h4l5 4V5L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 7.97v8.05A4.5 4.5 0 0 0 16.5 12zM14 3.23v2.06a7 7 0 0 1 0 13.42v2.06a9 9 0 0 0 0-17.54z"/></svg>`;
const ICON_SOUND_OFF = `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M16.5 12A4.5 4.5 0 0 0 14 7.97v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51A8.8 8.8 0 0 0 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3L3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06a8.99 8.99 0 0 0 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4L9.91 6.09 12 8.18V4z"/></svg>`;

export class Hud {
  private readonly root = $('hud');
  private readonly score = $('hud-score');
  private readonly roundLabel = $('hud-round');
  private readonly progressBar = $('hud-progress-bar');
  private readonly progressText = $('hud-progress-text');
  private readonly lives = $('hud-lives');
  private readonly banner = $('banner');
  private readonly flash = $('damage-flash');
  private readonly muteBtn = $('btn-mute');
  private readonly pauseBtn = $('btn-pause');
  private readonly viewBtn = $('btn-view');
  private hearts: HTMLElement[] = [];
  private readonly resWood = $('res-wood');
  private readonly resStone = $('res-stone');
  private readonly buildBar = $('build-bar');
  private readonly buildButtons: Record<PlateType, HTMLElement> = {
    wood: $('build-wood'),
    rock: $('build-rock'),
    stone: $('build-stone'),
  };
  private readonly chopBar = $('chop-bar');
  private readonly chopFill = $('chop-fill');
  private readonly popups = $('popups');
  private readonly toastEl = $('toast');
  private lastInv = { wood: 0, stone: 0 };
  private extraPlates = 0;

  onPause: (() => void) | null = null;
  onMute: (() => void) | null = null;
  onView: (() => void) | null = null;
  onBuild: ((type: PlateType) => void) | null = null;

  constructor() {
    for (let i = 0; i < CONFIG.lives; i++) {
      const wrap = document.createElement('span');
      wrap.innerHTML = HEART_SVG;
      this.lives.appendChild(wrap);
      this.hearts.push(wrap.firstElementChild as HTMLElement);
    }
    this.pauseBtn.addEventListener('click', () => this.onPause?.());
    this.muteBtn.addEventListener('click', () => this.onMute?.());
    this.viewBtn.addEventListener('click', () => {
      this.viewBtn.blur();
      this.onView?.();
    });
    this.setMuted(false);
    for (const type of Object.keys(this.buildButtons) as PlateType[]) {
      this.buildButtons[type].addEventListener('click', () => this.onBuild?.(type));
    }
    this.setInventory(0, 0);
  }

  /** Friedlicher Modus: keine Herzen anzeigen. */
  setPeaceful(peaceful: boolean): void {
    document.body.classList.toggle('peaceful', peaceful);
  }

  showBuildBar(visible: boolean): void {
    this.buildBar.classList.toggle('hidden', !visible);
  }

  setInventory(wood: number, stone: number): void {
    this.resWood.textContent = String(wood);
    this.resStone.textContent = String(stone);
    if (wood !== this.lastInv.wood) this.bump(this.resWood);
    if (stone !== this.lastInv.stone) this.bump(this.resStone);
    this.lastInv = { wood, stone };
    this.refreshBuild();
  }

  /** Anzahl gekaufter Platten: schaltet Typen frei und verändert die Preise. */
  setExtraPlates(extra: number): void {
    this.extraPlates = extra;
    this.refreshBuild();
  }

  private refreshBuild(): void {
    const { wood, stone } = this.lastInv;
    for (const type of Object.keys(this.buildButtons) as PlateType[]) {
      const btn = this.buildButtons[type];
      const unlocked = plateUnlocked(type, this.extraPlates);
      const cost = plateCost(type, this.extraPlates);
      const parts: string[] = [];
      if (!unlocked) {
        parts.push(`🔒 ab ${BUILD.recipes[type].unlockAt} Platten`);
      } else {
        if (cost.stone > 0) parts.push(`🪨 ${cost.stone}`);
        if (cost.wood > 0) parts.push(`🪵 ${cost.wood}`);
      }
      const costEl = btn.querySelector('.b-cost') as HTMLElement;
      costEl.innerHTML = parts.map((t) => `<span>${t}</span>`).join('');
      btn.classList.toggle('locked', !unlocked);
      btn.classList.toggle('affordable', unlocked && wood >= cost.wood && stone >= cost.stone);
    }
  }

  /** Hack-Fortschritt über dem Baum/Felsen; progress < 0 blendet aus. */
  setChop(progress: number, x: number, y: number): void {
    if (progress < 0) {
      this.chopBar.classList.add('hidden');
      return;
    }
    this.chopBar.classList.remove('hidden');
    this.chopBar.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    this.chopFill.style.width = `${Math.min(100, progress * 100)}%`;
  }

  popup(text: string, x: number, y: number): void {
    const el = document.createElement('div');
    el.className = 'popup';
    el.textContent = text;
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    el.addEventListener('animationend', () => el.remove());
    this.popups.appendChild(el);
  }

  toast(text: string): void {
    this.toastEl.textContent = text;
    this.toastEl.classList.remove('show');
    void this.toastEl.offsetWidth;
    this.toastEl.classList.add('show');
  }

  private bump(el: HTMLElement): void {
    el.classList.remove('bump');
    void el.offsetWidth;
    el.classList.add('bump');
  }

  show(visible: boolean): void {
    this.root.classList.toggle('hidden', !visible);
  }

  setScore(score: number): void {
    this.score.textContent = formatScore(score);
    this.score.classList.remove('bump');
    // Reflow erzwingen, damit die Animation neu startet
    void this.score.offsetWidth;
    this.score.classList.add('bump');
  }

  setRound(round: number, announce: boolean): void {
    this.roundLabel.textContent = `Runde ${round}`;
    if (announce) this.showBanner(`Runde ${round}`, 'Der Planet wächst!');
  }

  setProgress(collected: number, needed: number): void {
    const pct = needed > 0 ? Math.min(100, (collected / needed) * 100) : 0;
    this.progressBar.style.width = `${pct}%`;
    this.progressText.textContent = `${collected} / ${needed}`;
    this.progressBar.parentElement?.setAttribute('aria-valuenow', String(Math.round(pct)));
  }

  setLives(lives: number, lost: boolean): void {
    this.hearts.forEach((heart, i) => {
      const isLost = i >= lives;
      const wasLost = heart.classList.contains('lost');
      heart.classList.toggle('lost', isLost);
      if (isLost && !wasLost && lost) {
        heart.classList.remove('pop');
        void (heart as unknown as HTMLElement).getBoundingClientRect();
        heart.classList.add('pop');
      } else if (!isLost) {
        heart.classList.remove('pop');
      }
    });
    if (lost) this.flashDamage();
  }

  setMuted(muted: boolean): void {
    this.muteBtn.innerHTML = muted ? ICON_SOUND_OFF : ICON_SOUND_ON;
    this.muteBtn.setAttribute('aria-pressed', String(muted));
  }

  showBanner(text: string, sub?: string): void {
    this.banner.innerHTML = '';
    this.banner.append(document.createTextNode(text));
    if (sub) {
      const small = document.createElement('small');
      small.textContent = sub;
      this.banner.appendChild(small);
    }
    this.banner.classList.remove('show');
    void this.banner.offsetWidth;
    this.banner.classList.add('show');
  }

  flashDamage(): void {
    this.flash.classList.remove('show');
    void this.flash.offsetWidth;
    this.flash.classList.add('show');
  }
}
