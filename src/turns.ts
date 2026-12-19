import { chanceText, switchInPrediction } from './switchInAi';
import { type DamageMode, hitsForRoll, rollFor } from './damageMode';
import { failsBefore, FUTURE_MOVES, hitChoices, MULTI_HIT_ODDS, scheduleFuture } from './moveExtras';
import { ACUPRESSURE_STATS, acupressure, applyBoosts, statusAction } from './statusActions';
import { CALLING_MOVES, instructFails, meFirstCopy, resolveCall } from './callMoves';
import { sleepTalkMoves, wakeTurns } from './sleep';
import { applyActivation, confusionCount, confusionDamageRolls, countUnknownConfusion, loafsThisTurn, MUST_RECHARGE, setConfusion } from './activation';
import { ASSUME_KEYS, critOdds, confusionOdds, CONFUSION_SELF_HIT, FULL_PARA_CHANCE, INFATUATION_CHANCE, pct, sleepOdds, THAW_CHANCE, type Assume } from './chanceOdds';
import { INFATUATION_BITS } from './actionChance';
import { moveEffects, secondaryEffects } from './moveEffects';
import { resolveEndTurn } from './endTurn';
import { turnTools, switchOut, afterHit, catchPrey } from './turnSteps';
import { absorbMove, aimsAtFoe, DANCE_MOVES, MOLD_BREAKERS, unburden } from './abilityTriggers';
import { turnOrder } from './turnOrder';
import { turnMoveSteps } from './turnMoveSteps';
import { splitHits } from './multiHit';
import { damageSubstitute, hitsSubstitute } from './substitute';
import { typeFactor, whiteHerb } from './heldItems';
import { breakScreens, SCREEN_BREAKERS } from './fieldMoves';
import { lockedRollout, rolloutFactor, ROLLING_MOVES, updateRollout } from './rolloutMoves';
import { lockedRampage, updateRampage, type RampageTurn } from './rampageMoves';
import { chargeBoost, chargeText, chargingOf, endCharge, isChargeMove, reachCheck, skipsCharge } from './chargeMoves';
import { blockedMove, guardBlocks, guardOf, protectStreak, useGuard, type Guard } from './protect';
import { endRoost } from './recovery';
import { benchOf, forcesSwitch, selfSwitches, switchMoveWorked } from './switchMoves';
import { endBond, faintMoveFailed } from './faintMoves';
import {
  clone,
  damage,
  generation,
  pokemon,
  moveRestriction,
  choiceLocks,
  type Battle,
  type Mon,
} from './engine';

export type TurnSide = 'player' | 'foe';
const COUNTER_MOVES: Record<string, { category?: string; factor: number; immune?: string }> = {
  Counter: { category: 'Physical', factor: 2, immune: 'Ghost' },
  'Mirror Coat': { category: 'Special', factor: 2, immune: 'Dark' },
  'Metal Burst': { factor: 1.5 },
};
export type TurnActivation = {
  thaw?: boolean;
  /** 'snapOut' only for a confusion whose counter wasn't read. */
  confusion?: 'act' | 'selfHit' | 'snapOut';
  selfHitRollIndex?: number;
  paralysis?: 'act' | 'blocked';
  infatuation?: 'act' | 'blocked';
};
export type TurnAction = {
  move: string;
  /** Planned turns: chance outcomes the player picked (wake, thaw, snap out, self-hit, full paralysis, infatuation). */
  assume?: Assume;
  /** 'min' / 'mid' / 'max': the lowest, middle (8th of 16) or highest damage roll. */
  outcome: 'min' | 'mid' | 'max' | 'miss' | 'manual' | 'skip' | 'switch';
  /** 'switch': who comes in. A pivot move (U-turn, Baton Pass …): who comes in after it. */
  switchIndex?: number;
  /** Roar, Whirlwind, Dragon Tail, Circle Throw: the benched Pokémon dragged in (random in the game). */
  forcedIndex?: number;
  /** The target holds an Eject Button: the Pokémon its side sends in after this hit. */
  ejectIndex?: number;
  /** Uniform damage-roll slot, used by the outcome explorer; never a HP override. */
  rollIndex?: number;
  critical: boolean;
  manualDamage: number;
  note: string;
  /** Explicit action checks selected by the explorer; absent in legacy/manual assumptions. */
  activation?: TurnActivation;
  /** Sleep Talk: the move it calls (the game picks one at random; each is its own branch). */
  calledMove?: string;
  /** Acupressure: the stat it raises (random in the game; each is its own branch). */
  raisedStat?: string;
  /** A protecting move used right after another one that worked: whether it works again. */
  protect?: 'works' | 'fails';
};
export type TurnInput = {
  player: TurnAction;
  foe: TurnAction;
  first: 'auto' | TurnSide;
  remaining: Record<string, number>;
  /** The damage mode setting: the roll for moves the turn adds itself (Bide, Instruct, a locked move). */
  damageMode?: DamageMode;
};
export type TurnEvent = { phase: 'order' | 'action' | 'recovery' | 'timer' | 'note'; text: string };
export type TurnResult = {
  battle: Battle;
  events: TurnEvent[];
  warnings: string[];
  error?: string;
  /** Internal explorer pause; the partial battle must never be saved as a completed turn. */
  decision?: { battle: Battle; side: TurnSide; action: TurnAction; movesSecond: boolean };
};
export type TurnRecord = { version: 1; input: TurnInput; source: string; target: string };

export const TIMED_EFFECTS = [
  ['weather', 'Weather'],
  ['terrain', 'Terrain'],
  ['trickRoom', 'Trick Room'],
  ['gravity', 'Gravity'],
  ['magicRoom', 'Magic Room'],
  ['wonderRoom', 'Wonder Room'],
  ['mudSport', 'Mud Sport'],
  ['waterSport', 'Water Sport'],
  ['fairyLock', 'Fairy Lock'],
  ['playerSide.isReflect', 'Your Reflect'],
  ['foeSide.isReflect', 'Enemy Reflect'],
  ['playerSide.isLightScreen', 'Your Light Screen'],
  ['foeSide.isLightScreen', 'Enemy Light Screen'],
  ['playerSide.isAuroraVeil', 'Your Aurora Veil'],
  ['foeSide.isAuroraVeil', 'Enemy Aurora Veil'],
  ['playerSide.isTailwind', 'Your Tailwind'],
  ['foeSide.isTailwind', 'Enemy Tailwind'],
  ['playerSide.isSafeguard', 'Your Safeguard'],
  ['foeSide.isSafeguard', 'Enemy Safeguard'],
  ['playerSide.isMist', 'Your Mist'],
  ['foeSide.isMist', 'Enemy Mist'],
  ['playerSide.isLuckyChant', 'Your Lucky Chant'],
  ['foeSide.isLuckyChant', 'Enemy Lucky Chant'],
] as const;

export function effectActive(b: Battle, key: string): boolean {
  const [side, field] = key.split('.');
  return !!(field ? (b as any)[side]?.[field] : (b as any)[side]);
}

/** Only configured finite durations advance. Hazards never acquire a timer. */
export function advanceTurn(battle: Battle, fromTurn = battle.turn ?? 1): Battle {
  const b = clone(battle);
  b.turn = fromTurn + 1;
  b.effectTurns = { ...b.effectTurns };
  for (const [key] of TIMED_EFFECTS) {
    const turns = b.effectTurns[key];
    if (!effectActive(b, key)) {
      delete b.effectTurns[key];
      continue;
    }
    if (turns === undefined) continue;
    if (turns > 1) b.effectTurns[key] = turns - 1;
    else {
      const [side, field] = key.split('.');
      if (field) (b as any)[side][field] = false;
      else (b as any)[side] = ['weather', 'terrain'].includes(side) ? '' : false;
      delete b.effectTurns[key];
    }
  }
  // One-turn effects must not leak into the following turn.
  for (const m of [...b.team, ...b.foes]) {
    endRoost(m);
    if (m.laserFocusTurns && --m.laserFocusTurns <= 0) delete m.laserFocusTurns;
    delete m.electrified;
    delete m.powdered;
    delete m.statsRose;
  }
  for (const side of [b.playerSide, b.foeSide]) {
    side.isProtected = false;
    side.isHelpingHand = false;
    delete side.isMagicCoat;
    delete side.isSnatch;
  }
  delete b.ionDeluge;
  return b;
}

