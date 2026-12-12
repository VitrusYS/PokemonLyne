// Estimates whether a hit seen between two live updates was a critical hit. The game reader does
// not report crits, so a hit counts as one only when the HP lost is clearly above the highest
// normal roll of the move used, worked out on the state before the turn. Anything that makes the
// comparison unreliable (multi-hit or history-dependent moves, self-inflicted damage, confusion)
// skips the check, so the count errs on the low side. Shown with "≈" on the stats page.
import { type Battle, type Mon, clone, damage, generation } from './engine';
import { residualDamage } from './battleEffects';

type Side = 'player' | 'foe';
/** What a Pokémon looked like at the previous update, before this turn's moves. */
export type PreState = {
  pct: number;
  boosts: Mon['boosts'];
  item: string;
  status: string;
  confused: boolean;
};
export type CritInput = {
  battle: Battle;
  /** Side of the Pokémon that attacked. */
  side: Side;
  move: string;
  /** HP points the target lost between the updates. */
  lost: number;
  before: { player: PreState; foe: PreState; weather: string; terrain: string };
};

/** Power depends on things the reader does not report (earlier turns, move order, randomness). */
const UNPREDICTABLE = new Set([
  'Revenge', 'Avalanche', 'Payback', 'Assurance', 'Fury Cutter', 'Rollout', 'Ice Ball', 'Echoed Voice',
  'Rage', 'Round', 'Retaliate', 'Fusion Flare', 'Fusion Bolt', 'Stomping Tantrum', 'Temper Flare',
  'Lash Out', 'Bolt Beak', 'Fishious Rend', 'Pursuit', 'Beat Up', 'Present', 'Magnitude', 'Spit Up',
  'Fling', 'Natural Gift', 'Triple Kick', 'Triple Axel', 'Last Respects', 'Rage Fist', 'Uproar',
  'Fissure', 'Sheer Cold', 'Guillotine', 'Horn Drill', 'Endeavor', 'Final Gambit', 'Psywave',
  'Bide', 'Counter', 'Mirror Coat', 'Metal Burst', 'Future Sight', 'Doom Desire',
]);
/** Moves that cost their user HP, so the user's own HP loss is not all from the other side. */
const SELF_COST = new Set([
  'Substitute', 'Belly Drum', 'Curse', 'Pain Split', 'Explosion', 'Self-Destruct', 'Misty Explosion',
  'Memento', 'Healing Wish', 'Lunar Dance', 'Final Gambit', 'Clangorous Soul', 'Fillet Away',
  'Steel Beam', 'Chloroblast', 'Destiny Bond', 'Perish Song',
]);
/** Attacker traits that change damage in ways the calculator cannot see from one snapshot. */
const ATTACKER_SKIP_ABILITIES = new Set(['Analytic', 'Stakeout', 'Parental Bond', 'Rough Skin', 'Iron Barbs']);
const ATTACKER_SKIP_ITEMS = new Set(['Metronome', 'Rocky Helmet']);

const toId = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const moveData = (mode: string, name: string): any => generation(mode).moves.get(toId(name));
const costsUser = (mode: string, name?: string) => {
  if (!name) return false;
  if (SELF_COST.has(name)) return true;
  const data = moveData(mode, name);
  return !!(data?.recoil || data?.hasCrashDamage || data?.mindBlownRecoil || data?.struggleRecoil);
};
const activeOf = (b: Battle, side: Side) => (side === 'player' ? b.team[b.active] : b.foes[b.opponent]);
const restore = (mon: Mon, pre: PreState): Mon => ({ ...mon, hp: pre.pct, boosts: { ...pre.boosts }, item: pre.item, status: pre.status });
/** The same position with screens on the target's side removed: crits ignore them anyway. */
const withoutScreens = (b: Battle, target: Side): Battle => {
  const key = target === 'player' ? 'playerSide' : 'foeSide';
  const { isReflect, isLightScreen, isAuroraVeil, ...rest } = b[key] ?? {};
  return { ...b, [key]: rest };
};

/**
 * Highest normal (non-crit) damage of the move in the position before the turn, in HP points,
 * plus the most end-of-turn damage the target could have taken. Undefined when not reliable.
 */
export function normalCeiling(input: CritInput): number | undefined {
  const { battle, side, move, before } = input;
  const target: Side = side === 'player' ? 'foe' : 'player';
  if (battle.mode !== 'rnb' || battle.doubles || UNPREDICTABLE.has(move)) return undefined;
  const data = moveData(battle.mode, move);
  if (!data || data.category === 'Status' || data.multihit) return undefined;
  const attacker = activeOf(battle, side), defender = activeOf(battle, target);
  if (!attacker || !defender) return undefined;
  if (ATTACKER_SKIP_ABILITIES.has(attacker.ability) || ATTACKER_SKIP_ITEMS.has(before[side].item)) return undefined;
  if (before[target].confused || costsUser(battle.mode, defender.previousMove)) return undefined;
  if (['Life Orb', 'Shell Bell'].includes(before[target].item)) return undefined;
  const base = clone(withoutScreens(battle, target));
  base.team[base.active] = restore(base.team[base.active], before.player);
  base.foes[base.opponent] = restore(base.foes[base.opponent], before.foe);
  // Weather or terrain may have changed during the turn; take the higher of both.
  const positions = [base];
  if (before.weather !== battle.weather || before.terrain !== battle.terrain)
    positions.push({ ...base, weather: before.weather, terrain: before.terrain });
  let ceiling = 0;
  for (const position of positions) {
    const result = damage(position, side, move, false);
    if (result.error || result.category === 'Manual' || (result.hits ?? 1) > 1) return undefined;
    ceiling = Math.max(ceiling, result.max);
  }
  if (!ceiling) return undefined;
  let residual = 0;
  try {
    // A status or weather that started this turn already hurts at the end of it.
    const after = clone(base);
    after.weather = battle.weather;
    const now = activeOf(after, target);
    now.status = defender.status;
    now.toxicCounter = defender.toxicCounter;
    for (const position of [base, after]) residual = Math.max(residual, residualDamage(position, target).max);
  } catch {
    return undefined;
  }
  return ceiling + residual;
}

/** True when the HP lost is above anything a normal hit plus end-of-turn damage could do. */
export function looksLikeCrit(input: CritInput): boolean {
  if (input.lost <= 0) return false;
  try {
    const ceiling = normalCeiling(input);
    // One point of slack for percentage rounding in the reader.
    return ceiling !== undefined && input.lost > ceiling + 1;
  } catch {
    return false;
  }
}
