// Outrage, Thrash, Petal Dance and Raging Fury in planned turns (pokeemerald-expansion
// EFFECT_RAMPAGE / MOVE_EFFECT_THRASH, B_RAMPAGE_CANCELLING Gen 5+):
// - The first use that hits locks the user in for 2 or 3 turns in all (random, RNG_RAMPAGE_TURNS).
//   A miss, a block or an immune target sets no lock.
// - The game counts the lock down at the end of every turn (ENDTURN_THRASH). When it runs out the user
//   becomes confused from fatigue (Own Tempo stops it; a Lum or Persim Berry cures it at once).
// - A turn it couldn't move (flinch, full paralysis, confusion self-hit, Taunt…) cancels the lock
//   without confusion; so does a use with no effect (miss, Protect, immunity) unless it was the last turn.
// - Sleep and freeze keep the lock and the count goes on.
import type { Battle, Mon } from './engine';
import { confuse } from './statusActions';

export const RAMPAGE_MOVES = ['Outrage', 'Thrash', 'Petal Dance', 'Raging Fury'];
/** status2 bits 10–11: turns left in the lock (STATUS2_LOCK_CONFUSE). */
const LOCK_BITS = 0xc00;

export type Rampage = {
  move: string;
  /** Turns left in the game's count at the start of the next turn (1 = its last); unknown right after the first use. */
  left?: number;
};

/** The rampage move this Pokémon must use this turn; Live positions read the lock from the game. */
export function lockedRampage(m: Mon): Rampage | undefined {
  if (m.rampage) return m.rampage;
  const bits = (m.volatileStatus ?? 0) & LOCK_BITS;
  if (bits && m.previousMove && RAMPAGE_MOVES.includes(m.previousMove)) return { move: m.previousMove, left: bits >> 10 };
}

/** What a side's rampage move did this turn. */
export type RampageTurn = 'hit' | 'no effect' | 'unable' | 'asleep';

/**
 * After the actions of a turn (before end-of-turn effects): start, count down or end the lock.
 * `used` is the rampage move it chose this turn, or undefined when it used none. Returns event texts.
 */
export function updateRampage(b: Battle, m: Mon, opponent: Mon, used: string | undefined, result: RampageTurn | undefined, endsNow = false): string[] {
  const name = m.nickname || m.species;
  const lock = lockedRampage(m);
  const clear = () => {
    delete m.rampage;
    if (m.volatileStatus !== undefined) m.volatileStatus = (m.volatileStatus & ~LOCK_BITS & ~0x1000) >>> 0;
  };
  if (!lock) {
    if (used && RAMPAGE_MOVES.includes(used) && result === 'hit') {
      m.rampage = { move: used };
      return [`${name} is locked into ${used} for 2 or 3 turns in all (random); it gets confused when it ends.`];
    }
    return [];
  }
  if (result === 'unable') {
    clear();
    return [`${name}'s ${lock.move} stops: it couldn't move this turn (no confusion).`];
  }
  if (result === 'no effect') {
    clear();
    if (lock.left === 1) return [`${name}'s ${lock.move} ends · ${fatigue(b, m, opponent)}.`];
    return lock.left === undefined
      ? [`${name}'s ${lock.move} had no effect and stops · if this was its last turn (1 in 2), it becomes confused instead.`]
      : [`${name}'s ${lock.move} had no effect and stops (no confusion).`];
  }
  if (lock.left === 1) {
    clear();
    return [`${name}'s ${lock.move} ends · ${fatigue(b, m, opponent)}.`];
  }
  if (lock.left === undefined) {
    // 2 or 3 turns in all: after the second turn it ends or goes on, 1 in 2 each. Only the player picks the end.
    if (endsNow) {
      clear();
      return [`${name}'s ${lock.move} ends after two turns (chosen; 50% chance) · ${fatigue(b, m, opponent)}.`];
    }
    m.rampage = { move: lock.move, left: 1 };
    return [`${name}'s ${lock.move} may end now (1 in 2) and leave it confused · assumed it goes on for a third turn.`];
  }
  m.rampage = { move: lock.move, left: lock.left - 1 };
  if (m.volatileStatus !== undefined) m.volatileStatus = ((m.volatileStatus & ~LOCK_BITS) | ((lock.left - 1) << 10)) >>> 0;
  return [`${name} keeps rampaging · ${lock.left - 1} more turn${lock.left - 1 === 1 ? '' : 's'}.`];
}

function fatigue(b: Battle, m: Mon, opponent: Mon): string {
  // The user confuses itself: Safeguard doesn't stop it, the opponent's Unnerve stops its berry.
  const text = confuse(b, m, m, '', opponent);
  return text.startsWith('Confusion failed') ? `no fatigue confusion (${text.replace('Confusion failed: ', '')})` : `confused from fatigue${/cures/.test(text) ? ` · ${text.split(' · ')[1]}` : ''}`;
}
