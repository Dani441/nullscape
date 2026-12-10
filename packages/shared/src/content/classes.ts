import type { ClassDef, ClassId } from './types';
import { S } from './sources';

const w = (page: string) => ({ label: `Official wiki: ${page}`, url: `https://nullscape.wiki/${page}` });

export const CLASSES: ClassDef[] = [
  { id: 'charger', name: 'Charger', unlock: { kind: 'free' }, status: 'implemented',
    ability: 'Hold to charge forward along the ground (destroys Tripmines at the cost of a longer cooldown). Used in the air: quick drop.',
    altAbility: 'Hold while charging to ride a temporary white air platform (~1s, 1.4s with Miniature Hourglass).',
    description: 'Free dash class. Fast in straight lines, hard to turn while charging.',
    sources: [S.wikiClasses, S.namuClass, S.tvtropes] },
  { id: 'diver', name: 'Diver', unlock: { kind: 'free' }, status: 'implemented',
    ability: 'Dive forward, once per airtime (restored on landing, jump pads and grapple points). Jump once out of a dive in mid-air for a little extra height and speed. Jumping as you land from a dive while holding forward bounces you on; holding back stops you. Diving into a wall bonks you: limited movement until you land.',
    altAbility: 'With Ninja Belt: speed-scaled powered dive.',
    description: 'Free launch class with an enlarged gift pickup range while diving.',
    notes: 'Dive speed 1.85× sprint (powered: 2.5×, scaling with speed upgrades), 0.8× gravity while diving — tuned. Bonk only triggers on a real wall ahead.',
    sources: [S.namuClass, S.gzHowTo, w('Ninja_Belt')] },
  { id: 'spirit', name: 'Spirit', unlock: { kind: 'tripcoins', cost: 1400 }, status: 'implemented',
    ability: 'Leave your body as a stone statue (immune to hazards) and roam as a faster, higher-jumping spirit while a meter drains. Press again (or run out) to return. Brief invulnerability on return.',
    altAbility: 'Fling: returning pulls you toward your body with momentum.',
    description: 'Pickup range grows with distance from the body. Cannot enter spirit form mid-air without Shark Tail. Operator can still kill spirits.',
    sources: [w('Spirit'), S.wikiClasses, S.namuClass] },
  { id: 'grappler', name: 'Grappler', unlock: { kind: 'tripcoins', cost: 1800 }, status: 'implemented',
    ability: 'Fire a grappling hook at grapple-able objects (jump pads, Grapple Points, Bell, Springer); press again to release.',
    altAbility: 'Hold to reel in (0.75s cooldown after reeling). With Ninja Belt: reel into any surface.',
    description: 'Swing-based mobility class.',
    sources: [S.wikiClasses, S.wikiPatch51, S.gzHowTo] },
  { id: 'glider', name: 'Glider', unlock: { kind: 'tripcoins', cost: 2000 }, status: 'implemented',
    ability: 'Toggle a glider: slow descent with strong air travel, limited by a recharging meter. Jumping cancels the glide (not with Ninja Belt).',
    altAbility: '—',
    description: 'Aerial class.', sources: [S.gzHowTo, S.namuClass, S.wikiPatch51] },
  { id: 'wanted', name: 'Wanted', unlock: { kind: 'achievement', text: 'Complete 25 levels on Standard' }, status: 'implemented',
    ability: 'Stops you running (no mobility ability).', altAbility: 'With Ninja Belt: spend every air jump on one super jump.',
    description: 'Base speed buff; Double Jump, Pocket Bell, Medal and Highrise give 2 jumps instead of 1; Sport Shoes +50% instead of +40%.',
    sources: [w('Wanted'), S.gzHowTo] },
  { id: 'prisoner', name: 'Prisoner', unlock: { kind: 'achievement', text: 'Complete 25 levels on Extreme' }, status: 'implemented',
    ability: 'None.', altAbility: 'None.',
    description: 'No abilities and cannot buy upgrades, but earns 25% more. Kolóna never targets Prisoner.',
    sources: [S.gzHowTo, S.tvtropes] },
];

export const CLASS_BY_ID = Object.fromEntries(CLASSES.map((c) => [c.id, c])) as Record<ClassId, ClassDef>;
