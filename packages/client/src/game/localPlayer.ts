/**
 * Local player controller: movement, jumping, pads/orbs/rails and all class
 * abilities. Runs every frame on the client (prediction); the resulting state is
 * streamed to the server, which validates it and owns every shared outcome.
 */
import * as THREE from 'three';
import { MOVE, VSCALE } from '@shared/constants';
import type { ClassId } from '@shared/content/types';
import type { Anim, Vec3 } from '@shared/protocol';
import type { LevelLayout, Rail } from '@shared/levelgen';
import { groundBelow } from '@shared/world';
import { input } from '../input';
import { settings } from '../settings';
import { audio } from '../audio';
import { CENTER_OFFSET, type Physics } from './physics';

export interface PlayerEnv {
  cls: ClassId;
  upgrades: string[];
  curses: string[];
  layout: LevelLayout;
  pads: () => { x: number; y: number; z: number; kind: 'pad' | 'grapple'; power: number }[];
  grappleTargets: () => THREE.Vector3[];
  fallen: (tile: number) => boolean;
  serverNow: number;
  camera: THREE.Camera;
  /** Water Planet: near a Mart, gravity is lower. */
  lowGravity?: boolean;
}

const tmp = new THREE.Vector3();

export class LocalPlayer {
  pos = new THREE.Vector3();
  vel = new THREE.Vector3();
  facing = 0; // yaw radians (0 = +z)
  camYaw = 0;
  camPitch = -0.25;
  grounded = false;
  private wasGrounded = false;
  private coyote = 0;
  private jumpBuf = 0;
  airJumps = 0;
  anim: Anim = 'idle';
  // status
  fleshedUntil = 0;
  /** Mass Infection: Heavy Flesh blocks abilities until then. */
  heavyUntil = 0;
  concussedUntil = 0;
  panicUntil = 0;
  stunUntil = 0;
  dead = false;
  frozen = false;
  // class state
  charging = false; chargeDir = new THREE.Vector3(); chargeT = 0; chargeCd = 0; platformT = 0; onPlatform = false;
  diving = false; diveCd = 0; diveGroundT = 0; diveJump = false;
  /** One dive per airtime; restored on landing, jump pads and grapple points. */
  diveReady = true;
  /** Bonked by diving into a wall: movement is limited until the feet touch the ground. */
  bonked = false;
  spirit = false; statue: THREE.Vector3 | null = null; statueVy = 0; spiritMeter = 8; spiritMax = 8;
  hook: THREE.Vector3 | null = null; ropeLen = 0; reelCd = 0; reeling = false;
  gliding = false; glideMeter = 4; glideMax = 4;
  wantedStopT = 0;
  abilityPulse = 0; // seconds remaining where "ability in use" stays true (Kolóna)
  private rail: { r: Rail; s: number; dir: 1 | -1; lens: number[]; total: number } | null = null;
  private railCd = 0;
  private orb: { idx: number; t: number } | null = null;
  private orbCd = new Map<number, number>();
  private highriseBonus = new Set<number>();
  private quickDrop = false;

  constructor(private physics: Physics) {}

  spawn(p: { x: number; y: number; z: number }) {
    this.pos.set(p.x, p.y, p.z);
    this.vel.set(0, 0, 0);
    this.physics.teleport(this.pos);
    this.resetAbilities();
    this.dead = false;
  }

  resetAbilities() {
    this.charging = false; this.diving = false; this.spirit = false; this.statue = null; this.hook = null; this.gliding = false; this.rail = null; this.orb = null; this.onPlatform = false;
    this.spiritMeter = this.spiritMax; this.glideMeter = this.glideMax; this.chargeCd = 0; this.diveCd = 0; this.reelCd = 0;
  }

  get abilityActive(): boolean {
    return this.charging || this.diving || this.spirit || !!this.hook || this.gliding || this.wantedStopT > 0 || this.abilityPulse > 0 || this.quickDrop;
  }

