import { chanceText, switchInPrediction } from './switchInAi';
import { type DamageMode, hitsForRoll, rollFor } from './damageMode';
import { failsBefore, FUTURE_MOVES, hitChoices, hitCountOdds, scheduleFuture, TRIPLE_KICKS } from './moveExtras';
import { ACUPRESSURE_STATS, acupressure, applyBoosts, statusAction } from './statusActions';
import { CALLING_MOVES, instructFails, meFirstCopy, resolveCall } from './callMoves';
import { sleepTalkMoves, wakeTurns } from './sleep';
import { applyActivation, confusionCount, confusionDamageRolls, countUnknownConfusion, loafsThisTurn, MUST_RECHARGE, setConfusion } from './activation';
import { ASSUME_KEYS, critOdds, confusionOdds, CONFUSION_SELF_HIT, FULL_PARA_CHANCE, INFATUATION_CHANCE, FOCUS_BAND_CHANCE, pct, sleepOdds, THAW_CHANCE, type Assume } from './chanceOdds';
import { INFATUATION_BITS } from './actionChance';
import { moveEffects, secondaryEffects } from './moveEffects';
import { resolveEndTurn } from './endTurn';
import { turnTools, switchOut, afterHit, catchPrey, primalWeather, spreadMoveEnd } from './turnSteps';
import { absorbingAbility, absorbMove, aimsAtFoe, DANCE_MOVES, MOLD_BREAKERS, unburden } from './abilityTriggers';
import { priorityFor, turnOrder } from './turnOrder';
import { checkIntimidate } from '../vendor/run-and-bun/src/mechanics/util';
import MOVE_TARGETS from './data/move-targets.json';
import { turnMoveSteps } from './turnMoveSteps';
import { splitHits } from './multiHit';
import { damageSubstitute, hitsSubstitute } from './substitute';
import { adrenalineOrb, blunderPolicy, fieldItems, throatSpray, typeFactor, whiteHerb } from './heldItems';
import { breakScreens, SCREEN_BREAKERS } from './fieldMoves';
import { lockedRollout, rolloutFactor, ROLLING_MOVES, updateRollout } from './rolloutMoves';
import { lockedRampage, updateRampage, type RampageTurn } from './rampageMoves';
import { chargeBoost, chargeText, chargingOf, endCharge, isChargeMove, reachCheck, skipsCharge } from './chargeMoves';
import { blockedMove, guardBlocks, guardOf, protectStreak, useGuard, type Guard } from './protect';
import { endRoost } from './recovery';
import { benchOf, forcesSwitch, selfSwitches, switchMoveWorked } from './switchMoves';
import { endBond, escapeBlocked, faintMoveFailed, fieldTrapped, trappingAbility } from './faintMoves';
import { neutralizingGas, pokemonOut } from './entryAbilities';
import { forecast, formTakesHit } from './formChanges';
import { OHKO_MOVES } from './engine';
import { hitOdds } from './accuracy';
import { grounded } from './battleEffects';
import {
  battleSpeeds,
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
  /** The target holds a Red Card: the Pokémon of this side that comes in at random after the hit. */
  redCardIndex?: number;
  /** This Pokémon holds an Eject Pack: who comes in if a stat of it drops this turn. */
  ejectPackIndex?: number;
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
  /** Double battles: the Pokémon a single-target move aims at (side and slot); default the one opposite. */
  target?: { side: TurnSide; slot: 0 | 1 };
};
export type TurnInput = {
  player: TurnAction;
  foe: TurnAction;
  /** Double battles: the actions of the second Pokémon on each side (slot 1). */
  player2?: TurnAction;
  foe2?: TurnAction;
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
      (a.redCardIndex === undefined || (Number.isInteger(a.redCardIndex) && a.redCardIndex >= 0 && a.redCardIndex < 6)) &&
      (a.ejectPackIndex === undefined || (Number.isInteger(a.ejectPackIndex) && a.ejectPackIndex >= 0 && a.ejectPackIndex < 6)) &&
      (a.rollIndex === undefined ||
        (Number.isInteger(a.rollIndex) && a.rollIndex >= 0 && a.rollIndex < 256)) &&
      (a.calledMove === undefined || (typeof a.calledMove === 'string' && ['Sleep Talk', ...CALLING_MOVES].includes(a.move))) &&
      (a.raisedStat === undefined || (a.move === 'Acupressure' && (ACUPRESSURE_STATS as readonly string[]).includes(a.raisedStat))) &&
      (a.protect === undefined || ['works', 'fails'].includes(a.protect)) &&
      (a.assume === undefined ||
        (typeof a.assume === 'object' && a.assume !== null && !Array.isArray(a.assume) &&
          Object.entries(a.assume).every(([k, v]) => (k === 'hits' ? Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 5 : k === 'contact' ? typeof v === 'string' && /^(attacker|defender):(par|brn|psn|slp|attract)$/.test(v) : k === 'triAttack' ? typeof v === 'string' && /^(brn|par|frz)$/.test(v) : k === 'metronome' ? typeof v === 'string' && v.length < 40 : k === 'moody' ? typeof v === 'string' && /^(atk|def|spa|spd|spe|accuracy|evasion):(atk|def|spa|spd|spe|accuracy|evasion)$/.test(v) : (ASSUME_KEYS as readonly string[]).includes(k) && typeof v === 'boolean')))) &&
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
  if (b.doubles && (b.emptyPlayer2 || b.emptyFoe2)) return fail('Choose both active Pokémon in the parent node first.');
  const tools = turnTools(() => b, events);
  const { mon, hp, maxHP, name, setHP, hpText, event, pinchBerry } = tools;
  const { multiHit, selfKO, destinyBond, pivot, drag, dragged } = turnMoveSteps(() => b, (next) => (b = next), tools, warnings);
  /**
   * Soul-Heart: +1 SpA for every Pokémon that faints while it's out, on either side and from any cause
   * (expansion ABILITY_SOUL_HEART after each faint). `out` lists the Pokémon out with their side's field key.
   */
  const faintSeen = new Set<string>([...b.team, ...b.foes].filter((m) => m.hp <= 0).map((m) => m.id));
  const soulHeart = (out: [Mon | undefined, 'playerSide' | 'foeSide'][]) => {
    const present = out.filter((o): o is [Mon, 'playerSide' | 'foeSide'] => !!o[0]);
    for (const [gone] of present) {
      if (gone.hp > 0 || faintSeen.has(gone.id)) continue;
      faintSeen.add(gone.id);
      for (const [m, key] of present)
        if (m.hp > 0 && m.ability === 'Soul-Heart')
          applyBoosts(b, m, m, { spa: 1 }, false, key).forEach((text) => event('action', `Soul-Heart (${gone.nickname || gone.species} fainted): ${text}.`));
    }
  };
  /**
   * Key of a side's Pokémon for this turn's records. Singles: the side. Doubles: the Pokémon itself, since each
   * action runs with its user and target as the two Pokémon "out" and two Pokémon share a side.
   */
  const K = (s: TurnSide): string => (b.doubles ? 'id:' + (mon(s)?.id ?? s) : s);
  const flinchedKeys = new Set<string>();
  const flinched = {
    has: (s: TurnSide) => flinchedKeys.has(K(s)),
    add: (s: TurnSide) => (flinchedKeys.add(K(s)), flinched),
    delete: (s: TurnSide) => flinchedKeys.delete(K(s)),
  } as unknown as Set<TurnSide>;
  /** Damage each side took from the other's move this turn (Counter, Mirror Coat, Metal Burst). */
  const taken: Partial<Record<string, { amount: number; category: string }>> = {};
  /** Pokémon that hurt themselves in confusion this turn (Assurance doubles against them, expansion confusionSelfDmg). */
  const hurtItself = new Set<string>();
  /** Protect, Endure and the other shields that worked this turn. */
  const guards: Partial<Record<string, Guard>> = {};
  const THAW_MOVES = ['Flame Wheel', 'Sacred Fire', 'Flare Blitz', 'Fusion Flare', 'Scald', 'Steam Eruption', 'Burn Up', 'Pyro Ball', 'Scorching Sands'];
  try {
    b.effectTurns = { ...b.effectTurns, ...input.remaining };
    if (!hp('player') || !hp('foe'))
      return fail(
        'The starting position contains a fainted Pokémon. Choose its replacement first.',
      );
    const heldAtStart = new Map([...b.team, ...b.foes].map((m) => [m.id, m.item]));
    const idsAtStart: Record<TurnSide, string> = { player: mon('player').id, foe: mon('foe').id };
    /** A Pokémon that charged a two-turn move, started rolling or is rampaging must go on: its action. */
    const chargingAtStart: Partial<Record<string, string>> = {};
    const lockAction = (side: TurnSide, chosen: TurnAction): TurnAction => {
      let action = chosen;
      // A Pokémon that charged a two-turn move last turn must release it now.
      const charging = chargingOf(mon(side));
      if (charging) {
        mon(side).chargingMove = chargingAtStart[K(side)] = charging;
        if (!(action.outcome === 'skip' || (action.move === charging && action.outcome !== 'switch'))) {
          event('note', `${name(side)} must finish ${charging}: it can't choose another action.`);
          action = { ...action, move: charging, outcome: action.outcome === 'switch' ? rollFor(input.damageMode, side) : action.outcome };
        }
      }
      // Rollout / Ice Ball keep going once they started hitting.
      const rolling = lockedRollout(mon(side));
      if (rolling && !(action.outcome === 'skip' || (action.move === rolling && action.outcome !== 'switch'))) {
        event('note', `${name(side)} keeps rolling: it must use ${rolling} again.`);
        action = { ...action, move: rolling, outcome: action.outcome === 'switch' ? rollFor(input.damageMode, side) : action.outcome };
      }
      // Outrage / Thrash / Petal Dance keep going while the lock lasts.
      const lock = lockedRampage(mon(side));
      if (lock && !(action.outcome === 'skip' || (action.move === lock.move && action.outcome !== 'switch'))) {
        event('note', `${name(side)} is rampaging: it must use ${lock.move} again.`);
        action = { ...action, move: lock.move, outcome: action.outcome === 'switch' ? rollFor(input.damageMode, side) : action.outcome };
      }
      return action;
    };
    if (!b.doubles) {
      for (const side of ['player', 'foe'] as TurnSide[]) pinchBerry(side);
      unburden(tools, heldAtStart);
      forecast(b, (text) => event('action', text + '.'));
      fieldItems(b, pokemonOut(b), (text) => event('action', text + '.'));
      for (const side of ['player', 'foe'] as TurnSide[]) input = { ...input, [side]: lockAction(side, input[side]) };
    }
    /** The move each side actually used this turn, why it couldn't move, and whether its move dealt damage. */
    const usedMove: Partial<Record<string, string>> = {};
    const sameMove: Partial<Record<string, number>> = {};
    const stopped: Partial<Record<string, RampageTurn>> = {};
    const struck: Partial<Record<string, boolean>> = {};
    /** Its move failed or didn't affect the target (expansion MOVE_RESULT_FAILED | MOVE_RESULT_DOESNT_AFFECT_FOE). */
    const failed: Partial<Record<string, boolean>> = {};
    /** Which rolling move each side used this turn and whether it hit. */
    const rolled: Partial<Record<string, { move: string; hit: boolean }>> = {};
    // Double battles order all four actions themselves (doublesTurn below).
    const order = b.doubles ? { first: 'player' as TurnSide, priorities: { player: 0, foe: 0 } } : turnOrder(b, input, tools);
    if ('error' in order) return fail(order.error);
    let { first, priorities } = order;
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
    const ejected = new Map<string, string>();
    const ejectedBy = new Map<string, string>();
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
      holder.previousItem = holder.item;
      holder.item = '';
      return leaveAfterHit(target, a, 'Eject Button');
    };
    /**
     * Red Card (expansion MOVEEND_RED_CARD, after Eject Button): a damaging hit on its holder sends the attacker
     * out and a random Pokémon of its side comes in (`a.redCardIndex`; the player picks the branch). Not after
     * Dragon Tail / Circle Throw, a Sheer Force-boosted move, a hit into a substitute, or when the holder fainted;
     * Guard Dog ignores it. Ingrain and Suction Cups keep the attacker in, but the card is used up. A U-turn user
     * doesn't switch itself. Returns whether the card went off.
     */
    const redCard = (side: TurnSide, a: TurnAction): boolean => {
      const target: TurnSide = side === 'player' ? 'foe' : 'player';
      const holder = mon(target), attacker = mon(side);
      if (!hp(side) || !hp(target) || holder.item !== 'Red Card' || holder.itemSuppressed || holder.ability === 'Klutz' || b.magicRoom) return false;
      if (forcesSwitch(a.move) || (attacker.ability === 'Sheer Force' && secondaryEffects(moveEffects(a.move)).length > 0) || attacker.ability === 'Guard Dog') return false;
      if (!benchOf(b, side).length) return false;
      holder.previousItem = holder.item;
      holder.item = '';
      const anchored = attacker.ingrained ? 'Ingrain' : attacker.ability === 'Suction Cups' ? 'Suction Cups' : '';
      if (anchored) {
        event('action', `${name(target)}'s Red Card · ${name(side)} stays in (${anchored}); the card is used up.`);
        return true;
      }
      const out = name(side);
      if (a.redCardIndex === undefined || !benchOf(b, side).includes(a.redCardIndex)) {
        event('note', `${name(target)}'s Red Card sends ${out} out and a random Pokémon comes in · choose which one to plan the rest.`);
        return true;
      }
      event('action', `${name(target)}'s Red Card sends ${out} out.`);
      b = switchOut(b, tools, warnings, side, { ...a, switchIndex: a.redCardIndex }, (next) => (b = next), 'dragged');
      pinchBerry(side);
      return true;
    };
    /**
     * Emergency Exit / Wimp Out (expansion ABILITYEFFECT_MOVE_END + MOVEEND_EMERGENCY_EXIT): a damaging hit that
     * takes the holder from more than half its max HP to below half switches it out, if it has someone to send in
     * and can switch (not trapped). Not on a Sheer Force-boosted move, Dragon Tail / Circle Throw, or into a
     * substitute; after Eject Button. The game only checks the last hit of a multi-hit move, so that is a note.
     */
    const emergencyExit = (side: TurnSide, a: TurnAction, hpBefore: number, hpAfter: number, hits: number): boolean => {
      const target: TurnSide = side === 'player' ? 'foe' : 'player';
      const holder = mon(target);
      if (!['Emergency Exit', 'Wimp Out'].includes(holder?.ability) || !hp(target) || ejected.has(K(target))) return false;
      const half = Math.floor(maxHP(target) / 2);
      if (!(hpBefore > half && hpAfter < half)) return false;
      if (forcesSwitch(a.move) || (mon(side).ability === 'Sheer Force' && secondaryEffects(moveEffects(a.move)).length > 0)) return false;
      if (!benchOf(b, target).length) return false;
      const ghost = (pokemon(holder, b.mode).types as string[]).includes('Ghost');
      if (escapeBlocked(b, holder) || trappingAbility(b, holder, mon(side)) || (holder.trappedBy && !ghost) || fieldTrapped(b, target, holder) || holder.ingrained || holder.noRetreat) return false;
      if (hits > 1) {
        event('note', `${name(target)}'s ${holder.ability} switches it out if the last of the ${hits} hits takes it below half HP · not assumed.`);
        return false;
      }
      return leaveAfterHit(target, a, holder.ability);
    };
    /** The Pokémon hit leaves right after the move (Eject Button, Emergency Exit): `a.ejectIndex` says who comes in. */
    const leaveAfterHit = (target: TurnSide, a: TurnAction, reason: string, index = a.ejectIndex): boolean => {
      const out = name(target);
      ejected.set(K(target), out);
      ejectedBy.set(K(target), reason);
      if (index === undefined || !benchOf(b, target).includes(index)) {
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
        event('note', `${out}'s ${reason} switches it out${pick} · choose who comes in to plan the rest.`);
        return true;
      }
      event('action', `${out}'s ${reason} switches it out.`);
      b = switchOut(b, tools, warnings, target, { ...a, switchIndex: index }, (next) => (b = next));
      pinchBerry(target);
      return true;
    };
    /**
     * Eject Pack (expansion MOVEEND_EJECT_PACK, after Eject Button and Red Card): when an action lowered any of its
     * holder's stats, the holder switches out if it has someone to send in; the pack is used up. Not when the
     * Parting Shot user lowering it can switch out itself. Its own action's `ejectPackIndex` says who comes in.
     */
    type Snapshot = Record<TurnSide, { id?: string; stats: number[] }>;
    const statsOf = (m: Mon | undefined) => (m ? [m.boosts.atk, m.boosts.def, m.boosts.spa, m.boosts.spd, m.boosts.spe, m.accuracy ?? 0, m.evasion ?? 0].map((n) => n ?? 0) : []);
    const snapshot = (): Snapshot => ({ player: { id: mon('player')?.id, stats: statsOf(mon('player')) }, foe: { id: mon('foe')?.id, stats: statsOf(mon('foe')) } });
    const ejectPack = (before: Snapshot, actor: TurnSide) => {
      for (const holderSide of [actor === 'player' ? 'foe' : 'player', actor] as TurnSide[]) {
        const m = mon(holderSide);
        // A holder that just came in (a switch onto Sticky Web) counts only the drop on its way in.
        const entered = !!m && m.id !== before[holderSide].id;
        const fellOnEntry = !!m?.entryStatFell;
        if (m) delete m.entryStatFell;
        if (!m || (entered && !fellOnEntry) || !hp(holderSide) || ejected.has(K(holderSide))) continue;
        if (m.item !== 'Eject Pack' || m.itemSuppressed || m.ability === 'Klutz' || b.magicRoom) continue;
        if (!entered && !statsOf(m).some((n, i) => n < before[holderSide].stats[i])) continue;
        if (holderSide !== actor && usedMove[K(actor)] === 'Parting Shot' && benchOf(b, actor).length) continue;
        if (!benchOf(b, holderSide).length) continue;
        m.previousItem = m.item;
        m.item = '';
        leaveAfterHit(holderSide, input[holderSide], 'Eject Pack', input[holderSide].ejectPackIndex);
      }
    };
    /** One side's action this turn. Returns a result only when the turn stops (an error or a decision to make). */
    /**
     * `extra`: double battles, a spread move's next target. The move was already used (PP, streak, choice lock),
     * so only its hit on this target runs; it goes through the repeat path, which skips the can-it-move checks.
     */
    const act = (side: TurnSide, chosen: TurnAction, instructed = false, extra = false): TurnResult | undefined => {
      let a = chosen;
      const target: TurnSide = side === 'player' ? 'foe' : 'player';
      if (dragged.has(side)) {
        event('action', `${dragged.get(side)} was dragged out before it could move.`);
        return;
      }
      if (ejected.has(K(side))) {
        const why = ejectedBy.get(K(side));
        event('action', `${ejected.get(K(side))} left ${why === 'Eject Button' || why === 'Eject Pack' ? `with its ${why}` : `through ${why}`} before it could move.`);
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
          stopped[K(side)] = 'unable';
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
        // Steadfast: +1 Speed each time it flinches.
        if (mon(side).ability === 'Steadfast')
          applyBoosts(b, mon(side), mon(side), { spe: 1 }, false, side === 'player' ? 'playerSide' : 'foeSide').forEach((text) => event('action', `${name(side)}'s Steadfast: ${text}.`));
        stopped[K(side)] = 'unable';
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
              stopped[K(side)] = 'asleep';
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
            stopped[K(side)] = 'asleep';
            return;
          }
        }
        const bits = m.volatileStatus ?? 0;
        if (loafsThisTurn(m, wasFirstTurn)) {
          // Truant's loafing turn also takes the place of a pending recharge.
          delete m.previousMove;
          if (bits & MUST_RECHARGE) m.volatileStatus = (bits & ~MUST_RECHARGE) >>> 0;
          event('action', `${name(side)} is loafing around and can't move (Truant).`);
          stopped[K(side)] = 'unable';
          return;
        }
        if (bits & MUST_RECHARGE) {
          m.volatileStatus = (bits & ~MUST_RECHARGE) >>> 0;
          event('action', `${name(side)} must recharge and can't move.`);
          stopped[K(side)] = 'unable';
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
              stopped[K(side)] = 'unable';
              if (dealt > 0) hurtItself.add(K(side));
              return;
            }
            event('note', `${name(side)} is confused · ${pct(CONFUSION_SELF_HIT)} chance it hits itself · ${info}.`);
          }
        }
        if (m.status === 'par') {
          if (pick.fullPara) {
            event('action', `${name(side)} is fully paralyzed and can't move (chosen; ${pct(FULL_PARA_CHANCE)} chance).`);
            stopped[K(side)] = 'unable';
            return;
          }
          event('note', `${name(side)} is paralyzed · ${pct(FULL_PARA_CHANCE)} chance it can't move.`);
        }
        if (bits & INFATUATION_BITS) {
          if (pick.infatuated) {
            event('action', `${name(side)} is immobilized by love (chosen; ${pct(INFATUATION_CHANCE)} chance).`);
            stopped[K(side)] = 'unable';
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
          stopped[K(side)] = 'unable';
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
      if (!extra) {
      const streakNow = a.move === ownPrevious && a.outcome !== 'miss' ? mon(side).sameMoveTurns ?? 0 : 0;
      mon(side).sameMoveTurns = streakNow;
      sameMove[K(side)] = streakNow;
      mon(side).previousMove = a.move;
      usedMove[K(side)] = a.move;
      {
        const known = mon(side).usedMoves ?? (wasFirstTurn ? [] : undefined);
        if (known && !known.includes(a.move)) known.push(a.move);
        if (known) mon(side).usedMoves = known;
      }
      delete mon(side).calledBy;
      // The game locks a Choice holder into the move it chose once that move runs, hit or miss.
      if (chosenMove !== 'Struggle' && !mon(side).choiceMove && choiceLocks(mon(side))) mon(side).choiceMove = chosenMove;
      }
      const slot = mon(side).moves.indexOf(a.move);
      // The second turn of a two-turn move spends no PP.
      if (!extra && mon(side).pp && slot >= 0 && !releasing && !repeating)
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
      const call = resolveCall(b, side, a.move, a.calledMove ?? (a.move === 'Metronome' ? a.assume?.metronome : undefined), ownPrevious);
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
        // The move's type as used (expansion GET_MOVE_TYPE: Weather Ball, Revelation Dance, Terrain Pulse, -ate abilities …).
        let used: string | undefined;
        try {
          used = damage(b, side, a.move, a.critical).type || undefined;
        } catch {}
        const type = mon(side).moveEdits?.[a.move]?.type ?? used ?? generation(b.mode).moves.get(a.move.toLowerCase().replace(/[^a-z0-9]/g, ''))?.type;
        const types = (mon(side).currentTypes ?? pokemon(mon(side), b.mode).types) as string[];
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
        if (used.guard) guards[K(side)] = used.guard;
        event('action', used.text + '.');
        return;
      }
      if (a.move === 'Belch' && mon(side).ateBerry !== true)
        event('note', `Belch needs an eaten berry; Live doesn't show whether ${name(side)} ate one · assumed it works.`);
      if (a.outcome !== 'manual') {
        const why = failsBefore(b, mon(side), mon(target), a.move, { hitThisTurn: !!taken[K(side)] });
        if (why) {
          event('action', `${name(side)} uses ${a.move} · it fails: ${why}.`);
          failed[K(side)] = true;
          return;
        }
        if (a.move === 'Last Resort' && !mon(side).usedMoves && mon(side).firstTurn === false)
          event('note', `Last Resort only works once ${name(side)} has used its other moves since coming in · not known here, assumed it works.`);
        if (FUTURE_MOVES.includes(a.move)) {
          const scheduled = scheduleFuture(b, side, a.move, name, ['min', 'mid'].includes(a.outcome) ? a.outcome : 'max');
          event('action', scheduled.text + '.');
          if (scheduled.failed) failed[K(side)] = true;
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
            failed[K(side)] = true;
            return;
          }
          if ((mon(target).currentTypes ?? (pokemon(mon(target), b.mode).types as string[])).includes('Ghost')) {
            event('action', `${name(side)} unleashes its energy · it doesn't affect ${name(target)} (Ghost type).`);
            failed[K(side)] = true;
            return;
          }
          const before = hp(target), dealt = Math.min(before, bide.stored * 2);
          setHP(target, before - dealt);
          taken[K(target)] = { amount: dealt, category: 'Physical' };
          event('action', `${name(side)} unleashes its energy · 2× the ${bide.stored} damage it took: ${dealt} HP to ${name(target)}. ${hpText(target, before, hp(target))}${!hp(target) ? ' · fainted' : ''} (it can also miss).`);
          return;
        }
      }
      if (moveEffects(a.move)?.selfdestruct === 'always' && [mon(side), mon(target)].some((m) => m.ability === 'Damp')) {
        event('action', `${name(side)} uses ${a.move} · it fails: Damp stops it.`);
        return;
      }
      // A priority move aimed at the other side: Dazzling, Queenly Majesty and Armor Tail (the target's or its
      // partner's; Mold Breaker ignores them) and Psychic Terrain (a grounded target) stop it (expansion
      // ABILITYEFFECT_MOVES_BLOCK, CANCELLER_PSYCHIC_TERRAIN). Prankster, Gale Wings and Triage count.
      if (aimsAtFoe(a.move) && priorityFor(b, mon(side), a.move) > 0) {
        const partner = b.doubles ? (target === 'player' ? (b.emptyPlayer2 ? undefined : b.team[b.active2!]) : (b.emptyFoe2 ? undefined : b.foes[b.opponent2!])) : undefined;
        const queen = MOLD_BREAKERS.includes(mon(side).ability) ? undefined
          : [mon(target), partner].find((m) => m && m.hp > 0 && ['Dazzling', 'Queenly Majesty', 'Armor Tail'].includes(m.ability));
        const why = queen ? `${queen.nickname || queen.species}'s ${queen.ability} blocks priority moves`
          : b.terrain === 'Psychic' && grounded(b, mon(target)) ? `Psychic Terrain protects ${name(target)} from priority moves` : '';
        if (why) {
          event('action', `${name(side)} uses ${a.move} · it fails: ${why}.`);
          failed[K(side)] = true;
          return;
        }
      }
      if (a.outcome !== 'manual' && guardBlocks(b, guards[K(target)], mon(side), a.move, priorities[side])) {
        blockedMove(b, tools, side, a.move, guards[K(target)]!).forEach((text) => event('action', text + '.'));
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
      // Accuracy (expansion GetTotalAccuracy): the chance to hit is shown; a hit is planned unless the player picks the miss.
      const odds = a.outcome === 'manual' || a.outcome === 'miss' || a.outcome === 'skip' ? undefined : hitOdds(b, mon(side), mon(target), a.move, {
        out: [b.team[b.active], b.foes[b.opponent], ...(b.doubles ? [b.emptyPlayer2 ? undefined : b.team[b.active2!], b.emptyFoe2 ? undefined : b.foes[b.opponent2!]] : [])].filter((m): m is Mon => !!m),
        ally: b.doubles && !b.allyView ? [side === 'player' ? (b.emptyPlayer2 ? undefined : b.team[b.active2!]) : (b.emptyFoe2 ? undefined : b.foes[b.opponent2!])].find((m) => m && m !== mon(side)) : undefined,
        targetMoved: side !== first,
      });
      if (odds && a.assume?.miss) a = { ...a, outcome: 'miss', note: `chosen; ${pct(odds.chance)} chance to hit${a.note ? ` · ${a.note}` : ''}` };
      else if (odds) event('note', `${name(side)}'s ${a.move}: ${pct(odds.chance)} chance to hit${odds.why ? ` (${odds.why})` : ''} · a hit is planned.`);
      if (a.outcome === 'miss') {
        event(
          'action',
          `${name(side)} uses ${a.move} · ${a.note?.startsWith('chosen;') ? 'misses' : 'assumed miss'}, 0 damage${a.note ? ` · ${a.note}` : ''}.`,
        );
        selfKO(side, a.move, false);
        crash(side, a.move);
        blunderPolicy(b, mon(side), side, (text) => event('action', text + '.'));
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
      let category: string | undefined;
      const counter = COUNTER_MOVES[a.move];
      if (a.outcome === 'manual') amount = a.manualDamage;
      else if (counter) {
        // Counter, Mirror Coat and Metal Burst return the damage taken earlier this turn.
        const hit = taken[K(side)];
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
        const revenge = ['Revenge', 'Avalanche'].includes(a.move) && !!taken[K(side)];
        if (revenge) event('note', `${a.move} doubles: ${name(target)} hit ${name(side)} earlier this turn.`);
        // Assurance doubles when the target already took damage from a move this turn or hurt itself in confusion
        // (expansion EFFECT_ASSURANCE: physicalDmg / specialDmg / confusionSelfDmg) — in doubles, the partner's hit too.
        const assured = a.move === 'Assurance' && (!!taken[K(target)] || hurtItself.has(K(target)));
        if (assured) event('note', `Assurance doubles: ${name(target)} was already hurt this turn.`);
        // Stomping Tantrum doubles when the user's last move failed (expansion lastMoveFailed).
        const tantrum = a.move === 'Stomping Tantrum' && !!mon(side).lastMoveFailed;
        if (tantrum) event('note', `Stomping Tantrum doubles: ${name(side)}'s last move failed.`);
        // Retaliate doubles the turn after a Pokémon on the user's side fainted.
        const retaliating = a.move === 'Retaliate' && (side === 'player' ? b.playerSide : b.foeSide)?.retaliateTimer === 1;
        if (retaliating) event('note', `Retaliate doubles: a Pokémon on ${name(side)}'s side fainted last turn.`);
        // Echoed Voice: 40 power more for each use in a row, up to 200.
        const echoed = a.move === 'Echoed Voice' && (sameMove[K(side)] ?? 0) > 0 ? Math.min(5, 1 + sameMove[K(side)]!) : 1;
        if (echoed > 1) event('note', `Echoed Voice grows: ${echoed * 40} power (used ${sameMove[K(side)]! + 1} times in a row).`);
        const rolling = echoed > 1 ? echoed : rolloutFactor(mon(side), a.move);
        if (rolling > 1 && echoed === 1) event('note', `${a.move} rolls on: ${rolling}× power.`);
        // 2–5 hit moves: the count is chance. The player picks it; otherwise it follows the planned roll
        // (highest roll: 5 hits, middle roll: 3 hits, lowest roll: 2 hits).
        const choices = a.outcome !== 'manual' ? hitChoices(mon(side), generation(b.mode).moves.get(a.move.toLowerCase().replace(/[^a-z0-9]/g, ''))?.multihit, a.move) : undefined;
        const savedHits = mon(side).hits;
        if (choices) {
          const set = savedHits?.[a.move];
          // Triple Axel / Triple Kick: every hit lands unless the player picks fewer (a miss is never assumed).
          const triple = TRIPLE_KICKS.includes(a.move);
          const picked = a.assume?.hits && choices.includes(a.assume.hits) ? a.assume.hits : set && choices.includes(set) ? set : triple ? 3 : hitsForRoll(choices, a.outcome);
          mon(side).hits = { ...savedHits, [a.move]: picked };
          const p = triple ? hitOdds(b, mon(side), mon(target), a.move)?.chance ?? 1 : 1;
          const countOdds = hitCountOdds(choices, a.move, p);
          if (!triple || p < 1 || a.assume?.hits || set)
            event('note', `${a.move} hits ${choices[0]}–${choices[choices.length - 1]} times (${choices.map((n) => `${n}: ${Math.round(countOdds[n] * 100)}%`).join(', ')}${triple ? ' once the first hit lands; each hit checks accuracy' : ''}) · planned as ${picked}${a.assume?.hits || set ? ' (chosen)' : ''}.`);
        }
        const r = meFirst ? boostedDamage(b, mon(side), side, a.move, a.critical, 1.5, order)
          : pursuing || revenge || tantrum || retaliating || assured ? boostedDamage(b, mon(side), side, a.move, a.critical, 2, order)
          : rolling > 1 ? boostedDamage(b, mon(side), side, a.move, a.critical, rolling, order)
          : (reach.factor ?? 1) > 1 ? boostedDamage(b, mon(side), side, a.move, a.critical, reach.factor, order)
          : damage(b, side, a.move, a.critical, order);
        if (choices) mon(side).hits = savedHits;
        if ((reach.factor ?? 1) > 1) event('note', `${a.move} hits ${name(target)} out of reach with ${reach.factor}× power.`);
        if (r.error) return fail(r.error);
        moveType = r.type;
        category = r.category;
        // One-hit KO moves: no effect (higher level, Sturdy, immunity) ends the move; a hit is planned, its accuracy noted.
        if (OHKO_MOVES.includes(a.move) && a.outcome !== 'manual' && !r.error) {
          if (!r.max && r.note) {
            event('action', `${name(side)} uses ${a.move} · it ${r.note.replace(/^.*? has no effect: /, 'has no effect: ')}`);
            if (!/Sturdy/.test(r.note)) failed[K(side)] = true;
            return;
          }
          if (r.note) event('note', r.note.replace(/^.*?(knocks the target out)/, `${a.move} $1`));
        }
        // Prankster (Gen 7+): a status move it sped up fails against an opposing Dark type (expansion BlocksPrankster);
        // the user's partner is affected as usual.
        if (r.category === 'Status' && mon(side).ability === 'Prankster' && !b.allyView && aimsAtFoe(a.move) &&
          (pokemon(mon(target), b.mode).types as string[]).includes('Dark') && hp(target) > 0) {
          event('action', `${name(side)} uses ${a.move} · it doesn't affect ${name(target)}: Dark types ignore Prankster moves.`);
          failed[K(side)] = true;
          return;
        }
        if (r.category === 'Status' && aimsAtFoe(a.move) && absorbMove(tools, side, a.move, r.type)) return;
        if (r.category === 'Status') {
          const effect = a.move === 'Acupressure' ? acupressure(b, side, a.raisedStat) : statusAction(b, side, a.move, false, side !== first);
          // Defense Curl also doubles Rollout and Ice Ball while the user stays in (STATUS2_DEFENSE_CURL).
          if (a.move === 'Defense Curl') mon(side).defenseCurl = true;
          if (effect) {
            effect.forEach((text) => event('action', `${name(side)} uses ${a.move} · ${text}.`));
            if (effect.some((text) => /^(Blocked by Substitute|Status failed|Confusion failed)/.test(text) || faintMoveFailed(text))) failed[K(side)] = true;
            if (!effect.some((text) => /^(Blocked|Status failed)/.test(text) || faintMoveFailed(text))) {
              selfKO(side, a.move, true);
              if (moveEffects(a.move)?.flags?.sound && !effect.some((text) => /fail|isn't affected|no effect/i.test(text)))
                throatSpray(b, mon(side), side, (text) => event('action', text + '.'));
            }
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
        // Dragon Darts split between two opponents in doubles: one hit each (see the doubles target choice).
        if (a.move === 'Dragon Darts' && b.dartsSplit && hits > 1) {
          amount = Math.floor(amount / hits);
          hits = 1;
        }
        if (hits > 1)
          warnings.push(
            `${a.move}: all ${r.hits} selected hits are assumed to connect; source-engine multi-hit limitations apply.`,
          );
      }
      const before = hp(target);
      const moveData = generation(b.mode).moves.get(a.move.toLowerCase().replace(/[^a-z0-9]/g, ''));
      let minimumHP = ['False Swipe', 'Hold Back'].includes(a.move) || guards[K(target)] === 'Endure' ? 1 : 0;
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
        struck[K(side)] = dealt > 0;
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
      // Disguise (expansion DoesDisguiseBlockMove) and Ice Face (physical moves): the first damaging hit breaks the
      // form instead (Mimikyu-Busted / Eiscue-Noice). Run & Bun: no damage when Disguise breaks. Mold Breaker ignores
      // both; a multi-hit move's later hits land (Gen 8).
      const shield = a.outcome !== 'manual' && amount > 0 ? formTakesHit(mon(target), mon(side), category ?? moveData?.category) : undefined;
      if (shield) {
        const perHit = moveData?.multihit && hits > 1 ? splitHits(amount, hits) : [amount];
        event('action', `${name(side)} uses ${a.move} · ${name(target)}'s ${shield} takes ${perHit.length > 1 ? 'the first hit' : 'the hit'} and breaks: no damage${shield === 'Disguise' ? ' (Run & Bun)' : ''}.`);
        if (perHit.length > 1) {
          amount = perHit.slice(1).reduce((x, y) => x + y, 0);
          if (shield === 'Ice Face') {
            // The later hits land on Noice Face (lower Defense): scale them by what the form change does to the damage.
            try {
              const iced = structuredClone(b);
              const ice = target === 'player' ? iced.team[iced.active] : iced.foes[iced.opponent];
              ice.species = 'Eiscue';
              const was = damage(iced, side, a.move, a.critical).max, now = damage(b, side, a.move, a.critical).max;
              if (was > 0 && now > 0) amount = Math.floor((amount * now) / was);
            } catch {
              warnings.push(`${a.move}: the later hits are worked out against ${name(target)}'s Ice Face defenses; its Noice Face has lower Defense.`);
            }
          }
          hits = perHit.length - 1;
        } else {
          selfKO(side, a.move, true);
          if (selfSwitches(a.move)) pivot(side, a);
          return;
        }
      }
      if (moveData?.multihit && hits > 1 && a.outcome !== 'manual') {
        const landed = multiHit(side, target, a, amount, hits, minimumHP, moveData.name);
        struck[K(side)] = landed.dealt > 0;
        if (landed.dealt > 0) taken[K(target)] = { amount: landed.dealt, category: moveData.category };
        if (guards[K(target)] === 'Endure' && hp(target) === 1 && landed.dealt) event('action', `${name(target)} endures the hit.`);
        afterHit(b, tools, warnings, { side, a, actual: landed.dealt, first, flinched, landed: landed.landed, firstHit: landed.firstDealt, moveType });
        selfKO(side, a.move, landed.dealt > 0);
        destinyBond(side, before, a.move);
        if (landed.dealt > 0 && !ejectButton(side, a) && !redCard(side, a)) emergencyExit(side, a, hp(target) + landed.dealt, hp(target), landed.landed);
        return;
      }
      // Focus Band (expansion: checked before Sturdy and Focus Sash): 10% chance to hang on with 1 HP. Never
      // assumed; the player picks it.
      if (b.mode === 'rnb' && amount >= before && before > 0 && !minimumHP && a.outcome !== 'manual' &&
        mon(target).item === 'Focus Band' && !mon(target).itemSuppressed && mon(target).ability !== 'Klutz' && !b.magicRoom) {
        if (a.assume?.focusBand) {
          minimumHP = 1;
          event('action', `${name(target)} hangs on with its Focus Band (chosen; ${pct(FOCUS_BAND_CHANCE)} chance).`);
        } else event('note', `${name(target)}'s Focus Band: ${pct(FOCUS_BAND_CHANCE)} chance it hangs on with 1 HP · not assumed.`);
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
      struck[K(side)] = amount > 0;
      // Wonder Guard: only super-effective damaging moves hit (not Struggle; Mold Breaker ignores it).
      // pokeemerald-expansion counts the block as a miss (MOVE_RESULT_MISSED), not a failure.
      const factor = amount === 0 && moveType ? typeFactor(b, mon(side), mon(target), moveType) : 0;
      const wonderGuard = amount === 0 && a.outcome !== 'manual' && !counter && mon(target).ability === 'Wonder Guard' &&
        !MOLD_BREAKERS.includes(mon(side).ability) && a.move !== 'Struggle' && factor > 0 && factor <= 1;
      if (amount === 0 && a.outcome !== 'manual' && !counter && !wonderGuard) failed[K(side)] = true;
      setHP(target, before - actual);
      if (actual > 0 && !counter) taken[K(target)] = { amount: actual, category: moveData?.category ?? '' };
      if (ROLLING_MOVES.includes(a.move)) rolled[K(side)] = { move: a.move, hit: amount > 0 };
      // No damage because of the target's type or an ability that takes the move: said plainly, not as a 0 HP hit.
      const absorbed = amount === 0 && a.outcome !== 'manual' && !counter && !!absorbingAbility(mon(side), mon(target), moveType);
      const immune = amount === 0 && a.outcome !== 'manual' && !counter && !absorbed && !!moveType &&
        (typeFactor(b, mon(side), mon(target), moveType) === 0 || (moveType === 'Ground' && a.move !== 'Thousand Arrows' && !grounded(b, mon(target))));
      if (wonderGuard) event('action', `${name(side)} uses ${a.move} · ${name(target)}'s Wonder Guard: only super-effective moves hit it.`);
      else if (absorbed) event('action', `${name(side)} uses ${a.move}.`);
      else if (immune) event('action', `${name(side)} uses ${a.move} · it doesn't affect ${name(target)}.`);
      else event(
        'action',
        `${name(side)} uses ${a.move}${a.critical ? ' · critical hit' : ''} · ${a.outcome === 'manual' ? 'manual damage' : counter ? `${counter.factor}× the damage it took` : `${a.outcome} roll`}: ${actual} HP (${((actual / maxHP(target)) * 100).toFixed(1)}%) to ${name(target)}. ${hpText(target, before, hp(target))}${!hp(target) ? ' · fainted' : ''}${a.note ? ` · ${a.note}` : ''}`,
      );
      if (guards[K(target)] === 'Endure' && amount >= before && before > 1) event('action', `${name(target)} endures the hit.`);
      // Feint lifts the target's Protect, Detect, King's Shield … for the rest of the turn (Gen 6+).
      if (a.move === 'Feint' && !immune && !absorbed && guards[K(target)] && guards[K(target)] !== 'Endure') {
        delete guards[K(target)];
        event('action', `${name(target)}'s protection is lifted by Feint.`);
      }
      if (amount === 0 && a.outcome !== 'manual' && !counter) crash(side, a.move);
      if (amount > 0 && moveEffects(a.move)?.flags?.recharge) {
        mon(side).volatileStatus = ((mon(side).volatileStatus ?? 0) | MUST_RECHARGE) >>> 0;
        event('action', `${name(side)} must recharge next turn.`);
      }
      afterHit(b, tools, warnings, { side, a, actual, first, flinched , moveType });
      selfKO(side, a.move, amount > 0);
      destinyBond(side, before, a.move);
      const ejectedNow = actual > 0 && (ejectButton(side, a) || redCard(side, a) || emergencyExit(side, a, before, before - actual, 1));
      if (amount > 0 && selfSwitches(a.move) && !ejectedNow) pivot(side, a);
      if (actual > 0 && forcesSwitch(a.move)) drag(side, a);
    };
    /**
     * Double battles. Every action runs as a singles action between its user and one target: the battle's
     * "Pokémon out" are pointed at that pair (a view), so all the singles move logic applies. Around it: the
     * order of all four, targets, spread moves (each target in turn, 0.75× while two are hit), moves on the
     * partner, redirection, Wide Guard / Quick Guard, Helping Hand, and the end of the turn per Pokémon.
     */
    const doublesTurn = (): TurnResult => {
      type Seat = { side: TurnSide; slot: 0 | 1 };
      const seat: Record<TurnSide, [number | undefined, number | undefined]> = {
        player: [b.emptyPlayer ? undefined : b.active, b.active2],
        foe: [b.emptyFoe ? undefined : b.opponent, b.opponent2],
      };
      const rosterOf = (side: TurnSide) => (side === 'player' ? b.team : b.foes);
      const at = (s: Seat): Mon | undefined => {
        const i = seat[s.side][s.slot];
        return i === undefined ? undefined : rosterOf(s.side)[i];
      };
      const alive = (s: Seat) => (at(s)?.hp ?? 0) > 0;
      const otherSide = (side: TurnSide): TurnSide => (side === 'player' ? 'foe' : 'player');
      const seats: Seat[] = [{ side: 'player', slot: 0 }, { side: 'player', slot: 1 }, { side: 'foe', slot: 0 }, { side: 'foe', slot: 1 }];
      const sideKey = (side: TurnSide) => (side === 'player' ? 'playerSide' : 'foeSide');
      // Each Pokémon's action, kept apart from `input` (which each hit points at its own pair).
      const actions: Record<string, TurnAction | undefined> = { player0: input.player, player1: input.player2, foe0: input.foe, foe1: input.foe2 };
      const actionOf = (s: Seat): TurnAction | undefined => actions[s.side + s.slot];
      const startIds = Object.fromEntries(seats.map((s) => [s.side + s.slot, at(s)?.id ?? ''])) as Record<string, string>;
      const label = (s: Seat) => { const m = at(s); return m ? m.nickname || m.species : '—'; };
      /** Points the battle's two "Pokémon out" at a user and a target on opposite sides. */
      const view = (a: Seat, t: Seat) => {
        const p = a.side === 'player' ? a : t, f = a.side === 'foe' ? a : t;
        b.active = seat.player[p.slot] ?? b.active;
        b.opponent = seat.foe[f.slot] ?? b.opponent;
        // The partners out, so the bench (switches, Eject Button, Roar …) leaves them out.
        b.active2 = seat.player[1 - p.slot];
        b.opponent2 = seat.foe[1 - f.slot];
        b.emptyPlayer = false;
        b.emptyFoe = false;
        idsAtStart.player = startIds['player' + p.slot];
        idsAtStart.foe = startIds['foe' + f.slot];
      };
      /** After an action, a switch in the view changes who sits in that seat. */
      const keepSeats = (a: Seat, t: Seat) => {
        const p = a.side === 'player' ? a : t, f = a.side === 'foe' ? a : t;
        seat.player[p.slot] = b.active;
        seat.foe[f.slot] = b.opponent;
      };
      const opposite = (s: Seat): Seat | undefined => {
        const facing: Seat = { side: otherSide(s.side), slot: s.slot }, across: Seat = { side: otherSide(s.side), slot: (1 - s.slot) as 0 | 1 };
        return alive(facing) ? facing : alive(across) ? across : at(facing) ? facing : at(across) ? across : undefined;
      };
      const moveId = (move: string) => move.toLowerCase().replace(/[^a-z0-9]/g, '');
      const targetKind = (move: string): string => (MOVE_TARGETS as Record<string, string>)[moveId(move)] ?? 'selected';
      const moveInfo = (move: string) => generation(b.mode).moves.get(moveId(move));

      // Every Pokémon out must have an action; each is checked like a singles action.
      const fighters = seats.filter((s) => at(s) && alive(s));
      for (const s of fighters) if (!actionOf(s)) return fail(`Choose an action for ${label(s)}.`);
      for (const s of fighters) {
        const t = opposite(s);
        if (!t) continue;
        view(s, t);
        const own = lockAction(s.side, actionOf(s)!);
        actions[s.side + s.slot] = own;
        const mark = events.length;
        const skip: TurnAction = { move: '', outcome: 'skip', critical: false, manualDamage: 0, note: '' };
        const check = turnOrder(b, { ...input, [s.side]: own, [t.side]: skip, first: 'auto' } as TurnInput, tools);
        events.length = mark;
        if ('error' in check) return fail(check.error);
        if (own.outcome === 'switch' && seats.some((o) => o.side === s.side && o.slot !== s.slot && seat[o.side][o.slot] === own.switchIndex))
          return fail('That Pokémon is already out.');
      }
      for (const s of fighters) {
        const t = opposite(s);
        if (t) view(s, t);
        pinchBerry(s.side);
      }

      // Order: switches first, then priority, then Speed (Trick Room: slowest first). Ties are random in the
      // game: planned with your Pokémon first and the first slot before the second, and noted.
      const prio = new Map<string, number>(), speed = new Map<string, number>();
      const keyOf = (s: Seat) => s.side + s.slot;
      for (const s of fighters) {
        const a = actionOf(s)!, t = opposite(s);
        prio.set(keyOf(s), a.outcome === 'switch' ? 6 : a.outcome === 'skip' ? 0 : priorityFor(b, at(s)!, a.move));
        if (t) view(s, t);
        const [ps, fs] = battleSpeeds(b);
        speed.set(keyOf(s), s.side === 'player' ? ps : fs);
      }
      const queue = [...fighters].sort((x, y) => {
        const p = prio.get(keyOf(y))! - prio.get(keyOf(x))!;
        if (p) return p;
        const vx = speed.get(keyOf(x))!, vy = speed.get(keyOf(y))!;
        if (vx !== vy) return b.trickRoom ? vx - vy : vy - vx;
        // A tie the player decided (`assume.tieFirst`: this one wins it), else yours first, left before right.
        const wins = (s: Seat) => (actionOf(s)?.assume?.tieFirst ? 1 : 0);
        if (wins(x) !== wins(y)) return wins(y) - wins(x);
        return (x.side === 'player' ? 0 : 2) + x.slot - ((y.side === 'player' ? 0 : 2) + y.slot);
      });
      event('order', `Order: ${queue.map((s) => `${label(s)} (${speed.get(keyOf(s))})`).join(' → ')}${b.trickRoom ? ' · Trick Room: slowest first' : ''}.`);
      for (let i = 1; i < queue.length; i++) {
        const x = queue[i - 1], y = queue[i];
        if (prio.get(keyOf(x)) === prio.get(keyOf(y)) && speed.get(keyOf(x)) === speed.get(keyOf(y)))
          event('note', `${label(x)} and ${label(y)} tie on Speed: which goes first is random · planned with ${label(x)} first${actionOf(x)?.assume?.tieFirst && !actionOf(y)?.assume?.tieFirst ? ' (chosen; 50% chance)' : ''}.`);
      }

      const acted = new Set<string>();
      const wideGuard = new Set<TurnSide>(), quickGuard = new Set<TurnSide>();
      const spotlight: Partial<Record<TurnSide, { seat: Seat; move: string }>> = {};
      const helped = new Set<string>();
      const afterYou = new Set<string>(), quashed = new Set<string>();
      const handedOver = new Set<string>();
      const faintedDuringActions = new Set<TurnSide>();

      /** Runs the user's move on one target; `extraHit`: a spread move's next target. */
      const hit = (user: Seat, target: Seat, a: TurnAction, extraHit: boolean, oneTarget: boolean, instructed = false): TurnResult | undefined => {
        const ally = user.side === target.side;
        const userSide = user.side, targetSide: TurnSide = otherSide(user.side);
        // Telepathy: the partner's damaging moves don't hit it.
        if (ally && at(target)?.ability === 'Telepathy' && moveInfo(a.move)?.category !== 'Status') {
          event('action', `${label(target)}'s Telepathy: ${label(user)}'s ${a.move} doesn't hit it.`);
          return;
        }
        const saved = { team: b.team, foes: b.foes, playerSide: b.playerSide, foeSide: b.foeSide };
        if (ally) {
          // The partner is put on the other side of the view: same Pokémon object, its own side's effects.
          if (user.side === 'player') b = { ...b, foes: b.team, foeSide: b.playerSide, active: seat.player[user.slot]!, opponent: seat.player[target.slot]! };
          else b = { ...b, team: b.foes, playerSide: b.foeSide, opponent: seat.foe[user.slot]!, active: seat.foe[target.slot]! };
          b.allyView = true;
        } else view(user, target);
        const targetAction = actionOf(target);
        input = { ...input, [userSide]: a, [targetSide]: targetAction && !acted.has(keyOf(target)) ? targetAction : { move: '', outcome: 'skip', critical: false, manualDamage: 0, note: '' } };
        first = acted.has(keyOf(target)) ? targetSide : userSide;
        priorities = { [userSide]: prio.get(keyOf(user)) ?? 0, [targetSide]: prio.get(keyOf(target)) ?? 0 } as Record<TurnSide, number>;
        // The partners' effects for this hit, as the calculator's side flags: Helping Hand (1.5×), Battery
        // (special 1.3×), Power Spot (1.3×), Flower Gift (Cherrim in sun) on the attacker's side, Friend Guard
        // (0.75×) and Flower Gift on the target's side; Plus / Minus with a Plus or Minus partner.
        const flags: Partial<Record<TurnSide, Record<string, boolean>>> = {};
        const sunny = ['Sun', 'Harsh Sunshine'].includes(b.weather);
        if (!ally) {
          const userPartner = at({ side: user.side, slot: (1 - user.slot) as 0 | 1 }), targetPartner = at({ side: target.side, slot: (1 - target.slot) as 0 | 1 });
          const on = (m?: Mon) => !!m && m.hp > 0;
          flags[userSide] = {
            ...(helped.has(keyOf(user)) ? { isHelpingHand: true } : {}),
            ...(on(userPartner) && userPartner!.ability === 'Battery' ? { isBattery: true } : {}),
            ...(on(userPartner) && userPartner!.ability === 'Power Spot' ? { isPowerSpot: true } : {}),
            ...(sunny && [at(user), userPartner].some((m) => on(m) && m!.ability === 'Flower Gift') ? { isFlowerGift: true } : {}),
          };
          flags[targetSide] = {
            ...(on(targetPartner) && targetPartner!.ability === 'Friend Guard' ? { isFriendGuard: true } : {}),
            ...(sunny && [at(target), targetPartner].some((m) => on(m) && m!.ability === 'Flower Gift') ? { isFlowerGift: true } : {}),
          };
          if (['Plus', 'Minus'].includes(at(user)!.ability) && on(userPartner) && ['Plus', 'Minus'].includes(userPartner!.ability)) at(user)!.abilityOn = true;
        }
        // Leech Seed is kept per Pokémon in doubles: the side flag shows this target's own seed for the hit.
        const seededTarget = at(target)?.seededBy !== undefined, seededUser = at(user)?.seededBy !== undefined;
        if (!ally) {
          flags[targetSide] = { ...flags[targetSide], isSeeded: seededTarget };
          flags[userSide] = { ...flags[userSide], isSeeded: seededUser };
        }
        for (const side of Object.keys(flags) as TurnSide[]) b[sideKey(side)] = { ...b[sideKey(side)], ...flags[side] };
        b.oneTarget = oneTarget || undefined;
        const targetMon = at(target), hpBefore = targetMon?.hp ?? 0;
        const result = act(userSide, a, extraHit || instructed, extraHit);
        delete b.oneTarget;
        if (!ally) {
          // A new seed on the target is now its own, with the user's slot; Rapid Spin cleared the user's.
          const targetNow = at(target), userNow = at(user);
          if (targetNow && b[sideKey(targetSide)].isSeeded && !seededTarget && targetNow.id === mon(targetSide).id) targetNow.seededBy = user.slot;
          if (userNow && seededUser && !b[sideKey(userSide)].isSeeded) delete userNow.seededBy;
        }
        for (const side of Object.keys(flags) as TurnSide[]) {
          const rest = { ...(b[sideKey(side)] as Record<string, unknown>) };
          for (const key of Object.keys(flags[side]!)) delete rest[key];
          b[sideKey(side)] = rest as Battle['playerSide'];
        }
        if (!ally && ['Plus', 'Minus'].includes(at(user)?.ability ?? '')) at(user)!.abilityOn = false;
        if (ally) {
          // Back from the mirrored view: the partner's changes live in its own roster and side.
          const after = b;
          delete after.allyView;
          if (user.side === 'player') {
            const team = after.team === after.foes ? after.team : after.team.map((m, i) => (i === seat.player[target.slot] ? after.foes[i] : m));
            b = { ...after, team, foes: saved.foes, foeSide: saved.foeSide, playerSide: after.foeSide !== saved.playerSide ? after.foeSide : after.playerSide };
          } else {
            const foes = after.team === after.foes ? after.foes : after.foes.map((m, i) => (i === seat.foe[target.slot] ? after.team[i] : m));
            b = { ...after, foes, team: saved.team, playerSide: saved.playerSide, foeSide: after.playerSide !== saved.foeSide ? after.playerSide : after.foeSide };
          }
        } else keepSeats(user, target);
        // Flame Burst: the target's partner loses 1/16 of its max HP when the hit lands (expansion
        // MOVE_EFFECT_FLAME_BURST; Magic Guard keeps it out).
        if (a.move === 'Flame Burst' && !result && targetMon && targetMon.hp < hpBefore) {
          const splash = at({ side: target.side, slot: (1 - target.slot) as 0 | 1 });
          if (splash && splash.hp > 0 && splash.ability !== 'Magic Guard' && !(ally && splash === at(user))) {
            const p = pokemon(splash, b.mode), max = p.maxHP() as number, now = p.originalCurHP as number;
            const lost = Math.min(now, Math.max(1, Math.floor(max / 16)));
            splash.hp = ((now - lost) / max) * 100;
            event('action', `Flame Burst splashes ${splash.nickname || splash.species}: −${lost} HP. ${now} → ${now - lost} / ${max} HP${now - lost <= 0 ? ' · fainted' : ''}.`);
          }
        }
        return result;
      };

      /** Current Speed of a Pokémon out (Tailwind, paralysis, boosts …). */
      const speedNow = (s: Seat): number => {
        const t = opposite(s);
        if (!at(s) || !t) return 0;
        view(s, t);
        const [ps, fs] = battleSpeeds(b);
        return s.side === 'player' ? ps : fs;
      };
      for (let turnIndex = 0; turnIndex < queue.length; turnIndex++) {
        const user = queue[turnIndex];
        if (turnIndex > 0) {
          // Gen 8 (B_RECALC_TURN_AFTER_ACTIONS): after each action, Pokémon that haven't moved yet are re-sorted
          // by their Speed now, within the same priority (a Tailwind or Icy Wind this turn already counts).
          const rest = queue.slice(turnIndex);
          const was = rest.map(keyOf).join();
          if (rest.some((s) => afterYou.has(keyOf(s)) || quashed.has(keyOf(s)))) {
            // After You and Quash fix the order for the rest of the turn (expansion: no recalculation then).
          } else {
          for (const s of rest) speed.set(keyOf(s), speedNow(s));
          rest.sort((x, y) => {
            const p = prio.get(keyOf(y))! - prio.get(keyOf(x))!;
            if (p) return p;
            const vx = speed.get(keyOf(x))!, vy = speed.get(keyOf(y))!;
            return vx === vy ? 0 : b.trickRoom ? vx - vy : vy - vx;
          });
          if (rest.map(keyOf).join() !== was) {
            queue.splice(turnIndex, rest.length, ...rest);
            event('order', `New order after the Speed change: ${rest.map((s) => `${label(s)} (${speed.get(keyOf(s))})`).join(' → ')}.`);
            turnIndex--;
            continue;
          }
          }
        }
        if (!at(user) || !alive(user)) {
          if (at(user)) event('action', `${label(user)} cannot act: it fainted earlier this turn.`);
          continue;
        }
        if (at(user)!.id !== startIds[keyOf(user)]) continue; // it left (Eject Button, dragged out): the newcomer doesn't move
        let a = actionOf(user)!;
        const mark = events.length;
        const before = seatIds();
        const itemsBefore = seatItems();
        const facing = opposite(user);
        if (a.outcome === 'switch' || a.outcome === 'skip' || !facing) {
          const r = facing ? hit(user, facing, a, false, true) : undefined;
          acted.add(keyOf(user));
          if (r) return r;
          entries(before, facing);
          continue;
        }
        // Expanding Force hits both opponents in Psychic Terrain when its user is grounded (Gen 8).
        const kind = a.move === 'Expanding Force' && b.terrain === 'Psychic' && at(user) && grounded(b, at(user)!) ? 'foes' : targetKind(a.move), data = moveInfo(a.move);
        const foesAlive = seats.filter((s) => s.side !== user.side && alive(s));
        const partner: Seat = { side: user.side, slot: (1 - user.slot) as 0 | 1 };
        // Helping Hand: the partner's move this turn is 1.5× (fails without a partner that still moves).
        if (a.move === 'Helping Hand') {
          const m = at(user)!, slot = m.moves.indexOf(a.move);
          if (m.pp && slot >= 0) m.pp[slot] = Math.max(0, m.pp[slot] - 1);
          m.previousMove = a.move;
          m.firstTurn = false;
          if (alive(partner) && !acted.has(keyOf(partner))) {
            helped.add(keyOf(partner));
            event('action', `${label(user)} uses Helping Hand · ${label(partner)}'s move this turn is 1.5× stronger.`);
          } else event('action', `${label(user)} uses Helping Hand · it fails: ${alive(partner) ? `${label(partner)} already moved` : 'no partner'}.`);
          acted.add(keyOf(user));
          continue;
        }
        /** The user's own move bookkeeping for moves handled here instead of through a hit. */
        const spend = () => {
          const m = at(user)!, slot = m.moves.indexOf(a.move);
          if (m.pp && slot >= 0) m.pp[slot] = Math.max(0, m.pp[slot] - 1);
          m.previousMove = a.move;
          m.firstTurn = false;
          usedMove[K(user.side)] = a.move;
          acted.add(keyOf(user));
        };
        const partnerOn = alive(partner) ? at(partner)! : undefined;
        const chosenSeat: Seat | undefined = a.target ? { side: a.target.side, slot: a.target.slot } : undefined;
        const queuedAfter = (s: Seat) => queue.findIndex((q, k) => k > turnIndex && q.side === s.side && q.slot === s.slot);
        if (a.move === 'Coaching' || a.move === 'Aromatic Mist') {
          // Coaching: the partner's Attack and Defense +1; Aromatic Mist: the partner's Sp. Def +1.
          spend();
          if (!partnerOn) { event('action', `${label(user)} uses ${a.move} · it fails: no partner.`); continue; }
          const boost = a.move === 'Coaching' ? { atk: 1, def: 1 } : { spd: 1 };
          const texts = applyBoosts(b, partnerOn, at(user)!, boost, false, sideKey(user.side));
          event('action', `${label(user)} uses ${a.move} · ${texts.length ? texts.join(' · ') : 'it fails'}.`);
          continue;
        }
        if (a.move === 'After You' || a.move === 'Quash') {
          // After You: the target moves right after the user; Quash: the target moves last.
          const target = chosenSeat && !(chosenSeat.side === user.side && chosenSeat.slot === user.slot) ? chosenSeat : a.move === 'After You' ? partner : facing;
          spend();
          const k = queuedAfter(target);
          if (k < 0 || !alive(target)) { event('action', `${label(user)} uses ${a.move} · it fails: ${label(target)} already moved.`); continue; }
          const [moved] = queue.splice(k, 1);
          if (a.move === 'After You') queue.splice(turnIndex + 1, 0, moved);
          else queue.push(moved);
          (a.move === 'After You' ? afterYou : quashed).add(keyOf(moved));
          event('action', `${label(user)} uses ${a.move} · ${label(target)} ${a.move === 'After You' ? 'moves next' : 'moves last'}.`);
          continue;
        }
        if (a.move === 'Ally Switch') {
          // Gen 8: always works (+2 priority); the two swap places.
          spend();
          if (!partnerOn) { event('action', `${label(user)} uses Ally Switch · it fails: no partner.`); continue; }
          const who = label(user), withWhom = label(partner);
          const [x, y] = [seat[user.side][0], seat[user.side][1]];
          seat[user.side] = [y, x];
          const swapKeys = (o: Record<string, string>) => { const k0 = user.side + '0', k1 = user.side + '1'; [o[k0], o[k1]] = [o[k1], o[k0]]; };
          swapKeys(startIds);
          for (const s of queue) if (s.side === user.side) s.slot = (1 - s.slot) as 0 | 1;
          [actions[user.side + '0'], actions[user.side + '1']] = [actions[user.side + '1'], actions[user.side + '0']];
          for (const set of [acted, helped, afterYou, quashed]) {
            const k0 = user.side + '0', k1 = user.side + '1', h0 = set.has(k0), h1 = set.has(k1);
            set.delete(k0); set.delete(k1);
            if (h0) set.add(k1);
            if (h1) set.add(k0);
          }
          event('action', `${who} uses Ally Switch · it swaps places with ${withWhom}.`);
          continue;
        }
        if (a.move === 'Follow Me' || a.move === 'Rage Powder') {
          spend();
          spotlight[user.side] = { seat: user, move: a.move };
          event('action', `${label(user)} uses ${a.move} · it becomes the center of attention: the opponents' single-target moves go to it this turn.`);
          continue;
        }
        if (a.move === 'Spotlight') {
          const target = chosenSeat && chosenSeat.side !== user.side ? chosenSeat : facing;
          spend();
          if (!alive(target)) { event('action', `${label(user)} uses Spotlight · it fails.`); continue; }
          spotlight[target.side] = { seat: target, move: 'Spotlight' };
          event('action', `${label(user)} uses Spotlight · ${label(target)} becomes the center of attention: its side's opponents' single-target moves go to it this turn.`);
          continue;
        }
        if (a.move === 'Instruct' && chosenSeat && chosenSeat.side === user.side && chosenSeat.slot !== user.slot) {
          // Instruct on the partner: it repeats its last move at the Pokémon opposite (or the one it chose this turn).
          spend();
          const ally = at(partner);
          const repeat = ally?.previousMove;
          const why = !ally || !alive(partner) ? 'no partner' : instructFails(ally, !!((ally.volatileStatus ?? 0) & MUST_RECHARGE)) ?? (repeat ? undefined : 'it has no move to repeat');
          if (why) { event('action', `${label(user)} uses Instruct · it fails: ${why}.`); continue; }
          event('action', `${label(user)} uses Instruct · ${label(partner)} uses ${repeat} again.`);
          const own = actionOf(partner);
          const same = own && own.move === repeat && !['switch', 'skip', 'manual', 'miss'].includes(own.outcome);
          const aimed = same && own!.target && own!.target.side !== partner.side ? { side: own!.target.side, slot: own!.target.slot } as Seat : opposite(partner);
          if (!aimed) continue;
          const r = hit(partner, alive(aimed) ? aimed : (opposite(partner) ?? aimed), {
            move: repeat!, outcome: same ? own!.outcome : rollFor(input.damageMode, partner.side), critical: false, manualDamage: 0, note: '',
          }, false, true, true);
          if (r) return r;
          continue;
        }
        if (a.move === 'Pollen Puff' && chosenSeat && chosenSeat.side === user.side && chosenSeat.slot !== user.slot) {
          // Pollen Puff on the partner heals half its HP instead of hurting it.
          spend();
          if (!partnerOn) { event('action', `${label(user)} uses Pollen Puff · it fails: no partner.`); continue; }
          view(partner, opposite(partner) ?? facing);
          if (partnerOn.healBlockTurnsRemaining) { event('action', `${label(user)} uses Pollen Puff · ${label(partner)} can't heal (Heal Block).`); continue; }
          const before = hp(partner.side), heal = Math.floor(maxHP(partner.side) / 2);
          setHP(partner.side, Math.min(maxHP(partner.side), before + heal));
          event('action', `${label(user)} uses Pollen Puff on ${label(partner)} · ${hpText(partner.side, before, hp(partner.side))}.`);
          continue;
        }
        let targets: Seat[] = [];
        if (kind === 'foes') targets = foesAlive;
        else if (kind === 'foesAndAlly') targets = [...foesAlive, ...(alive(partner) ? [partner] : [])];
        else if (kind === 'ally') targets = alive(partner) ? [partner] : [];
        else if (['user', 'all', 'foeField', 'depends'].includes(kind)) targets = [facing];
        else {
          // One target: the chosen one (default: the Pokémon opposite). A fainted target is replaced by the
          // other opponent (Gen 5+). Outrage-style random targets: the player's pick, else the one opposite.
          let chosen: Seat = a.target ? { side: a.target.side, slot: a.target.slot } : facing;
          if (chosen.side === user.side && chosen.slot === user.slot) chosen = facing;
          if (kind === 'random' && foesAlive.length > 1)
            event('note', `${a.move} hits a random opponent (50% each) · planned on ${label(a.target && a.target.side !== user.side ? chosen : facing)}.`);
          if (chosen.side !== user.side && !alive(chosen)) chosen = foesAlive[0] ?? chosen;
          // Follow Me / Rage Powder draw single-target moves from the other side; Lightning Rod / Storm Drain
          // draw Electric / Water moves (Stalwart, Propeller Tail and Snipe Shot ignore it).
          const ignores = ['Stalwart', 'Propeller Tail'].includes(at(user)!.ability) || a.move === 'Snipe Shot';
          const center = spotlight[otherSide(user.side)];
          if (!ignores && chosen.side !== user.side && center && alive(center.seat) &&
              !(center.move === 'Rage Powder' && (pokemon(at(user)!, b.mode).types.includes('Grass') || at(user)!.ability === 'Overcoat' || at(user)!.item === 'Safety Goggles'))) {
            if (center.seat.slot !== chosen.slot) event('note', `${label(center.seat)}'s ${center.move} draws ${a.move} to it.`);
            chosen = center.seat;
          } else if (!ignores) {
            const rod = data?.type === 'Electric' ? 'Lightning Rod' : data?.type === 'Water' ? 'Storm Drain' : '';
            const drawer = rod && seats.find((s) => !(s.side === user.side && s.slot === user.slot) && alive(s) && at(s)!.ability === rod &&
              !(s.side === chosen.side && s.slot === chosen.slot));
            if (drawer && !(chosen.side === drawer.side && chosen.slot === drawer.slot)) {
              event('note', `${label(drawer)}'s ${rod} draws ${a.move} to it.`);
              chosen = drawer;
            }
          }
          targets = [chosen];
        }
        if (!targets.length) {
          at(user)!.firstTurn = false;
          event('action', `${label(user)}'s ${a.move} has no target.`);
          acted.add(keyOf(user));
          continue;
        }
        // Dragon Darts with two opponents out hits each of them once; it hits one twice when the other can't be hit
        // (fainted, immune, protected) (Gen 8, expansion).
        if (a.move === 'Dragon Darts' && targets.length === 1 && targets[0].side !== user.side) {
          const other = foesAlive.find((x) => x.slot !== targets[0].slot);
          const guard = other && guards['id:' + at(other)!.id];
          if (other && typeFactor(b, at(user)!, at(other)!, 'Dragon') > 0 && !(guard && guard !== 'Endure')) {
            targets = [targets[0], other];
            b.dartsSplit = true;
            event('note', `Dragon Darts hits each opponent once.`);
          }
        }
        const spread = kind === 'foes' || kind === 'foesAndAlly';
        let first_ = true, blocked = false;
        // Explosion and its kind hit every target; the user faints once the move is over (expansion).
        if (spread && moveEffects(a.move)?.selfdestruct) b.holdSelfKO = true;
        if (spread) b.spreadMove = {};
        for (const target of targets) {
          if (!first_ && (!alive(user) || at(user)!.id !== startIds[keyOf(user)])) break;
          if (!first_ && !alive(target)) continue;
          // Wide Guard stops spread moves on its side; Quick Guard stops moves with raised priority.
          if (spread && wideGuard.has(target.side) && target.side !== user.side) {
            event('action', `${label(user)}'s ${a.move} is blocked from ${label(target)} by Wide Guard.`);
            blocked = true;
            continue;
          }
          if (quickGuard.has(target.side) && target.side !== user.side && (prio.get(keyOf(user)) ?? 0) > 0 && a.outcome !== 'switch') {
            event('action', `${label(user)}'s ${a.move} is blocked by Quick Guard.`);
            blocked = true;
            continue;
          }
          // A spread move on a target it can't affect (Earthquake on a Flying partner): said, not a 0 HP hit.
          if (spread && !first_ && data && typeFactor(b, at(user)!, at(target)!, data.type) === 0 && !['Thousand Arrows'].includes(a.move)) {
            event('action', `${label(user)}'s ${a.move} doesn't affect ${label(target)}.`);
            continue;
          }
          const result = hit(user, target, a, !first_, !spread || targets.filter(alive).length < 2);
          if (result) {
            for (const k of ['dartsSplit', 'spreadMove', 'holdSelfKO', 'heldSelfKO'] as const) delete (result.battle as Battle)[k];
            return result;
          }
          if (first_) {
            first_ = false;
            // Didn't get to use the move (asleep, flinched, fully paralyzed …): no other targets.
            if (usedMove[K(user.side)] !== a.move) break;
          }
        }
        delete b.dartsSplit;
        if (b.spreadMove) {
          const pending = b.spreadMove;
          const against = targets.find((x) => x.side !== user.side && at(x)) ?? opposite(user);
          if (Object.keys(pending).length && against && at(user)) {
            view(user, against);
            spreadMoveEnd(b, tools, user.side);
            keepSeats(user, against);
          }
          delete b.spreadMove;
        }
        if (b.holdSelfKO) {
          const fainted = b.heldSelfKO;
          delete b.holdSelfKO;
          delete b.heldSelfKO;
          const m = at(user);
          if (fainted && m && m.hp > 0) {
            m.hp = 0;
            event('action', `${label(user)} faints from using ${a.move}.`);
          }
        }
        if (first_ && blocked) {
          // Every target was guarded: the move was still used.
          const m = at(user)!, slot = m.moves.indexOf(a.move);
          if (m.pp && slot >= 0) m.pp[slot] = Math.max(0, m.pp[slot] - 1);
          m.previousMove = a.move;
          m.firstTurn = false;
        }
        // Protecting moves that guard the whole side.
        const used = usedMove['id:' + at(user)?.id];
        if (used === 'Haze' && !failedNow(mark, user)) {
          for (const s of seats) if (at(s) && alive(s)) at(s)!.boosts = { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 } as Mon['boosts'];
          event('action', 'Haze: every Pokémon’s stat changes are reset.');
        }
        if (used === 'Perish Song' && !failedNow(mark, user))
          for (const s of seats) {
            const m = at(s);
            if (!m || !alive(s) || m.perishCount !== undefined || (m.ability === 'Soundproof' && !(s.side === user.side && s.slot === user.slot))) continue;
            m.perishCount = 3;
            event('action', `${label(s)} hears Perish Song: it faints in 3 turns unless it switches out.`);
          }
        if (['Howl', 'Life Dew', 'Jungle Healing'].includes(used ?? '') && !failedNow(mark, user) && alive(partner)) {
          // Gen 8: they also reach the partner (Howl: Attack +1 unless Soundproof; Life Dew / Jungle Healing: 1/4 HP).
          const ally = at(partner)!;
          view(partner, opposite(partner) ?? facing);
          if (used === 'Howl') {
            if (ally.ability === 'Soundproof') event('action', `${label(partner)}'s Soundproof blocks Howl.`);
            else applyBoosts(b, ally, at(user)!, { atk: 1 }, false, sideKey(partner.side)).forEach((text) => event('action', `Howl · ${text}.`));
          } else if (!ally.healBlockTurnsRemaining) {
            const before = hp(partner.side);
            setHP(partner.side, Math.min(maxHP(partner.side), before + Math.floor(maxHP(partner.side) / 4)));
            if (used === 'Jungle Healing' && ally.status) ally.status = '';
            event('action', `${used} · ${label(partner)}: ${hpText(partner.side, before, hp(partner.side))}.`);
          }
        }
        if (used === 'Wish' && !failedNow(mark, user)) b[sideKey(user.side)] = { ...b[sideKey(user.side)], wishSlot: user.slot };
        if (FUTURE_MOVES.includes(used ?? '') && !failedNow(mark, user)) {
          const aimed = a.target && a.target.side !== user.side ? a.target.slot : (opposite(user)?.slot ?? 0);
          b[sideKey(otherSide(user.side))] = { ...b[sideKey(otherSide(user.side))], futureSlot: aimed };
        }
        if ((used === 'Flower Shield' || used === 'Rototiller') && !failedNow(mark, user)) {
          // The move ran on the user and one Pokémon out; the other Grass types out get the boost too.
          const boost = used === 'Flower Shield' ? { def: 1 } : { atk: 1, spa: 1 };
          for (const s of seats) {
            const m = at(s);
            if (!m || !alive(s) || (s.side === user.side && s.slot === user.slot) || (targets[0] && s.side === targets[0].side && s.slot === targets[0].slot)) continue;
            if (!(m.currentTypes ?? (pokemon(m, b.mode).types as string[])).includes('Grass') || (used === 'Rototiller' && !grounded(b, m))) continue;
            applyBoosts(b, m, at(user)!, boost, s.side !== user.side, sideKey(s.side)).forEach((text) => event('action', `${used} · ${text}.`));
          }
        }
        // Dancer (expansion MOVEEND_DANCER): every other Pokémon out with Dancer copies a dance that worked, the
        // slowest first, at the dance's target (the user instead when that target is on the dancer's side).
        if (used && DANCE_MOVES.includes(used) && !failedNow(mark, user)) {
          const aimed = targets[0] ?? user;
          const dancers = seats.filter((s) => alive(s) && !(s.side === user.side && s.slot === user.slot) && at(s)!.ability === 'Dancer')
            .sort((x, y) => (speed.get(keyOf(x)) ?? 0) - (speed.get(keyOf(y)) ?? 0));
          for (const d of dancers) {
            if (!alive(d) || at(d)!.ability !== 'Dancer') continue;
            if (used === 'Lunar Dance' || used === 'Petal Dance') {
              event('note', `${label(d)}'s Dancer copies ${used}${used === 'Lunar Dance' ? ' (it faints)' : ' (no lock-in)'} · set it by hand if it matters.`);
              continue;
            }
            const self = moveInfo(used)?.target === 'self';
            const foesOfD = seats.filter((s) => s.side !== d.side && alive(s));
            const toward = self ? foesOfD[0] : aimed.side === d.side ? user : aimed;
            if (!toward || !alive(toward)) continue;
            event('action', `${label(d)}'s Dancer copies ${used}.`);
            const result = hit(d, toward, { move: used, outcome: rollFor(input.damageMode, d.side), critical: false, manualDamage: 0, note: '' } as TurnAction, true, true, true);
            if (result) return result;
          }
        }
        if (used === 'Wide Guard' && !failedNow(mark, user)) wideGuard.add(user.side);
        if (used === 'Quick Guard' && !failedNow(mark, user)) quickGuard.add(user.side);
        afterAction(user, mark);
        symbiosis(itemsBefore);
        acted.add(keyOf(user));
        entries(before);
        receivers();
        soulHeart(seats.map((s) => [at(s), sideKey(s.side)]));
        neutralizingGas(b, pokemonOut(b), (text) => event('action', text + '.'));
        primalWeather(b, pokemonOut(b), (text) => event('action', text + '.'));
        for (const s of seats) if (at(s) && !alive(s)) faintedDuringActions.add(s.side);
      }
      /** Receiver / Power of Alchemy: the partner of a Pokémon that just fainted takes its ability. */
      function receivers() {
        const NOT_COPIED = ['Receiver', 'Power of Alchemy', 'Trace', 'Forecast', 'Flower Gift', 'Multitype', 'Illusion', 'Wonder Guard', 'Zen Mode', 'Imposter', 'Stance Change', 'Power Construct', 'Schooling', 'Comatose', 'Shields Down', 'Disguise', 'RKS System', 'Battle Bond', 'Ice Face', 'Gulp Missile', 'Neutralizing Gas', 'Hunger Switch'];
        for (const s of seats) {
          const m = at(s);
          if (!m || alive(s) || handedOver.has(m.id)) continue;
          handedOver.add(m.id);
          const p: Seat = { side: s.side, slot: (1 - s.slot) as 0 | 1 };
          const heir = at(p);
          if (!heir || !alive(p) || !['Receiver', 'Power of Alchemy'].includes(heir.ability) || NOT_COPIED.includes(m.ability)) continue;
          event('action', `${label(p)}'s ${heir.ability}: it takes ${label(s)}'s ${m.ability}.`);
          heir.ability = m.ability;
        }
      }
      function seatItems(): Record<string, string | undefined> {
        return Object.fromEntries(seats.map((s) => [at(s)?.id ?? keyOf(s), at(s)?.item]));
      }
      /**
       * Symbiosis (expansion TrySymbiosis): when a Pokémon uses up its held item (eaten, a Gem, Weakness Policy …), the
       * partner with Symbiosis passes it its own item at once. Not when the item was knocked off or stolen.
       */
      function symbiosis(itemsBefore: Record<string, string | undefined>) {
        for (const s of seats) {
          const m = at(s);
          if (!m || !alive(s) || m.item || !itemsBefore[m.id] || m.previousItem !== itemsBefore[m.id]) continue;
          const p: Seat = { side: s.side, slot: (1 - s.slot) as 0 | 1 };
          const giver = at(p);
          if (!giver || !alive(p) || giver.ability !== 'Symbiosis' || !giver.item || b.magicRoom) continue;
          m.item = giver.item;
          giver.previousItem = giver.item;
          giver.item = '';
          event('action', `${label(p)}'s Symbiosis: it passes its ${m.item} to ${label(s)}.`);
        }
      }
      function seatIds(): Record<string, string | undefined> {
        return Object.fromEntries(seats.map((s) => [keyOf(s), at(s)?.id]));
      }
      /**
       * A Pokémon that came in during the action: in doubles its Intimidate reaches both opponents, but the
       * switch only applied it to the one in view (`faced`, default the one opposite).
       */
      function entries(before: Record<string, string | undefined>, faced?: Seat) {
        for (const s of seats) {
          const m = at(s);
          if (!m || m.id === before[keyOf(s)] || !alive(s) || m.ability !== 'Intimidate') continue;
          const hitAlready = faced && faced.side !== s.side ? faced : opposite(s);
          for (const o of seats.filter((x) => x.side !== s.side && alive(x) && !(hitAlready && x.slot === hitAlready.slot))) {
            view(s, o);
            const source = pokemon(m, b.mode), foe = pokemon(at(o)!, b.mode);
            source.abilityOn = true;
            const was = { ...at(o)!.boosts };
            checkIntimidate(generation(b.mode), source, foe);
            at(o)!.boosts = { ...at(o)!.boosts, ...foe.boosts };
            const drop = (at(o)!.boosts.atk || 0) - (was.atk || 0);
            if (drop) event('action', `Intimidate: ${label(o)}'s Attack ${drop > 0 ? '+' : ''}${drop} (now ${at(o)!.boosts.atk > 0 ? '+' : ''}${at(o)!.boosts.atk}).`);
            else event('action', `Intimidate: ${label(o)}'s Attack doesn't drop.`);
            adrenalineOrb(b, at(o)!, o.side, was.atk || 0, (text) => event('action', text + '.'));
            for (const [stat, text] of [['spe', 'Speed'], ['spa', 'Sp. Atk']] as const) {
              const d = ((at(o)!.boosts as Record<string, number>)[stat] || 0) - ((was as Record<string, number>)[stat] || 0);
              if (d) event('action', `${label(o)}'s ${text} ${d > 0 ? '+' : ''}${d}.`);
            }
            if (at(o)!.ability === 'Rattled' && drop < 0) {
              applyBoosts(b, at(o)!, at(o)!, { spe: 1 }, false, sideKey(o.side)).forEach((text) => event('action', `Rattled: ${text}.`));
            }
          }
        }
      }
      function failedNow(mark: number, s: Seat): boolean {
        const own = label(s);
        return !!failed['id:' + at(s)?.id] || events.slice(mark).some((e) => e.phase === 'action' && e.text.startsWith(own) && / · it fails/.test(e.text));
      }
      /** What the singles loop does after each action: streak, last move failed, White Herb, Unburden. */
      function afterAction(user: Seat, mark: number) {
        const t = opposite(user);
        if (!t || !at(user)) return;
        view(user, t);
        const side = user.side, k = K(side);
        const didFail = failedNow(mark, user);
        if (mon(side) && usedMove[k] && sameMove[k] !== undefined && mon(side).previousMove === usedMove[k]) mon(side).sameMoveTurns = sameMove[k]! + 1;
        if (mon(side) && (usedMove[k] || didFail)) {
          if (didFail) mon(side).lastMoveFailed = true;
          else delete mon(side).lastMoveFailed;
        }
        for (const s of seats) {
          const o = opposite(s);
          if (!at(s) || !o) continue;
          view(s, o);
          whiteHerb(tools, s.side);
        }
        unburden(tools, heldAtStart);
        forecast(b, (text) => event('action', text + '.'));
        fieldItems(b, pokemonOut(b), (text) => event('action', text + '.'));
      }

      // After all actions: Rollout and rampage counters, lost charges.
      for (const s of seats) {
        const t = opposite(s);
        if (!at(s) || !t) continue;
        view(s, t);
        const side = s.side, k = K(side);
        updateRollout(mon(side), rolled[k]?.move, !!rolled[k]?.hit);
        if (hp(side)) {
          const used = usedMove[k];
          const result: RampageTurn | undefined = stopped[k] ?? (used ? (struck[k] ? 'hit' : 'no effect') : undefined);
          updateRampage(b, mon(side), mon(otherSide(side)), used, result, !!actionOf(s)?.assume?.rampageEnds).forEach((text) => event('timer', text));
        }
        const charged = chargingAtStart[k];
        if (charged && mon(side).chargingMove === charged) {
          endCharge(mon(side));
          if (hp(side) > 0) event('note', `${name(side)} lost its ${charged} charge.`);
        }
      }
      // Retaliate, as in singles but for either Pokémon of a side.
      for (const side of faintedDuringActions) b[sideKey(side)] = { ...b[sideKey(side)], retaliateTimer: 2 };
      for (const side of ['player', 'foe'] as TurnSide[])
        if (b[sideKey(side)]?.retaliateTimer > 0) b[sideKey(side)] = { ...b[sideKey(side)], retaliateTimer: b[sideKey(side)].retaliateTimer - 1 };
      // End of the turn: each Pokémon still in, fastest first; field timers count down once (advanceTurn).
      const residualOrder = [...seats].filter((s) => at(s) && alive(s)).sort((x, y) => (speed.get(keyOf(y)) ?? 0) - (speed.get(keyOf(x)) ?? 0));
      for (const s of residualOrder) {
        const p: Seat = { side: s.side, slot: (1 - s.slot) as 0 | 1 };
        if (at(s)!.ability === 'Healer' && alive(p) && at(p)!.status) {
          if (actionOf(s)?.assume?.healer) {
            const m = at(p)!;
            event('timer', `${label(s)}'s Healer cures ${label(p)}'s status (chosen; 30% chance).`);
            m.status = '';
            delete m.toxicCounter;
            delete m.sleepTurnsElapsed;
            delete m.sleepTurnsRemaining;
          } else event('note', `${label(s)}'s Healer: 30% chance to cure ${label(p)}'s status at the end of the turn · not assumed.`);
        }
      }
      for (const s of residualOrder) {
        const t = opposite(s);
        if (!t) continue;
        view(s, t);
        // Leech Seed: this Pokémon's own seed, drained to the Pokémon now in the seeder's slot.
        const seed = at(s)!.seededBy;
        const healer: Seat | undefined = seed !== undefined ? { side: otherSide(s.side), slot: seed } : undefined;
        view(s, healer && alive(healer) ? healer : t);
        b[sideKey(s.side)] = { ...b[sideKey(s.side)], isSeeded: seed !== undefined };
        // Wish and Future Sight land on their own slot: hidden from the other Pokémon of that side.
        const field = b[sideKey(s.side)] as Record<string, unknown>;
        const hidden: Record<string, unknown> = {};
        for (const [key, slotKey] of [['wishTurns', 'wishSlot'], ['wishHp', 'wishSlot'], ['futureSight', 'futureSlot']] as const)
          if (field[key] !== undefined && field[slotKey] !== undefined && field[slotKey] !== s.slot) hidden[key] = field[key];
        if (Object.keys(hidden).length) {
          const rest = { ...field };
          for (const key of Object.keys(hidden)) delete rest[key];
          b[sideKey(s.side)] = rest as Battle['playerSide'];
        }
        const before = hp(s.side) > 0;
        const residual = resolveEndTurn(b, 'max', { [s.side]: actionOf(s)?.assume }, s.side);
        events.push(...residual.events);
        warnings.push(...residual.warnings);
        b = residual.battle;
        {
          const after = { ...(b[sideKey(s.side)] as Record<string, unknown>), ...hidden };
          delete after.isSeeded;
          if (after.wishTurns === undefined) delete after.wishSlot;
          if (after.futureSight === undefined) delete after.futureSlot;
          b[sideKey(s.side)] = after as Battle['playerSide'];
        }
        if (before && !hp(s.side)) b[sideKey(s.side)] = { ...b[sideKey(s.side)], retaliateTimer: 2 };
        pinchBerry(s.side);
      }
      soulHeart(seats.map((s) => [at(s), sideKey(s.side)]));
      neutralizingGas(b, pokemonOut(b), (text) => event('action', text + '.'));
      primalWeather(b, pokemonOut(b), (text) => event('action', text + '.'));
      unburden(tools, heldAtStart);
      forecast(b, (text) => event('action', text + '.'));
      fieldItems(b, pokemonOut(b), (text) => event('action', text + '.'));

      // Fainted Pokémon: a slot with someone left on the bench waits for a choice; otherwise it stays empty.
      const bench = (side: TurnSide) =>
        rosterOf(side).map((m, i) => [m, i] as const).filter(([m, i]) => m.hp > 0 && i !== seat[side][0] && i !== seat[side][1]).length;
      const lost = (side: TurnSide) => !rosterOf(side).some((m) => m.hp > 0);
      let empty1 = { player: false, foe: false }, empty2 = { player: false, foe: false };
      if (lost('player') && lost('foe')) event('note', 'Both sides have no Pokémon left.');
      else for (const side of ['player', 'foe'] as TurnSide[]) {
        if (lost(side)) {
          event('note', side === 'player' ? 'You have no Pokémon left · the battle is lost.' : 'They have no Pokémon left · you win.');
          continue;
        }
        let left = bench(side);
        for (const slot of [0, 1] as const) {
          const s: Seat = { side, slot };
          if (!at(s) || alive(s)) continue;
          if (left > 0) {
            left--;
            if (slot === 0) empty1[side] = true;
            else empty2[side] = true;
            event('note', `${label(s)} fainted · choose who comes in next.`);
          } else if (slot === 1) seat[side][1] = undefined;
          else if (alive({ side, slot: 1 })) {
            // Only the second Pokémon is left: it is the one out.
            seat[side][0] = seat[side][1];
            seat[side][1] = undefined;
          }
        }
      }
      b.active = seat.player[0] ?? b.active;
      b.opponent = seat.foe[0] ?? b.opponent;
      b.active2 = seat.player[1];
      b.opponent2 = seat.foe[1];
      b.emptyPlayer = empty1.player || undefined;
      b.emptyFoe = empty1.foe || undefined;
      b.emptyPlayer2 = empty2.player || undefined;
      b.emptyFoe2 = empty2.foe || undefined;
      if (b.active2 === undefined) delete b.active2;
      if (b.opponent2 === undefined) delete b.opponent2;
      for (const k of ['emptyPlayer', 'emptyFoe', 'emptyPlayer2', 'emptyFoe2'] as const) if (!b[k]) delete b[k];
      const timed = b;
      const next = advanceTurn(timed, start.turn ?? 1);
      forecast(next, (text) => event('timer', text + '.'));
      for (const [key, text] of TIMED_EFFECTS) {
        if (!effectActive(timed, key)) continue;
        const count = timed.effectTurns?.[key];
        if (count !== undefined)
          event('timer', `${key === 'weather' ? timed.weather : key === 'terrain' ? `${timed.terrain} Terrain` : text}: ${count} → ${count - 1} turns${count === 1 ? ' · expired' : ''}.`);
      }
      event('note', `Turn ${start.turn ?? 1} → ${next.turn}.`);
      return { battle: next, events, warnings: [...new Set(warnings)] };
    };
    if (b.doubles) return doublesTurn();
    for (const side of [first, first === 'player' ? 'foe' : 'player'] as TurnSide[]) {
      const mark = events.length;
      const hitBefore = taken[K(side === 'player' ? 'foe' : 'player')];
      const statsBefore = snapshot();
      const stop = act(side, input[side]);
      if (stop) return stop;
      ejectPack(statsBefore, side);
      soulHeart([[mon('player'), 'playerSide'], [mon('foe'), 'foeSide']]);
      neutralizingGas(b, pokemonOut(b), (text) => event('action', text + '.'));
      primalWeather(b, pokemonOut(b), (text) => event('action', text + '.'));
      {
        // Bide stores the damage its user takes from moves while it waits (expansion gTakenDmg).
        const other: TurnSide = side === 'player' ? 'foe' : 'player';
        const hitNow = taken[K(other)];
        if (hitNow && hitNow !== hitBefore && mon(other)?.bide) mon(other).bide!.stored += hitNow.amount;
      }
      // A move that ran sets or clears the failure flag; a turn it couldn't move keeps it.
      const own = name(side);
      const failedNow = failed[K(side)] || events.slice(mark).some((e) => e.phase === 'action' && e.text.startsWith(own) && / · it fails/.test(e.text));
      if (mon(side) && usedMove[K(side)] && sameMove[K(side)] !== undefined && mon(side).previousMove === usedMove[K(side)]) mon(side).sameMoveTurns = sameMove[K(side)]! + 1;
      if (mon(side) && (usedMove[K(side)] || failedNow)) {
        if (failedNow) mon(side).lastMoveFailed = true;
        else delete mon(side).lastMoveFailed;
      }
      // Dancer: the other Pokémon copies a dance move that worked, right after it (expansion MOVEEND_DANCER).
      const dancer: TurnSide = side === 'player' ? 'foe' : 'player', danced = usedMove[K(side)];
      if (danced && !failedNow && mon(dancer) && hp(dancer) > 0 && mon(dancer).ability === 'Dancer') {
        if (danced === 'Lunar Dance') event('note', `${name(dancer)}'s Dancer copies Lunar Dance (it faints) · not simulated.`);
        else if (DANCE_MOVES.includes(danced)) {
          const effect = moveEffects(danced)?.category === 'Status' ? statusAction(b, dancer, danced, false, true) : undefined;
          if (effect) effect.forEach((text) => event('action', `${name(dancer)}'s Dancer copies ${danced} · ${text}.`));
          else if (danced === 'Petal Dance') event('note', `${name(dancer)}'s Dancer copies Petal Dance right after (no lock-in) · set its damage by hand if it matters.`);
          else {
            // A damaging dance (Fiery Dance, Revelation Dance, Aqua Step): it hits the dancer's user back at once,
            // with the planned-damage roll, spending no PP.
            event('action', `${name(dancer)}'s Dancer copies ${danced}.`);
            const stop = act(dancer, { move: danced, outcome: rollFor(input.damageMode, dancer), critical: false, manualDamage: 0, note: '' } as TurnAction, true, true);
            if (stop) return stop;
          }
        }
      }
      for (const each of ['player', 'foe'] as TurnSide[]) whiteHerb(tools, each);
      unburden(tools, heldAtStart);
      forecast(b, (text) => event('action', text + '.'));
      fieldItems(b, pokemonOut(b), (text) => event('action', text + '.'));
    }
    for (const side of ['player', 'foe'] as TurnSide[]) if (mon(side)) updateRollout(mon(side), rolled[K(side)]?.move, !!rolled[K(side)]?.hit);
    for (const side of ['player', 'foe'] as TurnSide[]) {
      if (!mon(side) || !hp(side)) continue;
      const used = usedMove[K(side)];
      const result: RampageTurn | undefined = stopped[K(side)] ?? (used ? (struck[K(side)] ? 'hit' : 'no effect') : undefined);
      updateRampage(b, mon(side), mon(side === 'player' ? 'foe' : 'player'), used, result, !!input[side].assume?.rampageEnds).forEach((text) => event('timer', text));
    }
    for (const side of ['player', 'foe'] as TurnSide[]) {
      // It couldn't release the move (asleep, flinched, paralyzed…): the charge is lost.
      const charged = chargingAtStart[K(side)];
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
    soulHeart([[mon('player'), 'playerSide'], [mon('foe'), 'foeSide']]);
    neutralizingGas(b, pokemonOut(b), (text) => event('action', text + '.'));
    primalWeather(b, pokemonOut(b), (text) => event('action', text + '.'));
    for (const side of [first, first === 'player' ? 'foe' : 'player'] as TurnSide[]) pinchBerry(side);
    unburden(tools, heldAtStart);
    forecast(b, (text) => event('action', text + '.'));
    fieldItems(b, pokemonOut(b), (text) => event('action', text + '.'));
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
    forecast(next, (text) => event('timer', text + '.'));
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