/** Damage with the move's base power raised by half (Me First). */
function boostedDamage(b: Battle, user: Mon, side: TurnSide, move: string, critical: boolean, factor = 1.5, order?: 'first' | 'last') {
  const base = user.moveEdits?.[move]?.basePower ?? generation(b.mode).moves.get(move.toLowerCase().replace(/[^a-z0-9]/g, ''))?.basePower ?? 0;
  if (!base) return damage(b, side, move, critical, order);
  const edits = user.moveEdits;
  user.moveEdits = { ...edits, [move]: { ...edits?.[move], basePower: Math.floor(base * factor) } };
  try {
    return damage(b, side, move, critical, order);
  } finally {
    if (edits) user.moveEdits = edits;
    else delete user.moveEdits;
  }
}

export function turnInput(b: Battle): TurnInput {
  const action = (): TurnAction => ({
    move: '',
    outcome: 'max',
    critical: false,
    manualDamage: 0,
    note: '',
  });
  return { player: action(), foe: action(), first: 'auto', remaining: { ...b.effectTurns } };
}

export function battleSignature(b: Battle): string {
  // Stable with respect to property order in hand-edited imported JSON.
  const sorted = (x: any): any =>
    Array.isArray(x)
      ? x.map(sorted)
      : x && typeof x === 'object'
        ? Object.fromEntries(
            Object.keys(x)
              .sort()
              .filter((k) => x[k] !== undefined)
              .map((k) => [k, sorted(x[k])]),
          )
        : x;
  return JSON.stringify(sorted(b));
}

export function validateTurnInput(input: any): input is TurnInput {
  if (
    !input ||
    !['auto', 'player', 'foe'].includes(input.first) ||
    !input.remaining ||
    typeof input.remaining !== 'object' ||
    Array.isArray(input.remaining)
  )
    return false;
  if (
    Object.entries(input.remaining).some(
      ([key, n]) =>
        !TIMED_EFFECTS.some(([k]) => k === key) ||
        !Number.isInteger(n) ||
        Number(n) < 1 ||
        Number(n) > 99,
    )
  )
    return false;
  return ['player', 'foe'].every((side) => {
    const a = input[side];
    return (
      a &&
      typeof a.move === 'string' &&
      typeof a.note === 'string' &&
      typeof a.critical === 'boolean' &&
      ['min', 'mid', 'max', 'miss', 'manual', 'skip', 'switch'].includes(a.outcome) &&
      (a.outcome !== 'switch' ||
        (Number.isInteger(a.switchIndex) && a.switchIndex >= 0 && a.switchIndex < 6)) &&
      (a.switchIndex === undefined ||
        a.outcome === 'switch' ||
        (selfSwitches(a.move) && Number.isInteger(a.switchIndex) && a.switchIndex >= 0 && a.switchIndex < 6)) &&
      (a.forcedIndex === undefined ||
        (forcesSwitch(a.move) && Number.isInteger(a.forcedIndex) && a.forcedIndex >= 0 && a.forcedIndex < 6)) &&
      (a.ejectIndex === undefined || (Number.isInteger(a.ejectIndex) && a.ejectIndex >= 0 && a.ejectIndex < 6)) &&
      (a.rollIndex === undefined ||
        (Number.isInteger(a.rollIndex) && a.rollIndex >= 0 && a.rollIndex < 256)) &&
      (a.calledMove === undefined || (typeof a.calledMove === 'string' && ['Sleep Talk', ...CALLING_MOVES].includes(a.move))) &&
      (a.raisedStat === undefined || (a.move === 'Acupressure' && (ACUPRESSURE_STATS as readonly string[]).includes(a.raisedStat))) &&
      (a.protect === undefined || ['works', 'fails'].includes(a.protect)) &&
      (a.assume === undefined ||
        (typeof a.assume === 'object' && a.assume !== null && !Array.isArray(a.assume) &&
          Object.entries(a.assume).every(([k, v]) => (k === 'hits' ? Number.isInteger(v) && (v as number) >= 2 && (v as number) <= 5 : (ASSUME_KEYS as readonly string[]).includes(k) && typeof v === 'boolean')))) &&
      Number.isInteger(a.manualDamage) &&
      a.manualDamage >= 0 &&
      a.manualDamage <= 10000 &&
      (a.activation === undefined ||
        (!['skip', 'switch', 'manual'].includes(a.outcome) &&
          a.activation &&
          typeof a.activation === 'object' &&
          !Array.isArray(a.activation) &&
          Object.keys(a.activation).every((k) =>
            ['thaw', 'confusion', 'selfHitRollIndex', 'paralysis', 'infatuation'].includes(k),
          ) &&
          (a.activation.infatuation === undefined ||
            ['act', 'blocked'].includes(a.activation.infatuation)) &&
          (a.activation.thaw === undefined || typeof a.activation.thaw === 'boolean') &&
          (a.activation.confusion === undefined ||
            ['act', 'selfHit', 'snapOut'].includes(a.activation.confusion)) &&
          (a.activation.paralysis === undefined ||
            ['act', 'blocked'].includes(a.activation.paralysis)) &&
          (a.activation.selfHitRollIndex === undefined ||
            (a.activation.confusion === 'selfHit' &&
              Number.isInteger(a.activation.selfHitRollIndex) &&
              a.activation.selfHitRollIndex >= 0 &&
              a.activation.selfHitRollIndex < 16)) &&
          (a.activation.confusion !== 'selfHit' || a.activation.selfHitRollIndex !== undefined)))
    );
  });
}

export { priorityFor } from './turnOrder';

