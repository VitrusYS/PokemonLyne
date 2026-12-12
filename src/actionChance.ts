// Whether a Pokémon gets to act this turn because of its status: recharging (Hyper Beam and
// friends), asleep (counter read from the game), frozen (20% thaw per turn), confused (1 in 3
// self-hit), paralyzed (25% full paralysis), infatuated (50%) or loafing (Truant, the turn after
// it used a move). Several effects multiply.
import type { Mon } from './engine';
import { wakeTurns } from './sleep';

/** Moves that work while asleep. */
const SLEEP_MOVES = ['Sleep Talk', 'Snore'];
/** Moves that thaw the user out and are used the same turn. */
const THAW_MOVES = ['Flame Wheel', 'Sacred Fire', 'Flare Blitz', 'Fusion Flare', 'Scald', 'Steam Eruption', 'Burn Up', 'Pyro Ball', 'Scorching Sands'];
/** Raw status2 bits from the game. */
export const CONFUSION_BITS = 0x7;
export const INFATUATION_BITS = 0xf0000;
const RECHARGE_BIT = 0x400000;
const RAMPAGE_BITS = 0xc00;
export const UPROAR_BITS = 0x70;
const BIDE_BITS = 0x300;
/** Two-turn moves, Rollout, rampages, Uproar and Bide: the move repeats without a choice. */
const MULTI_TURN_BIT = 0x1000;
/** The game hits itself when Random16() % 3 == 0. */
export const CONFUSION_SELF_HIT = 21846 / 65536;

export type ActionCue = {
  /** Chance (0–1) that it acts at all this turn. */
  acts: number;
  text: string;
  /** Moves it can still use despite the status. */
  usable?: string[];
  /** It doesn't pick a move this turn (recharging, or locked into a move). */
  noChoice?: boolean;
};

type Input = Pick<Mon, 'status' | 'sleepTurnsRemaining' | 'ability' | 'moves' | 'volatileStatus' | 'confusionTurnsRemaining' | 'confusionTurnsElapsed' | 'previousMove' | 'firstTurn'> & {
  nickname?: string;
  species: string;
};
type Options = {
  /** Lowest and highest confusion self-hit damage in HP, when it can be calculated. */
  selfHit?: [number, number];
};

/** Confusion turns left, from the decoded counter or the raw bits of older feeds. */
export const confusionTurns = (mon: Pick<Mon, 'volatileStatus' | 'confusionTurnsRemaining'>) =>
  mon.confusionTurnsRemaining ?? (mon.volatileStatus ?? 0) & CONFUSION_BITS;

/** Confused at all, including a confusion whose counter wasn't read (inflicted in a planned turn). */
export const isConfused = (mon: Pick<Mon, 'volatileStatus' | 'confusionTurnsRemaining' | 'confusionTurnsElapsed'>) =>
  confusionTurns(mon) > 0 || mon.confusionTurnsElapsed !== undefined;

/**
 * Chance that a confusion with an unread counter ends on this action. The game draws the counter
 * from 2–5 and lowers it before each action, so the first action is always confused and the
 * fifth never is: after `elapsed` confused actions the chance is 1 in (5 − elapsed).
 */
export const snapOutChance = (elapsed: number) => (elapsed < 1 ? 0 : 1 / (5 - Math.min(4, elapsed)));

/** Undefined when nothing stops the Pokémon (or the sleep counter wasn't read). */
export function actionCue(mon: Input, options: Options = {}): ActionCue | undefined {
  const moves = (mon.moves ?? []).filter(Boolean);
  const bits = mon.volatileStatus ?? 0;
  if (bits & RECHARGE_BIT) return { acts: 0, text: "Must recharge · can't move", noChoice: true };
  if (loafs(mon)) return { acts: 0, text: "Loafing around this turn · can't move", noChoice: true };
  let acts = 1;
  const parts: string[] = [];
  let usable: string[] | undefined;
  const locked = lockedMove(mon);
  if (locked) {
    parts.push(locked.text);
    if (locked.move) usable = [locked.move];
  }
  if (mon.status === 'slp') {
    const wake = wakeTurns(mon);
    if (wake !== undefined && wake > 1) {
      usable = moves.filter((m) => SLEEP_MOVES.includes(m));
      if (!usable.length) return { acts: 0, text: "Asleep this turn · can't move" };
      parts.push(`Asleep this turn · can still use ${usable.join(' or ')}`);
    }
  }
  if (mon.status === 'frz') {
    usable = moves.filter((m) => THAW_MOVES.includes(m));
    if (usable.length) parts.push(`Frozen · thaws itself with ${usable.join(' or ')}`);
    else {
      usable = undefined;
      acts *= 0.2;
      parts.push('Frozen · 20% to thaw and move');
    }
  }
  if (mon.status === 'par') {
    acts *= 0.75;
    parts.push("Paralyzed · 25% it can't move");
  }
  const confusion = confusionTurns(mon);
  const [low, high] = options.selfHit ?? [];
  const damage = low === undefined ? '' : ` (${low === high ? low : `${low}–${high}`} HP)`;
  if (confusion === 1) parts.push('Snaps out of confusion this turn');
  else if (confusion > 1) {
    acts *= 1 - CONFUSION_SELF_HIT;
    parts.push(`Confused · 33% it hits itself${damage}`);
  } else if (mon.confusionTurnsElapsed !== undefined) {
    const snap = snapOutChance(mon.confusionTurnsElapsed);
    if (snap >= 1) parts.push('Snaps out of confusion this turn');
    else {
      acts *= 1 - (1 - snap) * CONFUSION_SELF_HIT;
      parts.push(`Confused${snap ? ` · ${Math.round(snap * 100)}% it snaps out` : ''} · 33% it hits itself${damage}`);
    }
  }
  if (bits & INFATUATION_BITS) {
    acts *= 0.5;
    parts.push("Infatuated · 50% it can't move");
  }
  if (!parts.length) return undefined;
  return { acts, text: parts.join('; '), ...(usable?.length ? { usable } : {}), ...(locked ? { noChoice: true } : {}) };
}

/**
 * Truant acts and loafs on alternate turns. The game reports the move used last turn only when it
 * saw that move's PP drop, so a known last move means it acted and loafs now. After a loafing turn
 * the last move is unknown, so there is no cue then rather than a guess.
 */
function loafs(mon: Input) {
  return mon.ability === 'Truant' && mon.firstTurn === false && !!mon.previousMove;
}

/** The move repeats on its own this turn; the move name only where the game's last move is it. */
function lockedMove(mon: Input): { text: string; move?: string } | undefined {
  const bits = mon.volatileStatus ?? 0;
  if (!(bits & (MULTI_TURN_BIT | RAMPAGE_BITS | UPROAR_BITS | BIDE_BITS))) return undefined;
  const last = mon.previousMove && (mon.moves ?? []).includes(mon.previousMove) ? mon.previousMove : undefined;
  if (bits & RAMPAGE_BITS) return { text: `Rampaging · keeps using ${last ?? 'its move'}`, move: last };
  if (bits & UPROAR_BITS) return { text: 'Uproar · keeps using Uproar', move: 'Uproar' };
  if (bits & BIDE_BITS) return { text: 'Bide · storing energy', move: 'Bide' };
  return { text: 'Locked into its move this turn' };
}
