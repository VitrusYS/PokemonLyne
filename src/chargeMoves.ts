// Two-turn moves in planned turns. The first turn the user charges (Solar Beam, Skull Bash…) or
// goes out of reach (Fly, Dig, Dive, Bounce, Phantom Force, Shadow Force); the next turn it must
// use the move, without spending PP. Power Herb, or sun for Solar Beam/Blade, skip the charge.
import type { Battle, Mon } from './engine';
import { moveEffects } from './moveEffects';

type Where = 'sky' | 'underground' | 'underwater' | 'vanished';
const OUT_OF_REACH: Record<string, Where> = {
  Fly: 'sky', Bounce: 'sky', Dig: 'underground', Dive: 'underwater', 'Phantom Force': 'vanished', 'Shadow Force': 'vanished',
};
const WHERE_TEXT: Record<Where, string> = {
  sky: 'up in the sky', underground: 'underground', underwater: 'underwater', vanished: 'out of sight',
};
/** Moves that still reach a Pokémon out of reach; the number is the power multiplier. */
const REACHES: Record<Where, Record<string, number>> = {
  sky: { Gust: 2, Twister: 2, Thunder: 1, Hurricane: 1, 'Sky Uppercut': 1, 'Smack Down': 1, 'Thousand Arrows': 1 },
  underground: { Earthquake: 2, Magnitude: 2, Fissure: 1 },
  underwater: { Surf: 2, Whirlpool: 2 },
  vanished: {},
};
const CHARGE_TEXT: Record<string, string> = {
  'Solar Beam': 'absorbs light', 'Solar Blade': 'absorbs light', 'Skull Bash': 'tucks in its head',
  'Razor Wind': 'whips up a whirlwind', 'Sky Attack': 'is cloaked in a harsh light',
  'Freeze Shock': 'is cloaked in a freezing light', 'Ice Burn': 'is cloaked in freezing air',
  'Meteor Beam': 'is overflowing with space power', Geomancy: 'is absorbing power',
  Fly: 'flies up high', Bounce: 'springs up', Dig: 'digs underground', Dive: 'dives underwater',
  'Phantom Force': 'vanishes instantly', 'Shadow Force': 'vanishes instantly',
};
/** Stat raised on the charging turn. */
const CHARGE_BOOST: Record<string, Record<string, number>> = { 'Skull Bash': { def: 1 }, 'Meteor Beam': { spa: 1 } };
/** Targets that mean the move aims at the other Pokémon (a Pokémon out of reach avoids those). */
const AIMED = ['normal', 'any', 'adjacentFoe', 'allAdjacentFoes', 'allAdjacent', 'randomNormal'];
const MULTI_TURN_BIT = 0x1000;

/** Sky Drop also carries the target along; it isn't planned as a two-turn move here. */
export const isChargeMove = (move: string) => move !== 'Sky Drop' && !!moveEffects(move)?.flags?.charge;

/** The two-turn move this Pokémon will release on its next action; Live positions read it from the game. */
export function chargingOf(m: Mon): string | undefined {
  if (m.chargingMove) return m.chargingMove;
  const bits = m.volatileStatus ?? 0;
  // The game sets the multi-turn bit during the charge; rampages and Uproar have their own bits.
  if (bits & MULTI_TURN_BIT && !(bits & 0xc70) && m.previousMove && isChargeMove(m.previousMove)) return m.previousMove;
}

/** Why the charging turn is skipped, or undefined. */
export function skipsCharge(b: Battle, m: Mon, move: string): string | undefined {
  if (m.item === 'Power Herb' && !m.itemSuppressed && m.ability !== 'Klutz' && !m.embargoTurnsRemaining) return 'Power Herb';
  const sun = /sun/i.test(b.weather || '') && !(m.item === 'Utility Umbrella' && m.ability !== 'Klutz');
  if (sun && ['Solar Beam', 'Solar Blade'].includes(move)) return 'sunlight';
}

/** Where a Pokémon is during a Fly, Dig, Dive, Bounce, Phantom Force or Shadow Force turn. */
export function outOfReach(m: Mon): Where | undefined {
  const move = chargingOf(m);
  return move ? OUT_OF_REACH[move] : undefined;
}

/**
 * Whether `move` reaches `defender` while it is out of reach: `misses` with the reason, or the power
 * multiplier (Gust into Fly, Earthquake into Dig, Surf into Dive). No Guard on either side hits.
 */
export function reachCheck(attacker: Mon, defender: Mon, move: string): { misses?: string; factor?: number } {
  const where = outOfReach(defender);
  if (!where) return {};
  const aimed = AIMED.includes(moveEffects(move)?.target ?? 'normal');
  if (!aimed || [attacker.ability, defender.ability].includes('No Guard')) return {};
  const factor = REACHES[where][move];
  if (factor) return { factor };
  return { misses: `${defender.nickname || defender.species} is ${WHERE_TEXT[where]}` };
}

export const chargeText = (move: string) => CHARGE_TEXT[move] ?? 'is charging';
export const chargeBoost = (move: string) => CHARGE_BOOST[move];

/** Ends the charge: the move was released or interrupted. */
export function endCharge(m: Mon) {
  delete m.chargingMove;
  if (m.volatileStatus !== undefined) m.volatileStatus = (m.volatileStatus & ~MULTI_TURN_BIT) >>> 0;
}
