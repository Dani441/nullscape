/**
 * Run rules shared by client and server: intermission schedule, selection pools,
 * economy multipliers. Sources are cited in docs/RESEARCH.md §3.
 */
import { ENEMIES, ENEMY_BY_ID } from './content/enemies';
import { CURSES, CURSE_BY_ID } from './content/curses';
import { UPGRADES } from './content/upgrades';
import { ALTARS, altarCountForLevel, type AltarId } from './content/altars';
import type { Difficulty, EnemyId } from './content/types';
import { Rng } from './rng';

export type IntermissionKind = 'enemy' | 'curse' | 'shop' | 'greater' | 'chaos';

/** Which selections happen before `level` starts. Order matches the original. */
export function intermissionsBefore(level: number, difficulty: Difficulty, opts: { chaosPending?: boolean } = {}): IntermissionKind[] {
  const out: IntermissionKind[] = [];
  // Enemies: level 1 and every even level (every level on Extreme).
  if (level === 1 || level % 2 === 0 || (difficulty === 'extreme' && level > 1)) out.push('enemy');
  // Greater curses: level 15, then every 10 levels.
  const greater = level >= 15 && (level - 15) % 10 === 0;
  // Curses: even levels from 2, except where a greater curse replaces it.
  // Unstable rules (level 25+): curses are also offered on odd levels (frequency tuned; NamuWiki: Others).
  if (level >= 2 && !greater && (level % 2 === 0 || level >= 25)) out.push('curse');
  // Upgrade shop: levels ending in 0, 3, 5 or 8.
  if (level >= 3 && [0, 3, 5, 8].includes(level % 10)) out.push('shop');
  if (greater) out.push('greater');
  if (opts.chaosPending) out.push('chaos');
  return out;
}

export function rerollsAt(level: number): { enemy: number; curse: number } {
  return { enemy: 3 + Math.floor(level / 5), curse: 3 + Math.floor(level / 7) };
}

export interface RunContent {
  enemies: Partial<Record<EnemyId, number>>;
  curses: string[];
  upgrades: string[];
}

export function enemyOffers(rng: Rng, level: number, run: RunContent, playerCount: number, difficulty: Difficulty, count: number): EnemyId[] {
  const doubled = playerCount >= 2;
  const pool = ENEMIES.filter((e) => {
    if (e.status === 'removed' || e.status === 'planned') return false;
    if (e.id === 'voidbound_baby') return false; // created by transformation of two Babies
    if (e.minLevel > level) return false;
    const have = run.enemies[e.id] ?? 0;
    const cap = doubled && !['operator', 'kolona', 'cadence', 'scrapmaw'].includes(e.id) ? e.maxStack * 2 : e.maxStack;
    if (have >= cap) return false;
    if (e.requires) for (const [k, v] of Object.entries(e.requires)) if ((run.enemies[k as EnemyId] ?? 0) < (v ?? 0)) return false;
    if (e.id === 'kolona' && difficulty === 'casual' && level < 10) return false;
    return true;
  }).map((e) => e.id);
  return rng.shuffle(pool.slice()).slice(0, count);
}

export function curseOffers(rng: Rng, level: number, run: RunContent, difficulty: Difficulty, greater: boolean, count: number, ignoreRequirements = false): string[] {
  const pool = CURSES.filter((c) => {
    if (c.greater !== greater) return false;
    if (c.status === 'planned' || c.status === 'removed') return false;
    if (!ignoreRequirements) {
      if (c.minLevel > level) return false;
      if (c.requiresEnemy && !(run.enemies[c.requiresEnemy] ?? 0)) return false;
      if ((c.id === 'bigger_tripmines' || c.id === 'more_tripmines') && difficulty === 'casual') return false;
    }
    return run.curses.filter((x) => x === c.id).length < c.maxStack;
  }).map((c) => c.id);
  return rng.shuffle(pool.slice()).slice(0, count);
}

export function shopOffers(level: number, run: RunContent, playerCount: number, cls: string): string[] {
  return UPGRADES.filter((u) => {
    if (u.status === 'planned' || u.status === 'removed') return false;
    if (u.minLevel > level) return false;
    if (u.availability === 'multiplayer' && playerCount < 2) return false;
    if (u.availability === 'solo' && playerCount > 1) return false;
    if (run.upgrades.filter((x) => x === u.id).length >= u.maxStack) return false;
    for (const req of u.requires ?? []) {
      if (req.startsWith('enemy:')) { if (!(run.enemies[req.slice(6) as EnemyId] ?? 0)) return false; }
      else if (!run.upgrades.includes(req)) return false;
    }
    if (cls === 'prisoner') return false;
    return true;
  }).map((u) => u.id);
}

export function pickAltars(rng: Rng, level: number, run: RunContent & { cooldowns: Partial<Record<AltarId, number>> }): AltarId[] {
  const n = altarCountForLevel(level) + (run.upgrades.includes('more_altars') ? 1 : 0);
  const out: AltarId[] = [];
  if (run.curses.includes('jackpot')) out.push('chance');
  const pool = ALTARS.filter((a) => a.status !== 'removed' && a.status !== 'planned' && a.minLevel <= level && !(run.cooldowns[a.id] && run.cooldowns[a.id]! > level));
  const weights: Partial<Record<AltarId, number>> = { chance: 3, echo: 2, purgatory: 2, passage: 2, protection: 2, purification: 1.2, curses: 1.2, reroll: 1, wishes: 0.4, chaos: 0.15 };
  while (out.length < n + (run.curses.includes('jackpot') ? 1 : 0) && pool.length) {
    const a = rng.weighted(pool.map((p) => ({ item: p.id, w: weights[p.id] ?? 1 })));
    // Only one of each type except Chance and Echo.
    if (a !== 'chance' && a !== 'echo' && out.includes(a)) { pool.splice(pool.findIndex((p) => p.id === a), 1); continue; }
    out.push(a);
  }
  return out;
}

export interface YieldContext { upgrades: string[]; curses: string[]; greed: number; temporaryYield: number; cls: string }
export function goldYield(ctx: YieldContext): number {
  let m = 1;
  m += 0.25 * ctx.upgrades.filter((u) => u === 'business_license').length;
  if (ctx.curses.includes('lap_2')) m += 0.25;
  if (ctx.curses.includes('fragile_gifts')) m += 0.75;
  m += ctx.temporaryYield;
  m *= Math.pow(2, ctx.greed);
  if (ctx.cls === 'prisoner') m *= 1.25;
  return m;
}

export function curseName(id: string): string { return CURSE_BY_ID[id]?.name ?? id; }
export function enemyName(id: string): string { return ENEMY_BY_ID[id as EnemyId]?.name ?? id; }
