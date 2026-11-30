/**
 * Deterministic procedural level generation.
 *
 * The server picks a seed and broadcasts it with the level parameters; every
 * client calls `generateLevel` with the same input and gets a bit-identical
 * layout. Nothing here may use Math.random or depend on platform floats beyond
 * basic IEEE arithmetic.
 *
 * Structure: a tree of "tiles" (clusters of axis-aligned boxes built from
 * templates) hanging in the void around a spawn tile that hosts the beacon.
 * Every tile is attached to a parent with a jumpable gap (or a jump pad for
 * elevated routes), so reachability is guaranteed by construction and then
 * verified by `analyzeReachability` (also used by the test-suite).
 */
import { Rng, deriveSeed } from './rng';
import { MAX_JUMP_HEIGHT, MOVE, maxJumpReach } from './constants';
import type { AltarId } from './content/altars';
import type { Difficulty } from './content/types';
import { eventActive } from './content/progression';

export type TileKind = 'normal' | 'ice' | 'highrise' | 'passage' | 'spawn';

export interface Box {
  id: number;
  tile: number;
  /** Center. */
  x: number; y: number; z: number;
  /** Half extents. */
  hx: number; hy: number; hz: number;
  kind: TileKind;
}

export interface Tile {
  id: number;
  parent: number;
  depth: number;
  kind: TileKind;
  template: string;
  boxes: number[];
  cx: number; cz: number; top: number;
  /** Order in which the tile collapses (0 = first). Spawn is last. */
  collapseOrder: number;
  golden: boolean;
}

export interface Point { id: number; x: number; y: number; z: number; tile: number }
export interface JumpPad extends Point { kind: 'pad' | 'grapple'; power: number }
export interface AltarSpawn extends Point { altar: AltarId }
export interface Rail { id: number; points: [number, number, number][] }

export interface LevelParams {
  seed: number;
  level: number;
  difficulty: Difficulty;
  playerCount: number;
  curses: string[];
  upgrades: string[];
  altars: AltarId[];
}

export interface LevelLayout {
  params: LevelParams;
  theme: number;
  boxes: Box[];
  tiles: Tile[];
  gifts: Point[];
  tripmines: Point[];
  pads: JumpPad[];
  orbs: Point[];
  altars: AltarSpawn[];
  rails: Rail[];
  spawn: { x: number; y: number; z: number };
  beacon: { x: number; y: number; z: number };
  /** Second (fake) beacon for Beacon Mirage. */
  mirage: { x: number; y: number; z: number } | null;
  tripmineScale: number;
}

interface Template {
  name: string;
  /** Returns boxes (local coords, top surface of the main piece at y=0). */
  build(r: Rng): Omit<Box, 'id' | 'tile' | 'kind'>[];
  weight(level: number): number;
}

const b = (x: number, y: number, z: number, hx: number, hy: number, hz: number) => ({ x, y: y - hy, z, hx, hy, hz });

