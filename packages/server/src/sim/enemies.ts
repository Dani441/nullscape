/**
 * Server-authoritative enemy AI. Each enemy is a small state machine with
 * telegraph → attack → cooldown phases matching the documented behaviour of
 * the original (see packages/shared/src/content/enemies.ts for sources).
 *
 * Snapshots expose `s` (state name) and `x` (state-specific numbers such as a
 * telegraph target or projectile positions) so clients can render warnings.
 */
import type { EnemyId } from '@shared/content/types';
import type { EnemySnap, Vec3 } from '@shared/protocol';
import { groundBelow } from '@shared/world';
import { SEAMINE } from '@shared/constants';
import type { SimCtx, SimPlayer } from './types';

let NEXT_ID = 1;

const v3 = (x: number, y: number, z: number): Vec3 => [x, y, z];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);
const norm = (a: Vec3): Vec3 => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const dist = (a: Vec3, b: Vec3) => len(sub(a, b));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const yawTo = (from: Vec3, to: Vec3) => Math.atan2(to[0] - from[0], to[2] - from[2]);

/** Distance from point p to segment ab. */
export function segDist(p: Vec3, a: Vec3, b: Vec3): number {
  const ab = sub(b, a), ap = sub(p, a);
  const t = Math.max(0, Math.min(1, (ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2]) / (ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2 || 1)));
  return dist(p, [a[0] + ab[0] * t, a[1] + ab[1] * t, a[2] + ab[2] * t]);
}

/** Player "body center" for hit tests (feet + 0.9). */
const body = (p: SimPlayer): Vec3 => [p.pos[0], p.pos[1] + 0.9, p.pos[2]];

function targets(ctx: SimCtx): SimPlayer[] {
  return ctx.players.filter((p) => p.alive && !p.inBeacon && p.connected);
}

function nearest(ctx: SimCtx, from: Vec3): SimPlayer | null {
  let best: SimPlayer | null = null; let bd = Infinity;
  for (const p of targets(ctx)) { const d = dist(from, p.pos); if (d < bd) { bd = d; best = p; } }
  return best;
}

function randomSpotNear(ctx: SimCtx, around: Vec3, minR: number, maxR: number): Vec3 {
  const a = ctx.rng.range(0, Math.PI * 2); const r = ctx.rng.range(minR, maxR);
  return [around[0] + Math.cos(a) * r, around[1] + ctx.rng.range(0.5, 2.5), around[2] + Math.sin(a) * r];
}

function randomTileTop(ctx: SimCtx): Vec3 | null {
  const boxes = ctx.solid().filter((b) => b.tile !== 0);
  if (!boxes.length) return null;
  const b = ctx.rng.pick(boxes);
  return [b.x + ctx.rng.range(-0.6, 0.6) * b.hx, b.y + b.hy, b.z + ctx.rng.range(-0.6, 0.6) * b.hz];
}

export abstract class Enemy {
  readonly id = NEXT_ID++;
  pos: Vec3 = [0, 0, 0];
  yaw = 0;
  state = 'idle';
  timer = 0;
  extra: number[] | undefined;
  target: string | undefined;
  temporary = false;
  dead = false;
  constructor(public readonly type: EnemyId) {}
  abstract update(dt: number, ctx: SimCtx): void;
  snap(): EnemySnap {
    return { id: this.id, type: this.type, p: [round(this.pos[0]), round(this.pos[1]), round(this.pos[2])], yaw: round(this.yaw), s: this.state, x: this.extra?.map(round), target: this.target };
  }
  protected enter(state: string, time: number) { this.state = state; this.timer = time; }
}

const round = (n: number) => Math.round(n * 100) / 100;

// ---------------------------------------------------------------- Mart
export class Mart extends Enemy {
  size = 1; speedMult = 1; age = 0;
  constructor() { super('mart'); }
  radius(ctx: SimCtx) { return 0.55 * this.size * (ctx.hasCurse('bigger_marts') ? 1.5 : 1) * (ctx.hasCurse('water_planet') ? 4 : 1); }
  update(dt: number, ctx: SimCtx) {
    this.age += dt;
    const t = nearest(ctx, this.pos);
    let speed = 1.9 * this.speedMult * (ctx.hasCurse('bigger_marts') ? 1.25 : 1);
    if (ctx.hasCurse('mart_slide')) speed *= Math.min(2.6, 1 + this.age * 0.03);
    if (ctx.difficulty === 'extreme') speed *= 1.15;
    if (ctx.levelTime < 4) speed = 0; // Marts can't move for the first seconds of a level
    if (t) {
      const d = sub(body(t), this.pos); const n = norm(d);
      this.pos = [this.pos[0] + n[0] * speed * dt, this.pos[1] + n[1] * speed * dt, this.pos[2] + n[2] * speed * dt];
      this.yaw = yawTo(this.pos, t.pos);
    }
    const r = this.radius(ctx);
    this.extra = [r];
    for (const p of targets(ctx)) if (dist(body(p), this.pos) < r + 0.45) ctx.kill(p, 'mart');
  }
}

/** Fuse Marts that touch (bigger and faster). */
export function mergeMarts(list: Enemy[], ctx: SimCtx) {
  const marts = list.filter((e): e is Mart => e instanceof Mart && !e.dead);
  for (let i = 0; i < marts.length; i++) for (let j = i + 1; j < marts.length; j++) {
    const a = marts[i]!, b = marts[j]!;
    if (a.dead || b.dead) continue;
    if (dist(a.pos, b.pos) < (a.radius(ctx) + b.radius(ctx)) * 0.6) {
      a.size = Math.min(3, a.size + 0.35 * b.size); a.speedMult = Math.min(2, a.speedMult + 0.2); b.dead = true;
      ctx.fx('martMerge', { p: a.pos });
    }
  }
}

