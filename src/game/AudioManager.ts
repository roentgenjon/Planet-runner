/**
 * Komplett prozedural erzeugte Sounds und Hintergrundmusik via WebAudio.
 * Keine externen Assets. Der AudioContext wird erst nach einer Nutzergeste erzeugt
 * (Browser-/iOS-Autoplay-Regeln) -> `unlock()` in Klick-/Touch-Handlern aufrufen.
 */

type OscType = OscillatorType;

const STORAGE_KEY = 'tpr.muted';

// A-Moll-Pentatonik für die Hintergrundmusik
const SCALE = [220.0, 261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25];
// Kristall-Töne (steigen mit der Combo)
const CHIME = [659.25, 739.99, 830.61, 987.77, 1108.73, 1318.51, 1479.98, 1661.22];

export class AudioManager {
  muted = false;

  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private combo = 0;
  private lastPickup = -Infinity;

  // Musik
  private musicOn = false;
  private musicTimer = 0;
  private musicStep = 0;
  private musicLevel = 0;
  private melodyIndex = 3;

  constructor() {
    try {
      this.muted = localStorage.getItem(STORAGE_KEY) === '1';
    } catch {
      /* localStorage nicht verfügbar */
    }
  }

  /** Muss aus einer Nutzergeste heraus aufgerufen werden. */
  unlock(): void {
    if (!this.ctx) {
      const Ctor: typeof AudioContext | undefined =
        window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      try {
        this.ctx = new Ctor();
      } catch {
        return;
      }
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.8;
      this.master.connect(this.ctx.destination);

      this.sfxBus = this.ctx.createGain();
      this.sfxBus.gain.value = 1;
      this.sfxBus.connect(this.master);

      // Musik-Bus mit Echo für einen verträumten Klang
      this.musicBus = this.ctx.createGain();
      this.musicBus.gain.value = 0.55;
      const delay = this.ctx.createDelay(1);
      delay.delayTime.value = 0.36;
      const feedback = this.ctx.createGain();
      feedback.gain.value = 0.38;
      const wet = this.ctx.createGain();
      wet.gain.value = 0.5;
      this.musicBus.connect(this.master);
      this.musicBus.connect(delay);
      delay.connect(feedback);
      feedback.connect(delay);
      delay.connect(wet);
      wet.connect(this.master);

      this.noiseBuffer = this.createNoiseBuffer(this.ctx, 1.5);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    try {
      localStorage.setItem(STORAGE_KEY, muted ? '1' : '0');
    } catch {
      /* ignorieren */
    }
    if (this.master && this.ctx) {
      this.master.gain.cancelScheduledValues(this.ctx.currentTime);
      this.master.gain.setTargetAtTime(muted ? 0 : 0.8, this.ctx.currentTime, 0.03);
    }
  }

  // ---------------------------------------------------------------- Effekte

  ui(): void {
    this.tone(660, 0.07, 'triangle', 0.12);
    this.tone(990, 0.09, 'triangle', 0.09, 0.05);
  }

  jump(): void {
    this.tone(280, 0.16, 'sine', 0.2, 0, 640);
  }

  land(): void {
    this.tone(130, 0.1, 'sine', 0.16, 0, 60);
    this.noise(0.07, 0.07, 700, 200);
  }

  crystal(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    if (now - this.lastPickup > 2.6) this.combo = 0;
    this.lastPickup = now;
    const f = CHIME[Math.min(this.combo, CHIME.length - 1)];
    this.combo++;
    this.tone(f, 0.28, 'triangle', 0.2);
    this.tone(f * 1.5, 0.4, 'sine', 0.13, 0.055);
    this.tone(f * 2, 0.5, 'sine', 0.07, 0.11);
  }

  warning(): void {
    this.tone(880, 0.06, 'square', 0.035);
    this.tone(660, 0.08, 'square', 0.03, 0.08);
  }

  /** `proximity` 0..1: Lautstärke je nach Nähe zum Spieler */
  impact(proximity = 1): void {
    const v = 0.15 + 0.85 * proximity;
    this.noise(0.9, 0.5 * v, 2200, 90);
    this.tone(95, 0.55, 'sine', 0.55 * v, 0, 32);
    this.tone(55, 0.7, 'triangle', 0.3 * v, 0, 28);
  }

  hurt(): void {
    this.tone(360, 0.42, 'sawtooth', 0.18, 0, 90);
    this.noise(0.25, 0.18, 1500, 200);
  }

  /** Werkzeug aufgewertet: aufsteigende Fanfare */
  upgrade(): void {
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51];
    notes.forEach((f, i) => {
      this.tone(f, 0.28, 'triangle', 0.18, i * 0.1);
      this.tone(f * 2, 0.3, 'sine', 0.05, i * 0.1);
    });
  }

  /** Axtschlag: kurzer Holz-"Tock" */
  chop(): void {
    this.noise(0.06, 0.16, 2600, 500);
    this.tone(190 + Math.random() * 40, 0.09, 'triangle', 0.2, 0, 90);
  }