const TEMPLATES: Template[] = [
  { name: 'slab', weight: () => 3, build: (r) => [b(0, 0, 0, r.range(2.5, 4.5), 0.5, r.range(2.5, 4.5))] },
  { name: 'strip', weight: () => 2.5, build: (r) => (r.chance(0.5) ? [b(0, 0, 0, r.range(4, 7), 0.4, r.range(0.8, 1.2))] : [b(0, 0, 0, r.range(0.8, 1.2), 0.4, r.range(4, 7))]) },
  { name: 'stairs', weight: (l) => (l >= 2 ? 1.6 : 0.6), build: (r) => {
      const n = r.int(3, 6); const dirX = r.chance(0.5); const sign = r.chance(0.5) ? 1 : -1;
      const out = [];
      for (let i = 0; i < n; i++) {
        const off = (i - (n - 1) / 2) * 1.9 * sign;
        out.push(b(dirX ? off : 0, i * 0.6, dirX ? 0 : off, dirX ? 0.95 : 1.4, 0.4, dirX ? 1.4 : 0.95));
      }
      return out;
    } },
  { name: 'islands', weight: (l) => (l >= 3 ? 1.8 : 0.4), build: (r) => {
      const n = r.int(3, 5); const out = [b(0, 0, 0, 0.9, 0.4, 0.9)];
      let x = 0, z = 0, y = 0;
      for (let i = 1; i < n; i++) {
        const a = r.range(0, Math.PI * 2); const d = r.range(2.6, 3.4);
        x += Math.cos(a) * d; z += Math.sin(a) * d; y += r.range(-0.4, 0.5);
        out.push(b(x, y, z, r.range(0.7, 1.0), 0.4, r.range(0.7, 1.0)));
      }
      return out;
    } },
  { name: 'cross', weight: () => 1.5, build: (r) => { const l = r.range(3.5, 5.5); const w = r.range(0.8, 1.2); return [b(0, 0, 0, l, 0.4, w), b(0, 0, 0, w, 0.39, l)]; } },
  { name: 'ring', weight: (l) => (l >= 4 ? 1.2 : 0.3), build: (r) => {
      const s = r.range(3.5, 5); const w = 0.9;
      return [b(0, 0, s, s, 0.4, w), b(0, 0, -s, s, 0.4, w), b(s, 0, 0, w, 0.39, s), b(-s, 0, 0, w, 0.39, s)];
    } },
  { name: 'pillars', weight: (l) => (l >= 5 ? 1.4 : 0.2), build: (r) => {
      const out = []; const n = r.int(4, 6);
      for (let i = 0; i < n; i++) {
        const gx = (i % 3) - 1, gz = Math.floor(i / 3) - 0.5;
        out.push(b(gx * 2.6, r.range(-0.6, 0.6), gz * 2.6, 0.75, 1.5, 0.75));
      }
      return out;
    } },
  { name: 'ell', weight: () => 1.5, build: (r) => { const l = r.range(3.5, 5.5); const w = r.range(0.9, 1.3); return [b(0, 0, -l + w, l, 0.4, w), b(l - w, 0, 0, w, 0.39, l)]; } },
  { name: 'terrace', weight: (l) => (l >= 6 ? 1.2 : 0.3), build: (r) => [
      b(0, 0, 0, r.range(2.5, 3.5), 0.5, r.range(2.5, 3.5)),
      b(r.range(-1.5, 1.5), 1.2, r.range(-1.5, 1.5), r.range(1, 1.6), 0.6, r.range(1, 1.6)),
    ] },
];

const HIGHRISE: Template = {
  name: 'highrise', weight: () => 0, build: (r) => {
    const out = [b(0, 0, 0, 2.6, 0.5, 2.6)];
    const levels = r.int(5, 8);
    for (let i = 1; i <= levels; i++) {
      const a = (i / levels) * Math.PI * 2 * 1.5;
      out.push(b(Math.cos(a) * 2.2, i * 1.5, Math.sin(a) * 2.2, 1.1, 0.35, 1.1));
    }
    out.push(b(0, levels * 1.5 + 1.2, 0, 0.9, 0.4, 0.9));
    return out;
  },
};

/** Minimum distance between the top rectangles of two boxes (XZ) and top height delta. */
export function boxGap(a: Box, c: Box): { gap: number; dh: number } {
  const dx = Math.max(0, Math.abs(a.x - c.x) - (a.hx + c.hx));
  const dz = Math.max(0, Math.abs(a.z - c.z) - (a.hz + c.hz));
  return { gap: Math.hypot(dx, dz), dh: c.y + c.hy - (a.y + a.hy) };
}

/** Can a player walk/jump from the top of `a` onto the top of `c` without abilities? */
export function canTraverse(a: Box, c: Box, safety = 0.85): boolean {
  const { gap, dh } = boxGap(a, c);
  if (dh > MAX_JUMP_HEIGHT * 0.85) return false;
  if (gap < 0.05 && dh <= 0.65) return true;
  return gap <= maxJumpReach(Math.max(dh, 0)) * safety;
}

