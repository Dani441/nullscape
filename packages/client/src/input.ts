/**
 * Unified input: keyboard + mouse (pointer lock) and touchscreen controls.
 * Layout detection uses input capabilities (pointer: coarse, maxTouchPoints) and
 * the type of the most recent real input event — never just screen size.
 */
import { settings, type Action } from './settings';

export type Layout = 'desktop' | 'touch';

class Input {
  layout: Layout = 'desktop';
  private held = new Set<string>();
  private edges = new Set<Action>();
  private touchHeld = new Set<Action>();
  move = { x: 0, y: 0 };
  lookDX = 0;
  lookDY = 0;
  enabled = false; // gameplay input active
  private stick = { id: -1, x: 0, y: 0, cx: 0, cy: 0 };
  private lookTouch = { id: -1, x: 0, y: 0 };
  private touchRoot: HTMLElement | null = null;
  private listeners = new Set<(l: Layout) => void>();
  sprintToggle = false;
  canvas!: HTMLCanvasElement;
  rebinding: ((code: string) => void) | null = null;

  init(canvas: HTMLCanvasElement, uiRoot: HTMLElement) {
    this.canvas = canvas;
    this.layout = this.detect();
    window.addEventListener('keydown', (e) => {
      if (this.rebinding) { e.preventDefault(); this.rebinding(e.code); this.rebinding = null; return; }
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      this.noteDevice('desktop');
      if (!this.held.has(e.code)) for (const a of this.actionsFor(e.code)) this.edges.add(a);
      this.held.add(e.code);
      if (this.enabled && (e.code === 'Tab' || e.code === 'Space')) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => { this.held.delete(e.code); });
    window.addEventListener('blur', () => { this.held.clear(); this.touchHeld.clear(); });
    window.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement === canvas) { this.lookDX += e.movementX; this.lookDY += e.movementY; }
      else if (this.held.has('Mouse2')) { this.lookDX += e.movementX; this.lookDY += e.movementY; }
    });
    canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') { this.noteDevice('touch'); return; }
      this.noteDevice('desktop');
      if (this.rebinding) { this.rebinding(`Mouse${e.button}`); this.rebinding = null; return; }
      this.held.add(`Mouse${e.button}`);
      if (this.enabled && e.button === 0 && document.pointerLockElement !== canvas) canvas.requestPointerLock?.();
    });
    window.addEventListener('pointerup', (e) => { if (e.pointerType !== 'touch') this.held.delete(`Mouse${e.button}`); });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('touchstart', () => this.noteDevice('touch'), { passive: true });
    this.touchRoot = document.createElement('div');
    this.touchRoot.className = 'touch hidden';
    uiRoot.appendChild(this.touchRoot);
    this.buildTouch();
    this.applyLayout();
  }

  private detect(): Layout {
    if (settings.layout !== 'auto') return settings.layout;
    const coarse = matchMedia('(pointer: coarse)').matches;
    const fine = matchMedia('(any-pointer: fine)').matches;
    const touch = navigator.maxTouchPoints > 0 || 'ontouchstart' in window;
    return touch && coarse && !fine ? 'touch' : touch && coarse ? 'touch' : 'desktop';
  }

  private noteDevice(kind: Layout) {
    if (settings.layout !== 'auto' || kind === this.layout) return;
    this.layout = kind;
    this.applyLayout();
  }

  refreshLayout() { this.layout = this.detect(); this.applyLayout(); }

  onLayout(fn: (l: Layout) => void) { this.listeners.add(fn); }

  applyLayout() {
    this.touchRoot?.classList.toggle('hidden', !(this.layout === 'touch' && this.enabled));
    document.body.classList.toggle('is-touch', this.layout === 'touch');
    for (const l of this.listeners) l(this.layout);
  }

  setEnabled(on: boolean) {
    this.enabled = on;
    if (!on) { this.held.clear(); this.touchHeld.clear(); this.move.x = this.move.y = 0; if (document.pointerLockElement) document.exitPointerLock(); }
    this.applyLayout();
  }

  private actionsFor(code: string): Action[] {
    return (Object.entries(settings.keys) as [Action, string][]).filter(([, c]) => c === code).map(([a]) => a);
  }

  isHeld(a: Action): boolean {
    if (this.touchHeld.has(a)) return true;
    const code = settings.keys[a];
    if (a === 'sprint' && this.layout === 'touch') return this.sprintToggle;
    return this.held.has(code);
  }

  /** True once per press. */
  pressed(a: Action): boolean {
    const had = this.edges.has(a);
    this.edges.delete(a);
    return had;
  }

  endFrame() { this.edges.clear(); this.lookDX = 0; this.lookDY = 0; }

  sampleMove() {
    if (this.layout === 'touch' && this.stick.id >= 0) return; // stick writes move directly
    if (this.layout === 'touch') { if (this.stick.id < 0) { this.move.x = 0; this.move.y = 0; } return; }
    const x = (this.isHeld('right') ? 1 : 0) - (this.isHeld('left') ? 1 : 0);
    const y = (this.isHeld('forward') ? 1 : 0) - (this.isHeld('back') ? 1 : 0);
    const l = Math.hypot(x, y) || 1;
    this.move.x = x / l; this.move.y = y / l;
  }

  /** Raw "is the player trying to move" regardless of whether gameplay consumed it. */
  movementHeld(): boolean {
    if (this.stick.id >= 0) return true;
    return (['forward', 'back', 'left', 'right'] as Action[]).some((a) => this.held.has(settings.keys[a]));
  }
  debugState() {
    return { layout: this.layout, enabled: this.enabled, held: [...this.held].slice(0, 8), stick: this.stick.id >= 0, move: [+this.move.x.toFixed(2), +this.move.y.toFixed(2)], locked: this.pointerLocked(), focus: document.activeElement?.tagName ?? '' };
  }

  pointerLocked() { return document.pointerLockElement === this.canvas; }

  // ---------------------------------------------------------- touch UI
  touchButtons: Partial<Record<Action, HTMLElement>> = {};
  private buildTouch() {
    const root = this.touchRoot!;
    root.innerHTML = `
      <div class="look"></div>
      <div class="stick"><div class="knob"></div></div>
      <div class="btns">
        <div class="tb jump" data-a="jump">JUMP</div>
        <div class="tb ab" data-a="ability">ABILITY</div>
        <div class="tb alt" data-a="alt">ALT</div>
        <div class="tb sprint" data-a="sprint">RUN</div>
        <div class="tb use" data-a="interact">USE</div>
      </div>
      <button class="menu-btn" data-a="menu">☰</button>`;
    const stickEl = root.querySelector('.stick') as HTMLElement;
    const knob = root.querySelector('.knob') as HTMLElement;
    const look = root.querySelector('.look') as HTMLElement;
    const R = 60;
    stickEl.addEventListener('pointerdown', (e) => {
      e.preventDefault(); stickEl.setPointerCapture(e.pointerId);
      const r = stickEl.getBoundingClientRect();
      this.stick = { id: e.pointerId, x: 0, y: 0, cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
      this.updateStick(e.clientX, e.clientY, knob, R);
    });
    stickEl.addEventListener('pointermove', (e) => { if (e.pointerId === this.stick.id) this.updateStick(e.clientX, e.clientY, knob, R); });
    const endStick = (e: PointerEvent) => { if (e.pointerId !== this.stick.id) return; this.stick.id = -1; this.move.x = this.move.y = 0; knob.style.transform = ''; };
    stickEl.addEventListener('pointerup', endStick); stickEl.addEventListener('pointercancel', endStick);
    look.addEventListener('pointerdown', (e) => { look.setPointerCapture(e.pointerId); this.lookTouch = { id: e.pointerId, x: e.clientX, y: e.clientY }; });
    look.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.lookTouch.id) return;
      this.lookDX += (e.clientX - this.lookTouch.x) * 2.2; this.lookDY += (e.clientY - this.lookTouch.y) * 2.2;
      this.lookTouch.x = e.clientX; this.lookTouch.y = e.clientY;
    });
    const endLook = (e: PointerEvent) => { if (e.pointerId === this.lookTouch.id) this.lookTouch.id = -1; };
    look.addEventListener('pointerup', endLook); look.addEventListener('pointercancel', endLook);
    root.querySelectorAll<HTMLElement>('[data-a]').forEach((el) => {
      const a = el.dataset.a as Action;
      this.touchButtons[a] = el;
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault(); e.stopPropagation();
        if (a === 'sprint') { this.sprintToggle = !this.sprintToggle; el.classList.toggle('on', this.sprintToggle); return; }
        this.touchHeld.add(a); this.edges.add(a); el.classList.add('on');
      });
      const up = () => { if (a !== 'sprint') { this.touchHeld.delete(a); el.classList.remove('on'); } };
      el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('pointerleave', up);
    });
  }

  private updateStick(x: number, y: number, knob: HTMLElement, R: number) {
    let dx = x - this.stick.cx, dy = y - this.stick.cy;
    const l = Math.hypot(dx, dy);
    if (l > R) { dx = (dx / l) * R; dy = (dy / l) * R; }
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
    const m = Math.min(1, l / R);
    const dead = 0.12;
    const k = m < dead ? 0 : (m - dead) / (1 - dead);
    const a = Math.atan2(dy, dx);
    this.move.x = Math.cos(a) * k; this.move.y = -Math.sin(a) * k;
    // Pushing the stick far counts as running when autosprint is on.
  }

  setTouchLabel(a: Action, label: string, visible = true) {
    const el = this.touchButtons[a]; if (!el) return;
    el.textContent = label; el.style.display = visible ? '' : 'none';
  }
}

export const input = new Input();
