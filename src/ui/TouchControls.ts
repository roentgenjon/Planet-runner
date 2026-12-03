import type { Input } from '../game/Input';
import { $ } from './dom';

const STICK_RADIUS = 56;
const DEADZONE = 0.14;

/**
 * Virtueller Joystick (links, "schwebend": erscheint dort, wo der Finger aufsetzt)
 * und Sprung-Button (rechts). Nutzt Pointer Events mit Pointer-Capture, damit Joystick
 * und Sprung gleichzeitig (Multi-Touch) funktionieren – auch auf iPad/iOS Safari.
 */
export class TouchControls {
  private readonly root = $('touch-controls');
  private readonly zone = $('stick-zone');
  private readonly base = $('stick-base');
  private readonly knob = $('stick-knob');
  private readonly hint = $('stick-hint');
  private readonly jumpBtn = $('jump-btn');

  private stickPointer: number | null = null;
  private jumpPointer: number | null = null;
  private originX = 0;
  private originY = 0;
  private enabled = false;
  private visible = false;

  constructor(private readonly input: Input) {
    this.enabled = window.matchMedia?.('(pointer: coarse)').matches ?? false;
    this.resetBase();

    this.zone.addEventListener('pointerdown', this.onStickDown);
    this.zone.addEventListener('pointermove', this.onStickMove);
    this.zone.addEventListener('pointerup', this.onStickUp);
    this.zone.addEventListener('pointercancel', this.onStickUp);
    this.zone.addEventListener('lostpointercapture', this.onStickUp);

    this.jumpBtn.addEventListener('pointerdown', this.onJumpDown);
    this.jumpBtn.addEventListener('pointerup', this.onJumpUp);
    this.jumpBtn.addEventListener('pointercancel', this.onJumpUp);
    this.jumpBtn.addEventListener('lostpointercapture', this.onJumpUp);

    // Kontextmenü (langes Drücken) und Browser-Gesten unterdrücken
    for (const el of [this.zone, this.jumpBtn]) {
      el.addEventListener('contextmenu', (e) => e.preventDefault());
    }
    document.addEventListener('gesturestart', (e) => e.preventDefault());
    document.addEventListener(
      'touchmove',
      (e) => {
        // Scrollbare Listen (Werkzeug-Fenster) dürfen wischen
        if (this.visible && !(e.target instanceof Element && e.target.closest('.tools-list'))) e.preventDefault();
      },
      { passive: false },
    );

    // Auf Geräten, die nicht als "coarse" gemeldet werden (z. B. Touch-Laptops): beim ersten Touch aktivieren
    window.addEventListener(
      'pointerdown',
      (e) => {
        if (e.pointerType === 'touch' && !this.enabled) {
          this.enabled = true;
          this.apply();
        }
      },
      { capture: true },
    );
  }

  /** Steuerung ein-/ausblenden (nur während des Spiels sichtbar). */
  setVisible(visible: boolean): void {
    this.visible = visible;
    if (!visible) this.release();
    this.apply();
  }

  get isTouchDevice(): boolean {
    return this.enabled;
  }

  private apply(): void {
    this.root.classList.toggle('hidden', !(this.visible && this.enabled));
    document.body.classList.toggle('touch', this.enabled);
  }

  private release(): void {
    this.stickPointer = null;
    this.jumpPointer = null;
    this.input.setTouchMove(0, 0);
    this.input.setTouchJump(false);
    this.jumpBtn.classList.remove('down');
    this.resetBase();
  }

  private resetBase(): void {
    const zoneRect = this.zone.getBoundingClientRect();
    const x = zoneRect.width > 0 ? Math.min(zoneRect.width * 0.5, 150) : 120;
    const y = zoneRect.height > 0 ? zoneRect.height - 110 : 200;
    this.base.style.left = `${Math.max(90, x)}px`;
    this.base.style.top = `${Math.max(90, y)}px`;
    this.base.classList.remove('active');
    this.knob.style.transform = 'translate(0px, 0px)';
  }

  // ------------------------------------------------------------ Joystick

  private onStickDown = (e: PointerEvent): void => {
    if (this.stickPointer !== null) return;
    e.preventDefault();
    this.stickPointer = e.pointerId;
    try {
      this.zone.setPointerCapture(e.pointerId);
    } catch {
      /* Pointer evtl. schon weg */
    }
    const rect = this.zone.getBoundingClientRect();
    this.originX = e.clientX;
    this.originY = e.clientY;
    this.base.style.left = `${e.clientX - rect.left}px`;
    this.base.style.top = `${e.clientY - rect.top}px`;
    this.base.classList.add('active');
    this.knob.style.transform = 'translate(0px, 0px)';
    this.hint.classList.add('faded');
    this.input.setTouchMove(0, 0);
  };

  private onStickMove = (e: PointerEvent): void => {
    if (e.pointerId !== this.stickPointer) return;
    e.preventDefault();
    let dx = e.clientX - this.originX;
    let dy = e.clientY - this.originY;
    const len = Math.hypot(dx, dy);
    if (len > STICK_RADIUS) {
      dx = (dx / len) * STICK_RADIUS;
      dy = (dy / len) * STICK_RADIUS;
    }
    this.knob.style.transform = `translate(${dx}px, ${dy}px)`;
    let nx = dx / STICK_RADIUS;
    let ny = -dy / STICK_RADIUS; // Bildschirm-oben = vorwärts
    const mag = Math.hypot(nx, ny);
    if (mag < DEADZONE) {
      nx = 0;
      ny = 0;
    } else {
      // Totzone herausrechnen und auf 0..1 skalieren
      const scaled = (mag - DEADZONE) / (1 - DEADZONE);
      nx = (nx / mag) * scaled;
      ny = (ny / mag) * scaled;
    }
    this.input.setTouchMove(nx, ny);
  };

  private onStickUp = (e: PointerEvent): void => {
    if (e.pointerId !== this.stickPointer) return;
    this.stickPointer = null;
    this.input.setTouchMove(0, 0);
    this.resetBase();
  };

  // ------------------------------------------------------------ Sprung

  private onJumpDown = (e: PointerEvent): void => {
    e.preventDefault();
    e.stopPropagation();
    if (this.jumpPointer !== null) return;
    this.jumpPointer = e.pointerId;
    try {
      this.jumpBtn.setPointerCapture(e.pointerId);
    } catch {
      /* ignorieren */
    }
    this.jumpBtn.classList.add('down');
    this.input.setTouchJump(true);
  };

  private onJumpUp = (e: PointerEvent): void => {
    if (e.pointerId !== this.jumpPointer) return;
    this.jumpPointer = null;
    this.jumpBtn.classList.remove('down');
    this.input.setTouchJump(false);
  };
}