function overlapsAny(boxes: Box[], cand: Box[], margin: number, ignoreTile: number): boolean {
  for (const c of cand) {
    for (const o of boxes) {
      if (o.tile === ignoreTile) continue;
      if (Math.abs(o.x - c.x) < o.hx + c.hx + margin && Math.abs(o.z - c.z) < o.hz + c.hz + margin && Math.abs(o.y - c.y) < o.hy + c.hy + 3.2) return true;
    }
  }
  return false;
}

function tileTop(boxes: Box[]): number {
  return Math.max(...boxes.map((x) => x.y + x.hy));
}

export function themeForLevel(level: number, seed: number): number {
  return (deriveSeed(seed, 'theme') + level) % 8;
}

export function generateLevel(params: LevelParams): LevelLayout {
  const { level, difficulty } = params;
  const r = new Rng(deriveSeed(params.seed, 'layout'));
  const boxes: Box[] = [];
  const tiles: Tile[] = [];
  const pads: JumpPad[] = [];
  const has = (c: string) => params.curses.includes(c);
  const hasUp = (u: string) => params.upgrades.includes(u);

  // --- Spawn tile with beacon pedestal ---
  const spawnTile: Tile = { id: 0, parent: -1, depth: 0, kind: 'spawn', template: 'spawn', boxes: [], cx: 0, cz: 0, top: 0, collapseOrder: 0, golden: false };
  tiles.push(spawnTile);
  const addBox = (tile: Tile, bx: Omit<Box, 'id' | 'tile' | 'kind'>, kind: TileKind) => {
    const box: Box = { ...bx, id: boxes.length, tile: tile.id, kind };
    boxes.push(box);
    tile.boxes.push(box.id);
    return box;
  };
  addBox(spawnTile, b(0, 0, 0, 4.5, 0.6, 4.5), 'spawn');

  // --- Tile tree ---
  const tileTarget = Math.min(10 + Math.floor(level * 0.9), 42) + Math.min(6, (params.playerCount - 1) * 2);
  const difficultyT = Math.min(1, (level - 1) / 24);
  const gapFactor = 0.5 + 0.32 * difficultyT + (difficulty === 'extreme' ? 0.06 : difficulty === 'casual' ? -0.08 : 0);
  const iceOn = eventActive('ice_tiles', level, difficulty);
  const highriseOn = eventActive('highrise', level, difficulty);
  let highrises = highriseOn ? r.int(1, 2) : 0;
  let attempts = 0;

  while (tiles.length < tileTarget && attempts < tileTarget * 40) {
    attempts++;
    // Prefer extending recent tiles to grow long branches, sometimes branch from anywhere.
    const parent = r.chance(0.65) ? tiles[Math.max(0, tiles.length - 1 - r.int(0, 2))]! : r.pick(tiles);
    let tpl: Template;
    if (highrises > 0 && parent.depth >= 2 && r.chance(0.25)) tpl = HIGHRISE;
    else tpl = r.weighted(TEMPLATES.map((t) => ({ item: t, w: t.weight(level) })));
    const local = tpl.build(r);
    const elevated = level >= 4 && tpl !== HIGHRISE && r.chance(0.12);
    const dh = elevated ? r.range(3.5, 6) : r.range(-1.8, 1.1);
    const angle = r.range(0, Math.PI * 2);
    const dirX = Math.cos(angle), dirZ = Math.sin(angle);
    const targetGap = elevated ? r.range(1.5, 3.2) : r.range(1.2, Math.max(1.4, maxJumpReach(Math.max(0, dh)) * gapFactor));

    // Find the parent box closest along the direction (its far edge).
    const pBoxes = parent.boxes.map((i) => boxes[i]!);
    const pBox = pBoxes.reduce((best, cur) => (cur.x * dirX + cur.z * dirZ + Math.max(cur.hx, cur.hz) > best.x * dirX + best.z * dirZ + Math.max(best.hx, best.hz) ? cur : best));
    const baseTop = pBox.y + pBox.hy;

    // Slide the candidate along the direction until the closest gap equals targetGap.
    const place = (dist: number): Box[] => local.map((lb, i) => ({
      ...lb, x: pBox.x + dirX * dist + lb.x, z: pBox.z + dirZ * dist + lb.z, y: baseTop + dh + lb.y,
      id: -1 - i, tile: tiles.length, kind: 'normal' as TileKind,
    }));
    const minGapTo = (cand: Box[]) => {
      let best = Infinity; let bestPair: [Box, Box] | null = null;
      for (const c of cand) for (const p of pBoxes) { const g = boxGap(p, c).gap; if (g < best) { best = g; bestPair = [p, c]; } }
      return { gap: best, pair: bestPair! };
    };
    let lo = 0, hi = 60;
    for (let i = 0; i < 30; i++) {
      const mid = (lo + hi) / 2;
      if (minGapTo(place(mid)).gap < targetGap) lo = mid; else hi = mid;
    }
    const cand = place(hi);
    let { pair } = minGapTo(cand);
    if (overlapsAny(boxes, cand, 1.6, parent.id)) continue;
    // Bidirectional traversal: some parent box <-> some child box must be walk/jumpable,
    // otherwise (elevated routes only) a jump pad must reach up and a drop must reach back.
    let padRoute = false;
    const walkPair = pBoxes.flatMap((p) => cand.map((c) => [p, c] as [Box, Box])).find(([p, c]) => canTraverse(p, c) && canTraverse(c, p));
    if (walkPair) pair = walkPair;
    else {
      if (!elevated) continue;
      const apex = (MOVE.jumpPadVelocity * MOVE.jumpPadVelocity) / (2 * MOVE.gravity);
      const { gap, dh: pdh } = boxGap(pair[0], pair[1]);
      if (pdh > apex * 0.75 || pdh < 1 || gap > 3.4) continue;
      if (gap > maxJumpReach(-pdh) * 0.8) continue;
      padRoute = true;
    }

    let kind: TileKind = 'normal';
    if (tpl === HIGHRISE) { kind = 'highrise'; highrises--; }
    else if (iceOn && r.chance(0.28)) kind = 'ice';
    const tile: Tile = { id: tiles.length, parent: parent.id, depth: parent.depth + 1, kind, template: tpl.name, boxes: [], cx: 0, cz: 0, top: 0, collapseOrder: 0, golden: false };
    tiles.push(tile);
    for (const c of cand) addBox(tile, { x: c.x, y: c.y, z: c.z, hx: c.hx, hy: c.hy, hz: c.hz }, kind);
    const tb = tile.boxes.map((i) => boxes[i]!);
    tile.cx = tb.reduce((a, x) => a + x.x, 0) / tb.length;
    tile.cz = tb.reduce((a, x) => a + x.z, 0) / tb.length;
    tile.top = tileTop(tb);

    if (padRoute) {
      // Jump pad on the parent box near the edge facing the new tile.
      const p = pair[0], c = pair[1];
      const toX = c.x - p.x, toZ = c.z - p.z; const len = Math.hypot(toX, toZ) || 1;
      const px = clamp(p.x + (toX / len) * p.hx * 0.7, p.x - p.hx + 0.6, p.x + p.hx - 0.6);
      const pz = clamp(p.z + (toZ / len) * p.hz * 0.7, p.z - p.hz + 0.6, p.z + p.hz - 0.6);
      pads.push({ id: pads.length, x: px, y: p.y + p.hy + 0.1, z: pz, tile: p.tile, kind: 'pad', power: MOVE.jumpPadVelocity });
    }
  }

  // --- Collapse order: furthest (by depth, then distance) first; spawn last ---
  const order = tiles.slice(1).sort((a, c) => (c.depth - a.depth) || (Math.hypot(c.cx, c.cz) - Math.hypot(a.cx, a.cz)));
  order.forEach((t, i) => (t.collapseOrder = i));
  spawnTile.collapseOrder = order.length;

  // Golden tiles (Fanny Pack).
  if (hasUp('fanny_pack')) for (const t of tiles) if (t.id !== 0 && r.chance(0.2)) t.golden = true;

  // --- Gift spots ---
  const spotsByTile: Point[][] = tiles.map(() => []);
  for (const t of tiles) {
    if (t.id === 0) continue;
    for (const bi of t.boxes) {
      const bx = boxes[bi]!;
      const nx = Math.max(1, Math.floor((bx.hx * 2) / 1.7));
      const nz = Math.max(1, Math.floor((bx.hz * 2) / 1.7));
      for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
        const x = bx.x - bx.hx + (bx.hx * 2) * ((i + 0.5) / nx);
        const z = bx.z - bx.hz + (bx.hz * 2) * ((j + 0.5) / nz);
        // Skip spots covered by a higher box of the same tile.
        const covered = t.boxes.some((oi) => { const o = boxes[oi]!; return o !== bx && o.y + o.hy > bx.y + bx.hy && Math.abs(o.x - x) < o.hx && Math.abs(o.z - z) < o.hz; });
        if (!covered) spotsByTile[t.id]!.push({ id: 0, x, y: bx.y + bx.hy + 0.55, z, tile: t.id });
      }
    }
    r.shuffle(spotsByTile[t.id]!);
  }
  const scatter = has('scattered_gifts');
  const playerScale = 1 + 0.2 * Math.min(7, params.playerCount - 1);
  let giftTarget = Math.round(Math.min(16 + level * 1.4, 64) * playerScale);
  const tripminesOn = eventActive('tripmines', level, difficulty);
  let mineTarget = tripminesOn ? Math.round(giftTarget * (0.12 + 0.1 * difficultyT) * (has('more_tripmines') ? 2 : 1)) : 0;
  if (has('more_tripmines')) giftTarget = Math.round(giftTarget * 0.85);
  const gifts: Point[] = [];
  const tripmines: Point[] = [];
  // Round-robin across tiles so gifts spread over the whole map.
  const tileOrder = r.shuffle(tiles.slice(1).map((t) => t.id));
  let progress = true;
  while ((gifts.length < giftTarget || tripmines.length < mineTarget) && progress) {
    progress = false;
    for (const tid of tileOrder) {
      const spot = spotsByTile[tid]!.pop();
      if (!spot) continue;
      progress = true;
      const s = { ...spot };
      if (scatter) { const box = findSupportBox(boxes, s.x, s.z, s.y); if (box) { s.x = clamp(s.x + r.range(-0.7, 0.7), box.x - box.hx + 0.3, box.x + box.hx - 0.3); s.z = clamp(s.z + r.range(-0.7, 0.7), box.z - box.hz + 0.3, box.z + box.hz - 0.3); } }
      if (tripmines.length < mineTarget && r.chance(mineTarget / (giftTarget + mineTarget)) && tiles[tid]!.depth > 1) tripmines.push({ ...s, id: tripmines.length, y: s.y - 0.3 });
      else if (gifts.length < giftTarget) gifts.push({ ...s, id: gifts.length });
      if (gifts.length >= giftTarget && tripmines.length >= mineTarget) break;
    }
  }

  // --- Altars on the largest boxes, away from spawn ---
  const altars: AltarSpawn[] = [];
  const bigBoxes = boxes.filter((x) => x.tile !== 0 && x.hx >= 1.2 && x.hz >= 1.2 && tiles[x.tile]!.kind !== 'highrise');
  r.shuffle(bigBoxes);
  for (const a of params.altars) {
    const box = bigBoxes.find((x) => !altars.some((al) => al.tile === x.tile));
    if (!box) break;
    altars.push({ id: altars.length, altar: a, x: box.x + r.range(-0.4, 0.4) * box.hx, y: box.y + box.hy, z: box.z + r.range(-0.4, 0.4) * box.hz, tile: box.tile });
  }
  // Remove gifts/mines that collide with altars.
  const nearAltar = (p: Point) => altars.some((a) => Math.hypot(a.x - p.x, a.z - p.z) < 1.4 && Math.abs(a.y - p.y) < 2);
  const giftsF = gifts.filter((g) => !nearAltar(g)).map((g, i) => ({ ...g, id: i }));
  const minesF = tripmines.filter((g) => !nearAltar(g)).map((g, i) => ({ ...g, id: i }));

  // --- Free-floating jump pads & grapple points above gaps ---
  const nonSpawn = tiles.slice(1);
  const floating = Math.min(nonSpawn.length, 2 + Math.floor(level / 3));
  for (let i = 0; i < floating; i++) {
    const t = r.pick(nonSpawn);
    if (t.parent < 0) continue;
    const p = tiles[t.parent]!;
    const mx = (t.cx + p.cx) / 2, mz = (t.cz + p.cz) / 2;
    const y = Math.min(t.top, p.top) - 0.8;
    if (boxes.some((x) => Math.abs(x.x - mx) < x.hx + 0.8 && Math.abs(x.z - mz) < x.hz + 0.8 && Math.abs(x.y - y) < x.hy + 2)) continue;
    pads.push({ id: pads.length, x: mx, y, z: mz, tile: t.id, kind: 'pad', power: MOVE.jumpPadVelocity });
  }
  if (hasUp('grapple_points')) {
    for (let i = 0; i < Math.ceil(nonSpawn.length / 3); i++) {
      const t = r.pick(nonSpawn);
      pads.push({ id: pads.length, x: t.cx + r.range(-3, 3), y: t.top + r.range(2.5, 4.5), z: t.cz + r.range(-3, 3), tile: t.id, kind: 'grapple', power: MOVE.grapplePointVelocity });
    }
  }
  // Tria Orbs
  const orbs: Point[] = [];
  if (hasUp('tria_orbs')) {
    for (let i = 0; i < Math.ceil(nonSpawn.length / 4); i++) {
      const t = r.pick(nonSpawn);
      orbs.push({ id: orbs.length, x: t.cx + r.range(-2, 2), y: t.top + r.range(1.8, 3), z: t.cz + r.range(-2, 2), tile: t.id });
    }
  }

  // --- Grind rails (progression event) ---
  const rails: Rail[] = [];
  if (eventActive('grindrails', level, difficulty) && nonSpawn.length > 4) {
    const n = Math.min(3, 1 + Math.floor((level - 10) / 8));
    for (let i = 0; i < n; i++) {
      const a = r.pick(nonSpawn); const c = r.pick(nonSpawn);
      if (a === c) continue;
      const d = Math.hypot(a.cx - c.cx, a.cz - c.cz);
      if (d < 10 || d > 45) continue;
      const pts: [number, number, number][] = [];
      const lift = r.range(2, 5);
      for (let k = 0; k <= 12; k++) {
        const t = k / 12;
        pts.push([a.cx + (c.cx - a.cx) * t, a.top + 1.1 + (c.top - a.top) * t + Math.sin(t * Math.PI) * lift, a.cz + (c.cz - a.cz) * t + Math.sin(t * Math.PI * 2) * 2]);
      }
      rails.push({ id: rails.length, points: pts });
    }
  }

  const spawnTop = boxes[0]!.y + boxes[0]!.hy;
  let mirage: LevelLayout['mirage'] = null;
  if (has('beacon_mirage')) {
    const far = order[Math.floor(order.length * 0.6)] ?? order[0];
    if (far) mirage = { x: far.cx, y: far.top, z: far.cz };
  }

  return {
    params,
    theme: themeForLevel(level, params.seed),
    boxes, tiles, gifts: giftsF, tripmines: minesF, pads, orbs, altars, rails,
    spawn: { x: 0, y: spawnTop + 1, z: 2.5 },
    beacon: { x: 0, y: spawnTop, z: -2 },
    mirage,
    tripmineScale: 1 + 0.3 * params.curses.filter((c) => c === 'bigger_tripmines').length,
  };
}

