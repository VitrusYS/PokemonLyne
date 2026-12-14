// Rollout and Ice Ball in planned turns (expansion EFFECT_ROLLOUT): the user is locked into the move
// for 5 turns; its power doubles with each hit in a row (30, 60, 120, 240, 480) and doubles again
// after Defense Curl. A miss, a block or any turn it doesn't hit ends the streak.
import type { Mon } from './engine';

export const ROLLING_MOVES = ['Rollout', 'Ice Ball'];

/** Power factor for this use: 2 per earlier hit in the streak, ×2 after Defense Curl. */
export function rolloutFactor(m: Mon, move: string): number {
  if (!ROLLING_MOVES.includes(move)) return 1;
  const count = m.rollout?.move === move ? m.rollout.count : 0;
  return 2 ** count * (m.defenseCurl ? 2 : 1);
}

/** The rolling move the Pokémon must use this turn, if it is in a streak. */
export function lockedRollout(m: Mon): string | undefined {
  return m.rollout && m.rollout.count > 0 && m.rollout.count < 5 ? m.rollout.move : undefined;
}

/** After the actions of a turn: count a hit, or end the streak when the move didn't hit. */
export function updateRollout(m: Mon, used: string | undefined, hit: boolean) {
  if (!used || !hit) {
    delete m.rollout;
    return;
  }
  const count = (m.rollout?.move === used ? m.rollout.count : 0) + 1;
  if (count >= 5) delete m.rollout;
  else m.rollout = { move: used, count };
}
