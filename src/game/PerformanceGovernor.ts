/**
 * Hält die Framerate stabil: Fällt die durchschnittliche Framezeit dauerhaft unter ~45 FPS,
 * wird die Render-Auflösung (Pixel-Ratio) schrittweise reduziert. Erholt sich die Leistung
 * lange genug, wird sie vorsichtig wieder erhöht.
 */
export class PerformanceGovernor {
  private pixelRatio: number;
  private readonly min: number;
  private frames = 0;
  private acc = 0;
  private warmup = 90;
  private goodWindows = 0;

  constructor(
    private readonly maxPixelRatio: number,
    private readonly apply: (pixelRatio: number) => void,
  ) {
    this.pixelRatio = maxPixelRatio;
    this.min = Math.min(maxPixelRatio, 0.75);
  }

  get current(): number {
    return this.pixelRatio;
  }

  /** Mit der *ungeklemmten* Framezeit (Sekunden) aufrufen. */
  sample(frameSeconds: number): void {
    if (this.warmup > 0) {
      this.warmup--;
      return;
    }
    // Tab-Wechsel / Pausen nicht mitzählen
    if (frameSeconds > 0.25) return;
    this.acc += frameSeconds;
    this.frames++;
    if (this.frames < 60) return;

    const avg = this.acc / this.frames;
    this.acc = 0;
    this.frames = 0;

    if (avg > 1 / 45 && this.pixelRatio > this.min) {
      this.goodWindows = 0;
      this.pixelRatio = Math.max(this.min, this.pixelRatio * 0.8);
      this.apply(this.pixelRatio);
      this.warmup = 30;
    } else if (avg < 1 / 58 && this.pixelRatio < this.maxPixelRatio) {
      // Nur selten hochschalten, um Pendeln zu vermeiden
      if (++this.goodWindows >= 8) {
        this.goodWindows = 0;
        this.pixelRatio = Math.min(this.maxPixelRatio, this.pixelRatio * 1.15);
        this.apply(this.pixelRatio);
        this.warmup = 30;
      }
    } else {
      this.goodWindows = 0;
    }
  }
}