function clamp(v: number, a: number, c: number): number {
  return v < a ? a : v > c ? c : v;
}

export function findSupportBox(boxes: Box[], x: number, z: number, y: number): Box | undefined {
  let best: Box | undefined;
  for (const bx of boxes) {
    if (Math.abs(bx.x - x) <= bx.hx && Math.abs(bx.z - z) <= bx.hz) {
      const top = bx.y + bx.hy;
      if (top <= y + 0.2 && (!best || top > best.y + best.hy)) best = bx;
    }
  }
  return best;
}

/**
 * Reachability analysis over boxes (walk/jump edges + jump pads). Returns the
 * set of boxes reachable from spawn and the set from which spawn is reachable.
 */
export function analyzeReachability(layout: LevelLayout): { forward: Set<number>; backward: Set<number> } {
  const { boxes, pads } = layout;
  const adj: number[][] = boxes.map(() => []);
  for (const a of boxes) for (const c of boxes) if (a !== c && canTraverse(a, c, 0.9)) adj[a.id]!.push(c.id);
  // Jump pads: from the box under the pad to any box whose top is within the pad's apex and horizontal reach.
  for (const p of pads) {
    if (p.kind !== 'pad') continue;
    const under = findSupportBox(boxes, p.x, p.z, p.y + 0.2);
    if (!under) continue;
    const apex = (p.power * p.power) / (2 * MOVE.gravity);
    for (const c of boxes) {
      const dh = c.y + c.hy - p.y;
      if (dh > apex * 0.9) continue;
      const v = p.power, g = MOVE.gravity;
      const t = (v + Math.sqrt(Math.max(0, v * v - 2 * g * dh))) / g;
      const dx = Math.max(0, Math.abs(p.x - c.x) - c.hx), dz = Math.max(0, Math.abs(p.z - c.z) - c.hz);
      if (Math.hypot(dx, dz) <= MOVE.walkSpeed * t * 0.85) adj[under.id]!.push(c.id);
    }
  }
  const bfs = (start: number, graph: number[][]) => {
    const seen = new Set<number>([start]);
    const q = [start];
    while (q.length) { const n = q.shift()!; for (const m of graph[n]!) if (!seen.has(m)) { seen.add(m); q.push(m); } }
    return seen;
  };
  const rev: number[][] = boxes.map(() => []);
  adj.forEach((list, i) => list.forEach((j) => rev[j]!.push(i)));
  return { forward: bfs(0, adj), backward: bfs(0, rev) };
}

