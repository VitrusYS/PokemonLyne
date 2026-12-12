// Status moves that put a lasting condition on one Pokémon or one side in planned turns:
// Magnet Rise and Telekinesis (Ground moves miss it), Embargo (its item stops working), Tar Shot
// (Speed −1 and Fire moves hit it twice as hard), Forest's Curse and Trick-or-Treat (an added
// Grass or Ghost type), Octolock (can't escape; Defense and Sp. Def −1 each turn) and Lucky Chant
// (no critical hits against that side). All end when the Pokémon switches out.
import { type Battle, type Mon, pokemon } from './engine';
import { applyBoosts } from './statusActions';
import { ESCAPE_BIT } from './faintMoves';

type Side = 'player' | 'foe';
const name = (m: Mon) => m.nickname || m.species;
const typesOf = (b: Battle, m: Mon) => pokemon(m, b.mode).types as string[];

/** Species Telekinesis can't lift. */
const UNLIFTABLE = ['Diglett', 'Dugtrio', 'Diglett-Alola', 'Dugtrio-Alola', 'Sandaconda', 'Gengar-Mega'];
const ADDED_TYPE: Record<string, string> = { "Forest's Curse": 'Grass', 'Trick-or-Treat': 'Ghost' };

export function conditionMoveAction(b: Battle, side: Side, move: string): string[] | undefined {
  const own = side === 'player' ? b.team[b.active] : b.foes[b.opponent];
  const target = side === 'player' ? b.foes[b.opponent] : b.team[b.active];
  const ownSide = side === 'player' ? 'playerSide' : 'foeSide';
  const targetSide = side === 'player' ? 'foeSide' : 'playerSide';
  switch (move) {
    case 'Magnet Rise':
      if (b.gravity) return ['Magnet Rise failed: Gravity'];
      if (own.ingrained) return [`Magnet Rise failed: ${name(own)} is rooted`];
      if (own.magnetRiseTurnsRemaining) return [`Magnet Rise failed: ${name(own)} is already floating`];
      own.magnetRiseTurnsRemaining = 5;
      return [`${name(own)} floats for 5 turns: Ground moves miss it`];
    case 'Telekinesis':
      if (b.gravity) return ['Telekinesis failed: Gravity'];
      if (UNLIFTABLE.includes(target.species) || target.ingrained || target.telekinesisTurnsRemaining)
        return [`Telekinesis failed${target.telekinesisTurnsRemaining ? `: ${name(target)} is already lifted` : ''}`];
      target.telekinesisTurnsRemaining = 3;
      return [`${name(target)} is lifted for 3 turns: Ground moves miss it, other moves always hit it`];
    case 'Embargo':
      if (target.embargoTurnsRemaining) return [`Embargo failed: ${name(target)} is already under Embargo`];
      target.embargoTurnsRemaining = 5;
      target.itemSuppressed = true;
      return [`${name(target)} can't use its held item for 5 turns`];
    case 'Tar Shot': {
      const out = applyBoosts(b, target, own, { spe: -1 }, true, targetSide);
      if (target.tarShot) return out;
      target.tarShot = true;
      return [...out, `${name(target)} is covered in tar: Fire moves hit it twice as hard`];
    }
    case "Forest's Curse":
    case 'Trick-or-Treat': {
      const type = ADDED_TYPE[move];
      const types = typesOf(b, target);
      if (types.includes(type)) return [`${move} failed: ${name(target)} is already ${type} type`];
      target.currentTypes = [...types.filter((t) => t !== target.addedType), type];
      target.addedType = type;
      return [`${name(target)} gains the ${type} type`];
    }
    case 'Octolock':
      if (target.octolocked) return [`Octolock failed: ${name(target)} is already locked`];
      if (typesOf(b, target).includes('Ghost')) return ["Octolock failed: Ghost types can't be trapped"];
      target.octolocked = true;
      target.volatileStatus = ((target.volatileStatus ?? 0) | ESCAPE_BIT) >>> 0;
      return [`${name(target)} can't switch out while ${name(own)} stays in · Defense and Sp. Def −1 each turn`];
    case 'Lucky Chant':
      if (b[ownSide].isLuckyChant) return ['Lucky Chant failed: it is already in effect'];
      b[ownSide].isLuckyChant = true;
      b.effectTurns = { ...b.effectTurns, [`${ownSide}.isLuckyChant`]: 5 };
      return ['Lucky Chant: 5 turns · no critical hits against this side'];
  }
  return undefined;
}

/** End of turn: Octolock lowers the locked Pokémon's Defense and Sp. Def by 1. */
export function octolockDrop(b: Battle, m: Mon, by: Mon | undefined): string[] {
  if (!m.octolocked || !by) return [];
  return applyBoosts(b, m, by, { def: -1, spd: -1 }, true, b.team.includes(m) ? 'playerSide' : 'foeSide');
}
