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
  if (curses.includes('fragile_gifts')) s *= 1.6;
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

export const THEMES = [
  { name: 'Null', sky: 0x07060f, fog: 0x120c26, tile: 0x1b1730, edge: 0x7b5cff, gift: 0x111111, accent: 0xb48cff },
  { name: 'Ember', sky: 0x0d0505, fog: 0x2a0d0a, tile: 0x2a1614, edge: 0xff6a3d, gift: 0x170808, accent: 0xffa14d },
  { name: 'Abyss', sky: 0x020812, fog: 0x06203a, tile: 0x10223a, edge: 0x2ec5ff, gift: 0x06121d, accent: 0x6fe3ff },
  { name: 'Bloom', sky: 0x0c0610, fog: 0x2b0f2c, tile: 0x2a1530, edge: 0xff4fd8, gift: 0x16061a, accent: 0xff9be9 },
  { name: 'Verdant', sky: 0x03090a, fog: 0x0b2620, tile: 0x13281f, edge: 0x3dffb0, gift: 0x06140e, accent: 0x9dffd5 },
  { name: 'Static', sky: 0x080808, fog: 0x1c1c1c, tile: 0x222225, edge: 0xe8e8e8, gift: 0x0c0c0c, accent: 0xffffff },
  { name: 'Dusk', sky: 0x0a0612, fog: 0x2a1a3a, tile: 0x2b2140, edge: 0xffc86b, gift: 0x140d1f, accent: 0xffe2a8 },
  { name: 'Rust', sky: 0x0a0703, fog: 0x2a1c08, tile: 0x2c2214, edge: 0xd6a03c, gift: 0x171006, accent: 0xf2cd7a },
];