// ---------------------------------------------------------------- Baby
export class Baby extends Enemy {
  dashesLeft = 0; dir: Vec3 = [0, 0, 1]; travelled = 0; dashLen = 0;
  /** Tantrum greater curse: 0 = calm, 1 = enraged by distance, 2 = enraged by the collapse (until level end). */
  rage = 0; farFor = 0; rageDashes = 0;
  constructor(public voidbound = false) { super(voidbound ? 'voidbound_baby' : 'baby'); this.enter('cool', 3); }
  private tantrum(dt: number, ctx: SimCtx) {
    if (this.voidbound || !ctx.hasCurse('tantrum')) { this.rage = 0; return; }
    if (ctx.collapsing && this.rage !== 2) { this.rage = 2; ctx.fx('babyRage', { id: this.id, p: this.pos }); return; }
    if (this.rage) return;
    const t = nearest(ctx, this.pos);
    this.farFor = t && dist(t.pos, this.pos) > 30 ? this.farFor + dt : 0;
    if (this.farFor > 3) { this.rage = 1; this.rageDashes = 0; this.farFor = 0; ctx.fx('babyRage', { id: this.id, p: this.pos }); }
  }
  update(dt: number, ctx: SimCtx) {
    this.tantrum(dt, ctx);
    const big = ctx.hasCurse('big_baby') ? 1.6 : 1;
    const r = (this.voidbound ? 0.9 : 0.75) * big;
    const speed = this.rage ? 46 : this.voidbound ? 38 : 27;
    this.timer -= dt;
    if (this.state === 'cool') {
      const t = nearest(ctx, this.pos);
      if (t) { // drift loosely toward players while waiting
        const d = sub(t.pos, this.pos); if (len(d) > 12) { const n = norm(d); this.pos = [this.pos[0] + n[0] * 2 * dt, lerp(this.pos[1], t.pos[1] + 1, dt), this.pos[2] + n[2] * 2 * dt]; }
      }
      if (this.timer <= 0 && t) { this.dashesLeft = (ctx.difficulty === 'extreme' || ctx.hasCurse('baby_steps')) ? 2 : 1; this.aim(t, ctx); }
    } else if (this.state === 'aim') {
      if (this.timer <= 0) { this.enter('dash', 3); this.travelled = 0; ctx.fx('babyScream', { id: this.id }); }
    } else if (this.state === 'dash') {
      const step = speed * dt;
      this.pos = [this.pos[0] + this.dir[0] * step, this.pos[1] + this.dir[1] * step, this.pos[2] + this.dir[2] * step];
      this.travelled += step;
      if (this.travelled >= this.dashLen || this.timer <= 0) {
        this.dashesLeft--;
        const t = nearest(ctx, this.pos);
        // A distance tantrum calms down after 5 dashes with a player in range.
        if (this.rage === 1 && t && dist(t.pos, this.pos) < 25 && ++this.rageDashes >= 5) { this.rage = 0; ctx.fx('babyCalm', { id: this.id }); }
        if (this.dashesLeft > 0 && t) this.aim(t, ctx);
        else this.enter('cool', this.rage ? ctx.rng.range(0.9, 1.6) : ctx.rng.range(3.5, 6) * (this.voidbound ? 0.8 : 1));
      }
    }
    const rage = this.rage ? 1 : 0;
    this.extra = this.state === 'aim' ? [this.pos[0] + this.dir[0] * this.dashLen, this.pos[1] + this.dir[1] * this.dashLen, this.pos[2] + this.dir[2] * this.dashLen, rage, r] : [rage, r];
    for (const p of targets(ctx)) if (dist(body(p), this.pos) < r + 0.45) ctx.kill(p, this.type);
  }
  private aim(t: SimPlayer, ctx: SimCtx) {
    const to = sub(body(t), this.pos);
    this.dir = norm(to);
    this.dashLen = len(to) + (this.rage ? 22 : this.voidbound ? 14 : 9);
    this.yaw = yawTo(this.pos, t.pos);
    this.enter('aim', this.rage ? 0.6 : this.voidbound ? 0.85 : 1.15);
    ctx.fx('babyAim', { id: this.id });
  }
}

// ---------------------------------------------------------------- Bell
export class Bell extends Enemy {
  scale = 1;
  /** Joined Symphony: position of the Cadence instrument chained to this Bell. */
  chainedTo: Vec3 | null = null;
  constructor() { super('bell'); this.enter('idle', 4); }
  update(dt: number, ctx: SimCtx) {
    this.timer -= dt;
    const interval = ctx.hasCurse('more_ringing') ? 5 : 9;
    if (this.state === 'idle' && this.timer <= 0 && this.chainedTo) {
      // A chained Bell only teleports near its instrument.
      const c = this.chainedTo;
      const dest: Vec3 = [c[0] + ctx.rng.range(-3.5, 3.5), c[1] + ctx.rng.range(0.8, 2), c[2] + ctx.rng.range(-3.5, 3.5)];
      this.extra = [...dest]; this.enter('portal', 0.9); ctx.fx('bellPortal', { p: dest });
    } else if (this.state === 'idle' && this.timer <= 0) {
      const ts = targets(ctx);
      if (ts.length) {
        const t = ctx.rng.pick(ts);
        const fwd: Vec3 = [Math.sin(t.yaw), 0, Math.cos(t.yaw)];
        const dest: Vec3 = [t.pos[0] + fwd[0] * ctx.rng.range(2.5, 4.5) + ctx.rng.range(-1, 1), t.pos[1] + 1.2, t.pos[2] + fwd[2] * ctx.rng.range(2.5, 4.5) + ctx.rng.range(-1, 1)];
        this.extra = [...dest];
        this.enter('portal', 0.9);
        ctx.fx('bellPortal', { p: dest });
      } else this.timer = 2;
    } else if (this.state === 'portal' && this.timer <= 0) {
      this.pos = [this.extra![0]!, this.extra![1]!, this.extra![2]!];
      if (ctx.hasCurse('mighty_gong')) {
        this.scale = 1.8;
        ctx.fx('shockwave', { p: this.pos, r: 4.5, ring: true });
        for (const p of targets(ctx)) if (dist(body(p), this.pos) < 4.5) ringPlayer(p, ctx, this.pos);
      }
      this.enter('idle', interval);
    }
    this.extra = this.state === 'portal' ? this.extra : this.chainedTo ? [this.scale, ...this.chainedTo] : [this.scale];
    this.scale = Math.max(1, this.scale - dt * 0.3);
    for (const p of targets(ctx)) if (dist(body(p), this.pos) < 0.75 * this.scale + 0.45) {
      if (this.chainedTo) { if (bounceOnly(p, ctx, this.pos)) ctx.onBellRung(this.id, p); }
      else ringPlayer(p, ctx, this.pos);
    }
  }
}

