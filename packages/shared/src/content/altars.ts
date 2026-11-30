import type { AltarDef } from './types';
import { S } from './sources';

const w = (page: string) => ({ label: `Official wiki: ${page}`, url: `https://nullscape.wiki/${page.replace(/ /g, '_')}` });

export type AltarId =
  | 'chance' | 'echo' | 'purgatory' | 'passage' | 'protection' | 'purification'
  | 'chaos' | 'wishes' | 'curses' | 'reroll' | 'duality' | 'perfection' | 'revival';

export interface AltarDefT extends AltarDef { id: AltarId }

export const ALTARS: AltarDefT[] = [
  { id: 'chance', name: 'Altar of Chance', minLevel: 3, echoable: true, status: 'implemented',
    description: 'Applies a random positive or negative effect for the rest of the level (e.g. fewer jump pads, shields, gift yield). High Roller makes outcomes stronger.',
    notes: 'Outcome table is our reconstruction from documented examples.', sources: [S.wikiAltars, S.namuAltar] },
  { id: 'echo', name: 'Altar of Echo', minLevel: 8, echoable: false, status: 'implemented',
    description: 'Re-activates the last echoable altar used, usually in a fixed form (Purgatory always gives Greed). Grants the user an extra shield. No effect during collapse for most altars.', sources: [S.wikiAltars, { label: 'Official wiki: Altar of Echo (draft)', url: 'https://nullscape.wiki/User:.woolyy/Altar_of_Echo' }] },
  { id: 'purgatory', name: 'Altar of Purgatory', minLevel: 3, echoable: true, status: 'implemented',
    description: 'Adds temporary enemies from the current pool. Below 50% gifts collected it grants Greed (2× Golden Gift yield); 50–90% revives all dead players; unusable at 90%+. Does not appear for 3 levels after a revive.', sources: [S.wikiAltars, S.gzAltars] },
  { id: 'passage', name: 'Altar of Passage', minLevel: 3, echoable: true, status: 'implemented',
    description: 'Spawns pink temporary tiles carrying Golden Gifts that collapse after a while, and enrages Guardians.', sources: [S.gzAltars, { label: 'Official wiki: Tiles', url: 'https://nullscape.miraheze.org/Tiles' }] },
  { id: 'protection', name: 'Altar of Protection', minLevel: 3, echoable: true, status: 'implemented',
    description: 'Costs Golden Gifts (12 solo, 50 base in groups, scaling) and creates a bubble granting a shield to players inside. With Drowned Ægis also grants a Void Shield.', sources: [S.gzAltars, S.wikiPatch5] },
  { id: 'purification', name: 'Altar of Purification', minLevel: 3, echoable: false, status: 'implemented',
    description: 'Costs Golden Gifts to remove a normal (not greater) curse — higher-value curses first — but adds an enemy. Does not reappear for 6 levels.', sources: [S.gzAltars, S.gzHowTo] },
  { id: 'chaos', name: 'Altar of Chaos', minLevel: 3, echoable: false, status: 'implemented',
    description: 'Rare. After the level, a Chaos selection of 3 un-rerollable choices — any curse, greater curse or enemy, ignoring requirements. Unlocks Chaos Mode.', sources: [S.wikiAltars, w('Altar of Chaos')] },
  { id: 'wishes', name: 'Altar of Wishes', minLevel: 10, echoable: false, status: 'partial',
    description: 'Grants 3 Wishes (1 if used again) and goes on a 25-level cooldown. Wishes remove the downside of the next altars used.', sources: [w('Altar of Wishes'), S.wikiAltars] },
  { id: 'curses', name: 'Altar of Curses', minLevel: 5, echoable: true, status: 'implemented',
    description: 'Adds temporary curses in exchange for more Golden Gift yield this level.', sources: [w('Altar of Wishes')] },
  { id: 'reroll', name: 'Altar of Reroll', minLevel: 5, echoable: true, status: 'implemented',
    description: 'Gives 2 curse rerolls (with a Wish: infinite rerolls in the next shop).', sources: [w('Altar of Wishes')] },
  { id: 'duality', name: 'Altar of Duality', minLevel: 10, echoable: false, status: 'planned',
    description: 'Next shop offers Delusions (positive changes with a downside).', notes: 'Requires the Delusion system (planned).', sources: [w('Altar of Wishes')] },
  { id: 'perfection', name: 'Altar of Perfection', minLevel: 10, echoable: false, status: 'planned',
    description: 'Lets the team skip ahead through levels at an economic cost; with a Wish adds a 10%-off shop instead.', sources: [w('Altar of Perfection')] },
  { id: 'revival', name: 'Altar of Revival', minLevel: 6, echoable: false, status: 'removed',
    description: 'Removed in Patch 4. Revived all dead players for 100 Golden Gifts per player.', sources: [w('Altar of Revival')] },
];

export const ALTAR_BY_ID = Object.fromEntries(ALTARS.map((a) => [a.id, a])) as Record<AltarId, AltarDefT>;

/** Altar count by level (Gamezebo). More Altars adds one. */
export function altarCountForLevel(level: number): number {
  if (level < 3) return 0;
  if (level < 8) return 1;
  if (level < 12) return 2;
  if (level < 16) return 3;
  if (level < 20) return 4;
  return 5;
}