/** Altar of Passage tiles: pink temporary tiles with golden gifts, deterministic from a seed. */
export function generatePassage(seed: number, layout: LevelLayout, count = 4): { boxes: Box[]; gifts: Point[] } {
  const r = new Rng(deriveSeed(seed, 'passage'));
  const out: Box[] = []; const gifts: Point[] = [];
  const nonSpawn = layout.tiles.filter((t) => t.id !== 0);
  let tries = 0;
  while (out.length < count && tries++ < 60 && nonSpawn.length) {
    const t = r.pick(nonSpawn);
    const a = r.range(0, Math.PI * 2);
    const d = r.range(6, 9);
    const box: Box = { id: 100000 + out.length, tile: -1, x: t.cx + Math.cos(a) * d, y: t.top + r.range(-1, 1) - 0.4, z: t.cz + Math.sin(a) * d, hx: 1.6, hy: 0.4, hz: 1.6, kind: 'passage' };
    if (overlapsAny(layout.boxes.concat(out), [box], 1.2, -99)) continue;
    out.push(box);
    for (let k = 0; k < 3; k++) gifts.push({ id: gifts.length, x: box.x + (k - 1) * 0.9, y: box.y + box.hy + 0.55, z: box.z, tile: -1 });
  }
  return { boxes: out, gifts };
}
