// Moves that call another move: Mirror Move, Copycat, Assist, Metronome, Nature Power, Me First and Instruct.
// The called move then runs as if the user had chosen it; only the calling move spends PP.
// Instruct is the exception: the target repeats its own last move and spends that move's PP.
import type { Battle, Mon } from './engine';
import { moveEffects } from './moveEffects';

type Side = 'player' | 'foe';
const ownOf = (b: Battle, side: Side): Mon | undefined => (side === 'player' ? b.team[b.active] : b.foes[b.opponent]);
const targetOf = (b: Battle, side: Side): Mon | undefined => (side === 'player' ? b.foes[b.opponent] : b.team[b.active]);
const flag = (move: string, key: string) => !!moveEffects(move)?.flags?.[key];
const unique = (moves: (string | undefined)[]) => [...new Set(moves.filter((m): m is string => !!m))];

export const CALLING_MOVES = ['Mirror Move', 'Copycat', 'Assist', 'Metronome', 'Nature Power'];

const NATURE_POWER: Record<string, string> = { Electric: 'Thunderbolt', Grassy: 'Energy Ball', Misty: 'Moonblast', Psychic: 'Psychic' };
/** Nature Power turns into a move that fits the terrain; without one it depends on the place. */
export function naturePowerChoices(b: Battle): string[] {
  const called = b.terrain ? NATURE_POWER[b.terrain] : undefined;
  return called ? [called] : [];
}

/** Mirror Move uses the target's last move, if that move can be mirrored. */
export function mirrorMoveChoices(b: Battle, side: Side): string[] {
  const target = targetOf(b, side);
  const previous = target?.previousMove;
  // A move called through Sleep Talk, Metronome and the like is the one that hit, so it is mirrored.
  const last = previous && target?.calledBy?.via === previous ? target.calledBy.move : previous;
  return last && flag(last, 'mirror') ? [last] : [];
}

/**
 * Copycat uses the last move anyone used in the battle. Planned turns remember it; a position
 * read from Live only knows each side's last move, so both are possible then.
 */
export function copycatChoices(b: Battle, side: Side, ownPrevious = ownOf(b, side)?.previousMove): string[] {
  const last = b.lastMoveUsed ? [b.lastMoveUsed] : [ownPrevious, targetOf(b, side)?.previousMove];
  return unique(last).filter((m) => !flag(m, 'failcopycat'));
}

/** Assist calls a random move of the user's other party Pokémon. */
export function assistChoices(b: Battle, side: Side): string[] {
  const party = side === 'player' ? b.team : b.foes;
  const active = side === 'player' ? b.active : b.opponent;
  return unique(party.flatMap((m, i) => (i === active ? [] : m.moves))).filter((m) => !flag(m, 'noassist'));
}

/**
 * The moves a calling move can turn into; undefined for any other move.
 * ownPrevious: the user's last move before this one (turns set previousMove before calling).
 */
export function calledMoveChoices(b: Battle, side: Side, move: string, ownPrevious?: string): string[] | undefined {
  if (move === 'Mirror Move') return mirrorMoveChoices(b, side);
  if (move === 'Copycat') return copycatChoices(b, side, ownPrevious);
  if (move === 'Assist') return assistChoices(b, side);
  if (move === 'Nature Power') return naturePowerChoices(b);
  return undefined;
}

/** Whether a move picked for Metronome is one it can call. */
export const metronomeCalls = (move: string) => flag(move, 'metronome');

const FAILS: Record<string, string> = {
  'Mirror Move': 'the target has no last move it can copy',
  Copycat: 'no move it can copy has been used yet',
  Assist: 'no other Pokémon in the party has a move it can call',
};
const orList = (moves: string[]) => moves.join(', ').replace(/, ([^,]*)$/, ' or $1');

export type CallResult = { kind: 'action' | 'note'; text: string; called?: string };
/**
 * What a calling move does with the branch the planner chose. Without a usable choice for a
 * random pick, nothing is assumed and the move does nothing in the planned turn.
 */
export function resolveCall(b: Battle, side: Side, move: string, chosen?: string, ownPrevious?: string): CallResult | undefined {
  if (move === 'Metronome') {
    if (chosen && metronomeCalls(chosen)) return { kind: 'action', text: `calls ${chosen}`, called: chosen };
    return { kind: 'note', text: 'it calls a random move · not assumed' };
  }
  if (move === 'Nature Power') {
    const [called] = naturePowerChoices(b);
    if (called) return { kind: 'action', text: `turns into ${called}`, called };
    if (chosen && metronomeCalls(chosen)) return { kind: 'action', text: `turns into ${chosen}`, called: chosen };
    return { kind: 'note', text: 'the move it turns into depends on where the battle takes place · not assumed' };
  }
  const choices = calledMoveChoices(b, side, move, ownPrevious);
  if (!choices) return undefined;
  if (!choices.length) return { kind: 'action', text: `it fails: ${FAILS[move]}` };
  if (choices.length === 1) return { kind: 'action', text: `${move === 'Assist' ? 'calls' : 'copies'} ${choices[0]}`, called: choices[0] };
  if (!chosen || !choices.includes(chosen))
    return {
      kind: 'note',
      text: move === 'Copycat'
        ? `it copies ${orList(choices)}, whichever was used last · not assumed`
        : `it calls ${orList(choices)} at random · not assumed`,
    };
  return {
    kind: 'action',
    text: move === 'Copycat' ? `copies ${chosen}` : `calls ${chosen} (1 in ${choices.length})`,
    called: chosen,
  };
}

/**
 * Me First uses the target's chosen damaging move with 1.5× power, but only when its user moves
 * before the target. Returns the copied move, or why it fails.
 */
export function meFirstCopy(movesFirst: boolean, targetMove: string | undefined): { copied?: string; fails?: string } {
  if (!movesFirst) return { fails: 'it moved last' };
  const effect = targetMove ? moveEffects(targetMove) : undefined;
  if (!targetMove || !effect || effect.category === 'Status' || effect.flags?.failmefirst)
    return { fails: "the target isn't using a damaging move it can copy" };
  return { copied: targetMove };
}

/**
 * Instruct makes the target use its last move again right away. Returns why it fails, or
 * undefined when the target repeats `target.previousMove`. Charging, recharging, rampage and
 * calling moves can't be repeated (the `failinstruct`, `charge` and `recharge` flags).
 */
export function instructFails(target: Mon, mustRecharge: boolean): string | undefined {
  const last = target.previousMove;
  if (!last) return 'the target hasn\'t used a move yet';
  if (flag(last, 'failinstruct') || flag(last, 'charge') || flag(last, 'recharge')) return `${last} can't be repeated`;
  if (mustRecharge) return 'the target must recharge';
  const slot = target.moves.indexOf(last);
  if (slot < 0) return `the target no longer knows ${last}`;
  if (target.pp && target.pp[slot] <= 0) return `${last} has no PP left`;
  return undefined;
}
