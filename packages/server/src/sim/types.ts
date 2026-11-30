import type { Anim, Vec3 } from '@shared/protocol';
import type { ClassId, Difficulty } from '@shared/content/types';
import type { LevelLayout, Box } from '@shared/levelgen';
import type { Rng } from '@shared/rng';

export interface SimPlayer {
  id: string;
  cls: ClassId;
  alive: boolean;
  inBeacon: boolean;
  connected: boolean;
  pos: Vec3;
  vel: Vec3;
  yaw: number;
  anim: Anim;
  grounded: boolean;
  moving: boolean;
  ability: boolean;
  lastAbilityAt: number;
  stillSince: number;
  /** Position history for Husk (t in seconds). */
  history: { t: number; p: Vec3 }[];
  fleshedUntil: number;
  invulnUntil: number;
}

export interface SimCtx {
  now: number;
  /** Seconds since level start (after countdown). */
  levelTime: number;
  layout: LevelLayout;
  /** Boxes still standing (collapse/passage aware). */
  solid: () => Box[];
  players: SimPlayer[];
  rng: Rng;
  difficulty: Difficulty;
  level: number;
  hasCurse: (id: string) => boolean;
  /** Fraction of regular gifts collected. */
  giftFraction: number;
  collapsing: boolean;
  /** Global lock so Scrapmaw / Voidbreaker / Sigil take turns. */
  heavyLock: { owner: number | null; until: number };
  guardiansEnraged: boolean;
  kill: (p: SimPlayer, cause: string, opts?: { bypassShield?: boolean }) => void;
  fx: (kind: string, data: Record<string, unknown>, to?: string) => void;
  infectTile: (tileId: number) => void;
  infected: Set<number>;
  cleanseNear: (x: number, z: number, r: number) => void;
}