const ringState = new Map<string, { streak: number; last: number; cd: number }>();
/** Ringing a chained Bell (Joined Symphony): bounce and cleanse, but no streak, Concussion or kill. */
function bounceOnly(p: SimPlayer, ctx: SimCtx, from: Vec3): boolean {
  const s = ringState.get(p.id) ?? { streak: 0, last: -99, cd: -99 };
  if (ctx.now - s.cd < 0.7) return false;
  s.cd = ctx.now; ringState.set(p.id, s);
  ctx.cleanseNear(from[0], from[2], 6);
  const away = norm([p.pos[0] - from[0], 0, p.pos[2] - from[2]]);
  ctx.fx('ring', { id: p.id, v: [away[0] * 4, 17, away[2] * 4], streak: 0, concussion: 0, p: from, chained: true });
  return true;
}
export function resetRingState() { ringState.clear(); }
export function ringPlayer(p: SimPlayer, ctx: SimCtx, from: Vec3) {
  const s = ringState.get(p.id) ?? { streak: 0, last: -99, cd: -99 };
  if (ctx.now - s.cd < 0.7) return;
  s.cd = ctx.now;
  s.streak = ctx.now - s.last < 10 ? s.streak + 1 : 1;
  s.last = ctx.now;
  ringState.set(p.id, s);
  p.fleshedUntil = 0;
  ctx.cleanseNear(from[0], from[2], 6);
  const away = norm([p.pos[0] - from[0], 0, p.pos[2] - from[2]]);
  ctx.fx('ring', { id: p.id, v: [away[0] * 4, 17, away[2] * 4], streak: s.streak, concussion: ctx.hasCurse('concussion') ? 7 : 0, p: from });
  if (s.streak >= 4) ctx.kill(p, 'bell');
}

// ---------------------------------------------------------------- Springer
export class Springer extends Enemy {
  from: Vec3 = [0, 0, 0]; to: Vec3 = [0, 0, 0];
  constructor() { super('springer'); this.enter('rest', 2); }
  update(dt: number, ctx: SimCtx) {
    this.timer -= dt;
    if (this.state === 'rest' && this.timer <= 0) {
      const spot = randomTileTop(ctx);
      if (spot) { this.from = [...this.pos]; this.to = spot; this.enter('target', 1.6); this.yaw = yawTo(this.pos, spot); }
      else this.timer = 1;
    } else if (this.state === 'target' && this.timer <= 0) {
      this.enter('jump', 0.9);
    } else if (this.state === 'jump') {
      const t = 1 - Math.max(0, this.timer) / 0.9;
      this.pos = [lerp(this.from[0], this.to[0], t), lerp(this.from[1], this.to[1], t) + Math.sin(t * Math.PI) * 9, lerp(this.from[2], this.to[2], t)];
      if (this.timer <= 0) {
        this.pos = [...this.to];
        ctx.fx('shockwave', { p: this.pos, r: 5.5, ring: ctx.hasCurse('resonating_shockwave') });
        for (const p of targets(ctx)) {
          const d = dist(p.pos, this.pos);
          if (d < 1.25) { ctx.kill(p, 'springer'); continue; }
          if (d < 5.5 && p.grounded) {
            const away = norm([p.pos[0] - this.pos[0], 0, p.pos[2] - this.pos[2]]);
            ctx.fx('launch', { id: p.id, v: [away[0] * 14, 10, away[2] * 14] });
            if (ctx.hasCurse('resonating_shockwave')) ringPlayer(p, ctx, this.pos);
          }
        }
        this.enter('rest', ctx.difficulty === 'extreme' ? 2.2 : 3.2);
      }
    }
    this.extra = this.state === 'target' ? [...this.to] : undefined;
  }
}

// ---------------------------------------------------------------- Husk
export class Husk extends Enemy {
  movedAt: number | null = null;
  constructor(public targetId: string, public index: number) { super('husk'); this.target = targetId; this.enter('wait', 0); }
  update(dt: number, ctx: SimCtx) {
    const p = ctx.players.find((x) => x.id === this.targetId);
    if (!p || !p.alive || p.inBeacon) { this.state = 'gone'; return; }
    const delay = (ctx.hasCurse('closer_husk') ? 0.9 : ctx.hasCurse('further_husk') ? 1.6 : 1.2) + this.index * 0.9;
    // Husk only appears once its target has started moving (it replays their path).
    if (this.movedAt === null) {
      const s0 = ctx.layout.spawn;
      if (ctx.levelTime > 0 && Math.hypot(p.pos[0] - s0.x, p.pos[2] - s0.z) > 1.5) this.movedAt = ctx.levelTime;
    }
    const spawnAt = Math.max(ctx.hasCurse('closer_husk') ? 2.5 : 3.5, (this.movedAt ?? Infinity) + delay) + this.index * 0.9;
    if (ctx.levelTime < spawnAt) { this.state = 'wait'; this.pos = p.history[0]?.p ?? p.pos; return; }
    const t = ctx.now - delay;
    const h = p.history;
    let sample = h[0]?.p ?? p.pos;
    for (let i = h.length - 1; i >= 0; i--) if (h[i]!.t <= t) {
      const a = h[i]!, b = h[i + 1];
      sample = b ? [lerp(a.p[0], b.p[0], (t - a.t) / (b.t - a.t || 1)), lerp(a.p[1], b.p[1], (t - a.t) / (b.t - a.t || 1)), lerp(a.p[2], b.p[2], (t - a.t) / (b.t - a.t || 1))] : a.p;
      break;
    }
    this.yaw = yawTo(this.pos, sample) || this.yaw;
    this.pos = sample;
    this.state = 'follow';
    const tall = ctx.hasCurse('taller_husk') ? 1.5 : 1;
    if (p.huskSafeUntil < ctx.now && Math.hypot(p.pos[0] - this.pos[0], p.pos[2] - this.pos[2]) < 0.6 && p.pos[1] - this.pos[1] < 1.6 * tall && this.pos[1] - p.pos[1] < 1.5) ctx.kill(p, 'husk');
    // Destroyer greater curse: aim every 8 s, then fire a hitscan laser at the locked spot.
    if (ctx.hasCurse('destroyer') && this.index < 20) {
      this.timer -= dt;
      if (!this.extra && this.timer <= 0) { this.extra = [...p.pos, 1.2]; ctx.fx('huskAim', { id: this.id }, p.id); }
      if (this.extra) {
        this.extra[3]! -= dt; this.extra[0] = lerp(this.extra[0]!, p.pos[0], 0.3); this.extra[1] = lerp(this.extra[1]!, p.pos[1], 0.3); this.extra[2] = lerp(this.extra[2]!, p.pos[2], 0.3);
        if (this.extra[3]! <= 0) {
          const from: Vec3 = [this.pos[0], this.pos[1] + 1.4, this.pos[2]];
          const dir = norm(sub([this.extra[0]!, this.extra[1]! + 0.9, this.extra[2]!], from));
          const to: Vec3 = [from[0] + dir[0] * 60, from[1] + dir[1] * 60, from[2] + dir[2] * 60];
          ctx.fx('laser', { a: from, b: to, color: 0xff4fd8 });
          if (segDist(body(p), from, to) < 0.5) ctx.kill(p, 'destroyer');
          this.extra = undefined; this.timer = 8;
        }
      }
    }
  }
}

