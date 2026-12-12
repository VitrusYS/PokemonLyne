import { ACUPRESSURE_STATS, acupressure, statusAction } from './statusActions';
import { CALLING_MOVES, instructFails, meFirstCopy, resolveCall } from './callMoves';
import { sleepTalkMoves, wakeTurns } from './sleep';
import { applyActivation, confusionCount, countUnknownConfusion, loafsThisTurn, MUST_RECHARGE, setConfusion } from './activation';
import { INFATUATION_BITS, snapOutChance } from './actionChance';
import { moveEffects } from './moveEffects';
import { resolveEndTurn } from './endTurn';
import { turnTools, switchOut, afterHit, contactRecoilPerHit } from './turnSteps';
import { resolveHits, splitHits } from './multiHit';
import { damageSubstitute, hitsSubstitute } from './substitute';
import { blockedMove, guardBlocks, guardOf, protectStreak, useGuard, type Guard } from './protect';
import { endRoost } from './recovery';
import { applyBaton, batonState, benchOf, dragBlocked, forcesSwitch, selfSwitches, switchMoveWorked } from './switchMoves';
import { bondTriggers, endBond, escapeBlocked, faintMoveFailed, grudgeTriggers } from './faintMoves';
import {
  battleSpeeds,
  clone,
  damage,
  generation,
  pokemon,
  moveRestriction,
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
  outcome: 'min' | 'max' | 'miss' | 'manual' | 'skip' | 'switch';
  /** 'switch': who comes in. A pivot move (U-turn, Baton Pass …): who comes in after it. */
  switchIndex?: number;
  /** Roar, Whirlwind, Dragon Tail, Circle Throw: the benched Pokémon dragged in (random in the game). */
  forcedIndex?: number;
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
    delete m.electrified;
    delete m.powdered;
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
function boostedDamage(b: Battle, user: Mon, side: TurnSide, move: string, critical: boolean) {
  const base = generation(b.mode).moves.get(move.toLowerCase().replace(/[^a-z0-9]/g, ''))?.basePower ?? 0;
  if (!base) return damage(b, side, move, critical);
  const edits = user.moveEdits;
  user.moveEdits = { ...edits, [move]: { ...edits?.[move], basePower: Math.floor(base * 1.5) } };
  try {
    return damage(b, side, move, critical);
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
      ['min', 'max', 'miss', 'manual', 'skip', 'switch'].includes(a.outcome) &&
      (a.outcome !== 'switch' ||
        (Number.isInteger(a.switchIndex) && a.switchIndex >= 0 && a.switchIndex < 6)) &&
      (a.switchIndex === undefined ||
        a.outcome === 'switch' ||
        (selfSwitches(a.move) && Number.isInteger(a.switchIndex) && a.switchIndex >= 0 && a.switchIndex < 6)) &&
      (a.forcedIndex === undefined ||
        (forcesSwitch(a.move) && Number.isInteger(a.forcedIndex) && a.forcedIndex >= 0 && a.forcedIndex < 6)) &&
      (a.rollIndex === undefined ||
        (Number.isInteger(a.rollIndex) && a.rollIndex >= 0 && a.rollIndex < 256)) &&
      (a.calledMove === undefined || (typeof a.calledMove === 'string' && ['Sleep Talk', ...CALLING_MOVES].includes(a.move))) &&
      (a.raisedStat === undefined || (a.move === 'Acupressure' && (ACUPRESSURE_STATS as readonly string[]).includes(a.raisedStat))) &&
      (a.protect === undefined || ['works', 'fails'].includes(a.protect)) &&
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

export function priorityFor(b: Battle, mon: Mon, move: string): number {
  const gen = generation(b.mode),
    data = gen.moves.get(move.toLowerCase().replace(/[^a-z0-9]/g, ''));
  if (!data) throw new Error(`Choose a valid move for ${mon.species}.`);
  // The damage dex omits some negative-priority entries because damage does not use them.
  const negative: Record<string, number> = {
    'Trick Room': -7,
    // From Gen 8 on Teleport switches the user out at −6.
    ...(gen.num >= 8 ? { Teleport: -6 } : {}),
    Roar: -6,
    Whirlwind: -6,
    'Dragon Tail': -6,
    'Circle Throw': -6,
    Counter: -5,
    'Mirror Coat': -5,
    Avalanche: -4,
    Revenge: -4,
    'Focus Punch': -3,
  };
  let priority = (gen.num >= 5 ? negative[move] : undefined) ?? data.priority ?? 0;
  if (mon.ability === 'Prankster' && data.category === 'Status') priority++;
  if (mon.ability === 'Gale Wings' && data.type === 'Flying' && (gen.num === 6 || mon.hp === 100))
    priority++;
  if (
    mon.ability === 'Triage' &&
    (data.drain ||
      ['Recover', 'Roost', 'Synthesis', 'Moonlight', 'Morning Sun', 'Life Dew'].includes(move))
  )
    priority += 3;
  return priority;
}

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
  /** A multi-hit move, one hit at a time (see multiHit.ts). Returns what the hits did. */
  const multiHit = (side: TurnSide, target: TurnSide, a: TurnAction, amount: number, hits: number, minimumHP: number, moveName: string) => {
    const defender = mon(target);
    const before = hp(target);
    const sash = defender.item === 'Focus Sash' && tools.holdsItem(target);
    const sturdy =
      defender.ability === 'Sturdy' &&
      !['Mold Breaker', 'Teravolt', 'Turboblaze'].includes(mon(side).ability);
    const berryItem = defender.item;
    const result = resolveHits({
      hp: before,
      maxHP: maxHP(target),
      perHit: splitHits(amount, hits),
      endure: b.mode === 'rnb' ? (sash ? 'Focus Sash' : sturdy ? 'Sturdy' : undefined) : undefined,
      berryHeal: tools.berryHeal(target),
      minimumHP,
      recoil: { hp: hp(side), perHit: contactRecoilPerHit(b, tools, side, moveName) },
    });
    setHP(target, result.hp);
    const count =
      result.landed >= hits ? `${hits} hits`
      : result.attackerFainted ? `${result.landed} of ${hits} hits before it faints to contact damage`
      : `${result.landed} of ${hits} hits, the rest not needed`;
    event(
      'action',
      `${name(side)} uses ${moveName}${a.critical ? ' · critical hit' : ''} · ${a.outcome} roll, ${count}: ${result.dealt} HP (${((result.dealt / maxHP(target)) * 100).toFixed(1)}%) to ${name(target)}. ${hpText(target, before, result.hp)}${!result.hp ? ' · fainted' : ''}${a.note ? ` · ${a.note}` : ''}`,
    );
    if (result.endured) {
      event('action', `${name(target)} · ${result.endured} holds on through the first hit${result.landed > 1 ? ', not the next one' : ''}.`);
      if (result.endured === 'Focus Sash') {
        defender.previousItem = defender.item;
        defender.item = '';
      }
    }
    if (result.berry) {
      defender.previousItem = berryItem;
      defender.item = '';
      event('recovery', `${name(target)} · ${berryItem} eaten after hit ${result.berry.afterHit}: +${result.berry.gain} HP.`);
    }
    return result;
  };
  const flinched = new Set<TurnSide>();
  /** Damage each side took from the other's move this turn (Counter, Mirror Coat, Metal Burst). */
  const taken: Partial<Record<TurnSide, { amount: number; category: string }>> = {};
  /** Protect, Endure and the other shields that worked this turn. */
  const guards: Partial<Record<TurnSide, Guard>> = {};
  /** Explosion-type moves: the user faints ('always' even when it misses; 'ifHit' only when it lands). */
  const selfKO = (side: TurnSide, move: string, landed: boolean) => {
    const kind = moveEffects(move)?.selfdestruct;
    if (!kind || (kind === 'ifHit' && !landed) || !hp(side)) return;
    const before = hp(side);
    setHP(side, 0);
    event('action', `${name(side)} faints from using ${move}. ${hpText(side, before, 0)}`);
  };
  /** A move just knocked out a Pokémon with Destiny Bond up: its attacker faints too. */
  const destinyBond = (side: TurnSide, targetBefore: number, move: string) => {
    const target: TurnSide = side === 'player' ? 'foe' : 'player';
    if (!targetBefore || hp(target)) return;
    const grudge = grudgeTriggers(mon(target), mon(side), move);
    if (grudge) event('action', grudge + '.');
    if (!hp(side) || !bondTriggers(mon(target), mon(side))) return;
    const before = hp(side);
    setHP(side, 0);
    event('action', `${name(target)} took ${name(side)} down with it · Destiny Bond. ${hpText(side, before, 0)}`);
  };
  /** Pokémon dragged out this turn before they moved, by the side they were on. */
  const dragged = new Map<TurnSide, string>();
  /** The user of a pivot move switches out; Baton Pass hands its stat changes and effects on. */
  const pivot = (side: TurnSide, a: TurnAction) => {
    if (!hp(side) || !benchOf(b, side).length) return;
    if (a.switchIndex === undefined) {
      event('note', `${name(side)} switches out after ${a.move} · choose who comes in to plan the rest.`);
      return;
    }
    const passed = a.move === 'Baton Pass' ? batonState(b, side) : undefined;
    b = switchOut(b, tools, warnings, side, a, (next) => (b = next));
    if (passed) event('action', applyBaton(b, side, passed) + '.');
    pinchBerry(side);
  };
  /** Roar, Whirlwind, Dragon Tail, Circle Throw: the target leaves and a benched Pokémon comes in. */
  const drag = (side: TurnSide, a: TurnAction) => {
    const target: TurnSide = side === 'player' ? 'foe' : 'player';
    if (!hp(target) || !benchOf(b, target).length || dragBlocked(b, a.move, mon(target))) return;
    if (a.forcedIndex === undefined) {
      event('note', `${name(target)} is dragged out and a random Pokémon comes in · choose which one to plan the rest.`);
      return;
    }
    const out = name(target);
    if (moveEffects(a.move)?.category !== 'Status') event('action', `${out} is dragged out.`);
    b = switchOut(b, tools, warnings, target, { ...a, switchIndex: a.forcedIndex }, (next) => (b = next), 'dragged');
    dragged.set(target, out);
    pinchBerry(target);
  };
  const THAW_MOVES = ['Flame Wheel', 'Sacred Fire', 'Flare Blitz', 'Fusion Flare', 'Scald', 'Steam Eruption', 'Burn Up', 'Pyro Ball', 'Scorching Sands'];
  try {
    b.effectTurns = { ...b.effectTurns, ...input.remaining };
    const sides: TurnSide[] = ['player', 'foe'];
    if (!hp('player') || !hp('foe'))
      return fail(
        'The starting position contains a fainted Pokémon. Choose its replacement first.',
      );
    for (const side of ['player', 'foe'] as TurnSide[]) pinchBerry(side);
    const priorities = { player: 0, foe: 0 };
    for (const side of sides) {
      const a = input[side];
      if (a.outcome === 'switch') {
        const roster = side === 'player' ? b.team : b.foes;
        const index = side === 'player' ? b.active : b.opponent;
        if (a.switchIndex === index || !roster[a.switchIndex!] || roster[a.switchIndex!].hp <= 0)
          return fail('Choose a living benched Pokémon to switch in.');
        if (mon(side).ingrained && !(mon(side).item === 'Shed Shell' && !mon(side).itemSuppressed))
          return fail('Ingrain keeps this Pokémon from switching out.');
        if (mon(side).noRetreat && !(mon(side).item === 'Shed Shell' && !mon(side).itemSuppressed))
          return fail('No Retreat keeps this Pokémon from switching out.');
        if (b.fairyLock && !pokemon(mon(side), b.mode).types.includes('Ghost') && !(mon(side).item === 'Shed Shell' && !mon(side).itemSuppressed))
          return fail("Fairy Lock keeps every Pokémon from switching out this turn.");
        if (escapeBlocked(b, mon(side))) return fail("This Pokémon can't escape: it can't switch out while the trapper stays in.");
        if (mon(side).trappingTurnsRemaining && !pokemon(mon(side), b.mode).types.includes('Ghost'))
          return fail('This Pokémon is trapped; switch escape exceptions need a manual branch.');
        priorities[side] = 6;
      } else if (a.outcome !== 'skip') priorities[side] = priorityFor(b, mon(side), a.move);
      const other: TurnSide = side === 'player' ? 'foe' : 'player';
      if (a.outcome !== 'switch' && a.switchIndex !== undefined && !benchOf(b, side).includes(a.switchIndex))
        return fail(`Choose a living benched Pokémon to come in after ${a.move}.`);
      if (a.forcedIndex !== undefined && !benchOf(b, other).includes(a.forcedIndex))
        return fail(`Choose a living benched Pokémon for ${a.move} to drag in.`);
      if (!['skip', 'switch', 'manual'].includes(a.outcome)) {
        const reason = moveRestriction(mon(side), b.mode, a.move, undefined, mon(other));
        if (reason) return fail(`${name(side)} cannot use ${a.move}: ${reason}.`);
      }
      if (a.outcome === 'manual' && !a.note.trim())
        return fail(`Explain ${name(side)}'s manual outcome in its note.`);
      if (!['skip', 'switch'].includes(a.outcome) && !mon(side).moves.includes(a.move))
        return fail(`${name(side)} does not have ${a.move} in this snapshot's moveset.`);
    }
    const [ps, fs] = battleSpeeds(b);
    if (!Number.isFinite(ps) || !Number.isFinite(fs))
      return fail('Unable to calculate the starting speed stats.');
    const specialOrder = sides.some(
      (s) =>
        ['Quick Claw', 'Custap Berry', 'Lagging Tail', 'Full Incense'].includes(mon(s).item) ||
        ['Stall', 'Quick Draw', 'Mycelium Might'].includes(mon(s).ability),
    );
    let first: TurnSide;
    if (input.first !== 'auto') {
      first = input.first;
      event(
        'order',
        `${name(first)} moves first · explicit branch assumption. Priority ${priorities.player} : ${priorities.foe}; speed ${ps} : ${fs}.`,
      );
    } else if (input.player.outcome === 'skip' || input.foe.outcome === 'skip') {
      first = input.player.outcome === 'skip' ? 'foe' : 'player';
      event('order', 'Only the recorded non-skipped action is resolved.');
    } else if (specialOrder || (priorities.player === priorities.foe && ps === fs)) {
      return fail(
        specialOrder
          ? 'Order depends on an item or ability. Choose which side moves first for this branch.'
          : 'Speed tie: choose which side wins the tie for this branch.',
      );
    } else {
      first =
        priorities.player !== priorities.foe
          ? priorities.player > priorities.foe
            ? 'player'
            : 'foe'
          : (b.trickRoom ? ps < fs : ps > fs)
            ? 'player'
            : 'foe';
      event(
        'order',
        `${name(first)} moves first · ${priorities.player !== priorities.foe ? `${input[first].move} priority ${priorities[first] >= 0 ? '+' : ''}${priorities[first]} (${priorities.player} vs ${priorities.foe})` : `${b.trickRoom ? 'Trick Room, ' : ''}speed ${ps} vs ${fs}`}.`,
      );
    }
    if (b.weather)
      event(
        'note',
        `${b.weather} is active during these actions${input.remaining.weather ? ` · ${input.remaining.weather} turns remaining at start` : ' · duration unspecified'}.`,
      );
    warnings.push(
      'Projected actions: random secondary effects and unsupported mechanics still require review. Without recorded action checks, immobilization is a manual assumption; this is not a complete safety guarantee.',
    );
    /** One side's action this turn. Returns a result only when the turn stops (an error or a decision to make). */
    const act = (side: TurnSide, chosen: TurnAction, instructed = false): TurnResult | undefined => {
      let a = chosen;
      const target: TurnSide = side === 'player' ? 'foe' : 'player';
      if (dragged.has(side)) {
        event('action', `${dragged.get(side)} was dragged out before it could move.`);
        return;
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
        if (reason && ['Taunted', 'Disabled', 'Tormented', 'Heal Blocked', 'Imprisoned'].includes(reason)) {
          own.firstTurn = false;
          const why =
            reason === 'Taunted' ? 'taunted'
            : reason === 'Disabled' ? 'it is disabled'
            : reason === 'Tormented' ? 'tormented, it used it last turn'
            : reason === 'Imprisoned' ? `${name(target)}'s Imprison`
            : 'Heal Block';
          event('action', `${name(side)} cannot use ${a.move}: ${why}; no PP spent.`);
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
        const m = mon(side);
        if (m.status === 'slp') {
          // Snore and Sleep Talk count the sleep down like any other move.
          const sleepMove = ['Sleep Talk', 'Snore'].includes(a.move);
          const wake = wakeTurns(m);
          if (wake === 1) {
            m.status = '';
            delete m.sleepTurnsRemaining;
            event('action', `${name(side)} wakes up.`);
          } else {
            if (m.sleepTurnsRemaining !== undefined)
              m.sleepTurnsRemaining = Math.max(0, m.sleepTurnsRemaining - (m.ability === 'Early Bird' ? 2 : 1));
            m.sleepTurnsElapsed = (m.sleepTurnsElapsed ?? 0) + 1;
            const left = wake !== undefined ? `wakes in ${wake - 1} turn${wake - 1 === 1 ? '' : 's'}` : '';
            if (sleepMove) {
              event('action', `${name(side)} is asleep${left ? ` · ${left}` : wake === undefined ? ' · assumed it stays asleep' : ''}.`);
            } else {
              event('action', wake !== undefined
                ? `${name(side)} is asleep and can't move · ${left}.`
                : `${name(side)} is asleep and can't move · assumed; it may wake up (wake turn unknown).`);
              return;
            }
          }
        }
        if (m.status === 'frz' && !THAW_MOVES.includes(a.move)) {
          event('action', `${name(side)} is frozen and can't move · assumed; 20% chance to thaw.`);
          return;
        }
        const bits = m.volatileStatus ?? 0;
        if (loafsThisTurn(m, wasFirstTurn)) {
          // Truant's loafing turn also takes the place of a pending recharge.
          delete m.previousMove;
          if (bits & MUST_RECHARGE) m.volatileStatus = (bits & ~MUST_RECHARGE) >>> 0;
          event('action', `${name(side)} is loafing around and can't move (Truant).`);
          return;
        }
        if (bits & MUST_RECHARGE) {
          m.volatileStatus = (bits & ~MUST_RECHARGE) >>> 0;
          event('action', `${name(side)} must recharge and can't move.`);
          return;
        }
        const confusion = confusionCount(m);
        if (confusion > 0) {
          setConfusion(m, confusion - 1);
          if (confusion === 1) event('action', `${name(side)} snaps out of confusion.`);
          else event('note', `${name(side)} is confused · 33% chance it hits itself, not assumed.`);
        } else if (m.confusionTurnsElapsed !== undefined) {
          const snap = snapOutChance(m.confusionTurnsElapsed);
          countUnknownConfusion(m);
          event(
            'note',
            `${name(side)} is confused · ${snap ? `${Math.round(snap * 100)}% chance it snaps out, ` : ''}33% chance it hits itself, not assumed.`,
          );
        }
        if (m.status === 'par') event('note', `${name(side)} is paralyzed · 25% chance it can't move, not assumed.`);
        if (bits & INFATUATION_BITS) event('note', `${name(side)} is infatuated · 50% chance it can't move, not assumed.`);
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
          return;
        }
      }
      const streak = protectStreak(mon(side));
      const ownPrevious = mon(side).previousMove;
      const chosenMove = a.move;
      mon(side).previousMove = a.move;
      delete mon(side).calledBy;
      const slot = mon(side).moves.indexOf(a.move);
      if (mon(side).pp && slot >= 0)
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
      if (a.critical && (target === 'player' ? b.playerSide : b.foeSide).isLuckyChant) {
        event('note', `${name(side)}'s ${a.move} can't be a critical hit: Lucky Chant.`);
        a = { ...a, critical: false };
      }
      if (guardOf(a.move)) {
        const used = useGuard(tools, side, a, streak, side !== first, wasFirstTurn);
        if (used.guard) guards[side] = used.guard;
        event('action', used.text + '.');
        return;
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
      if (a.outcome === 'miss') {
        event(
          'action',
          `${name(side)} uses ${a.move} · assumed miss, 0 damage${a.note ? ` · ${a.note}` : ''}.`,
        );
        selfKO(side, a.move, false);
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
          outcome: same ? own.outcome : 'max',
          critical: same ? own.critical : false,
          ...(same && own.rollIndex !== undefined ? { rollIndex: own.rollIndex } : {}),
          manualDamage: 0,
          note: '',
        }, true);
      }
      let amount: number;
      let hits = 1;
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
        const r = meFirst ? boostedDamage(b, mon(side), side, a.move, a.critical) : damage(b, side, a.move, a.critical);
        if (r.error) return fail(r.error);
        if (r.category === 'Status') {
          const effect = a.move === 'Acupressure' ? acupressure(b, side, a.raisedStat) : statusAction(b, side, a.move, false, side !== first);
          if (effect) {
            effect.forEach((text) => event('action', `${name(side)} uses ${a.move} · ${text}.`));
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
          afterHit(b, tools, warnings, { side, a, actual: dealt + landed.dealt, first, flinched, landed: used + landed.landed });
          destinyBond(side, before, a.move);
        } else afterHit(b, tools, warnings, { side, a, actual: dealt, first, flinched, intoSubstitute: true });
        selfKO(side, a.move, true);
        if (selfSwitches(a.move)) pivot(side, a);
        return;
      }
      if (moveData?.multihit && hits > 1 && a.outcome !== 'manual') {
        const landed = multiHit(side, target, a, amount, hits, minimumHP, moveData.name);
        if (landed.dealt > 0) taken[target] = { amount: landed.dealt, category: moveData.category };
        if (guards[target] === 'Endure' && hp(target) === 1 && landed.dealt) event('action', `${name(target)} endures the hit.`);
        afterHit(b, tools, warnings, { side, a, actual: landed.dealt, first, flinched, landed: landed.landed });
        selfKO(side, a.move, landed.dealt > 0);
        destinyBond(side, before, a.move);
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
      setHP(target, before - actual);
      if (actual > 0 && !counter) taken[target] = { amount: actual, category: moveData?.category ?? '' };
      event(
        'action',
        `${name(side)} uses ${a.move}${a.critical ? ' · critical hit' : ''} · ${a.outcome === 'manual' ? 'manual damage' : counter ? `${counter.factor}× the damage it took` : `${a.outcome} roll`}: ${actual} HP (${((actual / maxHP(target)) * 100).toFixed(1)}%) to ${name(target)}. ${hpText(target, before, hp(target))}${!hp(target) ? ' · fainted' : ''}${a.note ? ` · ${a.note}` : ''}`,
      );
      if (guards[target] === 'Endure' && amount >= before && before > 1) event('action', `${name(target)} endures the hit.`);
      if (amount > 0 && moveEffects(a.move)?.flags?.recharge) {
        mon(side).volatileStatus = ((mon(side).volatileStatus ?? 0) | MUST_RECHARGE) >>> 0;
        event('action', `${name(side)} must recharge next turn.`);
      }
      afterHit(b, tools, warnings, { side, a, actual, first, flinched });
      selfKO(side, a.move, amount > 0);
      destinyBond(side, before, a.move);
      if (amount > 0 && selfSwitches(a.move)) pivot(side, a);
      if (actual > 0 && forcesSwitch(a.move)) drag(side, a);
    };
    for (const side of [first, first === 'player' ? 'foe' : 'player'] as TurnSide[]) {
      const stop = act(side, input[side]);
      if (stop) return stop;
    }
    const residual = resolveEndTurn(b);
    events.push(...residual.events);
    warnings.push(...residual.warnings);
    b = residual.battle;
    for (const side of [first, first === 'player' ? 'foe' : 'player'] as TurnSide[]) pinchBerry(side);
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
