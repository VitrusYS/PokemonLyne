// Substitute in planned turns. Using it costs a quarter of the user's max HP and makes a decoy
// with that much HP. Damaging moves hit the decoy instead (sound moves and Infiltrator go
// through); it breaks when its HP runs out and extra damage is lost. Status moves are already
// stopped by the side's `isSubstitute` flag. The game's substitute HP isn't read live, so a live
// substitute has unknown HP: it surely breaks only when a hit reaches the most it could have.
import { type Battle, type Mon, pokemon } from './engine';
import { moveEffects } from './moveEffects';
import { SUBSTITUTE_BIT } from './volatileEffects';

type Side = 'player' | 'foe';
const name = (m: Mon) => m.nickname || m.species;
const sideKey = (side: Side) => (side === 'player' ? 'playerSide' : 'foeSide');
const active = (b: Battle, side: Side) => (side === 'player' ? b.team[b.active] : b.foes[b.opponent]);

export function substituteAction(b: Battle, side: Side, move: string): string[] | undefined {
  if (move !== 'Substitute') return undefined;
  const own = active(b, side);
  if (b[sideKey(side)].isSubstitute) return [`Substitute failed: ${name(own)} already has one`];
  const p = pokemon(own, b.mode);
  const max = p.maxHP() as number,
    now = p.originalCurHP as number;
  const cost = Math.max(1, Math.floor(max / 4));
  if (now <= cost) return ['Substitute failed: not enough HP'];
  own.hp = ((now - cost) * 100) / max;
  own.substituteHp = cost;
  own.volatileStatus = ((own.volatileStatus ?? 0) | SUBSTITUTE_BIT) >>> 0;
  b[sideKey(side)].isSubstitute = true;
  return [`${name(own)} puts up a substitute: −${cost} HP (${now - cost} / ${max}) · the substitute has ${cost} HP`];
}

/** True when `attacker`'s damaging move hits the defender's substitute instead of the defender. */
export function hitsSubstitute(b: Battle, attacker: Side, move: string): boolean {
  const defender: Side = attacker === 'player' ? 'foe' : 'player';
  if (!b[sideKey(defender)].isSubstitute) return false;
  if (active(b, attacker).ability === 'Infiltrator') return false;
  const flags = moveEffects(move)?.flags;
  return !flags?.sound && !flags?.bypasssub;
}

/**
 * One hit into the defender's substitute (`earlier`: damage the same move already did to it). Returns the damage it took and whether it broke;
 * `unsure` means the substitute's HP isn't known and this hit may or may not have broken it.
 */
export function damageSubstitute(b: Battle, defender: Side, amount: number, earlier = 0): { dealt: number; broke: boolean; unsure: boolean; left?: number } {
  const m = active(b, defender);
  const known = m.substituteHp;
  // Unknown HP: the most it can have left after the earlier hits of this move.
  const most = known ?? Math.max(1, Math.max(1, Math.floor((pokemon(m, b.mode).maxHP() as number) / 4)) - earlier);
  const dealt = Math.min(amount, most);
  const broke = dealt >= most;
  if (broke) breakSubstitute(b, defender);
  else if (known !== undefined) m.substituteHp = known - dealt;
  return { dealt, broke, unsure: known === undefined && !broke, left: broke ? 0 : m.substituteHp };
}

export function breakSubstitute(b: Battle, side: Side) {
  const m = active(b, side);
  b[sideKey(side)].isSubstitute = false;
  delete m.substituteHp;
  if (m.volatileStatus) m.volatileStatus = (m.volatileStatus & ~SUBSTITUTE_BIT) >>> 0;
}
