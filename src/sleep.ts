import type { Mon } from './engine';
import { moveEffects } from './moveEffects';

/**
 * How many of its own turns a sleeping Pokémon has left: 1 means it wakes and moves on its next
 * turn. The game lowers the counter by one per attempted action (two with Early Bird) and the
 * Pokémon wakes when it reaches zero. Undefined when the counter wasn't read.
 */
export function wakeTurns(mon: Pick<Mon, 'status' | 'sleepTurnsRemaining' | 'ability'>): number | undefined {
  if (mon.status !== 'slp' || mon.sleepTurnsRemaining === undefined) return undefined;
  const step = mon.ability === 'Early Bird' ? 2 : 1;
  return Math.max(1, Math.ceil(mon.sleepTurnsRemaining / step));
}

/** Badge text for a sleeping Pokémon: the exact wake turn when known, else the turns slept. */
export function sleepText(mon: Pick<Mon, 'status' | 'sleepTurnsRemaining' | 'sleepTurnsElapsed' | 'ability'>): string {
  const wake = wakeTurns(mon);
  if (wake === 1) return 'Asleep · wakes next turn';
  if (wake !== undefined) return `Asleep · wakes in ${wake} turns`;
  return 'Asleep' + (mon.sleepTurnsElapsed !== undefined ? ' · turn ' + (mon.sleepTurnsElapsed + 1) : '');
}

/** Moves Sleep Talk can call: the user's other moves, minus charging moves and the ones it can't call. */
export function sleepTalkMoves(mon: Pick<Mon, 'moves'>): string[] {
  return [...new Set(mon.moves.filter((m) => m && !moveEffects(m)?.flags?.nosleeptalk))];
}