  /** Ernte abgeschlossen: Krachen + kleine Belohnung */
  harvest(wood: boolean): void {
    this.noise(0.28, 0.22, wood ? 1800 : 3200, 160);
    this.tone(wood ? 140 : 100, 0.25, 'sine', 0.3, 0, 50);
    this.tone(wood ? 523.25 : 440, 0.18, 'triangle', 0.14, 0.08);
    this.tone(wood ? 783.99 : 659.25, 0.22, 'triangle', 0.12, 0.16);
  }

  /** Plattform gebaut: zwei Hammerschläge + Klang */
  build(): void {
    this.noise(0.07, 0.2, 2200, 400);
    this.tone(150, 0.1, 'triangle', 0.25, 0, 80);
    this.noise(0.07, 0.2, 2200, 400);
    this.tone(160, 0.1, 'triangle', 0.22, 0.12, 85);
    this.tone(523.25, 0.3, 'triangle', 0.14, 0.24);
    this.tone(659.25, 0.3, 'triangle', 0.14, 0.32);
    this.tone(1046.5, 0.45, 'sine', 0.1, 0.4);
  }

  platformBreak(): void {
    this.noise(0.5, 0.35, 2600, 120);
    this.tone(110, 0.35, 'sawtooth', 0.12, 0, 45);
  }

  /** Platsch: Landung im Wasser, neue Platte taucht auf */
  splash(): void {
    this.noise(0.28, 0.22, 3200, 700);
    this.tone(520, 0.16, 'sine', 0.08, 0.02, 180);
  }

  /** Aktion nicht möglich (z. B. zu wenig Ressourcen) */
  deny(): void {
    this.tone(180, 0.12, 'square', 0.07, 0, 120);
    this.tone(140, 0.14, 'square', 0.07, 0.1, 90);
  }

  gameOver(): void {
    const notes = [392, 349.23, 311.13, 261.63, 196];
    notes.forEach((f, i) => {
      this.tone(f, 0.55, 'triangle', 0.2, i * 0.24);
      this.tone(f / 2, 0.6, 'sine', 0.12, i * 0.24);
    });
  }

  // ---------------------------------------------------------------- Musik

  setMusic(on: boolean): void {
    this.musicOn = on;
  }

  /** 0 = ruhig (Menü), steigt mit der Runde. */
  setMusicLevel(level: number): void {
    this.musicLevel = level;
  }

  /** Pro Frame aufrufen; plant die nächsten Musiknoten. */
  updateMusic(dt: number): void {
    if (!this.ctx || !this.musicOn || this.muted) return;
    this.musicTimer -= dt;
    if (this.musicTimer > 0) return;
    const interval = Math.max(0.2, 0.56 - this.musicLevel * 0.035);
    this.musicTimer += interval;
    if (this.musicTimer < -interval) this.musicTimer = 0;

    const step = this.musicStep++;
    // Bass alle 8 Schritte
    if (step % 8 === 0) {
      const bass = [110, 87.31, 98, 82.41][Math.floor(step / 8) % 4];
      this.tone(bass, interval * 7.5, 'sine', 0.16, 0, undefined, this.musicBus);
      this.tone(bass * 2, interval * 6, 'triangle', 0.04, 0, undefined, this.musicBus);
    }
    // Melodie: Zufallsbewegung auf der Pentatonik
    if (Math.random() < 0.72) {
      const move = Math.floor(Math.random() * 5) - 2;
      this.melodyIndex = Math.max(0, Math.min(SCALE.length - 1, this.melodyIndex + move));
      const f = SCALE[this.melodyIndex];
      this.tone(f, 0.7, 'triangle', 0.075, 0, undefined, this.musicBus);
      this.tone(f * 2, 0.35, 'sine', 0.025, 0, undefined, this.musicBus);
    }
    // Hi-Hat-artiges Rauschen bei höherer Intensität
    if (this.musicLevel >= 2 && step % 2 === 1) this.noise(0.04, 0.025, 8000, 6000, this.musicBus);
  }

  // ---------------------------------------------------------------- Bausteine

  private tone(
    freq: number,
    duration: number,
    type: OscType,
    volume: number,
    delay = 0,
    slideTo?: number,
    bus: GainNode | null = this.sfxBus,
  ): void {
    const ctx = this.ctx;
    if (!ctx || !bus || this.muted) return;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo !== undefined) osc.frequency.exponentialRampToValueAtTime(Math.max(1, slideTo), t0 + duration);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, volume), t0 + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    osc.connect(gain);
    gain.connect(bus);
    osc.start(t0);
    osc.stop(t0 + duration + 0.05);
    osc.onended = () => {
      osc.disconnect();
      gain.disconnect();
    };
  }

  private noise(
    duration: number,
    volume: number,
    filterFrom: number,
    filterTo: number,
    bus: GainNode | null = this.sfxBus,
  ): void {
    const ctx = this.ctx;
    if (!ctx || !bus || !this.noiseBuffer || this.muted) return;
    const t0 = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(filterFrom, t0);
    filter.frequency.exponentialRampToValueAtTime(Math.max(20, filterTo), t0 + duration);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(Math.max(0.0002, volume), t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(bus);
    src.start(t0, Math.random() * 0.4);
    src.stop(t0 + duration + 0.05);
    src.onended = () => {
      src.disconnect();
      filter.disconnect();
      gain.disconnect();
    };
  }

  private createNoiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    return buffer;
  }
}