// ---------------------------------------------------------------- ICBM
export class ICBM extends Enemy {
  mark: Vec3 = [0, 0, 0]; blast = 4.5;
  constructor() { super('icbm'); this.enter('cool', 3); }
  update(dt: number, ctx: SimCtx) {
    this.timer -= dt;
    this.blast = ctx.hasCurse('bigger_blast') ? 6.5 : 4.5;
    const alive = targets(ctx);
    if (this.state === 'cool' && this.timer <= 0) {
      if (!alive.length) { this.timer = 1; return; }
      const t = ctx.rng.pick(alive); this.target = t.id; this.enter('track', 2.5); ctx.fx('icbmLock', { id: this.id }, t.id);
    } else if (this.state === 'track') {
      const t = alive.find((p) => p.id === this.target);
      if (!t) { this.enter('cool', 1); return; }
      const lead = ctx.difficulty === 'extreme' ? 0.9 : 0;
      this.mark = [t.pos[0] + t.vel[0] * lead, t.pos[1], t.pos[2] + t.vel[2] * lead];
      this.pos = [this.mark[0], this.mark[1] + 32, this.mark[2]];
      if (this.timer <= 0) { this.enter('fall', 1.5); ctx.fx('icbmFall', { id: this.id }); }
    } else if (this.state === 'fall') {
      const k = 1 - Math.max(0, this.timer) / 1.5;
      this.pos = [this.mark[0], this.mark[1] + 32 * (1 - k * k), this.mark[2]];
      if (this.timer <= 0) {
        ctx.fx('explosion', { p: this.mark, r: this.blast });
        for (const p of alive) if (dist(body(p), this.mark) < this.blast) ctx.kill(p, 'icbm');
        const hollow = ctx.hasCurse('hollow_tiles');
        if (hollow) ctx.damageTiles(this.mark[0], this.mark[2], this.blast);
        this.enter('cool', (alive.length <= 1 ? 20 : 5) * (hollow ? 1.5 : 1));
        this.target = undefined;
      }
    }
    this.extra = this.state === 'track' || this.state === 'fall' ? [...this.mark, this.state === 'fall' ? this.blast * (1 - Math.max(0, this.timer) / 1.5) : 1.4] : undefined;
    if (this.state === 'cool') this.pos = [0, -500, 0];
  }
}

// ---------------------------------------------------------------- Flesh
export class Flesh extends Enemy {
  shootCd = 5;
  constructor(public growth = 0) { super('flesh'); }
  update(dt: number, ctx: SimCtx) {
    const t = nearest(ctx, this.pos);
    const speed = (ctx.difficulty === 'extreme' ? 2.2 : 1.6) * (ctx.levelTime < 3 ? 0 : 1);
    if (t) {
      const n = norm(sub(body(t), this.pos));
      this.pos = [this.pos[0] + n[0] * speed * dt, this.pos[1] + n[1] * speed * dt, this.pos[2] + n[2] * speed * dt];
      this.yaw = yawTo(this.pos, t.pos);
    }
    const reach = 1 + this.growth * 0.5 + (ctx.hasCurse('bloodier_meat') ? 1.2 : 0);
    const solid = ctx.solid();
    for (const b of solid) {
      if (b.tile <= 0) continue;
      if (Math.abs(b.x - this.pos[0]) < b.hx + reach && Math.abs(b.z - this.pos[2]) < b.hz + reach && Math.abs(b.y + b.hy - this.pos[1]) < 3) ctx.infectTile(b.tile);
    }
    this.shootCd -= dt;
    if (this.shootCd <= 0) {
      const near = solid.filter((b) => b.tile > 0 && Math.hypot(b.x - this.pos[0], b.z - this.pos[2]) < 14);
      if (near.length) { const b = ctx.rng.pick(near); ctx.infectTile(b.tile); ctx.fx('fleshShot', { a: this.pos, b: [b.x, b.y + b.hy, b.z] }); }
      this.shootCd = ctx.rng.range(5, 8);
    }
    this.extra = [0.9 + this.growth * 0.15];
    for (const p of targets(ctx)) if (dist(body(p), this.pos) < 1.2 + this.growth * 0.15) ctx.kill(p, 'flesh');
  }
}

// ---------------------------------------------------------------- Operator (per player)
export class Operator extends Enemy {
  checks: number[] = []; stillTime = 0; attacksLeft = 1;
  constructor(public targetId: string, public malfunction: boolean) { super('operator'); this.target = targetId; this.enter('away', 8); }
  update(dt: number, ctx: SimCtx) {
    const p = ctx.players.find((x) => x.id === this.targetId);
    if (!p || !p.alive || p.inBeacon) { this.state = 'away'; return; }
    this.timer -= dt;
    const still = !p.moving && !p.ability;
    if (this.state === 'away' && this.timer <= 0) {
      this.attacksLeft = this.malfunction ? 3 : 1;
      this.enter('green', 3); this.stillTime = 0; ctx.fx('operatorDing', {}, p.id);
    } else if (this.state === 'green' || this.state === 'yellow') {
      this.stillTime = still ? this.stillTime + dt : 0;
      if (this.timer < 1.2) this.state = 'yellow';
      if (this.stillTime >= 0.3) {
        this.attacksLeft--;
        if (this.attacksLeft > 0) { this.enter('green', 1.6); this.stillTime = 0; ctx.fx('operatorDing', { again: true }, p.id); }
        else { this.enter('away', ctx.rng.range(12, 20)); ctx.fx('operatorDing', { leave: true }, p.id); }
      } else if (this.timer <= 0) {
        this.state = 'red'; ctx.kill(p, 'operator', { bypassShield: false });
        this.enter('away', ctx.rng.range(12, 20));
      }
    }
    this.extra = [this.attacksLeft, Math.max(0, this.timer)];
  }
}

// ---------------------------------------------------------------- Kolóna (per player)
export class Kolona extends Enemy {
  goal = 0; count = 0; tick = 0;
  constructor(public targetId: string, public stacks: number) { super('kolona'); this.target = targetId; this.enter('away', 10); }
  update(dt: number, ctx: SimCtx) {
    const p = ctx.players.find((x) => x.id === this.targetId);
    if (!p || !p.alive || p.inBeacon || p.cls === 'prisoner') { this.state = 'away'; return; }
    if (p.fleshedUntil > ctx.now) { this.extra = [this.goal, this.count, 1]; return; } // paused while Fleshed
    this.timer -= dt;
    if (this.state === 'away' && this.timer <= 0) {
      this.goal = ctx.difficulty === 'casual' ? ctx.rng.int(8, 10) : ctx.rng.int(5, 15);
      this.count = 0; this.tick = 1.1; this.enter('show', 1.6); ctx.fx('kolonaShow', { n: this.goal }, p.id);
    } else if (this.state === 'show' && this.timer <= 0) {
      this.enter('count', 0);
    } else if (this.state === 'count') {
      this.tick -= dt;
      if (this.tick <= 0) {
        this.count++; this.tick = 0.7; ctx.fx('kolonaTick', { n: this.count }, p.id);
        if (this.count >= this.goal) this.enter('strike', 0.45);
      }
    } else if (this.state === 'strike') {
      const usingAbility = p.ability || ctx.now - p.lastAbilityAt < 0.6;
      if (this.timer <= 0) {
        if (!usingAbility) ctx.kill(p, 'kolona');
        else ctx.fx('kolonaSafe', {}, p.id);
        this.enter('away', ctx.rng.range(16, 24) / (this.stacks > 1 ? 1.5 : 1));
      }
    }
    this.extra = [this.state === 'show' ? this.goal : 0, this.count, 0];
  }
}

