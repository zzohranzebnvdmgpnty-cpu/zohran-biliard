import type { Vec2 } from '../core/tableGeometry';

/** What the input layer needs to know about and can do to the game. */
export interface InputTarget {
  canAim(): boolean;
  canPlace(): boolean;
  cueBallOnScreen(): { x: number; y: number };
  /** Screen direction (unit) in which the shot travels. */
  aimOnScreen(): { x: number; y: number };
  isTopView(): boolean;
  pick(x: number, y: number): Vec2 | null;
  cueBall(): Vec2;
  rotateAim(radians: number): void;
  moveCueBall(p: Vec2): void;
  tap(x: number, y: number): void;
  tilt(radians: number): void;
  zoom(factor: number): void;
  setPower(power: number): void;
  shoot(): void;
  swipeEnabled(): boolean;
  sensitivity(): number;
  key(code: string, shift: boolean): boolean;
}

type Gesture = 'none' | 'aim' | 'place' | 'pull' | 'pinch';

const GRAB_RADIUS = 46;
const PULL_LENGTH = 190;

/** Touch, mouse and keyboard handling for the 3D view. */
export class InputController {
  private readonly pointers = new Map<number, { x: number; y: number }>();
  private gesture: Gesture = 'none';
  private start = { x: 0, y: 0, t: 0 };
  private moved = 0;
  private pinch = { d: 0, y: 0 };
  private flick: { s: number; t: number }[] = [];
  private pulled = 0;
  private readonly held = new Set<string>();
  private holdTime = 0;