  update(dt: number, env: PlayerEnv) {
    if (this.dead || this.frozen) return;
    const up = env.upgrades;
    const has = (u: string) => up.includes(u);
    const count = (u: string) => up.filter((x) => x === u).length;
    const curse = (c: string) => env.curses.includes(c);
    const t = env.serverNow;
    const fleshed = this.fleshedUntil > t && this.panicUntil < t;
    const cls = env.cls;
    const wanted = cls === 'wanted';

    // ---------- camera-relative input
    this.camYaw -= input.lookDX * 0.0025 * settings.sensitivity;
    this.camPitch -= input.lookDY * 0.0025 * settings.sensitivity * (settings.invertY ? -1 : 1);
    this.camPitch = Math.max(-1.35, Math.min(0.9, this.camPitch));
    input.sampleMove();
    const mx = input.move.x, my = input.move.y;
    const fwd = new THREE.Vector3(Math.sin(this.camYaw), 0, Math.cos(this.camYaw));
    const right = new THREE.Vector3(-Math.cos(this.camYaw), 0, Math.sin(this.camYaw));
    const wish = new THREE.Vector3().addScaledVector(fwd, my).addScaledVector(right, mx);
    const wishLen = Math.min(1, wish.length());
    if (wishLen > 0.01) wish.normalize();
    const moving = wishLen > 0.1;
    if (moving && !this.charging) this.facing = lerpAngle(this.facing, Math.atan2(wish.x, wish.z), Math.min(1, dt * 22));
    const facingVec = new THREE.Vector3(Math.sin(this.facing), 0, Math.cos(this.facing));
    const aimVec = moving ? wish.clone() : fwd.clone();

    // ---------- timers
    this.chargeCd -= dt; this.diveCd -= dt; this.reelCd -= dt; this.railCd -= dt; this.wantedStopT -= dt; this.abilityPulse -= dt;
    if (!this.spirit) this.spiritMeter = Math.min(this.spiritMax, this.spiritMeter + dt * 0.6);
    this.spiritMax = has('ninja_belt') && cls === 'spirit' ? 18 : 8;
    this.glideMax = 4;
    if (this.grounded) this.glideMeter = Math.min(this.glideMax, this.glideMeter + dt * (has('miniature_hourglass') ? 1.6 : 1));

    // ---------- speeds
    const autosprint = settings.autosprint ?? input.layout === 'touch';
    const sprinting = autosprint ? !input.isHeld('sprint') || input.layout === 'touch' : input.isHeld('sprint');
    let speed = sprinting ? MOVE.sprintSpeed : MOVE.walkSpeed;
    let mult = 1 + 0.1 * count('swiftness_ring') + (has('sport_shoes') ? (wanted ? 0.5 : 0.4) : 0);
    if (wanted) mult *= MOVE.wantedSpeedMult;
    if (this.panicUntil > t) mult *= 1.25;
    if (fleshed) mult *= 0.6;
    if (this.spirit) mult *= 1.35;
    speed *= mult;

    let gravity = MOVE.gravity * (curse('lower_gravity') ? 0.7 : 1);
    const ground = this.groundBox(env);
    const onIce = this.grounded && ground?.kind === 'ice' && !has('matrix_tetrahedron');
    if (this.nearHighrise(env)) gravity *= 0.6;
    if (env.lowGravity) gravity *= 0.45;
    const maxAir = cls === 'prisoner' ? 0 : (has('double_jump') ? (wanted ? 2 : 1) : 0) + (has('pocket_bell') ? (wanted ? 2 : 1) : 0);
    let jumpV = MOVE.jumpVelocity * (has('advanced_gravity_coil') ? 1.12 : 1) * (this.spirit ? 1.25 : 1);

    // ---------- ground state
    if (this.grounded) { this.coyote = MOVE.coyoteTime; this.airJumps = maxAir; this.highriseBonus.clear(); this.quickDrop = false; this.bonked = false; if (!this.diving) this.diveReady = true; }
    else this.coyote -= dt;
    if (input.pressed('jump') || (input.isHeld('jump') && this.grounded && !this.diving)) this.jumpBuf = MOVE.jumpBuffer; else this.jumpBuf -= dt;
    const canJump = this.concussedUntil < t;

    // ---------- abilities
    const heavy = this.heavyUntil > t && this.panicUntil < t;
    const abilityPressed = !heavy && input.pressed('ability');
    const altPressed = !heavy && input.pressed('alt');
    const abilityHeld = !heavy && input.isHeld('ability');
    const altHeld = input.isHeld('alt');
    const abilitiesOk = !fleshed && cls !== 'prisoner' && this.stunUntil < t && !this.bonked;
    const hourglass = has('miniature_hourglass');
    const ninja = has('ninja_belt');

    if (!abilitiesOk) { this.charging = false; this.gliding = false; if (this.hook) this.hook = null; }

    if (abilitiesOk) switch (cls) {
      case 'charger': {
        if (abilityPressed && !this.charging && this.grounded && this.chargeCd <= 0) {
          this.charging = true; this.chargeT = 0; this.platformT = 0; this.chargeDir.copy(aimVec).normalize(); audio.play('ability');
        } else if (abilityPressed && !this.charging && !this.grounded) {
          this.vel.y = -32 * VSCALE; this.quickDrop = true; this.abilityPulse = 0.4; audio.play('ability');
        }
        const touchToggle = input.layout === 'touch';
        if (this.charging) {
          this.chargeT += dt;
          const stillHeld = touchToggle ? !(abilityPressed && this.chargeT > 0.1) : abilityHeld;
          const steer = has('matrix_tetrahedron') ? 3.5 : 1.6;
          if (moving) { const a = Math.atan2(this.chargeDir.x, this.chargeDir.z); const b = Math.atan2(wish.x, wish.z); const na = lerpAngle(a, b, Math.min(1, steer * dt)); this.chargeDir.set(Math.sin(na), 0, Math.cos(na)); }
          this.facing = Math.atan2(this.chargeDir.x, this.chargeDir.z);
          const platLimit = (hourglass ? 1.4 : 1.0) * 1.1;
          this.onPlatform = !this.grounded && (altHeld || (ninja && this.onPlatform)) && this.platformT < platLimit;
          if (this.onPlatform) { this.platformT += dt; this.vel.y = has('shark_tail') ? 2.5 * VSCALE : 0; }
          if (!stillHeld || this.chargeT > 2.2 || (!this.grounded && !this.onPlatform && !ninja && this.coyote < 0)) this.endCharge(hourglass);
        }
        break;
      }
      case 'diver': {
        // Dive: a fast forward lunge, once per airtime (wiki: Diver). Powered dives (Ninja Belt) are
        // faster and scale with movement-speed upgrades. Speeds are tuned (not published).
        const tryDive = (powered: boolean) => {
          if (!this.diveReady || this.diveCd > 0 || this.diving) return;
          const h = Math.hypot(this.vel.x, this.vel.z);
          const base = MOVE.sprintSpeed * mult;
          const sp = powered ? Math.max(h * 1.45, base * 2.5) : Math.max(h * 1.2, base * 1.85);
          this.vel.x = aimVec.x * sp; this.vel.z = aimVec.z * sp;
          this.vel.y = this.grounded ? 7.5 : Math.max(this.vel.y, 4.5);
          this.facing = Math.atan2(aimVec.x, aimVec.z);
          this.diving = true; this.diveJump = true; this.diveReady = false; this.diveCd = 0.3; this.diveGroundT = 0;
          this.grounded = false; this.coyote = 0;
          audio.play('ability');
        };
        if (abilityPressed) tryDive(false);
        if (altPressed && ninja) tryDive(true);
        break;
      }
      case 'spirit': {
        if (abilityPressed) {
          if (!this.spirit && (this.grounded || has('shark_tail')) && this.spiritMeter > 1) { this.spirit = true; this.statue = this.pos.clone(); this.statueVy = 0; audio.play('ability'); }
          else if (this.spirit) this.endSpirit(false, ninja);
        } else if (altPressed && this.spirit) this.endSpirit(true, ninja);
        if (this.spirit) { this.spiritMeter -= dt * (ninja ? 0.8 : 1); if (this.spiritMeter <= 0) this.endSpirit(false, false); }
        break;
      }
      case 'grappler': {
        if (abilityPressed) {
          if (this.hook) this.hook = null;
          else this.tryGrapple(env, hourglass, ninja);
        }
        this.reeling = !!this.hook && (altHeld || (ninja && abilityHeld && false)) && this.reelCd <= 0;
        break;
      }
      case 'glider': {
        if (abilityPressed && !this.grounded && this.glideMeter > 0.2) { this.gliding = !this.gliding; if (this.gliding) audio.play('ability'); }
        if (this.gliding) { this.glideMeter -= dt; if (this.glideMeter <= 0 || this.grounded) this.gliding = false; }
        break;
      }
      case 'wanted': {
        if (abilityPressed) { this.vel.x = 0; this.vel.z = 0; this.wantedStopT = 0.35; audio.play('ability'); }
        if (altPressed && ninja && this.airJumps > 0) { this.vel.y = jumpV * (1 + 0.45 * this.airJumps); this.airJumps = 0; audio.play('airjump'); }
        break;
      }
      default: break;
    }

    // ---------- rails
    if (this.rail) {
      this.updateRail(dt, jumpV);
    } else if (this.orb) {
      this.orb.t += dt;
      this.vel.multiplyScalar(Math.max(0, 1 - dt * 10));
      const o = env.layout.orbs[this.orb.idx]!;
      tmp.set(o.x, o.y - CENTER_OFFSET, o.z);
      this.vel.addScaledVector(tmp.sub(this.pos), dt * 30);
      if (this.jumpBuf > 0 || this.orb.t > 2.5) {
        const dir = moving ? wish : fwd;
        const boost = 20 * (has('better_jump_pads') ? 1.35 : 1);
        this.vel.set(dir.x * boost, 7 * VSCALE, dir.z * boost); this.diveReady = true;
        this.orbCd.set(this.orb.idx, t + 1.2); this.orb = null; this.jumpBuf = 0; this.airJumps = maxAir; audio.play('pad');
      }
    } else {
      // ---------- horizontal velocity
      const target = new THREE.Vector3();
      if (this.charging) target.copy(this.chargeDir).multiplyScalar(17);
      else if (this.gliding) { const gdir = moving ? wish : fwd; target.copy(gdir).multiplyScalar(11); }
      else if (this.wantedStopT > 0) target.set(0, 0, 0);
      else target.copy(wish).multiplyScalar(speed * wishLen);
      if (this.diving) {
        // Dives keep their momentum with some steering; on landing they slide briefly (jump to bounce).
        const h = new THREE.Vector3(this.vel.x, 0, this.vel.z);
        if (moving) h.lerp(wish.clone().multiplyScalar(h.length()), Math.min(1, dt * (this.grounded ? 1.5 : 2.6)));
        if (this.grounded) h.multiplyScalar(Math.max(0, 1 - dt * 2.2));
        this.vel.x = h.x; this.vel.z = h.z;
      } else if (this.bonked) {
        this.vel.x *= Math.max(0, 1 - dt * 2.5); this.vel.z *= Math.max(0, 1 - dt * 2.5);
      } else if (this.stunUntil > t) {
        this.vel.x *= Math.max(0, 1 - dt * 4); this.vel.z *= Math.max(0, 1 - dt * 4);
      } else if (this.charging || this.gliding || has('matrix_tetrahedron') && this.grounded) {
        const k = this.charging || has('matrix_tetrahedron') ? 1 : Math.min(1, dt * 3);
        this.vel.x += (target.x - this.vel.x) * k; this.vel.z += (target.z - this.vel.z) * k;
      } else {
        const iceDecel = has('ice_skates') ? MOVE.iceDecel * 4 : MOVE.iceDecel;
        const iceAccel = has('ice_skates') ? MOVE.iceAccel * 3 : MOVE.iceAccel;
        const accel = this.grounded
          ? (onIce ? (moving ? iceAccel : iceDecel) : (moving ? MOVE.groundAccel : MOVE.groundDecel))
          : (moving ? (has('grace_wings') ? MOVE.graceWingsAirAccel : MOVE.airAccel) : MOVE.airBrake);
        const dx = target.x - this.vel.x, dz = target.z - this.vel.z;
        const dl = Math.hypot(dx, dz);
        const maxStep = accel * dt;
        if (dl <= maxStep) { this.vel.x = target.x; this.vel.z = target.z; }
        else { this.vel.x += (dx / dl) * maxStep; this.vel.z += (dz / dl) * maxStep; }
      }

      // ---------- jumping
      if (this.jumpBuf > 0 && canJump) {
        const groundJump = this.coyote > 0;
        if (this.gliding && !ninja) { this.gliding = false; }
        if (groundJump) {
          if (this.charging && ninja) { this.vel.y = jumpV * 1.05; this.endCharge(hourglass); }
          else this.vel.y = jumpV;
          if (this.diving) {
            // Diver bounce (jump while landing from a dive): hold forward to keep the speed, hold back to stop.
            if (my < -0.3) { this.vel.x *= 0.15; this.vel.z *= 0.15; }
            this.diving = false; this.diveReady = true;
          }
          this.coyote = 0; this.jumpBuf = 0; audio.play('jump');
        } else if (this.diving && this.diveJump) {
          // Jump out of a dive mid-air (one per dive): gains a little height and speed.
          this.diveJump = false; this.diving = false;
          this.vel.y = jumpV * 1.05; this.vel.x *= 1.08; this.vel.z *= 1.08; this.jumpBuf = 0; audio.play('airjump');
        } else if (this.hook) {
          this.hook = null; this.vel.y = Math.max(this.vel.y, 0) + 6 * VSCALE; this.jumpBuf = 0;
        } else if (this.airJumps > 0 && (!this.charging || ninja)) {
          this.airJumps--; this.vel.y = jumpV * 0.95; this.jumpBuf = 0; audio.play('airjump');
          if (this.gliding) { this.vel.x *= 1.3; this.vel.z *= 1.3; }
        }
      }
      if (has('advanced_gravity_coil') && !input.isHeld('jump') && this.vel.y > 2 && !this.diving && !this.charging) this.vel.y *= Math.max(0, 1 - dt * 10);

      // ---------- gravity
      if (this.gliding) { this.vel.y = Math.max(this.vel.y - gravity * dt, -2.2); }
      else if (!(this.charging && this.onPlatform)) this.vel.y -= gravity * dt * (this.diving && !this.grounded ? 0.8 : 1);
      this.vel.y = Math.max(this.vel.y, -MOVE.maxFallSpeed);

      // ---------- grapple rope / reel
      if (this.hook) {
        const center = this.pos.clone(); center.y += CENTER_OFFSET;
        const d = center.clone().sub(this.hook);
        const dist = d.length();
        if (this.reeling) {
          const dir = d.clone().multiplyScalar(-1 / dist);
          this.vel.copy(dir.multiplyScalar(22));
          this.ropeLen = Math.min(this.ropeLen, dist);
          if (dist < 1.6) { this.hook = null; this.reelCd = 0.75; this.vel.y += 6 * VSCALE; }
        } else if (dist > this.ropeLen) {
          const radial = d.multiplyScalar(1 / dist);
          const vr = this.vel.dot(radial);
          if (vr > 0) this.vel.addScaledVector(radial, -vr);
          this.vel.addScaledVector(radial, -(dist - this.ropeLen) * 8 * dt * 10);
        }
      }
    }

    // ---------- integrate with collision
    const delta = this.vel.clone().multiplyScalar(dt);
    const before = this.pos.clone();
    this.pos.copy(this.physics.move(delta, this.grounded && this.vel.y <= 0.1 && !this.rail));
    this.wasGrounded = this.grounded;
    this.grounded = this.physics.grounded && this.vel.y <= 0.5 && !this.rail;
    if (this.physics.blockedUp && this.vel.y > 0) this.vel.y = 0;
    if (this.grounded && this.vel.y < 0) {
      if (!this.wasGrounded && this.vel.y < -12) audio.play('land', Math.min(1, -this.vel.y / 30));
      this.vel.y = 0;
    }
    if (this.diving) {
      // Bonk only on a real wall straight ahead (not on ledges/landings), and only in the air.
      const hv = new THREE.Vector3(this.vel.x, 0, this.vel.z);
      const wall = !this.grounded && this.physics.blockedSide && hv.lengthSq() > 1 && (() => {
        const o = this.pos.clone(); o.y += CENTER_OFFSET; const hit = this.physics.raycast(o, hv.normalize(), MOVE.playerRadius + 0.45);
        return !!hit;
      })();
      if (wall) {
        this.vel.set(-this.vel.x * 0.2, 3 * VSCALE, -this.vel.z * 0.2); this.diving = false; this.bonked = true; audio.play('land', 1);
      } else if (this.grounded) {
        this.diveGroundT += dt;
        if (this.diveGroundT > 0.3) { this.diving = false; this.diveReady = true; }
      }
    }
    if (this.charging && this.physics.blockedSide) this.endCharge(hourglass);
    void before;

    // ---------- pads, orbs, rails
    if (!this.rail && !this.orb) this.checkPads(env, maxAir, has('better_jump_pads'));
    if (!this.rail && !this.orb) this.checkOrbs(env, t);
    if (!this.rail && !this.grounded && this.railCd <= 0) this.checkRails(env);

    // ---------- spirit statue falls with its tile (unless Miniature Hourglass)
    if (this.statue && !hourglass) {
      const g = groundBelow(env.layout.boxes, this.statue.x, this.statue.z, this.statue.y + 0.1, (b) => env.fallen(b.tile));
      if (!g || g.y + g.hy < this.statue.y - 0.05) { this.statueVy -= gravity * dt; this.statue.y += this.statueVy * dt; }
    }

    // ---------- animation state
    this.anim = this.charging ? 'charge' : this.diving ? 'dive' : this.gliding ? 'glide' : this.hook ? 'grapple' : this.rail ? 'rail' : this.spirit ? 'spirit'
      : !this.grounded ? (this.vel.y > 0 ? 'jump' : 'fall') : Math.hypot(this.vel.x, this.vel.z) > 0.6 ? 'run' : 'idle';
    void facingVec;
  }

