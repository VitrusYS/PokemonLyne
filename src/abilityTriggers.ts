// Abilities that react to the type of a move aimed at their holder, as pokeemerald-expansion (the
// engine Run & Bun is built on) runs them. Absorbing abilities take the move instead of being hit
// (the damage calculator already returns 0 for them); Rattled reacts after each hit that lands.
import type { Mon } from './engine';
import type { TurnTools } from './turnSteps';
import type { TurnSide } from './turns';
import { applyBoosts } from './statusActions';
import { moveEffects } from './moveEffects';

/** Mold Breaker and its variants ignore every ability in this file. */
export const MOLD_BREAKERS = ['Mold Breaker', 'Teravolt', 'Turboblaze'];

type Absorb = { type: string; boosts?: Record<string, number>; heal?: boolean; flashFire?: boolean };
/** Abilities that take a move of one type instead of being hit by it (damaging and status moves alike). */
export const ABSORBING_ABILITIES: Record<string, Absorb> = {
  'Sap Sipper': { type: 'Grass', boosts: { atk: 1 } },
  'Flash Fire': { type: 'Fire', flashFire: true },
  'Lightning Rod': { type: 'Electric', boosts: { spa: 1 } },
  'Storm Drain': { type: 'Water', boosts: { spa: 1 } },
  'Motor Drive': { type: 'Electric', boosts: { spe: 1 } },
  'Volt Absorb': { type: 'Electric', heal: true },
  'Water Absorb': { type: 'Water', heal: true },
  'Dry Skin': { type: 'Water', heal: true },
};

/** The defender's ability that absorbs a move of this type, or ''. */
export function absorbingAbility(attacker: Mon, defender: Mon, moveType: string | undefined): string {
  const rule = ABSORBING_ABILITIES[defender.ability];
  if (!rule || !moveType || rule.type !== moveType || MOLD_BREAKERS.includes(attacker.ability)) return '';
  return defender.ability;
}

/**
 * The target's ability takes the move: Sap Sipper +1 Attack, Lightning Rod / Storm Drain +1 Sp. Atk,
 * Motor Drive +1 Speed, Volt / Water Absorb and Dry Skin heal 1/4 of max HP, Flash Fire powers up the
 * holder's Fire moves (×1.5) until it switches out. Returns false when the target doesn't absorb it.
 */
export function absorbMove(t: TurnTools, side: TurnSide, move: string, moveType: string | undefined): boolean {
  const target: TurnSide = side === 'player' ? 'foe' : 'player';
  const defender = t.mon(target);
  const ability = absorbingAbility(t.mon(side), defender, moveType);
  if (!ability || t.hp(target) <= 0) return false;
  const rule = ABSORBING_ABILITIES[ability];
  if (rule.boosts) {
    const texts = applyBoosts({} as any, defender, defender, rule.boosts, false, target === 'player' ? 'playerSide' : 'foeSide');
    t.event('action', `${t.name(target)}'s ${ability} takes ${move}: ${texts.join(' · ')}.`);
  } else if (rule.heal) {
    t.event('action', `${t.name(target)}'s ${ability} takes ${move}.`);
    t.heal(target, t.maxHP(target) / 4, ability);
  } else if (rule.flashFire) {
    const already = defender.abilityOn;
    defender.abilityOn = true;
    t.event('action', `${t.name(target)}'s Flash Fire takes ${move}${already ? '' : ': its Fire moves are 1.5× as strong while it stays in'}.`);
  }
  return true;
}

/** Rattled: +1 Speed for each hit of a Bug, Dark or Ghost move that damaged its holder (Mold Breaker doesn't stop it). */
export function rattled(t: TurnTools, side: TurnSide, moveType: string | undefined, hitsLanded: number) {
  const target: TurnSide = side === 'player' ? 'foe' : 'player';
  const defender = t.mon(target);
  if (defender.ability !== 'Rattled') return;
  if (!moveType || !['Bug', 'Dark', 'Ghost'].includes(moveType) || hitsLanded <= 0 || t.hp(target) <= 0) return;
  const texts = applyBoosts({} as any, defender, defender, { spe: hitsLanded }, false, target === 'player' ? 'playerSide' : 'foeSide');
  t.event('action', `${t.name(target)}'s Rattled: ${texts.join(' · ')}.`);
}

/**
 * Unburden: once its holder loses the item it held (eaten, used up, stolen, knocked off), its Speed
 * doubles until it switches out or holds an item again. `heldAtStart` maps Pokémon ids to the item
 * each held when the turn began. The damage calculator doubles Speed while `abilityOn` is set.
 */
export function unburden(t: TurnTools, heldAtStart: Map<string, string>) {
  for (const side of ['player', 'foe'] as TurnSide[]) {
    const m = t.mon(side);
    if (!m || m.ability !== 'Unburden' || t.hp(side) <= 0) continue;
    if (m.item && m.abilityOn) m.abilityOn = false;
    else if (!m.item && !m.abilityOn && heldAtStart.get(m.id)) {
      m.abilityOn = true;
      t.event('action', `${t.name(side)}'s Unburden: its Speed doubles now that it lost its ${heldAtStart.get(m.id)}.`);
    }
  }
}

/** Whether a move is aimed at the opposing Pokémon (so an absorbing ability can take it). */
export function aimsAtFoe(move: string): boolean {
  return ['normal', 'any', 'adjacentFoe', 'allAdjacentFoes', 'allAdjacent', 'randomNormal'].includes(moveEffects(move)?.target ?? '');
}