// ---------------------------------------------------------------- Guardian
export class Guardian extends Enemy {
  bullets: { p: Vec3; v: Vec3; life: number }[] = [];
  from: Vec3 = [0, 0, 0]; to: Vec3 = [0, 0, 0]; aimAt: Vec3 = [0, 0, 0];
  constructor(public voidbound = false) { super(voidbound ? 'voidbound_guardian' : 'guardian'); this.enter('cool', 3); }
  update(dt: number, ctx: SimCtx) {
    const enraged = ctx.guardiansEnraged;
    this.timer -= dt;
    const ts = targets(ctx);
    if (this.state === 'cool' && this.timer <= 0) {
      if (!ts.length) { this.timer = 1; return; }
      const t = ctx.rng.pick(ts); this.target = t.id;
      this.from = [...this.pos]; this.to = randomSpotNear(ctx, t.pos, 8, 12); this.to[1] = t.pos[1] + 3;
      this.enter('dash', enraged ? 0.4 : 0.6);
    } else if (this.state === 'dash') {
      const k = 1 - Math.max(0, this.timer) / (enraged ? 0.4 : 0.6);
      this.pos = [lerp(this.from[0], this.to[0], k), lerp(this.from[1], this.to[1], k), lerp(this.from[2], this.to[2], k)];
      if (this.timer <= 0) { this.enter('aim', enraged ? 0.7 : 1.0); ctx.fx('guardianGear', { id: this.id }); }
    } else if (this.state === 'aim') {
      const t = ts.find((p) => p.id === this.target);
      if (t) { this.aimAt = body(t); this.yaw = yawTo(this.pos, t.pos); }
      if (this.timer <= 0) {
        const n = this.voidbound ? 7 : 5;
        const speed = (this.voidbound ? 22 : 16) * (enraged ? 1.45 : 1);
        const base = norm(sub(this.aimAt, this.pos));
        for (let i = 0; i < n; i++) {
          const ang = ((i - (n - 1) / 2) * 11 * Math.PI) / 180;
          const c = Math.cos(ang), s = Math.sin(ang);
          const v: Vec3 = [(base[0] * c - base[2] * s) * speed, base[1] * speed, (base[0] * s + base[2] * c) * speed];
          this.bullets.push({ p: [...this.pos], v, life: 3 });
        }
        ctx.fx('guardianFire', { id: this.id });
        this.enter('cool', (this.voidbound ? 2.2 : 3.2) / (enraged ? 1.5 : 1));
      }
    }
    for (const b of this.bullets) {
      b.p = [b.p[0] + b.v[0] * dt, b.p[1] + b.v[1] * dt, b.p[2] + b.v[2] * dt];
      b.life -= dt;
      for (const p of ts) if (dist(body(p), b.p) < (this.voidbound ? 0.55 : 0.45)) { ctx.kill(p, this.type); b.life = 0; }
      if (this.voidbound && b.life <= 0) {
        ctx.fx('explosion', { p: b.p, r: 1.6 });
        for (const p of ts) if (dist(body(p), b.p) < 1.6) ctx.kill(p, this.type);
      }
    }
    this.bullets = this.bullets.filter((b) => b.life > 0);
    this.extra = [this.state === 'aim' ? 1 : 0, ...this.bullets.flatMap((b) => b.p)];
  }
}

// ---------------------------------------------------------------- Telefragger
export class Telefragger extends Enemy {
  dash: Vec3 | null = null;
  constructor() { super('telefragger'); this.enter('stalk', 7); }
  update(dt: number, ctx: SimCtx) {
    this.timer -= dt;
    const t = nearest(ctx, this.pos);
    if (this.state === 'stalk') {
      if (t) { const n = norm(sub(body(t), this.pos)); this.pos = [this.pos[0] + n[0] * 3 * dt, this.pos[1] + n[1] * 3 * dt, this.pos[2] + n[2] * 3 * dt]; this.yaw = yawTo(this.pos, t.pos); }
      if (this.timer <= 0 && t) { this.target = t.id; this.enter('cue', 0.9); ctx.fx('teleCue', { id: this.id }); }
    } else if (this.state === 'cue' && this.timer <= 0) {
      const p = ctx.players.find((x) => x.id === this.target && x.alive);
      if (p) {
        const ahead = ctx.difficulty === 'casual' ? 6 : 3;
        const hv = Math.hypot(p.vel[0], p.vel[2]);
        const dir: Vec3 = hv > 0.5 ? [p.vel[0] / hv, 0, p.vel[2] / hv] : [Math.sin(p.yaw), 0, Math.cos(p.yaw)];
        this.pos = [p.pos[0] + dir[0] * ahead, p.pos[1] + 0.9, p.pos[2] + dir[2] * ahead];
        this.yaw = yawTo(this.pos, p.pos);
        ctx.fx('teleport', { p: this.pos });
        if (ctx.difficulty === 'extreme') { this.dash = norm(sub(body(p), this.pos)); this.enter('dash', 0.5); }
        else this.enter('stalk', 7);
      } else this.enter('stalk', 3);
    } else if (this.state === 'dash') {
      if (this.dash) this.pos = [this.pos[0] + this.dash[0] * 18 * dt, this.pos[1] + this.dash[1] * 18 * dt, this.pos[2] + this.dash[2] * 18 * dt];
      if (this.timer <= 0) this.enter('stalk', 7);
    }
    for (const p of targets(ctx)) if (dist(body(p), this.pos) < 0.95) ctx.kill(p, 'telefragger');
  }
}

