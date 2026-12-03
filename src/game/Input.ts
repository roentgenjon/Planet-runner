import type { PlateType } from './config';
import { clamp } from './sphere';

/**
 * Vereinheitlicht Tastatur und Touch-Joystick.
 * `move.x` = rechts(+)/links(-), `move.y` = vorwärts(+)/rückwärts(-); Länge <= 1.
 */
export class Input {
  readonly move = { x: 0, y: 0 };

  private keys = new Set<string>();
  private touchX = 0;
  private touchY = 0;
  private touchJump = false;
  private keyJump = false;
  private jumpPressedAt = -Infinity;
  private prevJumpHeld = false;
  private released = false;

  /** Callbacks für Pause (Esc/P) und Mute (M) */
  onPause: (() => void) | null = null;
  onToggleMute: (() => void) | null = null;
  onConfirm: (() => void) | null = null;
  onBuild: ((type: PlateType) => void) | null = null;
  onRemove: (() => void) | null = null;
  onTools: (() => void) | null = null;
  onAnimals: (() => void) | null = null;
  onEnlarge: (() => void) | null = null;
  /** Abbau-Auswahl weiterschalten: -1 = vorige, +1 = nächste Platte (Q/E) */
  onRemoveCycle: ((step: 1 | -1) => void) | null = null;
  onCycleView: (() => void) | null = null;

  constructor() {
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.reset);
  }

  /** Vom virtuellen Joystick gesetzt (-1..1, y: oben = +1). */
  setTouchMove(x: number, y: number): void {
    this.touchX = x;
    this.touchY = y;
  }

  setTouchJump(down: boolean): void {
    if (down && !this.touchJump) this.jumpPressedAt = performance.now();
    this.touchJump = down;
  }

  /** Aktuelle Bewegungseingabe berechnen (einmal pro Frame aufrufen). */
  poll(): void {
    let x = 0;
    let y = 0;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) x -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) x += 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) y += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) y -= 1;

    // Diagonale Tastatureingabe normalisieren
    const klen = Math.hypot(x, y);
    if (klen > 1) {
      x /= klen;
      y /= klen;
    }

    // Touch addieren (Tastatur hat Vorrang, wenn beides aktiv ist)
    if (x === 0 && y === 0) {
      x = this.touchX;
      y = this.touchY;
    }
    const len = Math.hypot(x, y);
    if (len > 1) {
      x /= len;
      y /= len;
    }
    this.move.x = clamp(x, -1, 1);
    this.move.y = clamp(y, -1, 1);
    const held = this.jumpHeld;
    this.released = this.prevJumpHeld && !held;
    this.prevJumpHeld = held;
  }

  get jumpHeld(): boolean {
    return this.keyJump || this.touchJump;
  }

  /** Wahr, wenn der Sprung innerhalb von `bufferMs` gedrückt wurde (verbraucht den Puffer). */
  consumeJump(bufferMs: number): boolean {
    if (performance.now() - this.jumpPressedAt <= bufferMs) {
      this.jumpPressedAt = -Infinity;
      return true;
    }
    return false;
  }

  clearJumpBuffer(): void {
    this.jumpPressedAt = -Infinity;
  }

  /** Wahr, wenn die Sprungtaste in diesem Frame losgelassen wurde. */
  get jumpReleased(): boolean {
    return this.released;
  }

  reset = (): void => {
    this.keys.clear();
    this.keyJump = false;
    this.touchX = 0;
    this.touchY = 0;
    this.touchJump = false;
    this.move.x = 0;
    this.move.y = 0;
  };

  /** Solange ein Fenster (Konto, Spielerliste …) offen ist, lösen Tasten keine Spielaktionen aus. */
  suppressed = false;

  private isTyping(): boolean {
    if (this.suppressed) return true;
    const el = document.activeElement;
    return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT');
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (this.isTyping()) return;
    const code = e.code;
    if (code === 'Space' || code.startsWith('Arrow')) e.preventDefault();

    if (code === 'Escape' || code === 'KeyP') {
      if (!e.repeat) this.onPause?.();
      return;
    }
    if (code === 'KeyC' || code === 'KeyV') {
      if (!e.repeat) this.onCycleView?.();
      return;
    }
    if (code === 'KeyM') {
      if (!e.repeat) this.onToggleMute?.();
      return;
    }
    if (!e.repeat && code === 'KeyU') {
      this.onTools?.();
      return;
    }
    if (!e.repeat && code === 'KeyT') {
      this.onAnimals?.();
      return;
    }
    if (!e.repeat && code === 'KeyR') {
      this.onEnlarge?.();
      return;
    }
    if (!e.repeat && (code === 'KeyQ' || code === 'KeyE')) {
      this.onRemoveCycle?.(code === 'KeyQ' ? -1 : 1);
      return;
    }
    if (!e.repeat && (code === 'KeyX' || code === 'Delete' || code === 'Backspace')) {
      this.onRemove?.();
      return;
    }
    if (!e.repeat && (code === 'Digit1' || code === 'Numpad1' || code === 'KeyB')) {
      this.onBuild?.('wood');
      return;
    }
    if (!e.repeat && (code === 'Digit2' || code === 'Numpad2' || code === 'KeyN')) {
      this.onBuild?.('rock');
      return;
    }
    if (!e.repeat && (code === 'Digit3' || code === 'Numpad3' || code === 'KeyG')) {
      this.onBuild?.('stone');
      return;
    }
    if (code === 'Enter' && !e.repeat) {
      this.onConfirm?.();
    }
    if (code === 'Space') {
      if (!this.keyJump) this.jumpPressedAt = performance.now();
      this.keyJump = true;
      return;
    }
    this.keys.add(code);
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    if (e.code === 'Space') this.keyJump = false;
    this.keys.delete(e.code);
  };
}
