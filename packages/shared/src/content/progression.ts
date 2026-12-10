import type { Difficulty, ProgressionEventDef } from './types';
import { S } from './sources';

export const PROGRESSION_EVENTS: ProgressionEventDef[] = [
  { id: 'tripmines', name: 'Tripmines', level: 5, levelBy: { casual: null }, status: 'implemented',
    description: '"You feel a sense of dread…" Tripmines replace some gifts (Standard and Extreme only).', sources: [S.wikiProgression] },
  { id: 'mart_growth', name: 'Mart growth', level: 6, status: 'implemented',
    description: 'Levels 6/12/18/24/30: one more Mart per Mart stack.', sources: [S.wikiProgression] },
  { id: 'ice_tiles', name: 'Ice tiles', level: 8, levelBy: { extreme: 5 }, status: 'implemented',
    description: '"The air around you begins to freeze…" Slippery ice tiles replace some normal tiles.', sources: [S.wikiProgression, S.wikiTiles] },
  { id: 'grindrails', name: 'Grindrails', level: 10, status: 'implemented',
    description: '"Steel fills the sky…" Grind rails wrap around the level.', notes: 'Rails snap the player along a spline; jump to leave.', sources: [S.wikiProgression] },
  { id: 'husk_growth', name: 'Husk growth', level: 10, status: 'implemented',
    description: 'Levels 10/25/50/75/100: another Husk per Husk stack.', sources: [S.wikiProgression] },
  { id: 'seamines', name: 'Sea Mines', level: 10, levelBy: { casual: 15 }, status: 'implemented',
    description: 'Large stationary Seamines float around the level. Touching one arms it; after a short fuse it explodes, killing players inside the blast and throwing back those just outside. Mines can be stood on and never respawn.',
    notes: 'Count, size, fuse and radii are tuned (see SEAMINE in constants.ts).', sources: [S.wikiProgression, S.wikiSeamines, S.namuOther] },
  { id: 'flesh_growth', name: 'Flesh growth', level: 14, status: 'implemented',
    description: 'Levels 14/28: Flesh gets more range.', sources: [S.wikiProgression] },
  { id: 'highrise', name: 'Highrise towers', level: 18, status: 'implemented',
    description: 'Tall towers that grant an extra jump and lower gravity while climbing.', sources: [S.wikiTiles] },
  { id: 'springer_growth', name: 'Springer growth', level: 20, status: 'implemented',
    description: '"The ground shakes beneath my feet…" More Springers.', sources: [S.namuOther] },
  { id: 'unstable_rules', name: 'Unstable rules', level: 25, status: 'implemented',
    description: 'From level 25 the dimension gets less stable: curses are offered more often and there are more Husks.',
    notes: 'Implemented as an extra curse selection on every odd level from 25 (frequency tuned) plus one extra Husk.', sources: [S.namuOther] },
];

export function eventActive(id: string, level: number, difficulty: Difficulty): boolean {
  const e = PROGRESSION_EVENTS.find((p) => p.id === id);
  if (!e) return false;
  const override = e.levelBy?.[difficulty];
  if (override === null) return false;
  return level >= (override ?? e.level);
}

/** Multi-step growth events: number of extra copies per stack at this level. */
export function growthSteps(id: 'mart_growth' | 'husk_growth' | 'flesh_growth', level: number): number {
  const steps = { mart_growth: [6, 12, 18, 24, 30], husk_growth: [10, 25, 50, 75, 100], flesh_growth: [14, 28] }[id];
  return steps.filter((l) => level >= l).length;
}