// ---------------------------------------------------------------- Voidbreaker
export class Voidbreaker extends Enemy {
  swords: { a: Vec3; dir: Vec3; travel: number }[] = [];
  volleys = 0;
  constructor(public stacks: number) { super('voidbreaker'); this.enter('away', 10); }
  update(dt: number, ctx: SimCtx) {
    this.timer -= dt;
    if (this.state === 'away') {
      this.pos = [0, -500, 0];
      if (this.timer <= 0) {
        if (ctx.heavyLock.owner !== null && ctx.heavyLock.owner !== this.id && ctx.heavyLock.until > ctx.now) { this.timer = 1; return; }
        const ts = targets(ctx); if (!ts.length) { this.timer = 2; return; }
        const t = ctx.rng.pick(ts); this.target = t.id;
        ctx.heavyLock.owner = this.id; ctx.heavyLock.until = ctx.now + 6;
        this.pos = randomSpotNear(ctx, t.pos, 7, 10); this.pos[1] = t.pos[1] + 1.5;
        this.volleys = ctx.difficulty === 'extreme' ? 2 : 1;
        this.summon(ctx, t);
      }
    } else if (this.state === 'summon') {
      if (this.timer <= 0) this.enter('fire', 1.4);
    } else if (this.state === 'fire') {
      for (const s of this.swords) s.travel += 32 * dt;
      for (const p of targets(ctx)) for (const s of this.swords) {
        const tip: Vec3 = [s.a[0] + s.dir[0] * s.travel, s.a[1] + s.dir[1] * s.travel, s.a[2] + s.dir[2] * s.travel];
        const tail: Vec3 = [tip[0] - s.dir[0] * 2.6, tip[1] - s.dir[1] * 2.6, tip[2] - s.dir[2] * 2.6];
        if (segDist(body(p), tail, tip) < 0.55) ctx.kill(p, 'voidbreaker');
      }
      if (this.timer <= 0) {
        this.volleys--;
        const t = targets(ctx).find((p) => p.id === this.target) ?? targets(ctx)[0];
        if (this.volleys > 0 && t) this.summon(ctx, t);
        else { this.swords = []; this.enter('away', ctx.rng.range(12, 20) / Math.sqrt(this.stacks)); if (ctx.heavyLock.owner === this.id) ctx.heavyLock.owner = null; }
      }
    }
    this.extra = this.swords.flatMap((s) => {
      const tip: Vec3 = [s.a[0] + s.dir[0] * s.travel, s.a[1] + s.dir[1] * s.travel, s.a[2] + s.dir[2] * s.travel];
      return [...tip, ...s.dir];
    });
  }
  private summon(ctx: SimCtx, t: SimPlayer) {
    const n = ctx.difficulty === 'casual' ? 1 : 2;
    this.swords = [];
    const aim = body(t);
    this.yaw = yawTo(this.pos, t.pos);
    for (let i = 0; i < n; i++) {
      const side = n === 1 ? 0 : i === 0 ? -1.4 : 1.4;
      const right: Vec3 = [Math.cos(this.yaw), 0, -Math.sin(this.yaw)];
      const a: Vec3 = [this.pos[0] + right[0] * side, this.pos[1] + 1.2, this.pos[2] + right[2] * side];
      this.swords.push({ a, dir: norm(sub(aim, a)), travel: 0 });
    }
    this.enter('summon', 1.1);
    ctx.fx('voidbreakerSummon', { id: this.id });
  }
}

// ---------------------------------------------------------------- Cadence
export class Cadence extends Enemy {
  /** `bell` = id of the Bell this instrument is chained to (Joined Symphony), 0 = free. */
  instruments: { id: number; p: Vec3; bell: number }[] = [];
  meter = 20; spawnCd = 6; nextInst = 1; enraged = false;
  constructor() { super('cadence'); }
  update(dt: number, ctx: SimCtx) {
    const threshold = ctx.difficulty === 'extreme' ? 1 : 2;
    const alive = targets(ctx);
    if (!this.enraged) {
      this.spawnCd -= dt;
      if (this.spawnCd <= 0 && alive.length) {
        const p = ctx.rng.pick(alive);
        const spot = groundBelow(ctx.solid(), p.pos[0] + ctx.rng.range(-6, 6), p.pos[2] + ctx.rng.range(-6, 6), p.pos[1] + 3);
        if (spot && spot.tile > 0) {
          const ip: Vec3 = [spot.x + ctx.rng.range(-0.5, 0.5) * spot.hx, spot.y + spot.hy + 0.6, spot.z + ctx.rng.range(-0.5, 0.5) * spot.hz];
          // Joined Symphony: chain to a random free Bell (instruments work normally if there is none).
          let bell = 0;
          if (ctx.hasCurse('joined_symphony')) {
            const taken = new Set(this.instruments.map((i) => i.bell));
            const free = ctx.bells().filter((b) => !taken.has(b.id));
            if (free.length) bell = ctx.rng.pick(free).id;
          }
          this.instruments.push({ id: this.nextInst++, p: ip, bell });
        }
        this.spawnCd = 7 / Math.max(1, Math.sqrt(alive.length));
      }
      this.meter += (this.instruments.length >= threshold ? -1 : 0.6) * dt;
      this.meter = Math.min(20, this.meter);
      if (this.meter <= 0) { this.enraged = true; ctx.fx('cadenceRage', {}); }
      this.state = this.instruments.length >= threshold ? 'ticking' : 'calm';
    } else {
      this.state = 'enraged';
      const t = nearest(ctx, this.pos);
      if (t) { const n = norm(sub(body(t), this.pos)); const sp = ctx.difficulty === 'extreme' ? 9.5 : 7; this.pos = [this.pos[0] + n[0] * sp * dt, this.pos[1] + n[1] * sp * dt, this.pos[2] + n[2] * sp * dt]; this.yaw = yawTo(this.pos, t.pos); }
      for (const p of alive) if (dist(body(p), this.pos) < 1.1) ctx.kill(p, 'cadence');
      if (this.instruments.length < threshold) { this.meter += dt * 2; if (this.meter >= 6) { this.enraged = false; ctx.fx('cadenceCalm', {}); } }
    }
    // Drop chains to Bells that no longer exist.
    if (this.instruments.some((i) => i.bell)) { const live = new Set(ctx.bells().map((b) => b.id)); for (const i of this.instruments) if (i.bell && !live.has(i.bell)) i.bell = 0; }
    this.extra = [this.meter, ...this.instruments.flatMap((i) => [i.id, ...i.p, i.bell])];
  }
  /** Instrument chained to this Bell, if any. */
  chainedFor(bellId: number): Vec3 | null { return this.instruments.find((i) => i.bell === bellId)?.p ?? null; }
  collectChained(bellId: number): number | null {
    const i = this.instruments.findIndex((x) => x.bell === bellId);
    if (i < 0) return null;
    const id = this.instruments[i]!.id;
    this.instruments.splice(i, 1); this.meter = Math.min(20, this.meter + 3);
    return id;
  }
  collect(id: number, p: SimPlayer): boolean {
    const i = this.instruments.findIndex((x) => x.id === id && !x.bell && dist(x.p, p.pos) < 2.6);
    if (i < 0) return false;
    this.instruments.splice(i, 1); this.meter = Math.min(20, this.meter + 3);
    return true;
  }
}

