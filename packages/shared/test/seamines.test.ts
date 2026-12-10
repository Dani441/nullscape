import { describe, expect, it } from 'vitest';
import { generateLevel, type LevelParams } from '../src/levelgen';
import { intermissionsBefore } from '../src/rules';

const base = (seed: number, level: number, extra: Partial<LevelParams> = {}): LevelParams => ({
  seed, level, difficulty: 'standard', playerCount: 1, curses: [], upgrades: [], altars: [], ...extra,
});

describe('seamines', () => {
  it('start at level 10 (15 on Casual)', () => {
    expect(generateLevel(base(5, 9)).seamines.length).toBe(0);
    expect(generateLevel(base(5, 10)).seamines.length).toBeGreaterThan(0);
    expect(generateLevel(base(5, 12, { difficulty: 'casual' })).seamines.length).toBe(0);
    expect(generateLevel(base(5, 15, { difficulty: 'casual' })).seamines.length).toBeGreaterThan(0);
  });

  it('never overlap tiles, each other, or the spawn area', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const L = generateLevel(base(seed * 104729, 10 + (seed % 20), { curses: seed % 2 ? ['minefield', 'barotrauma'] : [] }));
      for (const m of L.seamines) {
        expect(Math.hypot(m.x, m.z)).toBeGreaterThan(9);
        for (const b of L.boxes) {
          const inside = Math.abs(b.x - m.x) < b.hx + m.r && Math.abs(b.z - m.z) < b.hz + m.r && Math.abs(b.y - m.y) < b.hy + m.r;
          expect(inside).toBe(false);
        }
        for (const o of L.seamines) if (o !== m) expect(Math.hypot(o.x - m.x, o.y - m.y, o.z - m.z)).toBeGreaterThan(m.r * 2);
      }
    }
  });

  it('Minefield adds more and Barotrauma makes them 20% bigger; layout tiles are unchanged', () => {
    let plain = 0, field = 0;
    for (let seed = 1; seed <= 30; seed++) {
      plain += generateLevel(base(seed, 20)).seamines.length;
      field += generateLevel(base(seed, 20, { curses: ['minefield', 'minefield'] })).seamines.length;
    }
    expect(field).toBeGreaterThan(plain * 1.4);
    const a = generateLevel(base(77, 20)); const b = generateLevel(base(77, 20, { curses: ['barotrauma'] }));
    expect(b.seamines[0]!.r).toBeCloseTo(a.seamines[0]!.r * 1.2);
    expect(JSON.stringify(a.boxes)).toEqual(JSON.stringify(b.boxes));
  });
});

describe('unstable rules', () => {
  it('offers curses on odd levels from 25', () => {
    expect(intermissionsBefore(23, 'standard')).not.toContain('curse');
    expect(intermissionsBefore(27, 'standard')).toContain('curse');
    expect(intermissionsBefore(25, 'standard')).toContain('greater');
  });
});
