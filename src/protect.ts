import type { Battle, Mon } from './engine';
import { moveEffects } from './moveEffects';
import { applyBoosts, inflict, statusBlocked } from './statusActions';
import { makesContact, type TurnTools } from './turnSteps';
import type { TurnAction, TurnSide } from './turns';

/** Moves that shield their user for the rest of the turn; Detect works like Protect. */
export type Guard =
  | 'Protect' | "King's Shield" | 'Spiky Shield' | 'Baneful Bunker' | 'Obstruct' | 'Endure'
  | 'Quick Guard' | 'Wide Guard' | 'Crafty Shield' | 'Mat Block';
/** Guards that only stop some moves. They never fail for being used twice in a row. */
const PARTIAL_GUARDS: Guard[] = ['Quick Guard', 'Wide Guard', 'Crafty Shield', 'Mat Block'];
const GUARDS: Guard[] = ['Protect', "King's Shield", 'Spiky Shield', 'Baneful Bunker', 'Obstruct', 'Endure', ...PARTIAL_GUARDS];
/** Every move that shares the "used in a row" counter (Quick Guard and Wide Guard add to it). */
export const PROTECT_MOVES = ['Protect', "King's Shield", 'Spiky Shield', 'Baneful Bunker', 'Obstruct', 'Endure', 'Detect', 'Quick Guard', 'Wide Guard'];
/** Whether using this move right after a successful protecting move may fail. */
export const mayFailInARow = (move: string) => {
  const guard = guardOf(move);
  return !!guard && !PARTIAL_GUARDS.includes(guard);
};
const SPREAD_TARGETS = ['allAdjacent', 'allAdjacentFoes'];
const TARGETED = ['normal', 'any', 'adjacentFoe', 'allAdjacent', 'allAdjacentFoes', 'randomNormal'];

export const guardOf = (move: string): Guard | undefined =>
  move === 'Detect' ? 'Protect' : GUARDS.find((g) => g === move);

/**
 * How many protecting moves in a row worked before this one. The planner keeps its own count;
 * a Pokémon read from the game only tells whether its last move (and the one before) was Protect.
 */
export function protectStreak(m: Mon): number {
  if (!m.previousMove || !PROTECT_MOVES.includes(m.previousMove)) return 0;
  return m.protectStreak ?? (m.protectPreviousTwo ? 2 : 1);
}

/** Crash damage when the move hits nothing (half the user's max HP). */
export const CRASH_MOVES = ['Jump Kick', 'High Jump Kick', 'Axe Kick', 'Supercell Slam'];

/**
 * Uses a protecting move. It fails when its user moves last, and may fail when it follows
 * another one that worked (the planner offers both outcomes; without a choice it works).
 */
export function useGuard(
  t: TurnTools,
  side: TurnSide,
  a: TurnAction,
  streak: number,
  movesLast: boolean,
  firstTurn = true,
): { guard?: Guard; text: string } {
  const own = t.mon(side);
  const guard = guardOf(a.move)!;
  const label = `${t.name(side)} uses ${a.move}`;
  if (movesLast) {
    own.protectStreak = 0;
    return { text: `${label} · it fails: it moved last` };
  }
  if (PARTIAL_GUARDS.includes(guard)) {
    if (guard === 'Mat Block' && !firstTurn) {
      own.protectStreak = 0;
      return { text: `${label} · it fails: it only works on the first turn after coming in` };
    }
    own.protectStreak = PROTECT_MOVES.includes(guard) ? streak + 1 : 0;
    const blocks: Record<string, string> = {
      'Quick Guard': 'moves with raised priority',
      'Wide Guard': 'moves that hit more than one Pokémon',
      'Crafty Shield': 'status moves',
      'Mat Block': 'damaging moves',
    };
    return { guard, text: `${label} · it blocks ${blocks[guard]} this turn` };
  }
  if (streak > 0 && a.protect === 'fails') {
    own.protectStreak = 0;
    return { text: `${label} · it fails: used again right after ${own.previousMove ?? 'a protecting move'}` };
  }
  own.protectStreak = streak + 1;
  const odds = streak > 0 && a.protect === undefined ? ' · it may fail when used twice in a row; assumed it works' : '';
  return {
    guard,
    text: guard === 'Endure' ? `${label} · it will hold on with at least 1 HP this turn${odds}` : `${label} · it protects itself${odds}`,
  };
}

/**
 * Whether the guard stops this move. King's Shield and Obstruct let status moves through; Quick
 * Guard stops moves with raised priority, Wide Guard spread moves, Crafty Shield status moves and
 * Mat Block damaging moves.
 */
export function guardBlocks(b: Battle, guard: Guard | undefined, attacker: Mon, move: string, priority = 0): boolean {
  if (!guard || guard === 'Endure') return false;
  const effect = moveEffects(move);
  if (guard === 'Crafty Shield')
    return effect?.category === 'Status' && TARGETED.includes(String(effect.target));
  if (!effect?.flags?.protect) return false;
  if (attacker.ability === 'Unseen Fist' && makesContact(b, attacker, move)) return false;
  if (guard === 'Quick Guard') return priority > 0;
  if (guard === 'Wide Guard') return SPREAD_TARGETS.includes(String(effect.target));
  if (guard === 'Mat Block') return effect.category !== 'Status';
  if ((guard === "King's Shield" || guard === 'Obstruct') && effect.category === 'Status') return false;
  return true;
}

/** A blocked move: crash damage, and what the shield does to an attacker that touched it. */
export function blockedMove(b: Battle, t: TurnTools, side: TurnSide, move: string, guard: Guard): string[] {
  const target: TurnSide = side === 'player' ? 'foe' : 'player';
  const attacker = t.mon(side),
    defender = t.mon(target);
  const events = [`${t.name(side)} uses ${move} · ${t.name(target)} protected itself`];
  const lose = (fraction: number, why: string) => {
    if (attacker.ability === 'Magic Guard') return;
    const before = t.hp(side);
    const after = Math.max(0, before - Math.max(1, Math.floor(t.maxHP(side) * fraction)));
    t.setHP(side, after);
    events.push(`${t.name(side)} · ${why}: ${t.hpText(side, before, after)}${after ? '' : ' · fainted'}`);
  };
  // The shield's contact effect comes first, then the crash (expansion MOVEEND_PROTECT_LIKE_EFFECT before
  // the crash damage); a user that fainted from the shield doesn't crash.
  if (makesContact(b, attacker, move)) {
    const attackerSide = side === 'player' ? 'playerSide' : 'foeSide';
    if (guard === 'Spiky Shield') lose(1 / 8, 'hurt by Spiky Shield');
    else if (guard === 'Baneful Bunker') {
      const why = statusBlocked(b, defender, attacker, 'psn', '');
      if (!why) events.push(inflict(attacker, 'psn', defender, b));
    } else if (guard === "King's Shield") events.push(...applyBoosts(b, attacker, defender, { atk: -1 }, true, attackerSide));
    else if (guard === 'Obstruct') events.push(...applyBoosts(b, attacker, defender, { def: -2 }, true, attackerSide));
  }
  if (CRASH_MOVES.includes(move) && t.hp(side) > 0) lose(1 / 2, 'crashes');
  return events;
}
