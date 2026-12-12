// Moves that call another move: Mirror Move, Copycat, Assist and Metronome.
// The called move then runs as if the user had chosen it; only the calling move spends PP.
import type { Battle, Mon } from './engine';
import { moveEffects } from './moveEffects';

type Side = 'player' | 'foe';
const ownOf = (b: Battle, side: Side): Mon | undefined => (side === 'player' ? b.team[b.active] : b.foes[b.opponent]);
const targetOf = (b: Battle, side: Side): Mon | undefined => (side === 'player' ? b.foes[b.opponent] : b.team[b.active]);
const flag = (move: string, key: string) => !!moveEffects(move)?.flags?.[key];
const unique = (moves: (string | undefined)[]) => [...new Set(moves.filter((m): m is string => !!m))];

export const CALLING_MOVES = ['Mirror Move', 'Copycat', 'Assist', 'Metronome'];

/** Mirror Move uses the target's last move, if that move can be mirrored. */
export function mirrorMoveChoices(b: Battle, side: Side): string[] {
  const last = targetOf(b, side)?.previousMove;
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
