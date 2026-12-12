// Transform in planned turns: the user copies the target's stats (not HP), types, ability,
// stat changes and moves (5 PP each). Everything returns when it switches out.
import { type Battle, type Mon, pokemon } from './engine';
import { setAbility } from './changeMoves';

type Side = 'player' | 'foe';
const name = (m: Mon) => m.nickname || m.species;

export function transformAction(b: Battle, side: Side, move: string): string[] | undefined {
  if (move !== 'Transform') return undefined;
  const own = side === 'player' ? b.team[b.active] : b.foes[b.opponent];
  const target = side === 'player' ? b.foes[b.opponent] : b.team[b.active];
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

/** Gives back the moves and PP a transformed Pokémon had; called when it switches in. */
export function restoreTransform(m: Mon) {
  if (!m.transformed) return;
  m.moves = [...m.transformed.moves];
  if (m.transformed.pp) m.pp = [...m.transformed.pp];
  else delete m.pp;
  delete m.transformed;
}
