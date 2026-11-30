import { describe, expect, it } from 'vitest';
import { analyzeReachability, findSupportBox, generateLevel, type LevelParams } from '../src/levelgen';

const base = (seed: number, level: number, extra: Partial<LevelParams> = {}): LevelParams => ({
  seed, level, difficulty: 'standard', playerCount: 1, curses: [], upgrades: [], altars: ['chance', 'purgatory'], ...extra,
});

describe('level generation', () => {
  it('is deterministic for the same seed', () => {
    const a = generateLevel(base(1234, 12));
    const b = generateLevel(base(1234, 12));
    expect(JSON.stringify(a)).toEqual(JSON.stringify(b));
  });

  it('differs between seeds', () => {
    expect(JSON.stringify(generateLevel(base(1, 5)).boxes)).not.toEqual(JSON.stringify(generateLevel(base(2, 5)).boxes));
  });

  it('every gift, altar and the spawn are mutually reachable across many seeds and levels', () => {
    let failures = 0;
    for (let seed = 1; seed <= 120; seed++) {
      for (const level of [1, 5, 10, 18, 30]) {
        const L = generateLevel(base(seed * 7919, level, { playerCount: 1 + (seed % 4), difficulty: seed % 3 === 0 ? 'extreme' : 'standard' }));
        const { forward, backward } = analyzeReachability(L);
        for (const g of [...L.gifts, ...L.altars]) {
          const box = findSupportBox(L.boxes, g.x, g.z, g.y);
          if (!box || !forward.has(box.id) || !backward.has(box.id)) failures++;
        }
      }
    }
    expect(failures).toBe(0);
  });

  it('places gifts on every level and tripmines only from level 5 on Standard', () => {
    expect(generateLevel(base(9, 1)).gifts.length).toBeGreaterThan(10);
    expect(generateLevel(base(9, 3)).tripmines.length).toBe(0);
    expect(generateLevel(base(9, 12)).tripmines.length).toBeGreaterThan(0);
    expect(generateLevel(base(9, 12, { difficulty: 'casual' })).tripmines.length).toBe(0);
  });

  it('no two boxes from different tiles intersect', () => {
    for (let seed = 1; seed < 40; seed++) {
      const L = generateLevel(base(seed, 20));
      for (const a of L.boxes) for (const b of L.boxes) {
        if (a.tile === b.tile || a.id >= b.id) continue;
        const inter = Math.abs(a.x - b.x) < a.hx + b.hx && Math.abs(a.y - b.y) < a.hy + b.hy && Math.abs(a.z - b.z) < a.hz + b.hz;
        expect(inter).toBe(false);
      }
    }
  });
});
