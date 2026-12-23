import { grounded } from './battleEffects';
// Who moves first in a planned turn: checks both chosen actions (switch-outs, restrictions,
// movesets), then orders them by priority and speed. Used by resolveTurn in turns.ts.
import { benchOf } from './switchMoves';
import { escapeBlocked, fieldTrapped, trappingAbility } from './faintMoves';
import { battleSpeeds, generation, moveRestriction, pokemon, type Battle, type Mon } from './engine';
import type { TurnInput, TurnSide } from './turns';
import type { TurnTools } from './turnSteps';
import { RNB_RULES } from './rnbRules';
import { belchUnusable } from './berryMoves';
import { movesFirstOdds, pct } from './chanceOdds';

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
    'Beak Blast': -3,
    'Shell Trap': -3,
    'Vital Throw': -1,
  };
  let priority = (gen.num >= 5 ? negative[move] : undefined) ?? data.priority ?? 0;
  if (mon.ability === 'Prankster' && data.category === 'Status') priority++;
  // Grassy Glide: +1 priority in Grassy Terrain when the user is on the ground.
  if (move === 'Grassy Glide' && b.terrain === 'Grassy' && grounded(b, mon)) priority++;
  // Run & Bun: Gale Wings works at any HP (Mechanic Changes); Gen 7+ needs full HP.
  if (mon.ability === 'Gale Wings' && data.type === 'Flying' && (gen.num === 6 || mon.hp === 100 || (b.mode === 'rnb' && RNB_RULES.galeWingsAnyHP)))
    priority++;
  if (
    mon.ability === 'Triage' &&
    (data.drain ||
      ['Recover', 'Roost', 'Synthesis', 'Moonlight', 'Morning Sun', 'Life Dew'].includes(move))
  )
    priority += 3;
  return priority;
}

/**
 * Checks both actions and picks the side that moves first, adding the order event.
 * Returns an error when an action is not allowed or the order needs a branch choice.
 */
