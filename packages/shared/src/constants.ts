/**
 * Movement and simulation constants (game units ≈ 1 m; 1 Roblox stud ≈ 0.28 u).
 * The original's exact values are not public; these are tuned to match the feel
 * in gameplay footage (snappy sprint, ~2 u jump, ~0.8 s airtime).
 */
export const MOVE = {
  walkSpeed: 7.5,
  sprintSpeed: 11.5,
  /** Wanted's base speed buff. */
  wantedSpeedMult: 1.15,
  groundAccel: 80,
  groundDecel: 70,
  iceAccel: 9,
  iceDecel: 2.5,
  airAccel: 22,
  graceWingsAirAccel: 40,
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
  /** Value of one Golden Gift before yield multipliers (undocumented; tuned). */
  goldValue: 5,
  tripcoinsPerGift: 0.15,
};

export const TRIPMINE = { radius: 0.55 };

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