// ---------------------------------------------------------------- Sigil
export class Sigil extends Enemy {
  beamDir: Vec3 = [0, 0, 1];
  constructor() { super('sigil'); this.enter('roam', 4); }
  update(dt: number, ctx: SimCtx) {
    this.timer -= dt;
    const ts = targets(ctx);
    if (this.state === 'roam' && this.timer <= 0) {
      if (ctx.heavyLock.owner !== null && ctx.heavyLock.owner !== this.id && ctx.heavyLock.until > ctx.now) { this.timer = 1; return; }
      if (!ts.length) { this.timer = 2; return; }
      const t = ctx.rng.pick(ts); this.target = t.id;
      this.pos = randomSpotNear(ctx, t.pos, 10, 16); this.pos[1] = t.pos[1] + 4;
      ctx.heavyLock.owner = this.id; ctx.heavyLock.until = ctx.now + 6;
      this.beamDir = norm(sub(body(t), this.pos));
      this.enter('lock', 1.8); ctx.fx('sigilLock', { id: this.id }, t.id);
    } else if (this.state === 'lock') {
      const t = ts.find((p) => p.id === this.target);
      if (t) this.beamDir = norm(sub(body(t), this.pos));
      if (this.timer <= 0) this.enter('beam', 3);
    } else if (this.state === 'beam') {
      const t = ts.find((p) => p.id === this.target);
      if (t) {
        const want = norm(sub(body(t), this.pos));
        const k = Math.min(1, dt * 0.55);
        this.beamDir = norm([lerp(this.beamDir[0], want[0], k), lerp(this.beamDir[1], want[1], k), lerp(this.beamDir[2], want[2], k)]);
      }
      const end: Vec3 = [this.pos[0] + this.beamDir[0] * 70, this.pos[1] + this.beamDir[1] * 70, this.pos[2] + this.beamDir[2] * 70];
      const width = ctx.hasCurse('bigger_beams') ? 0.95 : 0.7;
      for (const p of ts) if (segDist(body(p), this.pos, end) < width) ctx.kill(p, 'sigil');
      if (this.timer <= 0) {
        const alive = ts.length;
        this.enter('roam', 4 + Math.max(0, 6 - alive) * 0.6);
        if (ctx.heavyLock.owner === this.id) ctx.heavyLock.owner = null;
      }
    }
    this.extra = this.state === 'beam' || this.state === 'lock' ? [...this.beamDir] : undefined;
  }
}

// ---------------------------------------------------------------- Scrapmaw (per player)
export class Scrapmaw extends Enemy {
  from: Vec3 = [0, 0, 0]; to: Vec3 = [0, 0, 0]; lasers: { a: Vec3; b: Vec3 }[] = [];
  constructor(public targetId: string) { super('scrapmaw'); this.target = targetId; this.enter('away', 22); }
  update(dt: number, ctx: SimCtx) {
    const p = ctx.players.find((x) => x.id === this.targetId);
    if (!p || !p.alive || p.inBeacon) { this.state = 'away'; this.pos = [0, -500, 0]; return; }
    this.timer -= dt;
    if (this.state === 'away') {
      this.pos = [0, -500, 0];
      if (this.timer <= 0) {
        if (ctx.heavyLock.owner !== null && ctx.heavyLock.owner !== this.id && ctx.heavyLock.until > ctx.now) { this.timer = 1; return; }
        ctx.heavyLock.owner = this.id; ctx.heavyLock.until = ctx.now + 7;
        const a = ctx.rng.range(0, Math.PI * 2);
        this.from = [p.pos[0] + Math.cos(a) * 34, p.pos[1] + 0.8, p.pos[2] + Math.sin(a) * 34];
        this.to = [p.pos[0], p.pos[1] + 0.8, p.pos[2]];
        this.yaw = yawTo(this.from, this.to);
        this.enter('warn', 2.2); ctx.fx('scrapHorn', {}, p.id);
      }
    } else if (this.state === 'warn' && this.timer <= 0) {
      this.enter('dash', 0.6);
    } else if (this.state === 'dash') {
      const k = 1 - Math.max(0, this.timer) / 0.6;
      this.pos = [lerp(this.from[0], this.to[0], k), lerp(this.from[1], this.to[1], k), lerp(this.from[2], this.to[2], k)];
      if (this.timer <= 0) this.enter('linger', 1.5);
    } else if (this.state === 'linger' && this.timer <= 0) {
      this.from = [...this.pos];
      const fwd = norm(sub(this.to, [this.to[0] - Math.sin(this.yaw), this.to[1], this.to[2] - Math.cos(this.yaw)]));
      this.to = [this.pos[0] + fwd[0] * 34, this.pos[1], this.pos[2] + fwd[2] * 34];
      this.enter('leave', 0.6);
    } else if (this.state === 'leave') {
      const k = 1 - Math.max(0, this.timer) / 0.6;
      this.pos = [lerp(this.from[0], this.to[0], k), this.from[1], lerp(this.from[2], this.to[2], k)];
      if (this.timer <= 0) {
        // Row of lasers along both sides of its path.
        this.lasers = [];
        const dir = norm(sub(this.to, this.from));
        const right: Vec3 = [dir[2], 0, -dir[0]];
        for (let i = -2; i <= 2; i++) {
          if (i === 0) continue;
          const o = i * 2.2;
          this.lasers.push({ a: [this.from[0] + right[0] * o - dir[0] * 30, this.from[1], this.from[2] + right[2] * o - dir[2] * 30], b: [this.to[0] + right[0] * o + dir[0] * 10, this.to[1], this.to[2] + right[2] * o + dir[2] * 10] });
        }
        if (ctx.difficulty === 'extreme') {
          const pr: Vec3 = [p.pos[0] + p.vel[0] * 0.6, p.pos[1] + 0.9, p.pos[2] + p.vel[2] * 0.6];
          const d2 = norm(sub(pr, this.pos));
          this.lasers.push({ a: [...this.pos], b: [this.pos[0] + d2[0] * 70, this.pos[1] + d2[1] * 70, this.pos[2] + d2[2] * 70] });
        }
        this.enter('lasers', 2.0);
      }
    } else if (this.state === 'lasers') {
      if (this.timer < 1.3) for (const l of this.lasers) if (segDist(body(p), l.a, l.b) < 0.55) ctx.kill(p, 'scrapmaw');
      if (this.timer <= 0) {
        this.lasers = [];
        this.enter('away', (ctx.difficulty === 'casual' ? 40 : ctx.rng.range(20, 30)));
        if (ctx.heavyLock.owner === this.id) ctx.heavyLock.owner = null;
      }
    }
    if (this.state === 'dash' || this.state === 'linger') {
      const tail: Vec3 = [this.pos[0] - Math.sin(this.yaw) * 6, this.pos[1], this.pos[2] - Math.cos(this.yaw) * 6];
      if (segDist(body(p), tail, this.pos) < 1.3) ctx.kill(p, 'scrapmaw');
    }
    this.extra = this.state === 'warn' ? [...this.from, ...this.to] : this.state === 'lasers' ? [this.timer < 1.3 ? 1 : 0, ...this.lasers.flatMap((l) => [...l.a, ...l.b])] : undefined;
  }
}

