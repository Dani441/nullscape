import type { EnemyDef, EnemyId } from './types';
import { S } from './sources';

const wikiPage = (page: string) => ({ label: `Official wiki: ${page}`, url: `https://nullscape.wiki/${encodeURIComponent(page)}` });

export const ENEMIES: EnemyDef[] = [
  {
    id: 'mart', name: 'Mart', minLevel: 1, maxStack: 1, lethal: 'instant', status: 'implemented',
    description: 'Small blue blob that slowly floats toward the nearest player, phasing through geometry. Kills on contact. Several Marts can fuse into a bigger, faster one.',
    notes: 'Merging implemented: two Marts within 1.5u fuse into one larger (+35% size) and faster (+20%) Mart. Mart progression event (levels 6/12/18/24/30) adds an extra Mart per stack.',
    sources: [S.wikiEnemiesJson, S.gzEntities, S.gzHowTo],
  },
  {
    id: 'baby', name: 'Baby', minLevel: 1, maxStack: 2, lethal: 'instant', status: 'implemented',
    description: 'Shows a red indicator for where it will go, then dashes in a straight line at the nearest player while screaming. Two dashes per attack on Extreme.',
    notes: 'Telegraph 1.2s, dash 2.2s at 26u/s. Two permanent Babies after level 10 transform into Voidbound Baby.',
    sources: [S.wikiEnemiesJson, S.gzEntities, S.wikiDifficulty],
  },
  {
    id: 'bell', name: 'Bell', minLevel: 1, maxStack: 2, lethal: 'conditional', status: 'partial',
    description: 'A mostly harmless bell with eyes that teleports near a random player (with a portal cue). Touching it rings it: you are flung upward and your screen darkens; nearby players are affected too. Ringing cleanses Flesh infection. Four rings in a row kill.',
    notes: 'Ring streak resets after 10s without ringing (exact original window undocumented).',
    sources: [S.namuEnemy, S.robloxFandom, S.gzHowTo, S.gzEntities],
  },
  {
    id: 'springer', name: 'Springer', minLevel: 1, maxStack: 2, lethal: 'conditional', status: 'implemented',
    description: 'Marks a random tile with a red target, then jumps onto it. Landing creates a shockwave that flings nearby players; jumping avoids the shockwave. Being landed on crushes you.',
    sources: [S.namuEnemy, S.robloxFandom, S.gzEntities],
  },
  {
    id: 'husk', name: 'Husk', minLevel: 1, maxStack: 2, clientSided: true, lethal: 'instant', status: 'implemented',
    description: 'Appears a few seconds into the level and copies your movement with a short delay, killing on contact. Forces you to keep moving and never retrace your steps. Only threatens the player it follows.',
    notes: 'Spawns 3.5s after level start and replays its target\'s path 1.2s behind (NamuWiki). Server-simulated per target so it is identical for spectators. Extra Husk per stack at levels 10/25/50/75/100.',
    sources: [S.wikiEnemiesJson, S.namuEnemy, wikiPage('Husk')],
  },
  {
    id: 'icbm', name: 'ICBM', minLevel: 1, maxStack: 2, lethal: 'instant', status: 'implemented',
    description: 'Locks onto a random player with a red circle and tracks them; after 2.5s it starts falling and stops tracking, then explodes 1.5s later in a spherical blast. ~5s cooldown, 4x longer when only one player remains.',
    sources: [wikiPage('ICBM'), S.robloxFandom],
  },
  {
    id: 'flesh', name: 'Flesh', minLevel: 5, maxStack: 2, lethal: 'instant', status: 'partial',
    description: 'Slow mass that targets the nearest player, infecting tiles it moves through and killing on contact; also fires pieces of itself at tiles. Infected players are slowed, cannot use abilities and spread infection. Bell cleanses.',
    notes: 'Infection modelled per tile (whole-tile infection) rather than per-surface splats.',
    sources: [S.wikiEnemiesJson, S.gzEntities],
  },
  {
    id: 'operator', name: 'Operator', minLevel: 5, maxStack: 1, clientSided: true, lethal: 'instant', status: 'implemented',
    description: 'A traffic-light figure that appears at the screen edge with a ding. Within ~3s you must be briefly completely still (no movement, no ability). Otherwise its light goes yellow then red and you die. Jumping does not count as movement.',
    sources: [wikiPage('Operator'), S.namuEnemy],
  },
  {
    id: 'guardian', name: 'Guardian', minLevel: 8, maxStack: 1, lethal: 'instant', status: 'implemented',
    description: 'Targets a player, plays a gear sound, fires a volley of deadly bullets, then dashes to a new spot and target. Altar of Passage enrages it (faster bullets and movement). Dodge sideways to the volley.',
    sources: [S.wikiEnemiesJson, S.gzEntities],
  },
  {
    id: 'telefragger', name: 'Telefragger', minLevel: 8, maxStack: 1, lethal: 'instant', status: 'implemented',
    description: 'Follows players and teleports in front of one every ~7s after a distinct sound cue, killing on contact. Teleports further away on Casual; dashes after teleporting on Extreme.',
    sources: [S.gzEntities, S.wikiDifficulty, S.robloxFandom],
  },
  {
    id: 'random', name: '???', minLevel: 1, maxStack: 3, lethal: 'conditional', status: 'implemented',
    description: 'Becomes a random enemy at the start of every level.',
    notes: 'Rerolls each level from enemies valid for the current level, excluding ???, Cadence and Scrapmaw.',
    sources: [S.gzEntities],
  },
  {
    id: 'kolona', name: 'Kolóna', minLevel: 10, maxStack: 2, clientSided: true, lethal: 'instant', status: 'implemented',
    description: 'Shows a target number (5–15; 8–10 on Casual), then counts up from 1. When it reaches the number you must be using your class ability or you die. Does not appear for Prisoner. Paused while you are Fleshed.',
    sources: [wikiPage('Kolóna'), S.robloxFandom, S.wikiPatch5],
  },
  {
    id: 'voidbreaker', name: 'Voidbreaker', minLevel: 15, maxStack: 3, lethal: 'instant', status: 'implemented',
    description: 'Purple knight that faces its target and materialises swords (2; 1 on Casual; extra volley on Extreme), which then fly along their blade line. Picking it again raises how often it appears. Does not attack while Scrapmaw attacks.',
    sources: [S.gzEntities, S.wikiDifficulty, S.tvtropes],
  },
  {
    id: 'cadence', name: 'Cadence', minLevel: 15, maxStack: 1, lethal: 'instant', status: 'partial',
    description: 'Stationary conductor that spawns instruments near players. With 2+ uncollected instruments (1 on Extreme) her timer ticks down; collecting raises it. At zero she enrages and chases until enough instruments are collected. No instruments spawn while enraged.',
    notes: 'Not yet: the collapse-phase instruments that gate the beacon.',
    sources: [wikiPage('Cadence'), S.robloxFandom],
  },
  {
    id: 'sigil', name: 'Sigil', minLevel: 20, maxStack: 1, lethal: 'instant', status: 'partial',
    description: 'Star-shaped creature that dashes between spots, marks targets with glyphs, charges for a few seconds and fires a slow-turning tracking beam. Takes turns with Scrapmaw.',
    notes: 'Glyph targeting is a single target; beam timings estimated.',
    sources: [wikiPage('Sigil'), S.tvtropes],
  },
  {
    id: 'scrapmaw', name: 'Scrapmaw', minLevel: 25, maxStack: 1, clientSided: true, lethal: 'instant', status: 'partial',
    description: 'Mechanical serpent. Every 20–30s (≈40s Casual) a train horn and orange beam warn of its direction; it dashes in, lingers dealing contact damage, dashes away and fires rows of lasers. Extreme adds a predictive laser.',
    notes: 'Laser row pattern approximated from descriptions.',
    sources: [wikiPage('Scrapmaw'), S.gzEntities],
  },
  {
    id: 'voidbound_baby', name: 'Voidbound Baby', minLevel: 10, maxStack: 2, requires: { baby: 2 }, lethal: 'instant', status: 'implemented',
    description: 'Created when two permanent Babies are held after level 10. Faster, longer dashes.',
    sources: [S.gzEntities, S.wikiPatch5, S.tvtropes],
  },
  {
    id: 'voidbound_guardian', name: 'Voidbound Guardian', minLevel: 20, maxStack: 1, requires: { guardian: 1 }, lethal: 'instant', status: 'implemented',
    description: 'Upgraded Guardian: an extra shot, faster bullets that explode on contact, shorter cooldowns.',
    sources: [S.gzEntities],
  },
  {
    id: 'nil', name: 'NIL', minLevel: 5, maxStack: 1, lethal: 'instant', status: 'removed',
    description: 'Removed in Patch 5. Emitted static, dashed at a player, then turned invisible and teleported.',
    sources: [S.gzEntities],
  },
  {
    id: 'ponderer', name: 'Ponderer', minLevel: 12, maxStack: 1, lethal: 'instant', status: 'removed',
    description: 'Removed before Patch 4. Had to be looked at to stay calm; when its timer hit zero it rushed the nearest player.',
    sources: [wikiPage('Ponderer')],
  },
];

export const ENEMY_BY_ID = Object.fromEntries(ENEMIES.map((e) => [e.id, e])) as Record<EnemyId, EnemyDef>;

/** Enemies that may be offered in selections (not removed, not derived). */
export const SELECTABLE_ENEMIES: EnemyId[] = ENEMIES.filter(
  (e) => e.status !== 'removed' && e.status !== 'planned',
).map((e) => e.id);
