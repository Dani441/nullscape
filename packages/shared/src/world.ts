/** Geometry helpers and collapse timing shared by client and server. */
import type { Box, LevelLayout } from './levelgen';

export const COLLAPSE = {
  /** Seconds of shaking before a tile drops. */
  warn: 1.4,
  baseDuration: 16,
  perTile: 0.85,
};

export function collapseSpeed(curses: string[]): number {
  let s = 1;
  if (curses.includes('fragile_gifts')) s *= 2;
  if (curses.includes('lap_2')) s *= 0.7;
  return s;
}

/** Seconds after collapse start at which a tile falls (Infinity for spawn). */
export function tileFallDelay(layout: LevelLayout, tileId: number, speed: number): number {
  const tile = layout.tiles[tileId];
  if (!tile || tile.id === 0) return Infinity;
  const n = layout.tiles.length - 1;
  const duration = (COLLAPSE.baseDuration + n * COLLAPSE.perTile) / speed;
  return ((tile.collapseOrder + 1) / (n + 1)) * duration;
}

export function collapseDuration(layout: LevelLayout, speed: number): number {
  const n = layout.tiles.length - 1;
  return (COLLAPSE.baseDuration + n * COLLAPSE.perTile) / speed;
}

export function isTileGone(layout: LevelLayout, tileId: number, collapse: { startAt: number; speed: number } | null, now: number): boolean {
  if (!collapse || tileId < 0) return false;
  return now - collapse.startAt >= tileFallDelay(layout, tileId, collapse.speed);
}

/** Highest box top under (x,z) not above y+tolerance. */
export function groundBelow(boxes: Box[], x: number, z: number, y: number, ignore?: (b: Box) => boolean): Box | null {
  let best: Box | null = null;
  for (const b of boxes) {
    if (ignore?.(b)) continue;
    if (Math.abs(b.x - x) <= b.hx + 0.3 && Math.abs(b.z - z) <= b.hz + 0.3) {
      const top = b.y + b.hy;
      if (top <= y + 0.35 && (!best || top > best.y + best.hy)) best = b;
    }
  }
  return best;
}

export function overVoid(boxes: Box[], x: number, z: number, ignore?: (b: Box) => boolean): boolean {
  for (const b of boxes) {
    if (ignore?.(b)) continue;
    if (Math.abs(b.x - x) <= b.hx && Math.abs(b.z - z) <= b.hz) return false;
  }
  return true;
}

export function dist3(a: [number, number, number] | { x: number; y: number; z: number }, b: [number, number, number] | { x: number; y: number; z: number }): number {
  const ax = Array.isArray(a) ? a[0] : a.x, ay = Array.isArray(a) ? a[1] : a.y, az = Array.isArray(a) ? a[2] : a.z;
  const bx = Array.isArray(b) ? b[0] : b.x, by = Array.isArray(b) ? b[1] : b.y, bz = Array.isArray(b) ? b[2] : b.z;
  return Math.hypot(ax - bx, ay - by, az - bz);
}

/**
 * Level palettes. Light colours are the original's documented palette colours (official wiki:
 * Palettes — names and normalised hex values); everything derived from them (sky, fog, tile tint,
 * gift body) is our own choice. Tiles keep a black-and-white checkerboard floor in every palette
 * (TV Tropes: Nullscape), with the palette tinting the light, trims, gifts and Tripmines.
 */
const PALETTE_LIGHTS: [string, number][] = [
  ['Early', 0x14b9b9], ['Early2', 0xb9b914], ['Early3', 0x5c925c],
  ['Mid1', 0x7e27d4], ['Cyan', 0x0acece], ['Pink', 0xce0ace], ['Green', 0x4cdb4c], ['Yellow', 0xe4c808], ['Red', 0xdb4c4c],
  ['Weird', 0x972f97], ['Weird2', 0xb914b9], ['Weird3', 0x4c4cdb],
  ['End1', 0x6c6c6c],
];
const scale = (c: number, k: number) => (Math.min(255, Math.round(((c >> 16) & 255) * k)) << 16) | (Math.min(255, Math.round(((c >> 8) & 255) * k)) << 8) | Math.min(255, Math.round((c & 255) * k));
export const THEMES = PALETTE_LIGHTS.map(([name, light]) => ({
  name, sky: scale(light, 0.035), fog: scale(light, 0.13), tile: scale(light, 0.16), edge: light, gift: 0x0b0b0d, accent: scale(light, 1.35),
}));
/** Palette groups used by level range (tuned: the wiki only says palettes change every few levels, randomly). */
export const PALETTE_GROUPS = { early: [0, 1, 2], mid: [3, 4, 5, 6, 7, 8], weird: [9, 10, 11], end: [12] };

