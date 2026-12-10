import { ECONOMY } from '../constants';
import type { UpgradeDef } from './types';
import { S } from './sources';

const w = (page: string) => ({ label: `Official wiki: ${page}`, url: `https://nullscape.wiki/${page.replace(/ /g, '_')}` });

/**
 * Upgrade roster (Patch 5 list with stack caps from the JetPunk quiz, prices from
 * the official wiki / NamuWiki). Prices are base prices before player-count scaling:
 *   price = ceil(base * sqrt(playerCount)) * (Extreme ? 1.15 : 1)   (NamuWiki)
 * Unknown prices are null; the game then uses `fallbackPrice` and flags it in the shop.
 */
export const UPGRADES: UpgradeDef[] = [
  { id: 'business_license', name: 'Business License', category: 'economy', minLevel: 3, maxStack: 2, basePrice: [75, 160], status: 'implemented',
    description: '+25% Golden Gift yield per stack.', sources: [S.namuUpgrade, S.gzHowTo] },
  { id: 'paycheck', name: 'Paycheck', category: 'economy', minLevel: 3, maxStack: 5, basePrice: [null], status: 'partial',
    description: 'If more than half of the players survive a level, the team receives 40 Golden Gifts (per stack).',
    notes: 'Price undocumented (fallback 100). Payout treated as per stack.', sources: [S.gzHowTo] },
  { id: 'swiftness_ring', name: 'Swiftness Ring', category: 'movement', minLevel: 3, maxStack: 3, basePrice: [80, 80, 80], status: 'implemented',
    description: '+10% run speed per stack.', sources: [S.namuUpgrade, S.gzHowTo] },
  { id: 'radar', name: 'Radar', category: 'utility', minLevel: 5, maxStack: 1, basePrice: [175], status: 'implemented',
    description: 'A white arrow points to the nearest gift at all times (normally it only appears after 80% of gifts are collected). Required for Radar Modules.', sources: [S.wikiPatch5, S.gzAltars, S.namuUpgrade, S.namuOther] },
  { id: 'double_jump', name: 'Double Jump', category: 'movement', minLevel: 5, maxStack: 1, basePrice: [150], status: 'implemented',
    description: 'One extra mid-air jump, refilled by Jump Pads, Tria Orbs and Grapple Points. Wanted gets two.', sources: [w('Double Jump')] },
  { id: 'tria_orbs', name: 'Tria Orbs', category: 'movement', minLevel: 5, maxStack: 1, basePrice: [100], status: 'implemented',
    description: 'Spawns floating orbs; jumping out of one gives a strong horizontal boost in your chosen direction.', sources: [S.wikiPatch5] },
  { id: 'grace_wings', name: 'Grace Wings', category: 'movement', minLevel: 5, maxStack: 1, basePrice: [300], status: 'implemented',
    description: 'Better air control.', sources: [S.wikiPatch5, S.wikiCasualDiff] },
  { id: 'better_jump_pads', name: 'Better Jump Pads', category: 'movement', minLevel: 5, maxStack: 1, basePrice: [null], status: 'implemented',
    description: 'Jump Pads (and Grapple Points / Tria Orbs) launch you further.', notes: 'Strength +35% (exact value undocumented). Price fallback 150.', sources: [S.namuUpgrade] },
  { id: 'grapple_points', name: 'Grapple Points', category: 'movement', minLevel: 5, maxStack: 1, basePrice: [null], status: 'implemented',
    description: 'Adds small red spherical jump pads that launch much higher than blue ones; Grappler can hook them from further away.', sources: [w('Jumppad'), S.gzHowTo] },
  { id: 'pocket_bell', name: 'Pocket Bell', category: 'movement', minLevel: 5, maxStack: 1, basePrice: [300], requires: ['double_jump', 'enemy:bell'], status: 'partial',
    description: 'An extra mid-air jump that rings like Bell. Requires Bell in the run and Double Jump.', notes: 'Implemented as +1 air jump.', sources: [w('Double Jump'), S.wikiPatch5] },
  { id: 'radar_enemies', name: 'Radar Module: Enemies', category: 'utility', minLevel: 5, maxStack: 1, basePrice: [200], requires: ['radar'], status: 'implemented',
    description: 'Radar pulses also highlight enemies.', sources: [S.wikiPatch5] },
  { id: 'radar_altars', name: 'Radar Module: Altars', category: 'utility', minLevel: 8, maxStack: 1, basePrice: [300], requires: ['radar'], status: 'implemented',
    description: 'Highlights unactivated altars every 12 seconds.', sources: [S.gzAltars] },
  { id: 'radar_tripmines', name: 'Radar Module: Tripmines', category: 'utility', minLevel: 5, maxStack: 1, basePrice: [null], requires: ['radar'], status: 'implemented',
    description: 'Radar pulses also highlight Tripmines.', sources: [S.wikiPatch5] },
  { id: 'radar_players', name: 'Radar Module: Players', category: 'utility', minLevel: 5, maxStack: 1, basePrice: [null], requires: ['radar'], availability: 'multiplayer', status: 'implemented',
    description: 'Radar pulses also highlight teammates.', sources: [S.jetpunkUpgrades] },
  { id: 'radar_instruments', name: 'Radar Module: Instruments', category: 'utility', minLevel: 15, maxStack: 1, basePrice: [null], requires: ['radar', 'enemy:cadence'], status: 'implemented',
    description: 'Radar pulses also highlight Cadence instruments.', sources: [S.jetpunkUpgrades] },
  { id: 'medal', name: 'Medal', category: 'economy', minLevel: 8, maxStack: 1, basePrice: [null], status: 'planned',
    description: 'Entering collapse spawns a Medal; carrying it to the beacon gives Golden Gifts and the option of an extra temporary curse for more Golden Gifts later. Carrying it gives an extra double jump but disables abilities.', sources: [w('Wanted'), S.wikiPatch5] },
  { id: 'advanced_gravity_coil', name: 'Advanced Gravity Coil', category: 'movement', minLevel: 8, maxStack: 1, basePrice: [600], status: 'implemented',
    description: 'Higher jumps; jump height scales with how long jump is held.', sources: [S.namuUpgrade, S.wikiCasualDiff] },
  { id: 'ice_skates', name: 'Ice Skates', category: 'movement', minLevel: 8, maxStack: 1, basePrice: [null], status: 'implemented',
    description: 'Ice tiles are much less slippery.', sources: [S.wikiTiles] },
  { id: 'fanny_pack', name: 'Fanny Pack', category: 'economy', minLevel: 8, maxStack: 1, basePrice: [300], status: 'implemented',
    description: 'Some tiles turn yellow during collapse; collecting every Golden Gift on one pays a bonus of 2 × gifts on the tile × yield.', sources: [S.wikiPatch5, S.wikiTiles] },
  { id: 'helmet', name: 'Helmet', category: 'defense', minLevel: 8, maxStack: 1, basePrice: [400], status: 'planned',
    description: 'A bump launches you upward with full control (exact trigger under research).', sources: [S.namuUpgrade] },
  { id: 'more_altars', name: 'More Altars', category: 'utility', minLevel: 10, maxStack: 1, basePrice: [600], status: 'implemented',
    description: 'One extra altar per level (cap raised to 6).', sources: [S.gzAltars] },
  { id: 'ninja_belt', name: 'Ninja Belt', category: 'class', minLevel: 10, maxStack: 1, basePrice: [700], status: 'partial',
    description: 'Class-specific: Charger long-jumps out of charges and double jumps mid-charge; Diver gets a powered dive on ALT-ABILITY; Spirit teleports body to spirit and +10s spirit time; Grappler can reel into any surface; Glider jumping no longer cancels gliding; Wanted ALT-ABILITY spends all jumps on a super jump.',
    notes: 'Prisoner unaffected.', sources: [w('Ninja Belt'), S.wikiPatch5] },
  { id: 'larger_grapple_points', name: 'Larger Grapple Points', category: 'movement', minLevel: 10, maxStack: 1, basePrice: [null], requires: ['grapple_points'], status: 'implemented',
    description: 'Grapple Points are larger.', sources: [S.wikiPatch5] },
  { id: 'shark_tail', name: 'Shark Tail', category: 'class', minLevel: 10, maxStack: 1, basePrice: [null], status: 'partial',
    description: 'Class-specific buffs; converts horizontal speed to vertical lift for some classes (e.g. Spirit can enter spirit form mid-air, Charger raises the air platform).',
    sources: [S.wikiPatch5, S.wikiPatch51, w('Spirit')] },
  { id: 'gift_magnet', name: 'Gift Magnet', category: 'utility', minLevel: 15, maxStack: 3, basePrice: [1250, 1750, 2250], status: 'partial', notes: 'Implemented as +1.3 pickup range per stack (no visual pull yet).',
    description: 'Gifts are pulled toward you from further away (pickup range grows per stack).', sources: [S.wikiCasualDiff, S.gzHowTo] },
  { id: 'matrix_tetrahedron', name: 'Matrix Tetrahedron', category: 'movement', minLevel: 15, maxStack: 1, basePrice: [2000], status: 'implemented',
    description: 'Instant top speed and no slipping (removes ice slipperiness and sliding).', sources: [S.wikiCasualDiff, S.gzHowTo, S.wikiTiles] },
  { id: 'sport_shoes', name: 'Sport Shoes', category: 'movement', minLevel: 15, maxStack: 1, basePrice: [1250], status: 'implemented',
    description: '+40% movement speed (+50% for Wanted).', sources: [S.wikiCasualDiff, w('Wanted')] },
  { id: 'shield', name: 'Shield', category: 'defense', minLevel: 15, maxStack: 1, basePrice: [4000], status: 'implemented',
    description: 'Survive one lethal hit. Some sources bypass shields.', notes: 'Solo price 1000.', sources: [{ label: 'Official wiki: Shield', url: 'https://nullscape.miraheze.org/wiki/Shield' }] },
  { id: 'panic_necklace', name: 'Panic Necklace', category: 'defense', minLevel: 18, maxStack: 1, basePrice: [3000], requires: ['shield'], status: 'implemented',
    description: 'When your last shield breaks: 40s of debuff immunity, more speed and +2 pickup range.', sources: [w('Panic Necklace'), S.namuUpgrade] },
  { id: 'miniature_hourglass', name: 'Miniature Hourglass', category: 'class', minLevel: 15, maxStack: 1, basePrice: [null], status: 'partial',
    description: 'Class passive: Charger −50% charge cooldown & +40% air platform; Diver +50% dive pickup range; Spirit statue cannot fall & −50% relocation cooldown; Grappler +40% range; Glider faster recharge.',
    sources: [w('Miniature Hourglass')] },
  { id: 'gift_idol', name: 'Gift Idol', category: 'utility', minLevel: 20, maxStack: 5, basePrice: [3000, 6000, 9000, 12000, 15000], status: 'implemented',
    description: 'Each stack gives a 1% chance, when collecting a gift, to collect all nearby gifts.', sources: [S.wikiPatch5, S.wikiCasualDiff] },
  { id: 'drowned_aegis', name: 'Drowned Ægis', category: 'defense', minLevel: 15, maxStack: 1, basePrice: [null], status: 'implemented',
    description: 'Altar of Protection also grants a one-time Void Shield that saves you from falling into the void.', sources: [S.wikiPatch5, S.gzHowTo] },
  { id: 'adrenaline', name: 'Adrenaline', category: 'movement', minLevel: 3, maxStack: 1, basePrice: [50], availability: 'multiplayer', status: 'planned',
    description: 'Party-only movement upgrade (effect details under research).', sources: [S.namuMain] },
  { id: 'defuse_kit', name: 'Defuse Kit', category: 'defense', minLevel: 5, maxStack: 3, basePrice: [null], status: 'planned',
    description: 'Tripmine-related protection (details under research).', sources: [S.jetpunkUpgrades] },
  { id: 'last_man_standing', name: 'Last Man Standing', category: 'defense', minLevel: 15, maxStack: 1, basePrice: [null], availability: 'multiplayer', status: 'planned',
    description: 'Buff for the last surviving player (details under research).', sources: [S.jetpunkUpgrades] },
  { id: 'subspacial_barrier', name: 'Subspacial Barrier', category: 'defense', minLevel: 15, maxStack: 2, basePrice: [null], status: 'planned',
    description: 'Defensive barrier (details under research).', sources: [S.jetpunkUpgrades] },
  { id: 'orb', name: 'Orb', category: 'utility', minLevel: 1, maxStack: 1, basePrice: [null], status: 'planned',
    description: 'Utility upgrade (details under research).', sources: [S.jetpunkUpgrades] },
  { id: 'blossom', name: 'Blossom', category: 'movement', minLevel: 20, maxStack: 1, basePrice: [null], status: 'planned',
    description: 'Flight-time upgrade; does not stack with other flight upgrades (details under research).', sources: [S.wikiPatch51] },
];

export const UPGRADE_BY_ID = Object.fromEntries(UPGRADES.map((u) => [u.id, u])) as Record<string, UpgradeDef>;

/** Used where the original price is undocumented. */
export const FALLBACK_PRICE = 150;

export function upgradePrice(def: UpgradeDef, stack: number, playerCount: number, difficulty: 'casual' | 'standard' | 'extreme', solo: boolean): number {
  const base = def.basePrice[Math.min(stack, def.basePrice.length - 1)] ?? FALLBACK_PRICE;
  let p = Math.ceil(base * ECONOMY.priceMult * Math.sqrt(Math.max(1, playerCount)));
  // Extreme +15% (not applied solo). Casual uses per-item cheaper prices in the
  // original; only a few are documented, so Casual currently uses Standard prices.
  if (difficulty === 'extreme' && !solo) p = Math.ceil(p * 1.15);
  return p;
}
