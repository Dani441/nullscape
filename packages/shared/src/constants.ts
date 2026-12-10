/**
 * Movement and simulation constants (game units ≈ 1 m; 1 Roblox stud ≈ 0.28 u).
 * The original's exact values are not public; these are tuned to match the feel
 * in gameplay footage (snappy sprint, ~2 u jump, ~0.8 s airtime).
 */
export const MOVE = {
  walkSpeed: 5.6,
  sprintSpeed: 8.6,
  /** Wanted's base speed buff. */
  wantedSpeedMult: 1.15,
  /** Roblox-style snappy ground control: full speed in ~0.06 s, full stop in ~0.04 s. */
  groundAccel: 190,
  groundDecel: 280,
  /** Ice tiles stay slippery on purpose (original mechanic). */
  iceAccel: 9,
  iceDecel: 2.5,
  /** Roblox-style air control: Humanoids steer almost as well in the air as on the ground. */
  airAccel: 120,
  airBrake: 45,
  graceWingsAirAccel: 200,
  /**
   * Roblox-like snappy jumps: default Roblox gravity is 196.2 studs/s² with a ~7 stud jump (≈0.5 s
   * airtime). With 1 stud ≈ 0.28–0.36 u we use g = 50 u/s² and
   * jump height ≈2.0 u (0.57 s airtime); the previous floaty values were g = 24 with 0.8 s airtime.
   */
  jumpVelocity: 14.2,
  gravity: 50,
  maxFallSpeed: 65,
  coyoteTime: 0.12,
  jumpBuffer: 0.12,
  playerRadius: 0.4,
  playerHeight: 1.8,
  /** Below this Y the player is in the void. */
  voidY: -60,
  jumpPadVelocity: 27.4,
  grapplePointVelocity: 37.5,
};

/**
 * Vertical velocities written for the old gravity (24) are multiplied by this, so launches
 * (Bell rings, Springer shockwaves, Seamine blasts, hooks, orbs…) keep the same height.
 */
export const VSCALE = Math.sqrt(MOVE.gravity / 24);

export const NET = {
  tickRate: 20,
  /** Interpolation delay for remote entities (ms). */
  interpDelayMs: 110,
  /** Grace window for reconnection (s). */
  reconnectGrace: 60,
};

export const GIFT = {
  pickupRadius: 1.1,
  /**
   * The original's Golden Gift is worth 1 before the yield multiplier (NamuWiki: Golden Gifts), but its
   * levels hold far more gifts than ours. Owner-tuned so upgrades are reachable: each Golden Gift is
   * worth 3 here (see also ECONOMY.priceMult).
   */
  goldValue: 3,
  tripcoinsPerGift: 0.15,
};

export const TRIPMINE = { radius: 0.55 };

/** Owner-tuned economy: every upgrade price is multiplied by this (documented base prices × 0.6). */
export const ECONOMY = { priceMult: 0.6 };

/**
 * Seamines (progression event, level 10 / 15 on Casual). Size, fuse and blast radii are not
 * published; tuned so a mine reads as a large floating sphere you can stand on, with a kill
 * radius a little bigger than the mine and a wider knockback ring (official wiki: Seamines).
 */
export const SEAMINE = { radius: 1.35, fuse: 1.1, killRadius: 3.6, knockRadius: 7.5, knockSpeed: 18, chaseSpeed: 6.5 };

/** Maximum horizontal distance coverable by one plain jump from flat ground at walk speed. */
/** Players sprint almost all the time in Nullscape, so reach assumes between walk and sprint speed. */
export function maxJumpReach(heightDelta: number, speed = (MOVE.walkSpeed + MOVE.sprintSpeed) / 2): number {
  // Solve y(t) = v t - g t^2 / 2 = heightDelta for the descending root.
  const v = MOVE.jumpVelocity;
  const g = MOVE.gravity;
  const disc = v * v - 2 * g * heightDelta;
  if (disc < 0) return 0;
  const t = (v + Math.sqrt(disc)) / g;
  return speed * t;
}

/** Highest climbable step with a plain jump (minus safety margin). */
export const MAX_JUMP_HEIGHT = (MOVE.jumpVelocity * MOVE.jumpVelocity) / (2 * MOVE.gravity);
