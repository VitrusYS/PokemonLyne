// Moves that copy the target in planned turns. Transform copies its stats (not HP), types,
// ability, stat changes and moves (5 PP each); Mimic copies its last move into Mimic's slot.
// Both end when the user switches out. Sketch copies the last move for good.
import { type Battle, type Mon, pokemon } from './engine';
import { setAbility } from './changeMoves';
import { moveEffects } from './moveEffects';
import movePP from './data/move-pp.json';

type Side = 'player' | 'foe';
const name = (m: Mon) => m.nickname || m.species;

const maxPP = (move: string) => (movePP as Record<string, number>)[move.toLowerCase().replace(/[^a-z0-9]/g, '')] ?? 5;

export function transformAction(b: Battle, side: Side, move: string): string[] | undefined {
  if (!['Transform', 'Mimic', 'Sketch'].includes(move)) return undefined;
  const own = side === 'player' ? b.team[b.active] : b.foes[b.opponent];
  const target = side === 'player' ? b.foes[b.opponent] : b.team[b.active];
  if (move !== 'Transform') return copyLastMove(own, target, move);
  if (own.transformed) return [`it fails: ${name(own)} has already transformed`];
  if (target.transformed) return [`it fails: ${name(target)} has transformed itself`];
  const theirs = pokemon(target, b.mode);
  const mine = pokemon(own, b.mode);
  own.transformed = { species: target.species, moves: [...own.moves], ...(own.pp ? { pp: [...own.pp] } : {}) };
  own.battleStats = { ...(target.battleStats ?? theirs.rawStats), hp: own.battleStats?.hp ?? mine.rawStats.hp };
  own.currentTypes = [...(target.currentTypes ?? theirs.types)];
  if (target.ability) setAbility(own, target.ability);
  own.moves = [...target.moves];
  own.pp = own.moves.map((m) => (m ? 5 : 0));
  own.boosts = { ...target.boosts };
  own.accuracy = target.accuracy ?? 0;
  own.evasion = target.evasion ?? 0;
  delete own.choiceMove;
  return [`${name(own)} transforms into ${name(target)}: its stats, types, ability, stat changes and moves (5 PP each)`];
}

/** Mimic and Sketch put the target's last move in their own slot. */
function copyLastMove(own: Mon, target: Mon, move: 'Mimic' | 'Sketch' | string): string[] {
  const last = target.previousMove;
  const slot = own.moves.indexOf(move);
  const blocked = move === 'Sketch' ? 'nosketch' : 'failmimic';
  if (!last || last === 'Struggle' || moveEffects(last)?.flags?.[blocked]) return [`it fails: ${name(target)} has no last move it can copy`];
  if (own.moves.includes(last)) return [`it fails: ${name(own)} already knows ${last}`];
  if (slot < 0) return [`it fails: ${move} isn't in ${name(own)}'s moves`];
  if (move === 'Mimic') own.mimicked = { slot, pp: own.pp?.[slot] };
  own.moves[slot] = last;
  if (own.pp) own.pp[slot] = maxPP(last);
  return [move === 'Sketch' ? `${name(own)} sketches ${last} for good` : `${name(own)} learns ${last} until it switches out`];
}

/** Gives back the moves and PP a transformed or mimicking Pokémon had; called when it switches in. */
export function restoreTransform(m: Mon) {
  if (m.mimicked) {
    m.moves[m.mimicked.slot] = 'Mimic';
    if (m.pp && m.mimicked.pp !== undefined) m.pp[m.mimicked.slot] = m.mimicked.pp;
    delete m.mimicked;
  }
  if (!m.transformed) return;
  m.moves = [...m.transformed.moves];
  if (m.transformed.pp) m.pp = [...m.transformed.pp];
  else delete m.pp;
  delete m.transformed;
}