// ---------------------------------------------------------------- Hazards (greater curses)
export class Implosion extends Enemy {
  constructor(p: Vec3, public r = 2.6) { super('random'); this.pos = p; this.enter('warn', 1.5); }
  override snap(): EnemySnap { return { ...super.snap(), type: 'implosion', x: [this.r, Math.max(0, this.timer)] }; }
  update(dt: number, ctx: SimCtx) {
    this.timer -= dt;
    if (this.state === 'warn' && this.timer <= 0) {
      ctx.fx('implosion', { p: this.pos, r: this.r });
      for (const p of targets(ctx)) if (dist(body(p), this.pos) < this.r) ctx.kill(p, 'void_implosion');
      this.dead = true;
    }
  }
}

// ---------------------------------------------------------------- Seamine (armed)
/** A Seamine after someone touched it: flashes, (with Run) chases its activator, then detonates. */
export class ArmedSeamine extends Enemy {
  constructor(public mineId: number, p: Vec3, public r: number, public by: string) { super('random'); this.pos = [...p]; this.target = by; this.enter('armed', SEAMINE.fuse); }
  override snap(): EnemySnap { return { ...super.snap(), type: 'seamine', x: [this.r, Math.max(0, this.timer), this.mineId] }; }
  update(dt: number, ctx: SimCtx) {
    this.timer -= dt;
    if (ctx.hasCurse('run')) {
      const p = ctx.players.find((x) => x.id === this.by && x.alive && !x.inBeacon);
      if (p) { const d = sub(body(p), this.pos); const l = len(d); if (l > 0.2) { const k = Math.min(l, SEAMINE.chaseSpeed * dt) / l; this.pos = [this.pos[0] + d[0] * k, this.pos[1] + d[1] * k, this.pos[2] + d[2] * k]; } }
    }
    if (this.timer > 0) return;
    const scale = this.r / SEAMINE.radius;
    const killR = SEAMINE.killRadius * scale, knockR = SEAMINE.knockRadius * scale;
    const knock = SEAMINE.knockSpeed * (ctx.hasCurse('barotrauma') ? 1.8 : 1);
    ctx.fx('seamineBoom', { id: this.mineId, p: this.pos, r: killR });
    for (const p of targets(ctx)) {
      const d = dist(body(p), this.pos);
      if (d < killR) ctx.kill(p, 'seamine');
      else if (d < knockR) {
        const away = norm(sub(body(p), this.pos)); const f = 1 - (d - killR) / (knockR - killR);
        ctx.fx('launch', { id: p.id, v: [away[0] * knock * (0.5 + f * 0.5), 7 + 8 * f, away[2] * knock * (0.5 + f * 0.5)] });
      }
    }
    this.dead = true;
  }
}

// ---------------------------------------------------------------- Hunk (Ouroboros, per player)
/**
 * Ouroboros: a Hunk periodically joins the back of the target's Husk line with a 25 s timer.
 * Touching it sends it away and briefly protects the player from Husks; if the timer runs out it
 * enrages and hunts the player. Original procedural model (see enemyModels.ts).
 */
export class Hunk extends Enemy {
  constructor(public targetId: string, public lineIndex: () => number) { super('random'); this.target = targetId; this.enter('away', 25); }
  override snap(): EnemySnap { return { ...super.snap(), type: 'hunk', x: [Math.max(0, this.timer)] }; }
  update(dt: number, ctx: SimCtx) {
    const p = ctx.players.find((x) => x.id === this.targetId);
    if (!p || !p.alive || p.inBeacon) { if (this.state !== 'away') this.enter('away', 20); this.pos = [0, -500, 0]; return; }
    this.timer -= dt;
    if (this.state === 'away') {
      this.pos = [0, -500, 0];
      if (this.timer <= 0 && p.history.length > 20 && ctx.levelTime > 6) { this.enter('follow', 25); ctx.fx('hunkAppear', {}, p.id); }
      return;
    }
    if (this.state === 'follow') {
      // Walk the player's path one slot behind the last Husk.
      const delay = 1.2 + this.lineIndex() * 0.9 + 0.9;
      const t = ctx.now - delay; const h = p.history;
      let sample = h[0]?.p ?? p.pos;
      for (let i = h.length - 1; i >= 0; i--) if (h[i]!.t <= t) { sample = h[i]!.p; break; }
      this.yaw = yawTo(this.pos, sample) || this.yaw;
      this.pos = [lerp(this.pos[0], sample[0], 0.5), lerp(this.pos[1], sample[1], 0.5), lerp(this.pos[2], sample[2], 0.5)];
      if (this.pos[1] < -400) this.pos = [...sample];
      if (dist(body(p), [this.pos[0], this.pos[1] + 1.1, this.pos[2]]) < 1.9) {
        p.huskSafeUntil = ctx.now + 3;
        ctx.fx('hunkCollected', { p: this.pos }, p.id);
        this.enter('away', ctx.rng.range(35, 50));
        return;
      }
      if (this.timer <= 0) { this.enter('enraged', 0); ctx.fx('hunkRage', {}, p.id); }
      return;
    }
    // Enraged: chase and smash.
    const d = sub(p.pos, this.pos); const l = len(d);
    if (l > 0.05) { const k = Math.min(l, 7.5 * dt) / l; this.pos = [this.pos[0] + d[0] * k, this.pos[1] + d[1] * k, this.pos[2] + d[2] * k]; this.yaw = yawTo(this.pos, p.pos); }
    if (l < 1.3) { ctx.kill(p, 'hunk'); this.enter('away', ctx.rng.range(35, 50)); }
  }
}

export function spawnPosition(ctx: SimCtx, minDist: number): Vec3 {
  for (let i = 0; i < 30; i++) {
    const s = randomTileTop(ctx);
    if (s && Math.hypot(s[0] - ctx.layout.spawn.x, s[2] - ctx.layout.spawn.z) >= minDist) return [s[0], s[1] + 1.2, s[2]];
  }
  return [ctx.layout.spawn.x + 20, ctx.layout.spawn.y + 2, ctx.layout.spawn.z + 20];
}

export function placeAt(e: Enemy, p: Vec3): Enemy { e.pos = [...p]; return e; }
export { v3 };
