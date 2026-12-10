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
  /** Strong air steering, and air braking when no direction is held, so jumps don't drift. */
  airAccel: 55,
  airBrake: 30,
  graceWingsAirAccel: 110,
  jumpVelocity: 9.6,
  gravity: 24,
  maxFallSpeed: 45,
  coyoteTime: 0.12,
  jumpBuffer: 0.12,
  playerRadius: 0.4,
  playerHeight: 1.8,
  /** Below this Y the player is in the void. */
  voidY: -60,
  jumpPadVelocity: 19,
  grapplePointVelocity: 26,
};

export const NET = {
  tickRate: 20,
  /** Interpolation delay for remote entities (ms). */
  interpDelayMs: 110,
  /** Grace window for reconnection (s). */
  reconnectGrace: 60,
};

export const GIFT = {
  pickupRadius: 1.1,
  /** One Golden Gift is worth 1 before the yield multiplier (NamuWiki: Golden Gifts). */
  goldValue: 1,
  tripcoinsPerGift: 0.15,
};

export const TRIPMINE = { radius: 0.55 };

/**
 * Seamines (progression event, level 10 / 15 on Casual). Size, fuse and blast radii are not
 * published; tuned so a mine reads as a large floating sphere you can stand on, with a kill
 * radius a little bigger than the mine and a wider knockback ring (official wiki: Seamines).
 */
export const SEAMINE = { radius: 1.35, fuse: 1.1, killRadius: 3.6, knockRadius: 7.5, knockSpeed: 18, chaseSpeed: 6.5 };

/** Maximum horizontal distance coverable by one plain jump from flat ground at walk speed. */
export function maxJumpReach(heightDelta: number, speed = MOVE.walkSpeed): number {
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
