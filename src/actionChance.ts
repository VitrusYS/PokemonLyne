// Whether a Pokémon gets to act this turn because of its status: asleep (counter read from the
// game), frozen (20% thaw per turn) or paralyzed (25% full paralysis).
import type { Mon } from './engine';
import { wakeTurns } from './sleep';

/** Moves that work while asleep. */
const SLEEP_MOVES = ['Sleep Talk', 'Snore'];
/** Moves that thaw the user out and are used the same turn. */
const THAW_MOVES = ['Flame Wheel', 'Sacred Fire', 'Flare Blitz', 'Fusion Flare', 'Scald', 'Steam Eruption', 'Burn Up', 'Pyro Ball', 'Scorching Sands'];

export type ActionCue = {
  /** Chance (0–1) that it acts at all this turn. */
  acts: number;
  text: string;
  /** Moves it can still use despite the status. */
  usable?: string[];
};

type Input = Pick<Mon, 'status' | 'sleepTurnsRemaining' | 'ability' | 'moves'> & { nickname?: string; species: string };

/** Undefined when the status doesn't stop the Pokémon (or the sleep counter wasn't read). */
export function actionCue(mon: Input): ActionCue | undefined {
  const moves = (mon.moves ?? []).filter(Boolean);
  if (mon.status === 'slp') {
    const wake = wakeTurns(mon);
    if (wake === undefined || wake <= 1) return undefined;
    const usable = moves.filter((m) => SLEEP_MOVES.includes(m));
    return usable.length
      ? { acts: 1, text: `Asleep this turn · can still use ${usable.join(' or ')}`, usable }
      : { acts: 0, text: "Asleep this turn · can't move" };
  }
  if (mon.status === 'frz') {
    const usable = moves.filter((m) => THAW_MOVES.includes(m));
    return usable.length
      ? { acts: 1, text: `Frozen · thaws itself with ${usable.join(' or ')}`, usable }
      : { acts: 0.2, text: 'Frozen · 20% to thaw and move' };
  }
  if (mon.status === 'par') return { acts: 0.75, text: "Paralyzed · 25% it can't move" };
  return undefined;
}