  private endCharge(hourglass: boolean) { this.charging = false; this.onPlatform = false; this.chargeCd = 1.6 * (hourglass ? 0.5 : 1); }
  addChargePenalty() { this.chargeCd = Math.max(this.chargeCd, 0) + 2.5; }

  private endSpirit(fling: boolean, ninja: boolean) {
    if (!this.statue) { this.spirit = false; return; }
    const spiritPos = this.pos.clone();
    if (fling && ninja) {
      // Ninja Belt: bring the body to the spirit.
      this.statue = null; this.spirit = false; this.spiritMeter = Math.max(0, this.spiritMeter - this.spiritMax * 0.2);
      return;
    }
    const body = this.statue.clone();
    this.pos.copy(body); this.physics.teleport(this.pos);
    if (fling) {
      const d = spiritPos.sub(body); d.y = 0;
      const len = d.length();
      if (len > 0.1) { d.normalize(); this.vel.set(d.x * Math.min(26, len * 1.6), 6 * VSCALE, d.z * Math.min(26, len * 1.6)); }
    } else this.vel.set(0, 0, 0);
    this.statue = null; this.spirit = false;
    this.spiritMeter = Math.max(0, this.spiritMeter - this.spiritMax * 0.2);
    audio.play('ability');
  }

  private tryGrapple(env: PlayerEnv, hourglass: boolean, ninja: boolean) {
    const range = 24 * (hourglass ? 1.4 : 1) * (env.upgrades.includes('grapple_points') ? 1.15 : 1);
    const cam = env.camera;
    const origin = new THREE.Vector3().setFromMatrixPosition(cam.matrixWorld);
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion).normalize();
    const center = this.pos.clone(); center.y += CENTER_OFFSET;
    let best: THREE.Vector3 | null = null; let bestScore = Infinity;
    const candidates = [
      ...env.pads().map((p) => new THREE.Vector3(p.x, p.y + (p.kind === 'pad' ? 0.1 : 0), p.z)),
      ...env.layout.orbs.map((o) => new THREE.Vector3(o.x, o.y, o.z)),
      ...env.grappleTargets(),
    ];
    for (const c of candidates) {
      const toC = c.clone().sub(origin);
      const along = toC.dot(dir);
      if (along <= 0) continue;
      const off = toC.clone().sub(dir.clone().multiplyScalar(along)).length();
      const ang = off / along;
      if (ang > 0.2 || c.distanceTo(center) > range) continue;
      const score = ang * 40 + c.distanceTo(center) * 0.05;
      if (score < bestScore) { bestScore = score; best = c; }
    }
    if (!best && ninja) {
      const hit = this.physics.raycast(origin, dir, range + origin.distanceTo(center));
      if (hit && hit.point.distanceTo(center) <= range) best = hit.point;
    }
    if (best) { this.hook = best; this.ropeLen = Math.max(2, best.distanceTo(center)); this.abilityPulse = 0.3; audio.play('ability'); }
  }

  private checkPads(env: PlayerEnv, maxAir: number, better: boolean) {
    for (const p of env.pads()) {
      if (p.kind === 'pad') {
        if (Math.hypot(p.x - this.pos.x, p.z - this.pos.z) < 0.95 && this.pos.y >= p.y - 0.4 && this.pos.y <= p.y + 0.7 && this.vel.y <= 2) {
          this.vel.y = p.power * (better ? 1.25 : 1); this.airJumps = maxAir; this.diving = false; this.diveReady = true; this.gliding = false; audio.play('pad');
        }
      } else {
        const c = this.pos.clone(); c.y += CENTER_OFFSET;
        const r = env.upgrades.includes('larger_grapple_points') ? 0.9 : 0.55;
        if (c.distanceTo(tmp.set(p.x, p.y, p.z)) < r + 0.6 && this.vel.y <= 4) {
          this.vel.y = p.power * (better ? 1.2 : 1); this.airJumps = maxAir; this.diveReady = true; audio.play('pad');
        }
      }
    }
  }

  private checkOrbs(env: PlayerEnv, t: number) {
    env.layout.orbs.forEach((o, i) => {
      if ((this.orbCd.get(i) ?? 0) > t) return;
      const c = this.pos.clone(); c.y += CENTER_OFFSET;
      if (c.distanceTo(tmp.set(o.x, o.y, o.z)) < 1.1) { this.orb = { idx: i, t: 0 }; this.hook = null; this.gliding = false; }
    });
  }

  private checkRails(env: PlayerEnv) {
    for (const r of env.layout.rails) {
      let acc = 0; const lens: number[] = [0];
      for (let i = 1; i < r.points.length; i++) { const a = r.points[i - 1]!, b = r.points[i]!; acc += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]); lens.push(acc); }
      for (let i = 1; i < r.points.length; i++) {
        const a = new THREE.Vector3(...r.points[i - 1]!), b = new THREE.Vector3(...r.points[i]!);
        const ab = b.clone().sub(a); const l2 = ab.lengthSq();
        const k = Math.max(0, Math.min(1, this.pos.clone().sub(a).dot(ab) / l2));
        const q = a.clone().addScaledVector(ab, k);
        if (q.distanceTo(this.pos) < 0.75 && this.vel.y <= 2) {
          const tan = ab.normalize();
          const dir = this.vel.dot(tan) >= 0 ? 1 : -1;
          this.rail = { r, s: lens[i - 1]! + k * Math.sqrt(l2), dir, lens, total: acc };
          this.vel.y = 0; this.diving = false; this.gliding = false; this.charging = false; this.hook = null;
          return;
        }
      }
    }
  }

  private updateRail(dt: number, jumpV: number) {
    const R = this.rail!;
    const sp = Math.max(13, Math.hypot(this.vel.x, this.vel.z));
    R.s += R.dir * sp * dt;
    if (R.s <= 0 || R.s >= R.total || this.jumpBuf > 0) {
      const tan = this.railTangent(R);
      this.vel.set(tan.x * sp * R.dir, this.jumpBuf > 0 ? jumpV : 2 * VSCALE, tan.z * sp * R.dir);
      this.rail = null; this.railCd = 0.5; this.jumpBuf = 0;
      return;
    }
    const p = this.railPoint(R);
    const tan = this.railTangent(R);
    this.vel.set(tan.x * sp * R.dir, 0, tan.z * sp * R.dir);
    this.facing = Math.atan2(this.vel.x, this.vel.z);
    this.pos.copy(p); this.physics.teleport(this.pos);
  }
  private railPoint(R: NonNullable<LocalPlayer['rail']>) {
    let i = 1; while (i < R.lens.length - 1 && R.lens[i]! < R.s) i++;
    const a = R.r.points[i - 1]!, b = R.r.points[i]!;
    const k = (R.s - R.lens[i - 1]!) / (R.lens[i]! - R.lens[i - 1]! || 1);
    return new THREE.Vector3(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k);
  }
  private railTangent(R: NonNullable<LocalPlayer['rail']>) {
    let i = 1; while (i < R.lens.length - 1 && R.lens[i]! < R.s) i++;
    const a = R.r.points[i - 1]!, b = R.r.points[i]!;
    return new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
  }

  private groundBox(env: PlayerEnv) {
    return groundBelow(env.layout.boxes, this.pos.x, this.pos.z, this.pos.y + 0.05, (b) => env.fallen(b.tile));
  }
  private nearHighrise(env: PlayerEnv) {
    for (const t of env.layout.tiles) if (t.kind === 'highrise' && !env.fallen(t.id) && Math.hypot(t.cx - this.pos.x, t.cz - this.pos.z) < 4.5 && this.pos.y > t.top - 14) {
      if (!this.highriseBonus.has(t.id) && !this.grounded) { this.highriseBonus.add(t.id); this.airJumps += this.wantedish() ? 2 : 1; }
      return true;
    }
    return false;
  }
  private wantedish() { return false; }

  /** Server launches are written for the old gravity; vertical parts are scaled to keep their height. */
  applyImpulse(v: Vec3, set = false) {
    const y = v[1] * VSCALE;
    if (set) this.vel.set(v[0], y, v[2]); else this.vel.add(new THREE.Vector3(v[0], y, v[2]));
    this.rail = null; this.orb = null; this.grounded = false;
  }

  teleport(p: Vec3) { this.pos.set(p[0], p[1], p[2]); this.vel.set(0, 0, 0); this.physics.teleport(this.pos); }
}

function lerpAngle(a: number, b: number, t: number) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}
