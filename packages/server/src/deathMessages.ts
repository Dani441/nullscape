import type { Rng } from '@shared/rng';

/** Original-style death feed lines (our own wording). `{p}` is the player name. */
const LINES: Record<string, string[]> = {
  mart: ['{p} met Mart.', '{p} is not friends with Mart.', 'Mart caught up with {p}.'],
  baby: ['{p} was flattened by Baby.', '{p} stood in the wrong line.'],
  voidbound_baby: ['{p} could not dodge the Voidbound Baby.'],
  bell: ['{p} rang the Bell one too many times.'],
  springer: ['{p} got squashed by Springer.'],
  husk: ['{p} retraced their steps.', 'Husk caught {p}.'],
  destroyer: ["{p} was lasered by a Husk."],
  icbm: ['ICBM disposed of {p}.', 'Warning: ICBM contact. {p} is gone.'],
  flesh: ['{p} was absorbed by Flesh.'],
  operator: ['{p} ran a red light.', 'Operator caught {p} moving.'],
  guardian: ['{p} ate a Guardian volley.'],
  voidbound_guardian: ['{p} ate a Voidbound Guardian volley.'],
  telefragger: ['Telefragger telefragged {p}.', '{p} failed to avoid Telefragger.'],
  kolona: ['{p} lost count.', 'Kolóna struck {p}.'],
  voidbreaker: ['{p} was cut down by Voidbreaker.'],
  cadence: ['{p} broke the rhythm.'],
  sigil: ['{p} was burned by Sigil.'],
  scrapmaw: ['{p} became red mist.', 'Scrapmaw ran over {p}.'],
  tripmine: ['{p} stepped on a Tripmine.'],
  seamine: ['{p} bumped into a Seamine.', '{p} was too close to the blast.'],
  hunk: ['{p} let the timer run out.', 'The Hunk flattened {p}.'],
  void: ['{p} fell into the void.', '{p} was consumed by the void.'],
  void_implosion: ['{p} was imploded.'],
  sorrow: ['{p} melted in the rain.'],
  oblivion: ['{p} lingered over the void.'],
  beacon_mirage: ['{p} entered the wrong beacon.'],
};

export function deathMessage(cause: string, name: string, rng: Rng): string {
  const list = LINES[cause] ?? ['{p} died.'];
  return rng.pick(list).replace('{p}', name);
}
