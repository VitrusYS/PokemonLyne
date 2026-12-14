// Chances that decide whether a Pokémon acts, for planned turns. Nothing here is assumed: a
// planned turn keeps the status going until its end is guaranteed, unless the player picks
// the outcome. Run & Bun follows Gen 8 for these (Mechanic Changes: "assume Generation 8").
import type { Mon } from './engine';
import { CONFUSION_SELF_HIT, snapOutChance } from './actionChance';

/** Sleep counter set by a sleep move (expansion, Gen 5+): 2–4, one less per attempt to move; it wakes and acts at 0. */
const SLEEP_COUNTERS = [2, 3, 4];
export const THAW_CHANCE = 0.2;
export const FULL_PARA_CHANCE = 0.25;
export const INFATUATION_CHANCE = 0.5;
export { CONFUSION_SELF_HIT };

/** What the player chose for this turn's chances; anything left out keeps the status going. */
export type Assume = {
  wake?: boolean;
  thaw?: boolean;
  snapOut?: boolean;
  selfHit?: boolean;
  fullPara?: boolean;
  infatuated?: boolean;
};
export const ASSUME_KEYS = ['wake', 'thaw', 'snapOut', 'selfHit', 'fullPara', 'infatuated'] as const;

export type SleepOdds = {
  /** Chance (0–1) it wakes up on this attempt to move. */
  wake: number;
  /** It wakes this turn for sure. */
  certain: boolean;
  /** At most this many more turns asleep, counting this one (0 when it surely wakes now). */
  maxLeft: number;
  /** The counter was read from the game, so the wake turn is exact. */
  known: boolean;
};

/** Sleep odds for this attempt to move; undefined when it isn't asleep. */
export function sleepOdds(mon: Pick<Mon, 'status' | 'sleepTurnsRemaining' | 'sleepTurnsElapsed' | 'ability'>): SleepOdds | undefined {
  if (mon.status !== 'slp') return undefined;
  const step = mon.ability === 'Early Bird' ? 2 : 1;
  if (mon.sleepTurnsRemaining !== undefined) {
    const attempts = Math.max(1, Math.ceil(mon.sleepTurnsRemaining / step));
    return { wake: attempts === 1 ? 1 : 0, certain: attempts === 1, maxLeft: attempts - 1, known: true };
  }
  // Unknown counter: which starting counters are still possible after the attempts already spent asleep.
  const tried = mon.sleepTurnsElapsed ?? 0;
  const wakesOn = SLEEP_COUNTERS.map((n) => Math.ceil(n / step)).filter((k) => k > tried);
  if (!wakesOn.length) return { wake: 1, certain: true, maxLeft: 0, known: false };
  const now = wakesOn.filter((k) => k === tried + 1).length / wakesOn.length;
  return { wake: now, certain: now === 1, maxLeft: Math.max(...wakesOn) - tried - 1, known: false };
}

/** Confusion odds for this attempt; undefined when it isn't confused. */
export function confusionOdds(mon: Pick<Mon, 'volatileStatus' | 'confusionTurnsElapsed'>, counter: number) {
  if (counter > 0) return { snapOut: counter === 1 ? 1 : 0, certain: counter === 1, maxLeft: counter - 1, known: true };
  if (mon.confusionTurnsElapsed === undefined) return undefined;
  const snap = snapOutChance(mon.confusionTurnsElapsed);
  return { snapOut: snap, certain: snap >= 1, maxLeft: Math.max(0, 4 - mon.confusionTurnsElapsed), known: false };
}

export const pct = (p: number) => `${Math.round(p * 100)}%`;