export function turnOrder(b: Battle, input: TurnInput, tools: TurnTools): { first: TurnSide; priorities: Record<TurnSide, number> } | { error: string } {
  const { mon, name, event } = tools;
  const error = (message: string) => ({ error: message });
  const sides: TurnSide[] = ['player', 'foe'];
  const priorities: Record<TurnSide, number> = { player: 0, foe: 0 };
  for (const side of sides) {
    const a = input[side];
    if (a.outcome === 'switch') {
      const roster = side === 'player' ? b.team : b.foes;
      const index = side === 'player' ? b.active : b.opponent;
      if (a.switchIndex === index || !roster[a.switchIndex!] || roster[a.switchIndex!].hp <= 0)
        return error('Choose a living benched Pokémon to switch in.');
      if (mon(side).ingrained && !(mon(side).item === 'Shed Shell' && !mon(side).itemSuppressed))
        return error('Ingrain keeps this Pokémon from switching out.');
      if (mon(side).noRetreat && !(mon(side).item === 'Shed Shell' && !mon(side).itemSuppressed))
        return error('No Retreat keeps this Pokémon from switching out.');
      if (b.fairyLock && !pokemon(mon(side), b.mode).types.includes('Ghost') && !(mon(side).item === 'Shed Shell' && !mon(side).itemSuppressed))
        return error("Fairy Lock keeps every Pokémon from switching out this turn.");
      if (escapeBlocked(b, mon(side))) return error("This Pokémon can't escape: it can't switch out while the trapper stays in.");
      const trapper = trappingAbility(b, mon(side), mon(side === 'player' ? 'foe' : 'player'));
      if (trapper) return error(`${trapper} keeps this Pokémon from switching out (Ghost types and Shed Shell escape).`);
      if (mon(side).trappingTurnsRemaining && !pokemon(mon(side), b.mode).types.includes('Ghost') && !(mon(side).item === 'Shed Shell' && !mon(side).itemSuppressed && mon(side).ability !== 'Klutz'))
        return error('This Pokémon is trapped; switch escape exceptions need a manual branch.');
      if (fieldTrapped(b, side, mon(side)))
        return error("This area's Magma Storm keeps your Pokémon from switching out (Ghost types and Shed Shell escape; U-turn, Volt Switch and Baton Pass still work).");
      priorities[side] = 6;
    } else if (a.outcome !== 'skip') priorities[side] = priorityFor(b, mon(side), a.move);
    const other: TurnSide = side === 'player' ? 'foe' : 'player';
    if (a.outcome !== 'switch' && a.switchIndex !== undefined && !benchOf(b, side).includes(a.switchIndex))
      return error(`Choose a living benched Pokémon to come in after ${a.move}.`);
    if (a.forcedIndex !== undefined && !benchOf(b, other).includes(a.forcedIndex))
      return error(`Choose a living benched Pokémon for ${a.move} to drag in.`);
    if (!['skip', 'switch', 'manual'].includes(a.outcome)) {
      const reason = moveRestriction(mon(side), b.mode, a.move, undefined, mon(other))
        || (a.move === 'Belch' && belchUnusable(b, mon(side)) ? 'it has not eaten a berry yet' : undefined);
      if (reason) return error(`${name(side)} cannot use ${a.move}: ${reason}.`);
    }
    if (a.outcome === 'manual' && !a.note.trim())
      return error(`Explain ${name(side)}'s manual outcome in its note.`);
    if (!['skip', 'switch'].includes(a.outcome) && !mon(side).moves.includes(a.move))
      return error(`${name(side)} does not have ${a.move} in this snapshot's moveset.`);
  }
  const [ps, fs] = battleSpeeds(b);
  if (!Number.isFinite(ps) || !Number.isFinite(fs))
    return error('Unable to calculate the starting speed stats.');
  // Within one priority bracket (expansion GetWhichBattlerFasterArgs): Quick Draw, then Custap Berry / Quick
  // Claw go first; Lagging Tail / Full Incense, Stall and Mycelium Might (status moves) go last. Quick Claw (20%)
  // and Quick Draw (30%, damaging moves) are chances: never assumed, the player can pick them (Assume.movesFirst).
  const usesMove = (s: TurnSide) => !['skip', 'switch'].includes(input[s].outcome);
  const holds = (s: TurnSide, item: string) => mon(s).item === item && !mon(s).itemSuppressed && mon(s).ability !== 'Klutz' && !b.magicRoom;
  const isStatus = (s: TurnSide) => generation(b.mode).moves.get(input[s].move.toLowerCase().replace(/[^a-z0-9]/g, '') as any)?.category === 'Status';
  const other = (s: TurnSide): TurnSide => (s === 'player' ? 'foe' : 'player');
  const custap = (s: TurnSide) => {
    if (!usesMove(s) || !holds(s, 'Custap Berry') || (mon(other(s)).ability === 'Unnerve' && tools.hp(other(s)) > 0)) return false;
    return tools.hp(s) <= tools.maxHP(s) / 4 || (mon(s).ability === 'Gluttony' && tools.hp(s) <= tools.maxHP(s) / 2);
  };
  const quickDraw = (s: TurnSide) => usesMove(s) && mon(s).ability === 'Quick Draw' && !isStatus(s);
  const quickClaw = (s: TurnSide) => usesMove(s) && holds(s, 'Quick Claw');
  const picked = (s: TurnSide) => !!input[s].assume?.movesFirst;
  const rank = (s: TurnSide) =>
    quickDraw(s) && picked(s) ? 3
    : custap(s) || (quickClaw(s) && picked(s)) ? 2
    : holds(s, 'Lagging Tail') || holds(s, 'Full Incense') ? -1
    : mon(s).ability === 'Stall' ? -2
    : mon(s).ability === 'Mycelium Might' && usesMove(s) && isStatus(s) ? -3
    : 0;
  // Pursuit strikes a Pokémon that is switching out before it leaves, whatever the order.
  const pursuer = sides.find((s) => {
    const other: TurnSide = s === 'player' ? 'foe' : 'player';
    return input[s].move === 'Pursuit' && !['skip', 'switch'].includes(input[s].outcome) && input[other].outcome === 'switch';
  });
  if (pursuer) {
    event('order', `${name(pursuer)}'s Pursuit strikes ${name(pursuer === 'player' ? 'foe' : 'player')} before it switches out.`);
    return { first: pursuer, priorities };
  }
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
  } else if (priorities.player === priorities.foe && rank('player') !== rank('foe')) {
    first = rank('player') > rank('foe') ? 'player' : 'foe';
    const lead = rank(first) > 0 ? first : other(first), r = rank(lead);
    const odds = movesFirstOdds(quickDraw(lead), quickClaw(lead));
    const why = r >= 2 && !custap(lead) && odds ? `${odds.why} (chosen; ${pct(odds.chance)} chance)` : r === 2 ? 'its Custap Berry'
      : rank(other(first)) === -1 ? (holds(other(first), 'Lagging Tail') ? 'Lagging Tail' : 'Full Incense') : rank(other(first)) === -2 ? 'Stall' : 'Mycelium Might';
    event('order', `${name(first)} moves first · ${rank(first) > 0 ? `${name(lead)} moves first in its priority bracket: ${why}` : `${name(other(first))} moves last in its priority bracket: ${why}`}.`);
    if (custap(lead) && rank(lead) === 2) {
      mon(lead).previousItem = mon(lead).item;
      mon(lead).item = '';
      mon(lead).ateBerry = true;
      event('order', `${name(lead)} ate its Custap Berry.`);
    }
  } else if (priorities.player === priorities.foe && ps === fs) {
    return error('Speed tie: choose which side wins the tie for this branch.');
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
      `${name(first)} moves first · ${priorities.player !== priorities.foe ? `${input[first].move} priority ${priorities[first] >= 0 ? '+' : ''}${priorities[first]} (${priorities[first]} vs ${priorities[first === 'player' ? 'foe' : 'player']})` : `${b.trickRoom ? 'Trick Room, ' : ''}speed ${first === 'player' ? ps : fs} vs ${first === 'player' ? fs : ps}`}.`,
    );
  }
  for (const s of sides)
    if (priorities.player === priorities.foe && !picked(s) && (quickClaw(s) || quickDraw(s)) && s !== first)
      event('note', `${pct(movesFirstOdds(quickDraw(s), quickClaw(s))!.chance)} chance ${name(s)} moves first instead (${movesFirstOdds(quickDraw(s), quickClaw(s))!.why}) · not assumed.`);
  return { first, priorities };
}