export function resolveTurn(
  start: Battle,
  input: TurnInput,
  chooseAction?: (
    position: Battle,
    side: TurnSide,
    action: TurnAction,
    movesSecond: boolean,
  ) => TurnAction | undefined,
): TurnResult {
  let b = clone(start);
  const events: TurnEvent[] = [],
    warnings: string[] = [];
  const fail = (message: string): TurnResult => ({ battle: b, events, warnings, error: message });
  if (!validateTurnInput(input)) return fail('Check the turn inputs and remaining-turn counts.');
  if (b.emptyPlayer || b.emptyFoe)
    return fail('Choose both active Pokémon in the parent node first.');
  if (b.doubles)
    return fail(
      'This turn resolver currently supports singles. Doubles still uses manual snapshots.',
    );
  const tools = turnTools(() => b, events);
  const { mon, hp, maxHP, name, setHP, hpText, event, pinchBerry } = tools;
  const { multiHit, selfKO, destinyBond, pivot, drag, dragged } = turnMoveSteps(() => b, (next) => (b = next), tools, warnings);
  const flinched = new Set<TurnSide>();
  /** Damage each side took from the other's move this turn (Counter, Mirror Coat, Metal Burst). */
  const taken: Partial<Record<TurnSide, { amount: number; category: string }>> = {};
  /** Protect, Endure and the other shields that worked this turn. */
  const guards: Partial<Record<TurnSide, Guard>> = {};
  const THAW_MOVES = ['Flame Wheel', 'Sacred Fire', 'Flare Blitz', 'Fusion Flare', 'Scald', 'Steam Eruption', 'Burn Up', 'Pyro Ball', 'Scorching Sands'];
  try {
    b.effectTurns = { ...b.effectTurns, ...input.remaining };
    if (!hp('player') || !hp('foe'))
      return fail(
        'The starting position contains a fainted Pokémon. Choose its replacement first.',
      );
    const heldAtStart = new Map([...b.team, ...b.foes].map((m) => [m.id, m.item]));
    const idsAtStart: Record<TurnSide, string> = { player: mon('player').id, foe: mon('foe').id };
    for (const side of ['player', 'foe'] as TurnSide[]) pinchBerry(side);
    unburden(tools, heldAtStart);
    // A Pokémon that charged a two-turn move last turn must release it now.
    const chargingAtStart: Partial<Record<TurnSide, string>> = {};
    for (const side of ['player', 'foe'] as TurnSide[]) {
      const charging = chargingOf(mon(side));
      if (!charging) continue;
      mon(side).chargingMove = chargingAtStart[side] = charging;
      const chosen = input[side];
      if (chosen.outcome === 'skip' || (chosen.move === charging && chosen.outcome !== 'switch')) continue;
      event('note', `${name(side)} must finish ${charging}: it can't choose another action.`);
      input = { ...input, [side]: { ...chosen, move: charging, outcome: chosen.outcome === 'switch' ? rollFor(input.damageMode, side) : chosen.outcome } };
    }
    // Rollout / Ice Ball keep going once they started hitting.
    for (const side of ['player', 'foe'] as TurnSide[]) {
      const rolling = lockedRollout(mon(side));
      const chosen = input[side];
      if (!rolling || chosen.outcome === 'skip' || (chosen.move === rolling && chosen.outcome !== 'switch')) continue;
      event('note', `${name(side)} keeps rolling: it must use ${rolling} again.`);
      input = { ...input, [side]: { ...chosen, move: rolling, outcome: chosen.outcome === 'switch' ? rollFor(input.damageMode, side) : chosen.outcome } };
    }
    // Outrage / Thrash / Petal Dance keep going while the lock lasts.
    for (const side of ['player', 'foe'] as TurnSide[]) {
      const lock = lockedRampage(mon(side));
      const chosen = input[side];
      if (!lock || chosen.outcome === 'skip' || (chosen.move === lock.move && chosen.outcome !== 'switch')) continue;
      event('note', `${name(side)} is rampaging: it must use ${lock.move} again.`);
      input = { ...input, [side]: { ...chosen, move: lock.move, outcome: chosen.outcome === 'switch' ? rollFor(input.damageMode, side) : chosen.outcome } };
    }
    /** The move each side actually used this turn, why it couldn't move, and whether its move dealt damage. */
    const usedMove: Partial<Record<TurnSide, string>> = {};
    const sameMove: Partial<Record<TurnSide, number>> = {};
    const stopped: Partial<Record<TurnSide, RampageTurn>> = {};
    const struck: Partial<Record<TurnSide, boolean>> = {};
    /** Its move failed or didn't affect the target (expansion MOVE_RESULT_FAILED | MOVE_RESULT_DOESNT_AFFECT_FOE). */
    const failed: Partial<Record<TurnSide, boolean>> = {};
    /** Which rolling move each side used this turn and whether it hit. */
    const rolled: Partial<Record<TurnSide, { move: string; hit: boolean }>> = {};
    const order = turnOrder(b, input, tools);
    if ('error' in order) return fail(order.error);
    const { first, priorities } = order;
    if (b.weather)
      event(
        'note',
        `${b.weather} is active during these actions${input.remaining.weather ? ` · ${input.remaining.weather} turns remaining at start` : ' · duration unspecified'}.`,
      );
    warnings.push(
      'Projected actions: random secondary effects and unsupported mechanics still require review. Without recorded action checks, immobilization is a manual assumption; this is not a complete safety guarantee.',
    );
    /**
     * Jump Kick and High Jump Kick: a miss or an immune target makes the user crash for half its max HP
     * (expansion BattleScript_MoveMissedDoDamage, Gen 5+); Magic Guard prevents it. Blocks: protect.ts.
     */
    const crash = (side: TurnSide, move: string) => {
      if (!['Jump Kick', 'High Jump Kick'].includes(move) || !hp(side)) return;
      if (mon(side).ability === 'Magic Guard') return event('action', `${name(side)} would crash, but Magic Guard prevents the damage.`);
      const before = hp(side);
      const loss = Math.max(1, Math.floor(maxHP(side) / 2));
      setHP(side, Math.max(0, before - loss));
      event('action', `${name(side)} kept going and crashed: −${loss} HP. ${hpText(side, before, hp(side))}${!hp(side) ? ' · fainted' : ''}.`);
    };
    /** Pokémon an Eject Button took out this turn, by side; a Pokémon that leaves before it moved doesn't move. */
    const ejected = new Map<TurnSide, string>();
    /**
     * Eject Button (expansion MOVEEND_EJECT_BUTTON): after a damaging hit that reached it, the holder
     * switches out if it is still standing and has a Pokémon to send in; the button is used up. Not after
     * Dragon Tail or Circle Throw, a Sheer Force-boosted move, or a hit into a substitute. A U-turn user
     * then stays in. Returns whether the holder left.
     */
    const ejectButton = (side: TurnSide, a: TurnAction): boolean => {
      const target: TurnSide = side === 'player' ? 'foe' : 'player';
      const holder = mon(target);
      if (!hp(side) || !hp(target) || holder.item !== 'Eject Button' || holder.itemSuppressed || holder.ability === 'Klutz' || holder.embargoTurnsRemaining) return false;
      if (forcesSwitch(a.move) || (mon(side).ability === 'Sheer Force' && secondaryEffects(moveEffects(a.move)).length > 0)) return false;
      if (!benchOf(b, target).length) return false;
      const out = name(target);
      holder.previousItem = holder.item;
      holder.item = '';
      ejected.set(target, out);
      if (a.ejectIndex === undefined || !benchOf(b, target).includes(a.ejectIndex)) {
        // The AI's replacement follows R&B's switch-in AI; named only when it's certain.
        let pick = '';
        if (target === 'foe') {
          try {
            const p = switchInPrediction(b, b.opponent);
            const likely = p?.chances.filter((c) => c.max > 0).map((c) => `${c.species} ${chanceText(c)}`);
            if (p?.sure !== undefined) pick = ` · the switch-in AI sends ${b.foes[p.sure].species}`;
            else if (likely?.length) pick = ` · switch-in AI: ${likely.join(', ')}`;
          } catch {}
        }
        event('note', `${out}'s Eject Button switches it out${pick} · choose who comes in to plan the rest.`);
        return true;
      }
      event('action', `${out}'s Eject Button switches it out.`);
      b = switchOut(b, tools, warnings, target, { ...a, switchIndex: a.ejectIndex }, (next) => (b = next));
      pinchBerry(target);
      return true;
    };
    /** One side's action this turn. Returns a result only when the turn stops (an error or a decision to make). */
    const act = (side: TurnSide, chosen: TurnAction, instructed = false): TurnResult | undefined => {
      let a = chosen;
      const target: TurnSide = side === 'player' ? 'foe' : 'player';
      if (dragged.has(side)) {
        event('action', `${dragged.get(side)} was dragged out before it could move.`);
        return;
      }
      if (ejected.has(side)) {
        event('action', `${ejected.get(side)} left with its Eject Button before it could move.`);
        return;
      }
      // Bide locks its user in until it unleashes (expansion STATUS2_BIDE).
      if (mon(side)?.bide && a.outcome !== 'switch' && !instructed && a.move !== 'Bide') {
        event('note', `${name(side)} is locked into Bide.`);
        a = { ...a, move: 'Bide', outcome: rollFor(input.damageMode, side) };
      }
      if (!hp(side)) {
        event('action', `${name(side)} cannot act: it fainted earlier this turn.`);
        return;
      }
      if (a.outcome === 'switch') {
        b = switchOut(b, tools, warnings, side, a, (next) => (b = next));
        pinchBerry(side);
        return;
      }
      if (a.outcome === 'skip') {
        mon(side).firstTurn = false;
        event('action', `${name(side)} takes no action${a.note ? ` · ${a.note}` : ''}.`);
        return;
      }
      if (!hp(target)) {
        mon(side).firstTurn = false;
        event('action', `${name(side)}'s ${a.move} is not resolved: its target has fainted.`);
        return;
      }
      if (!instructed && side !== first && !['manual', 'skip', 'switch'].includes(a.outcome)) {
        // Encore, Taunt, Disable, Torment or Heal Block from the first mover changes this action before it happens.
        const own = mon(side);
        if (own.encoreTurnsRemaining && own.encoreMove && own.encoreMove !== a.move) {
          event('note', `${name(side)} is encored: it uses ${own.encoreMove} instead of ${a.move}.`);
          a = { ...a, move: own.encoreMove };
        }
        const reason = moveRestriction(own, b.mode, a.move, undefined, mon(target));
        if (reason && ['Taunted', 'Disabled', 'Tormented', 'Heal Blocked', 'Imprisoned', 'Throat Chop'].includes(reason)) {
          own.firstTurn = false;
          const why =
            reason === 'Taunted' ? 'taunted'
            : reason === 'Disabled' ? 'it is disabled'
            : reason === 'Tormented' ? 'tormented, it used it last turn'
            : reason === 'Imprisoned' ? `${name(target)}'s Imprison`
            : reason === 'Throat Chop' ? 'Throat Chop stops its sound moves'
            : 'Heal Block';
          event('action', `${name(side)} cannot use ${a.move}: ${why}; no PP spent.`);
          stopped[side] = 'unable';
          return;
        }
      }
      if (chooseAction && !instructed) {
        const chosen = chooseAction(b, side, a, side !== first);
        if (!chosen)
          return {
            battle: b,
            events,
            warnings,
            decision: { battle: clone(b), side, action: clone(a), movesSecond: side !== first },
          };
        a = chosen;
      }
      const wasFirstTurn = mon(side).firstTurn !== false;
      mon(side).firstTurn = false;
      endBond(mon(side));
      if (!instructed && flinched.has(side)) {
        // The game checks the recharge before the flinch, so a flinched turn still uses it up.
        const bits = mon(side).volatileStatus ?? 0;
        if (bits & MUST_RECHARGE) mon(side).volatileStatus = (bits & ~MUST_RECHARGE) >>> 0;
        event('action', `${name(side)} flinched and couldn't use ${a.move}.`);
        stopped[side] = 'unable';
        return;
      }
      if (['Fake Out', 'First Impression'].includes(a.move) && !wasFirstTurn) {
        mon(side).previousMove = a.move;
        event('action', `${name(side)} uses ${a.move} · it fails: it only works on the first turn out.`);
        return;
      }
      if (instructed) {
        // The repeated move still needs the target awake; other checks were made for its own move.
        const m = mon(side);
        if ((m.status === 'slp' && m.ability !== 'Comatose') || (m.status === 'frz' && !THAW_MOVES.includes(a.move))) {
          event('action', `${name(side)} is ${m.status === 'slp' ? 'asleep' : 'frozen'} and can't use ${a.move}.`);
          return;
        }
      } else if (a.activation === undefined) {
        // Planned turns: a chance never decides on its own. The status goes on until its end is
        // certain, unless the player picked the outcome (a.assume); the odds are always noted.
        const m = mon(side);
        const pick = a.assume ?? {};
        if (m.status === 'slp') {
          // Snore and Sleep Talk count the sleep down like any other move.
          const sleepMove = ['Sleep Talk', 'Snore'].includes(a.move);
          const odds = sleepOdds(m)!;
          if (odds.certain || (pick.wake && odds.wake > 0)) {
            m.status = '';
            delete m.sleepTurnsRemaining;
            delete m.sleepTurnsElapsed;
            if (m.volatileStatus !== undefined) m.volatileStatus = (m.volatileStatus & ~0x8000000) >>> 0; // Nightmare
            event('action', `${name(side)} wakes up${odds.certain ? '' : ` (chosen; ${pct(odds.wake)} chance)`}.`);
          } else {
            if (m.sleepTurnsRemaining !== undefined)
              m.sleepTurnsRemaining = Math.max(0, m.sleepTurnsRemaining - (m.ability === 'Early Bird' ? 2 : 1));
            m.sleepTurnsElapsed = (m.sleepTurnsElapsed ?? 0) + 1;
            const info = odds.known
              ? `wakes in ${odds.maxLeft} turn${odds.maxLeft === 1 ? '' : 's'}`
              : `${odds.wake ? `${pct(odds.wake)} chance to wake this turn, ` : "can't wake this turn, "}asleep ${odds.maxLeft} more turn${odds.maxLeft === 1 ? '' : 's'} at most`;
            if (pick.wake && !odds.wake) event('note', `${name(side)} can't wake up yet.`);
            if (sleepMove) event('action', `${name(side)} is asleep · ${info}.`);
            else {
              event('action', `${name(side)} is asleep and can't move · ${info}.`);
              stopped[side] = 'asleep';
              return;
            }
          }
        }
        if (m.status === 'frz' && !THAW_MOVES.includes(a.move)) {
          if (pick.thaw) {
            m.status = '';
            event('action', `${name(side)} thaws out (chosen; ${pct(THAW_CHANCE)} chance each turn).`);
          } else {
            event('action', `${name(side)} is frozen and can't move · ${pct(THAW_CHANCE)} chance to thaw each turn, no limit.`);
            stopped[side] = 'asleep';
            return;
          }
        }
        const bits = m.volatileStatus ?? 0;
        if (loafsThisTurn(m, wasFirstTurn)) {
          // Truant's loafing turn also takes the place of a pending recharge.
          delete m.previousMove;
          if (bits & MUST_RECHARGE) m.volatileStatus = (bits & ~MUST_RECHARGE) >>> 0;
          event('action', `${name(side)} is loafing around and can't move (Truant).`);
          stopped[side] = 'unable';
          return;
        }
        if (bits & MUST_RECHARGE) {
          m.volatileStatus = (bits & ~MUST_RECHARGE) >>> 0;
          event('action', `${name(side)} must recharge and can't move.`);
          stopped[side] = 'unable';
          return;
        }
        const counter = confusionCount(m);
        const conf = confusionOdds(m, counter);
        if (conf) {
          if (conf.certain || (pick.snapOut && conf.snapOut > 0 && !conf.known)) {
            if (counter > 0) setConfusion(m, 0);
            delete m.confusionTurnsElapsed;
            event('action', `${name(side)} snaps out of confusion${conf.certain ? '' : ` (chosen; ${pct(conf.snapOut)} chance)`}.`);
          } else {
            if (counter > 0) setConfusion(m, counter - 1);
            else countUnknownConfusion(m);
            if (pick.snapOut) event('note', `${name(side)} can't snap out of confusion this turn.`);
            const info = conf.known
              ? `snaps out in ${conf.maxLeft} turn${conf.maxLeft === 1 ? '' : 's'}`
              : `${conf.snapOut ? `${pct(conf.snapOut)} chance to snap out, ` : ''}confused ${conf.maxLeft} more turn${conf.maxLeft === 1 ? '' : 's'} at most`;
            if (pick.selfHit) {
              const rolls = confusionDamageRolls(b, side);
              if (!rolls) return fail(`${name(side)}'s confusion self-hit damage can't be worked out here; set it in the Full calculator.`);
              const dealt = Math.min(hp(side), a.outcome === 'min' ? rolls[0] : a.outcome === 'mid' ? rolls[Math.floor((rolls.length - 1) / 2)] : rolls[rolls.length - 1]);
              mon(side).hp = Math.max(0, Math.round(((hp(side) - dealt) / maxHP(side)) * 1000) / 10);
              event('action', `${name(side)} is confused and hits itself (chosen; ${pct(CONFUSION_SELF_HIT)} chance) · ${dealt} damage · ${info}.`);
              pinchBerry(side);
              stopped[side] = 'unable';
              return;
            }
            event('note', `${name(side)} is confused · ${pct(CONFUSION_SELF_HIT)} chance it hits itself · ${info}.`);
          }
        }
        if (m.status === 'par') {
          if (pick.fullPara) {
            event('action', `${name(side)} is fully paralyzed and can't move (chosen; ${pct(FULL_PARA_CHANCE)} chance).`);
            stopped[side] = 'unable';
            return;
          }
          event('note', `${name(side)} is paralyzed · ${pct(FULL_PARA_CHANCE)} chance it can't move.`);
        }
        if (bits & INFATUATION_BITS) {
          if (pick.infatuated) {
            event('action', `${name(side)} is immobilized by love (chosen; ${pct(INFATUATION_CHANCE)} chance).`);
            stopped[side] = 'unable';
            return;
          }
          event('note', `${name(side)} is infatuated · ${pct(INFATUATION_CHANCE)} chance it can't move.`);
        }
      }
      if (!instructed && a.activation !== undefined) {
        if (b.mode !== 'rnb') return fail('Action checks currently support Run & Bun only.');
        const activation = applyActivation(b, side, a.move, a.activation, wasFirstTurn);
        activation.events.forEach((text) => event('action', `${name(side)} · ${text}.`));
        if (activation.error) return fail(activation.error);
        if (activation.blocked) {
          if (activation.blocked === 'confusion') pinchBerry(side);
          event(
            'action',
            `${name(side)} cannot use ${a.move}: ${activation.blocked}; no PP spent.`,
          );
          stopped[side] = 'unable';
          return;
        }
      }
      const streak = protectStreak(mon(side));
      const ownPrevious = mon(side).previousMove;
      const chosenMove = a.move;
      const releasing = !instructed && mon(side).chargingMove === a.move;
      // A locked rampage or Rollout streak spends no PP after its first use (jumpifstatus2 STATUS2_MULTIPLETURNS).
      const repeating = !instructed && (lockedRampage(mon(side))?.move === a.move || lockedRollout(mon(side)) === a.move);
      // Using the same move again in a row (expansion sameMoveTurns, counted after the accuracy check):
      // Echoed Voice grows and the Metronome item boosts. A miss starts the count again.
      const streakNow = a.move === ownPrevious && a.outcome !== 'miss' ? mon(side).sameMoveTurns ?? 0 : 0;
      mon(side).sameMoveTurns = streakNow;
      sameMove[side] = streakNow;
      mon(side).previousMove = a.move;
      usedMove[side] = a.move;
      {
        const known = mon(side).usedMoves ?? (wasFirstTurn ? [] : undefined);
        if (known && !known.includes(a.move)) known.push(a.move);
        if (known) mon(side).usedMoves = known;
      }
      delete mon(side).calledBy;
      // The game locks a Choice holder into the move it chose once that move runs, hit or miss.
      if (chosenMove !== 'Struggle' && !mon(side).choiceMove && choiceLocks(mon(side))) mon(side).choiceMove = chosenMove;
      const slot = mon(side).moves.indexOf(a.move);
      // The second turn of a two-turn move spends no PP.
      if (mon(side).pp && slot >= 0 && !releasing && !repeating)
        mon(side).pp![slot] = Math.max(
          0,
          mon(side).pp![slot] - (mon(target).ability === 'Pressure' ? 2 : 1),
        );
      if (['Sleep Talk', 'Snore'].includes(a.move) && mon(side).status !== 'slp' && mon(side).ability !== 'Comatose') {
        event('action', `${name(side)} uses ${a.move} · it fails: it only works while asleep.`);
        return;
      }
      if (a.move === 'Sleep Talk') {
        const callable = sleepTalkMoves(mon(side));
        if (!callable.length) {
          event('action', `${name(side)} uses Sleep Talk · it fails: no move it can call.`);
          return;
        }
        if (!a.calledMove || !callable.includes(a.calledMove)) {
          event('note', `${name(side)} uses Sleep Talk · it calls ${callable.join(', ').replace(/, ([^,]*)$/, ' or $1')} at random · not assumed.`);
          return;
        }
        event('action', `${name(side)} uses Sleep Talk · calls ${a.calledMove} (1 in ${callable.length}).`);
        a = { ...a, move: a.calledMove, calledMove: undefined };
      }
      const call = resolveCall(b, side, a.move, a.calledMove, ownPrevious);
      if (call) {
        event(call.kind, `${name(side)} uses ${a.move} · ${call.text}.`);
        if (!call.called) return;
        a = { ...a, move: call.called, calledMove: undefined };
      }
      let meFirst = false;
      if (a.move === 'Me First') {
        const other = input[target];
        const copy = meFirstCopy(side === first, ['switch', 'skip'].includes(other.outcome) ? undefined : other.move);
        if (!copy.copied) {
          event('action', `${name(side)} uses Me First · it fails: ${copy.fails}.`);
          return;
        }
        event('action', `${name(side)} uses Me First · copies ${copy.copied} with 1.5× power.`);
        a = { ...a, move: copy.copied, calledMove: undefined };
        meFirst = true;
      }
      if (['Protean', 'Libero'].includes(mon(side).ability) && a.move !== 'Struggle') {
        // Gen 8 Protean / Libero: the user becomes the type of the move it is about to use (expansion
        // ProteanTryChangeType, in attackcanceler), every time, until it switches out.
        const type = mon(side).moveEdits?.[a.move]?.type ?? generation(b.mode).moves.get(a.move.toLowerCase().replace(/[^a-z0-9]/g, ''))?.type;
        const types = pokemon(mon(side), b.mode).types as string[];
        if (type && (types.length !== 1 || types[0] !== type)) {
          mon(side).currentTypes = [type];
          event('action', `${name(side)}'s ${mon(side).ability}: it becomes ${type} type.`);
        }
      }
      b.lastMoveUsed = a.move;
      if (mon(side).powdered && !mon(side).electrified && (mon(side).moveEdits?.[a.move]?.type ?? generation(b.mode).moves.get(a.move.toLowerCase().replace(/[^a-z0-9]/g, ''))?.type) === 'Fire') {
        // Powder: the Fire move explodes; Magic Guard avoids the damage.
        const before = hp(side);
        const loss = mon(side).ability === 'Magic Guard' ? 0 : Math.max(1, Math.floor(maxHP(side) / 4));
        setHP(side, Math.max(0, before - loss));
        event('action', `${name(side)} uses ${a.move} · it explodes in the powder and fails${loss ? `: ${loss} HP. ${hpText(side, before, hp(side))}${!hp(side) ? ' · fainted' : ''}` : ' (Magic Guard: no damage)'}.`);
        return;
      }
      if (a.move !== chosenMove) mon(side).calledBy = { via: chosenMove, move: a.move };
      if (mon(side).laserFocusTurns && !a.critical && generation(b.mode).moves.get(a.move.toLowerCase().replace(/[^a-z0-9]/g, ''))?.category !== 'Status') {
        a = { ...a, critical: true };
        event('note', `${name(side)}'s Laser Focus: ${a.move} is a critical hit.`);
      }
      if (a.critical && (target === 'player' ? b.playerSide : b.foeSide).isLuckyChant) {
        event('note', `${name(side)}'s ${a.move} can't be a critical hit: Lucky Chant.`);
        a = { ...a, critical: false };
      }
      // The player picked a critical hit for this planned turn.
      if (a.assume?.crit && !a.critical && (critOdds(b, side, a.move)?.chance ?? 0) > 0) {
        a = { ...a, critical: true };
        event('note', `${name(side)}'s ${a.move} lands a critical hit (chosen; ${pct(critOdds(b, side, a.move)!.chance)} chance).`);
      }
      // Raised critical-hit odds (Scope Lens, high-crit moves, Focus Energy, Super Luck…) are shown, never assumed.
      if (!a.critical && a.outcome !== 'skip' && a.outcome !== 'miss') {
        const crit = critOdds(b, side, a.move);
        if (crit?.chance === 1) {
          a = { ...a, critical: true };
          event('note', `${name(side)}'s ${a.move} is a critical hit (${crit.why}).`);
        }
        if (crit && crit.chance < 1 && (crit.stage ?? 0) > 0)
          event('note', `${name(side)}'s ${a.move}: critical hit chance 1 in ${Math.round(1 / crit.chance)} (${pct(crit.chance)}) · not assumed (${crit.why}).`);
      }
      if (releasing) endCharge(mon(side));
      else if (isChargeMove(a.move) && a.outcome !== 'manual') {
        const skip = skipsCharge(b, mon(side), a.move);
        const boost = chargeBoost(a.move);
        const raised = boost ? applyBoosts(b, mon(side), mon(side), boost, false, side === 'player' ? 'playerSide' : 'foeSide') : [];
        const extra = raised.length ? ` · ${raised.join(' · ')}` : '';
        if (!skip) {
          mon(side).chargingMove = a.move;
          if (a.move === 'Dive') catchPrey(tools, side);
          event('action', `${name(side)} uses ${a.move} · ${name(side)} ${chargeText(a.move)}${extra}; it strikes next turn.`);
          return;
        }
        if (skip === 'Power Herb') {
          mon(side).previousItem = mon(side).item;
          mon(side).item = '';
        }
        event('action', `${name(side)} ${chargeText(a.move)}${extra} · ${skip === 'Power Herb' ? 'its Power Herb is used up' : 'in the sunlight'}: ${a.move} strikes at once.`);
      }
      if (a.move === 'Sucker Punch' && a.outcome !== 'manual') {
        // Fails unless the target is about to use a damaging move (expansion VARIOUS_SUCKER_PUNCH_CHECK).
        const other = input[target];
        const why =
          side !== first || other.outcome === 'switch' ? `${name(target)} already acted this turn`
          : other.outcome === 'skip' ? ''
          : generation(b.mode).moves.get(other.move.toLowerCase().replace(/[^a-z0-9]/g, ''))?.category === 'Status' ? `${name(target)} chose a status move`
          : '';
        if (why) {
          event('action', `${name(side)} uses Sucker Punch · it fails: ${why}.`);
          return;
        }
        if (other.outcome === 'skip') event('note', `Sucker Punch works only if ${name(target)} chose a damaging move · assumed it did.`);
      }
      if (guardOf(a.move)) {
        const used = useGuard(tools, side, a, streak, side !== first, wasFirstTurn);
        if (used.guard) guards[side] = used.guard;
        event('action', used.text + '.');
        return;
      }
      if (a.move === 'Belch' && mon(side).ateBerry !== true)
        event('note', `Belch needs an eaten berry; Live doesn't show whether ${name(side)} ate one · assumed it works.`);
      if (a.outcome !== 'manual') {
        const why = failsBefore(b, mon(side), mon(target), a.move, { hitThisTurn: !!taken[side] });
        if (why) {
          event('action', `${name(side)} uses ${a.move} · it fails: ${why}.`);
          failed[side] = true;
          return;
        }
        if (a.move === 'Last Resort' && !mon(side).usedMoves && mon(side).firstTurn === false)
          event('note', `Last Resort only works once ${name(side)} has used its other moves since coming in · not known here, assumed it works.`);
        if (FUTURE_MOVES.includes(a.move)) {
          const scheduled = scheduleFuture(b, side, a.move, name, ['min', 'mid'].includes(a.outcome) ? a.outcome : 'max');
          event('action', scheduled.text + '.');
          if (scheduled.failed) failed[side] = true;
          return;
        }
        if (a.move === 'Bide') {
          const bide = mon(side).bide;
          if (!bide) {
            mon(side).bide = { turns: 2, stored: 0 };
            event('action', `${name(side)} uses Bide · it stores energy: it strikes back with double the damage it takes over the next 2 turns.`);
            return;
          }
          if (--bide.turns > 0) {
            event('action', `${name(side)} is storing energy (Bide) · ${bide.stored} damage stored so far.`);
            return;
          }
          delete mon(side).bide;
          if (!bide.stored) {
            event('action', `${name(side)} unleashes its energy · it fails: it took no damage.`);
            failed[side] = true;
            return;
          }
          if ((mon(target).currentTypes ?? (pokemon(mon(target), b.mode).types as string[])).includes('Ghost')) {
            event('action', `${name(side)} unleashes its energy · it doesn't affect ${name(target)} (Ghost type).`);
            failed[side] = true;
            return;
          }
          const before = hp(target), dealt = Math.min(before, bide.stored * 2);
          setHP(target, before - dealt);
          taken[target] = { amount: dealt, category: 'Physical' };
          event('action', `${name(side)} unleashes its energy · 2× the ${bide.stored} damage it took: ${dealt} HP to ${name(target)}. ${hpText(target, before, hp(target))}${!hp(target) ? ' · fainted' : ''} (it can also miss).`);
          return;
        }
      }
      if (moveEffects(a.move)?.selfdestruct === 'always' && [mon(side), mon(target)].some((m) => m.ability === 'Damp')) {
        event('action', `${name(side)} uses ${a.move} · it fails: Damp stops it.`);
        return;
      }
      if (a.outcome !== 'manual' && guardBlocks(b, guards[target], mon(side), a.move, priorities[side])) {
        blockedMove(b, tools, side, a.move, guards[target]!).forEach((text) => event('action', text + '.'));
        selfKO(side, a.move, false);
        return;
      }
      const reach = a.outcome === 'manual' ? {} : reachCheck(mon(side), mon(target), a.move);
      if (reach.misses) {
        event('action', `${name(side)} uses ${a.move} · it misses: ${reach.misses}.`);
        selfKO(side, a.move, false);
        crash(side, a.move);
        return;
      }
      if (a.outcome === 'miss') {
        event(
          'action',
          `${name(side)} uses ${a.move} · assumed miss, 0 damage${a.note ? ` · ${a.note}` : ''}.`,
        );
        selfKO(side, a.move, false);
        crash(side, a.move);
        return;
      }
      if (a.move === 'Instruct' && a.outcome !== 'manual') {
        const repeat = mon(target).previousMove;
        const restricted = repeat && moveRestriction(mon(target), b.mode, repeat, undefined, mon(side));
        const why = instructFails(mon(target), !!((mon(target).volatileStatus ?? 0) & MUST_RECHARGE)) ?? (restricted ? `the target can't use ${repeat}: ${restricted.toLowerCase()}` : undefined);
        if (why) {
          event('action', `${name(side)} uses Instruct · it fails: ${why}.`);
          return;
        }
        const repeated = mon(target).previousMove!;
        event('action', `${name(side)} uses Instruct · ${name(target)} uses ${repeated} again.`);
        // The repeated move keeps the roll planned for the target's own move when it is the same move.
        const own = input[target];
        const same = own.move === repeated && !['switch', 'skip', 'manual', 'miss'].includes(own.outcome);
        return act(target, {
          move: repeated,
          outcome: same ? own.outcome : rollFor(input.damageMode, target),
          critical: same ? own.critical : false,
          ...(same && own.rollIndex !== undefined ? { rollIndex: own.rollIndex } : {}),
          manualDamage: 0,
          note: '',
        }, true);
      }
      let amount: number;
      let hits = 1;
      let moveType = '';
      const counter = COUNTER_MOVES[a.move];
      if (a.outcome === 'manual') amount = a.manualDamage;
      else if (counter) {
        // Counter, Mirror Coat and Metal Burst return the damage taken earlier this turn.
        const hit = taken[side];
        const immune = counter.immune && pokemon(mon(target), b.mode).types.includes(counter.immune);
        if (!hit || (counter.category && hit.category !== counter.category) || immune) {
          event(
            'action',
            `${name(side)} uses ${a.move} · it fails: ${immune ? `${counter.immune} types are immune` : `it wasn't hit by ${counter.category ? `a ${counter.category.toLowerCase()} move` : 'a move'} this turn`}.`,
          );
          return;
        }
        amount = Math.max(1, Math.floor(hit.amount * counter.factor));
      } else {
        if (SCREEN_BREAKERS.includes(a.move)) {
          const type = mon(side).moveEdits?.[a.move]?.type ?? generation(b.mode).moves.get(a.move.toLowerCase().replace(/[^a-z0-9]/g, ''))?.type ?? '';
          if (typeFactor(b, mon(side), mon(target), type) > 0) {
            const broken = breakScreens(b, target);
            if (broken.length) event('action', `${name(side)}'s ${a.move} breaks ${name(target)}'s side's ${broken.join(' and ')}.`);
          }
        }
        // Pursuit on a Pokémon that is switching out this turn (it hits before the switch): double power.
        const pursuing = a.move === 'Pursuit' && input[target].outcome === 'switch' && side === first && !instructed;
        if (pursuing) event('note', `Pursuit hits ${name(target)} as it switches out: double power.`);
        // The real action order for moves and abilities that depend on it (expansion GetBattlerTurnOrderNum):
        // Payback doubles after the target moved, unless it switched in this turn; Bolt Beak and Fishious Rend
        // double before it moved or against a Pokémon that switched in this turn; Analytic when moving last.
        const enteredNow = mon(target).id !== idsAtStart[target];
        const order: 'first' | 'last' =
          a.move === 'Payback' && enteredNow ? 'first'
          : ['Bolt Beak', 'Fishious Rend'].includes(a.move) && enteredNow ? 'first'
          : side === first ? 'first' : 'last';
        // Revenge and Avalanche double when the target's move hurt the user earlier this turn.
        const revenge = ['Revenge', 'Avalanche'].includes(a.move) && !!taken[side];
        if (revenge) event('note', `${a.move} doubles: ${name(target)} hit ${name(side)} earlier this turn.`);
        // Stomping Tantrum doubles when the user's last move failed (expansion lastMoveFailed).
        const tantrum = a.move === 'Stomping Tantrum' && !!mon(side).lastMoveFailed;
        if (tantrum) event('note', `Stomping Tantrum doubles: ${name(side)}'s last move failed.`);
        // Retaliate doubles the turn after a Pokémon on the user's side fainted.
        const retaliating = a.move === 'Retaliate' && (side === 'player' ? b.playerSide : b.foeSide)?.retaliateTimer === 1;
        if (retaliating) event('note', `Retaliate doubles: a Pokémon on ${name(side)}'s side fainted last turn.`);
        // Echoed Voice: 40 power more for each use in a row, up to 200.
        const echoed = a.move === 'Echoed Voice' && (sameMove[side] ?? 0) > 0 ? Math.min(5, 1 + sameMove[side]!) : 1;
        if (echoed > 1) event('note', `Echoed Voice grows: ${echoed * 40} power (used ${sameMove[side]! + 1} times in a row).`);
        const rolling = echoed > 1 ? echoed : rolloutFactor(mon(side), a.move);
        if (rolling > 1 && echoed === 1) event('note', `${a.move} rolls on: ${rolling}× power.`);
        // 2–5 hit moves: the count is chance. The player picks it; otherwise it follows the planned roll
        // (highest roll: 5 hits, middle roll: 3 hits, lowest roll: 2 hits).
        const choices = a.outcome !== 'manual' ? hitChoices(mon(side), generation(b.mode).moves.get(a.move.toLowerCase().replace(/[^a-z0-9]/g, ''))?.multihit) : undefined;
        const savedHits = mon(side).hits;
        if (choices) {
          const set = savedHits?.[a.move];
          const picked = a.assume?.hits && choices.includes(a.assume.hits) ? a.assume.hits : set && choices.includes(set) ? set : hitsForRoll(choices, a.outcome);
          mon(side).hits = { ...savedHits, [a.move]: picked };
          event('note', `${a.move} hits ${choices.join('–').replace(/–(\d)–\d–/, '–')} times (${choices.map((n) => `${n}: ${Math.round((choices.length === 2 ? 0.5 : MULTI_HIT_ODDS[n]) * 100)}%`).join(', ')}) · planned as ${picked}${a.assume?.hits || set ? ' (chosen)' : ''}.`);
        }
        const r = meFirst ? boostedDamage(b, mon(side), side, a.move, a.critical, 1.5, order)
          : pursuing || revenge || tantrum || retaliating ? boostedDamage(b, mon(side), side, a.move, a.critical, 2, order)
          : rolling > 1 ? boostedDamage(b, mon(side), side, a.move, a.critical, rolling, order)
          : (reach.factor ?? 1) > 1 ? boostedDamage(b, mon(side), side, a.move, a.critical, reach.factor, order)
          : damage(b, side, a.move, a.critical, order);
        if (choices) mon(side).hits = savedHits;
        if ((reach.factor ?? 1) > 1) event('note', `${a.move} hits ${name(target)} out of reach with ${reach.factor}× power.`);
        if (r.error) return fail(r.error);
        moveType = r.type;
        if (r.category === 'Status' && aimsAtFoe(a.move) && absorbMove(tools, side, a.move, r.type)) return;
        if (r.category === 'Status') {
          const effect = a.move === 'Acupressure' ? acupressure(b, side, a.raisedStat) : statusAction(b, side, a.move, false, side !== first);
          // Defense Curl also doubles Rollout and Ice Ball while the user stays in (STATUS2_DEFENSE_CURL).
          if (a.move === 'Defense Curl') mon(side).defenseCurl = true;
          if (effect) {
            effect.forEach((text) => event('action', `${name(side)} uses ${a.move} · ${text}.`));
            if (effect.some((text) => /^(Blocked by Substitute|Status failed|Confusion failed)/.test(text) || faintMoveFailed(text))) failed[side] = true;
            if (!effect.some((text) => /^(Blocked|Status failed)/.test(text) || faintMoveFailed(text))) selfKO(side, a.move, true);
            if (switchMoveWorked(a.move, effect)) {
              if (selfSwitches(a.move)) pivot(side, a);
              if (forcesSwitch(a.move)) drag(side, a);
            }
            return;
          }
        }
        if (r.category === 'Status') {
          event('action', `${name(side)} uses ${a.move} · its effect isn't simulated yet; set it in the Full calculator if it matters.`);
          selfKO(side, a.move, true);
          return;
        }
        if (r.category === 'Manual')
          return fail(
            `${a.move} needs a manual outcome. Choose Manual and record its effects; they are not guessed.`,
          );
        if (a.rollIndex !== undefined && !r.rolls.length)
          return fail(`${a.move}: no supported damage-roll distribution.`);
        amount =
          a.rollIndex !== undefined
            ? r.rolls[a.rollIndex % r.rolls.length]
            : a.outcome === 'min'
              ? r.min
              : a.outcome === 'mid'
                ? r.mid ?? r.min
                : r.max;
        hits = r.hits ?? 1;
        if (r.hits && r.hits > 1)
          warnings.push(
            `${a.move}: all ${r.hits} selected hits are assumed to connect; source-engine multi-hit limitations apply.`,
          );
      }
      const before = hp(target);
      const moveData = generation(b.mode).moves.get(a.move.toLowerCase().replace(/[^a-z0-9]/g, ''));
      let minimumHP = ['False Swipe', 'Hold Back'].includes(a.move) || guards[target] === 'Endure' ? 1 : 0;
      if (a.outcome !== 'manual' && amount > 0 && hitsSubstitute(b, side, a.move)) {
        // Hits go into the substitute; once it breaks, later hits of a multi-hit move reach the target.
        const perHit = moveData?.multihit && hits > 1 ? splitHits(amount, hits) : [amount];
        let used = 0, dealt = 0, broke = false, unsure = false, left: number | undefined;
        while (used < perHit.length && !broke) {
          const r = damageSubstitute(b, target, perHit[used], dealt);
          used++;
          dealt += r.dealt;
          ({ broke, unsure, left } = r);
        }
        struck[side] = dealt > 0;
        const count = perHit.length > 1 ? `, ${used} hit${used === 1 ? '' : 's'}` : '';
        event(
          'action',
          `${name(side)} uses ${a.move}${a.critical ? ' · critical hit' : ''} · ${a.outcome} roll${count}: the substitute takes ${dealt} HP${broke ? ' and breaks' : unsure ? ' · it may break (its HP isn\'t known)' : ` (${left} HP left)`}${a.note ? ` · ${a.note}` : ''}.`,
        );
        if (moveEffects(a.move)?.flags?.recharge) {
          mon(side).volatileStatus = ((mon(side).volatileStatus ?? 0) | MUST_RECHARGE) >>> 0;
          event('action', `${name(side)} must recharge next turn.`);
        }
        const rest = perHit.slice(used);
        if (rest.length) {
          const landed = multiHit(side, target, a, rest.reduce((x, y) => x + y, 0), rest.length, minimumHP, moveData!.name);
          afterHit(b, tools, warnings, { side, a, actual: dealt + landed.dealt, first, flinched, landed: used + landed.landed , moveType });
          destinyBond(side, before, a.move);
        } else afterHit(b, tools, warnings, { side, a, actual: dealt, first, flinched, intoSubstitute: true , moveType });
        selfKO(side, a.move, true);
        if (selfSwitches(a.move)) pivot(side, a);
        return;
      }
      if (moveData?.multihit && hits > 1 && a.outcome !== 'manual') {
        const landed = multiHit(side, target, a, amount, hits, minimumHP, moveData.name);
        struck[side] = landed.dealt > 0;
        if (landed.dealt > 0) taken[target] = { amount: landed.dealt, category: moveData.category };
        if (guards[target] === 'Endure' && hp(target) === 1 && landed.dealt) event('action', `${name(target)} endures the hit.`);
        afterHit(b, tools, warnings, { side, a, actual: landed.dealt, first, flinched, landed: landed.landed , moveType });
        selfKO(side, a.move, landed.dealt > 0);
        destinyBond(side, before, a.move);
        if (landed.dealt > 0) ejectButton(side, a);
        return;
      }
      if (
        b.mode === 'rnb' &&
        amount >= before &&
        before === maxHP(target) &&
        !minimumHP &&
        a.outcome !== 'manual'
      ) {
        const defender = mon(target);
        const sash =
          defender.item === 'Focus Sash' &&
          !defender.itemSuppressed &&
          defender.ability !== 'Klutz';
        const sturdy =
          defender.ability === 'Sturdy' &&
          !['Mold Breaker', 'Teravolt', 'Turboblaze'].includes(mon(side).ability) &&
          !['Sunsteel Strike', 'Moongeist Beam', 'Photon Geyser'].includes(a.move);
        if (sash || sturdy) {
          minimumHP = 1;
          event('action', `${name(target)} · ${sash ? 'Focus Sash' : 'Sturdy'} leaves 1 HP.`);
          if (sash) {
            defender.previousItem = defender.item;
            defender.item = '';
          }
        }
      }
      const actual = Math.min(amount, Math.max(0, before - minimumHP));
      struck[side] = amount > 0;
      // Wonder Guard: only super-effective damaging moves hit (not Struggle; Mold Breaker ignores it).
      // pokeemerald-expansion counts the block as a miss (MOVE_RESULT_MISSED), not a failure.
      const factor = amount === 0 && moveType ? typeFactor(b, mon(side), mon(target), moveType) : 0;
      const wonderGuard = amount === 0 && a.outcome !== 'manual' && !counter && mon(target).ability === 'Wonder Guard' &&
        !MOLD_BREAKERS.includes(mon(side).ability) && a.move !== 'Struggle' && factor > 0 && factor <= 1;
      if (amount === 0 && a.outcome !== 'manual' && !counter && !wonderGuard) failed[side] = true;
      setHP(target, before - actual);
      if (actual > 0 && !counter) taken[target] = { amount: actual, category: moveData?.category ?? '' };
      if (ROLLING_MOVES.includes(a.move)) rolled[side] = { move: a.move, hit: amount > 0 };
      if (wonderGuard) event('action', `${name(side)} uses ${a.move} · ${name(target)}'s Wonder Guard: only super-effective moves hit it.`);
      else event(
        'action',
        `${name(side)} uses ${a.move}${a.critical ? ' · critical hit' : ''} · ${a.outcome === 'manual' ? 'manual damage' : counter ? `${counter.factor}× the damage it took` : `${a.outcome} roll`}: ${actual} HP (${((actual / maxHP(target)) * 100).toFixed(1)}%) to ${name(target)}. ${hpText(target, before, hp(target))}${!hp(target) ? ' · fainted' : ''}${a.note ? ` · ${a.note}` : ''}`,
      );
      if (guards[target] === 'Endure' && amount >= before && before > 1) event('action', `${name(target)} endures the hit.`);
      if (amount === 0 && a.outcome !== 'manual' && !counter) crash(side, a.move);
      if (amount > 0 && moveEffects(a.move)?.flags?.recharge) {
        mon(side).volatileStatus = ((mon(side).volatileStatus ?? 0) | MUST_RECHARGE) >>> 0;
        event('action', `${name(side)} must recharge next turn.`);
      }
      afterHit(b, tools, warnings, { side, a, actual, first, flinched , moveType });
      selfKO(side, a.move, amount > 0);
      destinyBond(side, before, a.move);
      const ejectedNow = actual > 0 && ejectButton(side, a);
      if (amount > 0 && selfSwitches(a.move) && !ejectedNow) pivot(side, a);
      if (actual > 0 && forcesSwitch(a.move)) drag(side, a);
    };
    for (const side of [first, first === 'player' ? 'foe' : 'player'] as TurnSide[]) {
      const mark = events.length;
      const hitBefore = taken[side === 'player' ? 'foe' : 'player'];
      const stop = act(side, input[side]);
      if (stop) return stop;
      {
        // Bide stores the damage its user takes from moves while it waits (expansion gTakenDmg).
        const other: TurnSide = side === 'player' ? 'foe' : 'player';
        const hitNow = taken[other];
        if (hitNow && hitNow !== hitBefore && mon(other)?.bide) mon(other).bide!.stored += hitNow.amount;
      }
      // A move that ran sets or clears the failure flag; a turn it couldn't move keeps it.
      const own = name(side);
      const failedNow = failed[side] || events.slice(mark).some((e) => e.phase === 'action' && e.text.startsWith(own) && / · it fails/.test(e.text));
      if (mon(side) && usedMove[side] && sameMove[side] !== undefined && mon(side).previousMove === usedMove[side]) mon(side).sameMoveTurns = sameMove[side]! + 1;
      if (mon(side) && (usedMove[side] || failedNow)) {
        if (failedNow) mon(side).lastMoveFailed = true;
        else delete mon(side).lastMoveFailed;
      }
      // Dancer: the other Pokémon copies a dance move that worked, right after it (expansion MOVEEND_DANCER).
      const dancer: TurnSide = side === 'player' ? 'foe' : 'player', danced = usedMove[side];
      if (danced && !failedNow && mon(dancer) && hp(dancer) > 0 && mon(dancer).ability === 'Dancer') {
        if (danced === 'Lunar Dance') event('note', `${name(dancer)}'s Dancer copies Lunar Dance (it faints) · not simulated.`);
        else if (DANCE_MOVES.includes(danced)) {
          const effect = moveEffects(danced)?.category === 'Status' ? statusAction(b, dancer, danced, false, true) : undefined;
          if (effect) effect.forEach((text) => event('action', `${name(dancer)}'s Dancer copies ${danced} · ${text}.`));
          else event('note', `${name(dancer)}'s Dancer copies ${danced} right after · its damage isn't simulated.`);
        }
      }
      for (const each of ['player', 'foe'] as TurnSide[]) whiteHerb(tools, each);
      unburden(tools, heldAtStart);
    }
    for (const side of ['player', 'foe'] as TurnSide[]) if (mon(side)) updateRollout(mon(side), rolled[side]?.move, !!rolled[side]?.hit);
    for (const side of ['player', 'foe'] as TurnSide[]) {
      if (!mon(side) || !hp(side)) continue;
      const used = usedMove[side];
      const result: RampageTurn | undefined = stopped[side] ?? (used ? (struck[side] ? 'hit' : 'no effect') : undefined);
      updateRampage(b, mon(side), mon(side === 'player' ? 'foe' : 'player'), used, result).forEach((text) => event('timer', text));
    }
    for (const side of ['player', 'foe'] as TurnSide[]) {
      // It couldn't release the move (asleep, flinched, paralyzed…): the charge is lost.
      const charged = chargingAtStart[side];
      if (charged && mon(side).chargingMove === charged) {
        endCharge(mon(side));
        if (hp(side) > 0) event('note', `${name(side)} lost its ${charged} charge.`);
      }
    }
    // Retaliate: a faint during the actions sets the side's timer to 2; the end of the turn counts it down
    // to 1, when Retaliate doubles. A faint at the end of the turn sets it after the count-down
    // (expansion retaliateTimer, ENDTURN_ORDER), so it doubles a turn later.
    const sideKey = (side: TurnSide) => (side === 'player' ? 'playerSide' : 'foeSide');
    for (const side of ['player', 'foe'] as TurnSide[]) if (mon(side) && !hp(side)) b[sideKey(side)] = { ...b[sideKey(side)], retaliateTimer: 2 };
    for (const side of ['player', 'foe'] as TurnSide[])
      if (b[sideKey(side)]?.retaliateTimer > 0) b[sideKey(side)] = { ...b[sideKey(side)], retaliateTimer: b[sideKey(side)].retaliateTimer - 1 };
    const aliveBeforeResidual = { player: hp('player') > 0, foe: hp('foe') > 0 };
    const residual = resolveEndTurn(b, 'max', { player: input.player.assume, foe: input.foe.assume });
    events.push(...residual.events);
    warnings.push(...residual.warnings);
    b = residual.battle;
    for (const side of ['player', 'foe'] as TurnSide[]) if (aliveBeforeResidual[side] && !hp(side)) b[sideKey(side)] = { ...b[sideKey(side)], retaliateTimer: 2 };
    for (const side of [first, first === 'player' ? 'foe' : 'player'] as TurnSide[]) pinchBerry(side);
    unburden(tools, heldAtStart);
    // A fainted Pokémon leaves an empty slot: the next turn starts by choosing who comes in.
    const wiped = (side: TurnSide) =>
      !hp(side) && !(side === 'player' ? b.team : b.foes).some((m, i) => i !== (side === 'player' ? b.active : b.opponent) && m.hp > 0);
    if (wiped('player') && wiped('foe')) event('note', 'Both sides have no Pokémon left.');
    else for (const side of ['player', 'foe'] as TurnSide[]) {
      if (hp(side) > 0) continue;
      const roster = side === 'player' ? b.team : b.foes;
      const index = side === 'player' ? b.active : b.opponent;
      const left = roster.filter((m, i) => i !== index && m.hp > 0).length;
      if (left) {
        if (side === 'player') b.emptyPlayer = true;
        else b.emptyFoe = true;
        event('note', `${name(side)} fainted · choose who comes in next.`);
      } else event('note', side === 'player' ? 'You have no Pokémon left · the battle is lost.' : 'They have no Pokémon left · you win.');
    }
    const timed = b;
    const next = advanceTurn(timed, start.turn ?? 1);
    for (const [key, label] of TIMED_EFFECTS) {
      if (!effectActive(timed, key)) continue;
      const count = timed.effectTurns?.[key];
      if (count !== undefined)
        event(
          'timer',
          `${key === 'weather' ? timed.weather : key === 'terrain' ? `${timed.terrain} Terrain` : label}: ${count} → ${count - 1} turns${count === 1 ? ' · expired' : ''}.`,
        );
    }
    event(
      'note',
      `Turn ${start.turn ?? 1} → ${next.turn}. Timer rows report the final remaining duration, not additional actions.`,
    );
    return { battle: next, events, warnings: [...new Set(warnings)] };
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error));
  }
}
