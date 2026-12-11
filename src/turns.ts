import { statusAction, statusBlocked, inflict, applyBoosts, STATUS_NAMES } from './statusActions';
import { wakeTurns } from './sleep';
import { applyActivation } from './activation';
import { resolveEndTurn } from './endTurn';
import { switchEntry } from './battleEffects';
import { moveEffects, secondaryEffects } from './moveEffects';
import { checkIntimidate, checkDownload } from '../vendor/run-and-bun/src/mechanics/util';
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
export type TurnActivation = {
  thaw?: boolean;
  confusion?: 'act' | 'selfHit';
  selfHitRollIndex?: number;
  paralysis?: 'act' | 'blocked';
};
export type TurnAction = {
  move: string;
  outcome: 'min' | 'max' | 'miss' | 'manual' | 'skip' | 'switch';
  switchIndex?: number;
  /** Uniform damage-roll slot, used by the outcome explorer; never a HP override. */
  rollIndex?: number;
  critical: boolean;
  manualDamage: number;
  note: string;
  /** Explicit action checks selected by the explorer; absent in legacy/manual assumptions. */
  activation?: TurnActivation;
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
  for (const side of [b.playerSide, b.foeSide]) {
    side.isProtected = false;
    side.isHelpingHand = false;
  }
  return b;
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
      (a.rollIndex === undefined ||
        (Number.isInteger(a.rollIndex) && a.rollIndex >= 0 && a.rollIndex < 256)) &&
      Number.isInteger(a.manualDamage) &&
      a.manualDamage >= 0 &&
      a.manualDamage <= 10000 &&
      (a.activation === undefined ||
        (!['skip', 'switch', 'manual'].includes(a.outcome) &&
          a.activation &&
          typeof a.activation === 'object' &&
          !Array.isArray(a.activation) &&
          Object.keys(a.activation).every((k) =>
            ['thaw', 'confusion', 'selfHitRollIndex', 'paralysis'].includes(k),
          ) &&
          (a.activation.thaw === undefined || typeof a.activation.thaw === 'boolean') &&
          (a.activation.confusion === undefined ||
            ['act', 'selfHit'].includes(a.activation.confusion)) &&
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
  const mon = (side: TurnSide) => (side === 'player' ? b.team[b.active] : b.foes[b.opponent]);
  const hp = (side: TurnSide) => pokemon(mon(side), b.mode).originalCurHP as number;
  const maxHP = (side: TurnSide) => pokemon(mon(side), b.mode).maxHP() as number;
  const name = (side: TurnSide) => mon(side).nickname || mon(side).species;
  const setHP = (side: TurnSide, n: number) => {
    mon(side).hp = (n / maxHP(side)) * 100;
  };
  const hpText = (side: TurnSide, before: number, after: number) =>
    `${before} → ${after} / ${maxHP(side)} HP (${((after / maxHP(side)) * 100).toFixed(1)}%)`;
  const event = (phase: TurnEvent['phase'], text: string) => events.push({ phase, text });
  const heal = (side: TurnSide, amount: number, source: string) => {
    if (hp(side) <= 0) return;
    const before = hp(side),
      gain = Math.min(maxHP(side) - before, Math.max(1, Math.floor(amount)));
    setHP(side, before + gain);
    event(
      'recovery',
      `${name(side)} · ${source}: +${gain} HP (+${((gain / maxHP(side)) * 100).toFixed(1)}%). ${hpText(side, before, before + gain)}${gain === 0 ? ' · already at full HP' : ''}`,
    );
  };
  const holdsItem = (side: TurnSide) =>
    !mon(side).itemSuppressed && mon(side).ability !== 'Klutz';
  /** Sitrus/Oran Berry: eaten as soon as the holder is at half HP or less. */
  const pinchBerry = (side: TurnSide) => {
    const other: TurnSide = side === 'player' ? 'foe' : 'player';
    const item = mon(side).item;
    if (!['Sitrus Berry', 'Oran Berry'].includes(item) || !holdsItem(side)) return;
    if (hp(side) <= 0 || hp(side) > maxHP(side) / 2) return;
    if (mon(other) && hp(other) > 0 && mon(other).ability === 'Unnerve') return;
    mon(side).previousItem = item;
    mon(side).item = '';
    heal(side, item === 'Sitrus Berry' ? Math.max(1, Math.floor(maxHP(side) / 4)) : 10, `${item} consumed`);
  };
  const flinched = new Set<TurnSide>();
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
        if (mon(side).trappingTurnsRemaining && !pokemon(mon(side), b.mode).types.includes('Ghost'))
          return fail('This Pokémon is trapped; switch escape exceptions need a manual branch.');
        priorities[side] = 6;
      } else if (a.outcome !== 'skip') priorities[side] = priorityFor(b, mon(side), a.move);
      if (!['skip', 'switch', 'manual'].includes(a.outcome)) {
        const reason = moveRestriction(mon(side), b.mode, a.move);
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
    for (const side of [first, first === 'player' ? 'foe' : 'player'] as TurnSide[]) {
      let a = input[side];
      const target: TurnSide = side === 'player' ? 'foe' : 'player';
      if (!hp(side)) {
        event('action', `${name(side)} cannot act: it fainted earlier this turn.`);
        continue;
      }
      if (a.outcome === 'switch') {
        const outgoing = name(side);
        if (mon(side).ability === 'Regenerator')
          heal(side, maxHP(side) / 3, 'Regenerator on switching out');
        if (mon(side).ability === 'Natural Cure') mon(side).status = '';
        const entry = switchEntry(b, side, a.switchIndex!);
        b = entry.battle;
        event('action', `${outgoing} switches to ${name(side)}.`);
        entry.report.events.forEach((text) => event('action', `${name(side)} · ${text}.`));
        warnings.push(
          ...entry.report.warnings.filter((text) => !text.startsWith('Entry abilities')),
        );
        if (hp(side) > 0 && b.mode === 'rnb') {
          const source = pokemon(mon(side), b.mode),
            opponent = pokemon(mon(target), b.mode);
          source.abilityOn = true;
          checkIntimidate(generation(b.mode), source, opponent);
          checkDownload(source, opponent);
          mon(target).boosts = { ...mon(target).boosts, ...opponent.boosts };
          mon(side).boosts = { ...mon(side).boosts, ...source.boosts };
          // Entry effects are already stored; keep the calculator from applying them a second time.
          mon(side).abilityOn = false;
          const weather: Record<string, [string, string]> = {
            Drizzle: ['Rain', 'Damp Rock'],
            Drought: ['Sun', 'Heat Rock'],
            'Sand Stream': ['Sand', 'Smooth Rock'],
            'Snow Warning': ['Hail', 'Icy Rock'],
          };
          if (
            weather[source.ability] &&
            !['Harsh Sunshine', 'Heavy Rain', 'Strong Winds'].includes(b.weather)
          ) {
            const [kind, rock] = weather[source.ability];
            b.weather = kind;
            b.effectTurns = { ...b.effectTurns, weather: source.item === rock ? 8 : 5 };
            event('action', `${source.ability}: ${kind}, ${b.effectTurns.weather} turns.`);
          }
          if (
            ![
              'Intimidate',
              'Download',
              ...Object.keys(weather),
              'Regenerator',
              'Natural Cure',
              'Levitate',
              'Magic Guard',
              'Klutz',
              'Clear Body',
              'Overgrow',
              'Blaze',
              'Torrent',
              'Swarm',
              'Swift Swim',
              'Chlorophyll',
              'Sand Rush',
            ].includes(source.ability)
          )
            warnings.push(`${source.ability}: any additional entry effect is not modeled.`);
        }
        pinchBerry(side);
        continue;
      }
      if (a.outcome === 'skip') {
        mon(side).firstTurn = false;
        event('action', `${name(side)} takes no action${a.note ? ` · ${a.note}` : ''}.`);
        continue;
      }
      if (!hp(target)) {
        mon(side).firstTurn = false;
        event('action', `${name(side)}'s ${a.move} is not resolved: its target has fainted.`);
        continue;
      }
      if (chooseAction) {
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
      if (flinched.has(side)) {
        event('action', `${name(side)} flinched and couldn't use ${a.move}.`);
        continue;
      }
      if (['Fake Out', 'First Impression'].includes(a.move) && !wasFirstTurn) {
        mon(side).previousMove = a.move;
        event('action', `${name(side)} uses ${a.move} · it fails: it only works on the first turn out.`);
        continue;
      }
      if (a.activation === undefined) {
        const m = mon(side);
        if (m.status === 'slp' && !['Sleep Talk', 'Snore'].includes(a.move)) {
          const wake = wakeTurns(m);
          if (wake === 1) {
            m.status = '';
            delete m.sleepTurnsRemaining;
            event('action', `${name(side)} wakes up.`);
          } else {
            if (m.sleepTurnsRemaining !== undefined)
              m.sleepTurnsRemaining = Math.max(0, m.sleepTurnsRemaining - (m.ability === 'Early Bird' ? 2 : 1));
            m.sleepTurnsElapsed = (m.sleepTurnsElapsed ?? 0) + 1;
            event('action', wake !== undefined
              ? `${name(side)} is asleep and can't move · wakes in ${wake - 1} turn${wake - 1 === 1 ? '' : 's'}.`
              : `${name(side)} is asleep and can't move · assumed; it may wake up (wake turn unknown).`);
            continue;
          }
        }
        if (m.status === 'frz' && !THAW_MOVES.includes(a.move)) {
          event('action', `${name(side)} is frozen and can't move · assumed; 20% chance to thaw.`);
          continue;
        }
        if (m.status === 'par') event('note', `${name(side)} is paralyzed · 25% chance it can't move, not assumed.`);
      }
      if (a.activation !== undefined) {
        if (b.mode !== 'rnb') return fail('Action checks currently support Run & Bun only.');
        const activation = applyActivation(b, side, a.move, a.activation);
        activation.events.forEach((text) => event('action', `${name(side)} · ${text}.`));
        if (activation.error) return fail(activation.error);
        if (activation.blocked) {
          if (
            activation.blocked === 'confusion' &&
            hp(side) > 0 &&
            hp(side) <= maxHP(side) / 2 &&
            !mon(side).itemSuppressed &&
            mon(side).ability !== 'Klutz' &&
            mon(target).ability !== 'Unnerve' &&
            ['Oran Berry', 'Sitrus Berry'].includes(mon(side).item)
          ) {
            const item = mon(side).item;
            mon(side).previousItem = item;
            mon(side).item = '';
            heal(
              side,
              item === 'Oran Berry' ? 10 : Math.max(1, Math.floor(maxHP(side) / 4)),
              `${item} consumed`,
            );
          }
          event(
            'action',
            `${name(side)} cannot use ${a.move}: ${activation.blocked}; no PP spent.`,
          );
          continue;
        }
      }
      mon(side).previousMove = a.move;
      const slot = mon(side).moves.indexOf(a.move);
      if (mon(side).pp && slot >= 0)
        mon(side).pp![slot] = Math.max(
          0,
          mon(side).pp![slot] - (mon(target).ability === 'Pressure' ? 2 : 1),
        );
      if (a.outcome === 'miss') {
        event(
          'action',
          `${name(side)} uses ${a.move} · assumed miss, 0 damage${a.note ? ` · ${a.note}` : ''}.`,
        );
        continue;
      }
      let amount: number;
      if (a.outcome === 'manual') amount = a.manualDamage;
      else {
        const r = damage(b, side, a.move, a.critical);
        if (r.error) return fail(r.error);
        if (r.category === 'Status') {
          const effect = statusAction(b, side, a.move);
          if (effect) {
            effect.forEach((text) => event('action', `${name(side)} uses ${a.move} · ${text}.`));
            continue;
          }
        }
        if (r.category === 'Status') {
          event('action', `${name(side)} uses ${a.move} · its effect isn't simulated yet; set it in the Full calculator if it matters.`);
          continue;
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
        if (r.hits && r.hits > 1)
          warnings.push(
            `${a.move}: all ${r.hits} selected hits are assumed to connect; source-engine multi-hit limitations apply.`,
          );
      }
      const before = hp(target);
      const moveData = generation(b.mode).moves.get(a.move.toLowerCase().replace(/[^a-z0-9]/g, ''));
      let minimumHP = ['False Swipe', 'Hold Back'].includes(a.move) ? 1 : 0;
      if (
        b.mode === 'rnb' &&
        amount >= before &&
        before === maxHP(target) &&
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
          if (moveData?.multihit)
            warnings.push(`${a.move}: multi-hit survival triggers are not resolved per hit.`);
          else {
            minimumHP = 1;
            event('action', `${name(target)} · ${sash ? 'Focus Sash' : 'Sturdy'} leaves 1 HP.`);
            if (sash) {
              defender.previousItem = defender.item;
              defender.item = '';
            }
          }
        }
      }
      const actual = Math.min(amount, Math.max(0, before - minimumHP));
      setHP(target, before - actual);
      event(
        'action',
        `${name(side)} uses ${a.move}${a.critical ? ' · critical hit' : ''} · ${a.outcome === 'manual' ? 'manual damage' : `${a.outcome} roll`}: ${actual} HP (${((actual / maxHP(target)) * 100).toFixed(1)}%) to ${name(target)}. ${hpText(target, before, hp(target))}${!hp(target) ? ' · fainted' : ''}${a.note ? ` · ${a.note}` : ''}`,
      );
      const source = mon(side);
      const data = generation(b.mode).moves.get(a.move.toLowerCase().replace(/[^a-z0-9]/g, ''));
      if (actual > 0 && hp(target) > 0 && side === first && source.ability !== 'Sheer Force') {
        const flinch = secondaryEffects(moveEffects(a.move)).find((e) => e.volatileStatus === 'flinch');
        if (flinch) {
          const chance = Math.min(100, (flinch.chance ?? 100) * (source.ability === 'Serene Grace' ? 2 : 1));
          const blocker =
            ['Inner Focus', 'Shield Dust'].includes(mon(target).ability) ? mon(target).ability
            : mon(target).item === 'Covert Cloak' && holdsItem(target) ? 'Covert Cloak' : '';
          if (blocker) event('action', `${name(target)} · ${blocker} prevents flinching.`);
          else if (chance >= 100) {
            flinched.add(target);
            event('action', `${name(target)} flinches.`);
          } else event('note', `${chance}% chance ${name(target)} flinches · not assumed.`);
        }
      }
      if (actual > 0) {
        const fx = moveEffects(a.move);
        const sheer = source.ability === 'Sheer Force';
        if (fx?.self?.boosts) applyBoosts(b, source, source, fx.self.boosts, false, side === 'player' ? 'playerSide' : 'foeSide').forEach((t) => event('action', t + '.'));
        if (!sheer && hp(target) > 0) {
          const shielded = mon(target).ability === 'Shield Dust' || (mon(target).item === 'Covert Cloak' && holdsItem(target));
          for (const sec of secondaryEffects(fx)) {
            if (sec.volatileStatus === 'flinch') continue;
            const chance = Math.min(100, (sec.chance ?? 100) * (source.ability === 'Serene Grace' ? 2 : 1));
            const onSelf = !!sec.self;
            if (!onSelf && shielded) continue;
            const what = sec.status ? `${name(target)} gets ${STATUS_NAMES[sec.status]}`
              : sec.boosts ? `${name(target)}'s ${Object.entries(sec.boosts).map(([k, v]) => `${k.toUpperCase()} ${v > 0 ? '+' : ''}${v}`).join(', ')}`
              : sec.self?.boosts ? `${name(side)}'s ${Object.entries(sec.self.boosts).map(([k, v]) => `${k.toUpperCase()} ${v > 0 ? '+' : ''}${v}`).join(', ')}`
              : sec.volatileStatus ? `${name(target)} gets ${sec.volatileStatus}` : '';
            if (!what) continue;
            if (chance < 100) { event('note', `${chance}% chance ${what} · not assumed.`); continue; }
            if (sec.status) {
              const why = statusBlocked(b, source, mon(target), sec.status, a.move);
              if (!why) { inflict(mon(target), sec.status); event('action', `${name(target)} is ${STATUS_NAMES[sec.status]}.`); }
            } else if (sec.boosts) applyBoosts(b, mon(target), source, sec.boosts, true, target === 'player' ? 'playerSide' : 'foeSide').forEach((t) => event('action', t + '.'));
            else if (sec.self?.boosts) applyBoosts(b, source, source, sec.self.boosts, false, side === 'player' ? 'playerSide' : 'foeSide').forEach((t) => event('action', t + '.'));
            else event('note', `${what} · not simulated yet.`);
          }
        }
      }
      if (
        hp(target) > 0 &&
        hp(target) <= maxHP(target) / 2 &&
        actual > 0 &&
        !mon(target).itemSuppressed &&
        mon(target).ability !== 'Klutz' &&
        mon(side).ability !== 'Unnerve'
      ) {
        const item = mon(target).item;
        if (['Sitrus Berry', 'Oran Berry'].includes(item)) {
          if (data?.multihit)
            warnings.push(`${a.move}: berry triggers during multiple hits need review.`);
          mon(target).previousItem = item;
          mon(target).item = '';
          heal(
            target,
            item === 'Sitrus Berry' ? Math.max(1, Math.floor(maxHP(target) / 4)) : 10,
            `${item} consumed`,
          );
        }
      }
      const lose = (s: TurnSide, n: number, reason: string) => {
        const before = hp(s),
          loss = Math.min(before, Math.max(1, Math.floor(n)));
        if (!before) return;
        setHP(s, before - loss);
        event(
          'action',
          `${name(s)} · ${reason}: −${loss} HP. ${hpText(s, before, hp(s))}${hp(s) === 0 ? ' · fainted' : ''}.`,
        );
      };
      if (actual > 0 && a.outcome !== 'manual' && data?.drain) {
        const gain = Math.max(1, Math.round((actual * data.drain[0]) / data.drain[1]));
        if (mon(target).ability === 'Liquid Ooze') lose(side, gain, 'Liquid Ooze');
        else
          heal(
            side,
            gain *
              (source.item === 'Big Root' && !source.itemSuppressed && source.ability !== 'Klutz'
                ? 1.3
                : 1),
            `${a.move} drain`,
          );
      }
      if (
        actual > 0 &&
        a.outcome !== 'manual' &&
        data?.recoil &&
        !['Rock Head', 'Magic Guard'].includes(source.ability)
      )
        lose(side, Math.round((actual * data.recoil[0]) / data.recoil[1]), `${a.move} recoil`);
      if (
        actual > 0 &&
        data?.flags?.contact &&
        source.ability !== 'Magic Guard' &&
        source.ability !== 'Long Reach' &&
        !(source.item === 'Protective Pads' && !source.itemSuppressed && source.ability !== 'Klutz')
      ) {
        if (['Rough Skin', 'Iron Barbs'].includes(mon(target).ability))
          lose(side, maxHP(side) / 8, mon(target).ability);
        if (
          mon(target).item === 'Rocky Helmet' &&
          !mon(target).itemSuppressed &&
          mon(target).ability !== 'Klutz'
        )
          lose(side, maxHP(side) / 6, 'Rocky Helmet');
        if (data.multihit)
          warnings.push(
            `${a.move}: contact triggers are aggregated once; per-hit contact damage needs review.`,
          );
      }
      if (
        source.item === 'Shell Bell' &&
        actual > 0 &&
        source.ability !== 'Klutz' &&
        !source.itemSuppressed &&
        generation(b.mode).num >= 3
      )
        heal(side, actual / 8, 'Shell Bell immediately after damage');
      if (
        actual > 0 &&
        source.item === 'Life Orb' &&
        !source.itemSuppressed &&
        !['Klutz', 'Magic Guard', 'Sheer Force'].includes(source.ability)
      )
        lose(side, maxHP(side) / 10, 'Life Orb');
      if (actual > 0 && source.ability === 'Sheer Force' && source.item === 'Life Orb')
        warnings.push(
          'Sheer Force Life Orb interaction needs a move-specific secondary-effect check.',
        );
      if (a.outcome === 'manual')
        warnings.push(
          `${a.move}: only the entered damage is applied; any other effects in the note require manual edits.`,
        );
    }
    const residual = resolveEndTurn(b);
    events.push(...residual.events);
    warnings.push(...residual.warnings);
    b = residual.battle;
    for (const side of [first, first === 'player' ? 'foe' : 'player'] as TurnSide[]) pinchBerry(side);
    // A fainted Pokémon leaves an empty slot: the next turn starts by choosing who comes in.
    for (const side of ['player', 'foe'] as TurnSide[]) {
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
          `${key === 'weather' ? timed.weather : key === 'terrain' ? `${start.terrain} Terrain` : label}: ${count} → ${count - 1} turns${count === 1 ? ' · expired' : ''}.`,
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