  constructor(el: HTMLElement, private readonly target: InputTarget) {
    el.style.touchAction = 'none';
    el.addEventListener('pointerdown', (e) => this.down(e, el));
    el.addEventListener('pointermove', (e) => this.move(e));
    el.addEventListener('pointerup', (e) => this.up(e, false));
    el.addEventListener('pointercancel', (e) => this.up(e, true));
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      target.zoom(Math.exp(e.deltaY * 0.0011));
    }, { passive: false });
    addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement || e.ctrlKey || e.metaKey) return;
      this.held.add(e.code);
      const onControl = e.target instanceof HTMLButtonElement || e.target instanceof HTMLSelectElement;
      if (onControl && (e.code === 'Space' || e.code === 'Enter')) return;
      if (!e.repeat && target.key(e.code, e.shiftKey)) e.preventDefault();
    });
    addEventListener('keyup', (e) => this.held.delete(e.code));
    addEventListener('blur', () => this.held.clear());
  }

  /** Continuous keyboard control. */
  update(dt: number, power: number): void {
    if (!this.target.canAim()) return;
    const on = (c: string) => (this.held.has(c) ? 1 : 0);
    const turn = on('ArrowRight') - on('ArrowLeft') + on('KeyD') - on('KeyA');
    const slow = this.held.has('ShiftLeft') || this.held.has('ShiftRight');
    if (turn) {
      this.holdTime += dt;
      const rate = slow ? 0.03 : Math.min(1.1, 0.05 + this.holdTime * this.holdTime * 1.2);
      this.target.rotateAim(turn * rate * dt);
    } else this.holdTime = 0;
    const p = on('ArrowUp') - on('ArrowDown');
    if (p) this.target.setPower(Math.min(1, Math.max(0, power + p * dt * (slow ? 0.15 : 0.55))));
    const tilt = on('KeyW') - on('KeyS');
    if (tilt) this.target.tilt(tilt * dt * 0.8);
    const zoom = on('Minus') + on('NumpadSubtract') - on('Equal') - on('NumpadAdd');
    if (zoom) this.target.zoom(Math.exp(zoom * dt * 1.2));
  }

  private down(e: PointerEvent, el: HTMLElement): void {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    (document.activeElement as HTMLElement | null)?.blur?.();
    el.setPointerCapture(e.pointerId);
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pointers.size === 2) {
      if (this.gesture === 'pull') this.target.setPower(0);
      this.gesture = 'pinch';
      this.pinch = this.pinchState();
      return;
    }
    if (this.pointers.size > 2) return;
    this.start = { x: e.clientX, y: e.clientY, t: performance.now() };
    this.moved = 0;
    const cue = this.target.cueBallOnScreen();
    const near = Math.hypot(e.clientX - cue.x, e.clientY - cue.y) < GRAB_RADIUS;
    if (near && this.target.canPlace()) this.gesture = 'place';
    else if (near && this.target.canAim()) {
      this.gesture = 'pull';
      this.pulled = 0;
      this.flick = [];
    } else this.gesture = 'aim';
  }

  private move(e: PointerEvent): void {
    const last = this.pointers.get(e.pointerId);
    if (!last) return;
    const dx = e.clientX - last.x;
    const dy = e.clientY - last.y;
    const from = { x: last.x, y: last.y };
    last.x = e.clientX;
    last.y = e.clientY;
    this.moved += Math.hypot(dx, dy);
    const t = this.target;

    if (this.gesture === 'pinch') {
      if (this.pointers.size < 2) return;
      const p = this.pinchState();
      if (p.d > 10 && this.pinch.d > 10) t.zoom(this.pinch.d / p.d);
      t.tilt((p.y - this.pinch.y) * 0.004);
      this.pinch = p;
    } else if (this.gesture === 'place') {
      const p = t.pick(e.clientX, e.clientY);
      if (p) t.moveCueBall(p);
    } else if (this.gesture === 'aim') {
      if (this.moved < 5) return;
      if (t.isTopView()) {
        if (!t.canAim()) return;
        // The aiming line follows the finger around the cue ball.
        const c = t.cueBall();
        const a = t.pick(from.x, from.y);
        const b = t.pick(e.clientX, e.clientY);
        if (!a || !b) return;
        const turn = Math.atan2(b.z - c.z, b.x - c.x) - Math.atan2(a.z - c.z, a.x - c.x);
        t.rotateAim(Math.atan2(Math.sin(turn), Math.cos(turn)) * 0.9);
      } else {
        // Slow movements are geared down for precision.
        const gear = 0.35 + Math.min(1, Math.abs(dx) / 9) * 0.65;
        if (t.canAim()) t.rotateAim(dx * 0.0042 * gear * t.sensitivity());
        t.tilt(dy * 0.0032);
      }
    } else if (this.gesture === 'pull') this.pull(e);
  }

  /** Dragging the cue: back to load, release - or swipe forward - to shoot. */
  private pull(e: PointerEvent): void {
    const dir = this.target.aimOnScreen();
    const s = (e.clientX - this.start.x) * dir.x + (e.clientY - this.start.y) * dir.y;
    const now = performance.now();
    this.flick.push({ s, t: now });
    while (this.flick.length > 2 && now - this.flick[0].t > 70) this.flick.shift();
    this.pulled = Math.max(this.pulled, -s);
    const first = this.flick[0];
    const velocity = now > first.t ? (s - first.s) / (now - first.t) : 0; // px per ms
    if (this.target.swipeEnabled() && s > 14 && velocity > 0.25) {
      this.gesture = 'none';
      this.target.setPower(Math.min(1, Math.max(0.05, velocity / 2.6)));
      this.target.shoot();
      return;
    }
    this.target.setPower(Math.min(1, Math.max(0, -s / PULL_LENGTH)));
  }

  private up(e: PointerEvent, cancelled: boolean): void {
    if (!this.pointers.delete(e.pointerId)) return;
    const g = this.gesture;
    if (this.pointers.size > 0) {
      // Do not let the remaining finger of a pinch turn the aim abruptly.
      this.gesture = 'none';
      return;
    }
    this.gesture = 'none';
    if (cancelled) {
      if (g === 'pull') this.target.setPower(0);
      return;
    }
    const tapped = this.moved < 9 && performance.now() - this.start.t < 350;
    if (g === 'pull') {
      const dir = this.target.aimOnScreen();
      const s = (e.clientX - this.start.x) * dir.x + (e.clientY - this.start.y) * dir.y;
      if (-s / PULL_LENGTH > 0.04) this.target.shoot();
      else this.target.setPower(0);
    } else if (tapped && g !== 'pinch') this.target.tap(e.clientX, e.clientY);
  }

  private pinchState(): { d: number; y: number } {
    const [a, b] = [...this.pointers.values()];
    return { d: Math.hypot(a.x - b.x, a.y - b.y), y: (a.y + b.y) / 2 };
  }
}
