/**
 * Content reference database types.
 *
 * Every entry records what the ORIGINAL Roblox Nullscape does (paraphrased from
 * public community documentation), where that information came from, and how
 * far this recreation has implemented it. `docs/CONTENT.md` is generated from
 * these records by `npm run docs:content`, so the docs never drift from code.
 */

export type Status =
  /** Behaviour implemented and covered by automated or manual tests. */
  | 'implemented'
  /** Implemented with a documented simplification (see `notes`). */
  | 'partial'
  /** Researched and documented, not yet in the game. */
  | 'planned'
  /** Removed from the original game; documented for reference only. */
  | 'removed';

export type Difficulty = 'casual' | 'standard' | 'extreme';

export interface SourceRef {
  /** Short label, e.g. "Official wiki: ICBM". */
  label: string;
  url: string;
}

export interface ContentBase {
  id: string;
  name: string;
  /** Our own paraphrase of the original behaviour. */
  description: string;
  status: Status;
  /** Implementation notes, simplifications, open questions. */
  notes?: string;
  sources: SourceRef[];
}

export type EnemyId =
  | 'mart' | 'baby' | 'bell' | 'springer' | 'husk' | 'icbm'
  | 'flesh' | 'operator' | 'guardian' | 'telefragger' | 'random'
  | 'kolona' | 'voidbreaker' | 'cadence' | 'sigil' | 'scrapmaw'
  | 'voidbound_baby' | 'voidbound_guardian'
  | 'nil' | 'ponderer';

export interface EnemyDef extends ContentBase {
  id: EnemyId;
  minLevel: number;
  /** Selection cap (how many permanent stacks can be picked). */
  maxStack: number;
  /** Other enemies required before this one can be offered. */
  requires?: Partial<Record<EnemyId, number>>;
  /** True when the original implements this enemy per-client (e.g. Husk, Operator). */
  clientSided?: boolean;
  lethal: 'instant' | 'conditional' | 'nonlethal';
}

export type UpgradeCategory = 'economy' | 'movement' | 'utility' | 'defense' | 'class';

export interface UpgradeDef extends ContentBase {
  minLevel: number;
  maxStack: number;
  category: UpgradeCategory;
  /** Base price per stack (Standard, solo unless noted). Unknown values are null. */
  basePrice: (number | null)[];
  requires?: string[];
  /** Party-size only (2+ players), solo-only etc. */
  availability?: 'any' | 'multiplayer' | 'solo';
}

export interface CurseDef extends ContentBase {
  minLevel: number;
  maxStack: number;
  greater: boolean;
  /** Enemy that must be in the run for this curse to be offered. */
  requiresEnemy?: EnemyId;
  /** Purification priority value where documented. */
  value?: number;
}

export interface AltarDef extends ContentBase {
  minLevel: number;
  echoable: boolean;
}

export type ClassId = 'charger' | 'diver' | 'spirit' | 'grappler' | 'glider' | 'wanted' | 'prisoner';

export interface ClassDef extends ContentBase {
  id: ClassId;
  unlock: { kind: 'free' } | { kind: 'tripcoins'; cost: number } | { kind: 'achievement'; text: string };
  ability: string;
  altAbility: string;
}

export interface ProgressionEventDef extends ContentBase {
  level: number;
  /** Level overrides per difficulty where documented. */
  levelBy?: Partial<Record<Difficulty, number | null>>;
}
