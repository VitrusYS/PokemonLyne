// Held items that react to a hit in planned turns. The damage calculator already counts a Gem,
// a resist berry or an Air Balloon in the numbers; here they get used up so the next turn
// doesn't count them again. Weakness Policy, Kee/Maranga Berry and White Herb change stats.
import { extraEffectiveness, generation, pokemon, type Battle, type Mon } from './engine';
import { applyBoosts } from './statusActions';
import { eatBerry } from './berryMoves';
import type { TurnSide } from './turns';
import type { TurnTools } from './turnSteps';

export const RESIST_BERRIES: Record<string, string> = {
  'Chilan Berry': 'Normal', 'Occa Berry': 'Fire', 'Passho Berry': 'Water', 'Wacan Berry': 'Electric',
  'Rindo Berry': 'Grass', 'Yache Berry': 'Ice', 'Chople Berry': 'Fighting', 'Kebia Berry': 'Poison',
  'Shuca Berry': 'Ground', 'Coba Berry': 'Flying', 'Payapa Berry': 'Psychic', 'Tanga Berry': 'Bug',
  'Charti Berry': 'Rock', 'Kasib Berry': 'Ghost', 'Haban Berry': 'Dragon', 'Colbur Berry': 'Dark',
  'Babiri Berry': 'Steel', 'Roseli Berry': 'Fairy',
};
const UNNERVE = ['Unnerve', 'As One (Glastrier)', 'As One (Spectrier)'];
const sideKey = (side: TurnSide) => (side === 'player' ? 'playerSide' : 'foeSide');

/** Type multiplier of a move type against a Pokémon's current types (an added third type included). */
export function typeFactor(b: Battle, attacker: Mon, defender: Mon, moveType: string): number {
  const chart = generation(b.mode).types.get(moveType.toLowerCase() as any)?.effectiveness as Record<string, number> | undefined;
  if (!chart) return 1;
  const types: string[] = pokemon(defender, b.mode).types;
  const base = types.reduce((n, t) => n * (chart[t] ?? 1), 1);
  return base * extraEffectiveness(b, attacker, defender, moveType).factor / (defender.tarShot && moveType === 'Fire' ? 2 : 1);
}

const useUp = (m: Mon) => {
  m.previousItem = m.item;
  m.item = '';
};

/**
 * After a damaging move: the attacker's Gem is used up; the defender's resist berry, Air Balloon,
 * Weakness Policy or Kee/Maranga Berry react when the hit reached it (not a substitute).
 */
export function itemsAfterHit(
  b: Battle,
  t: TurnTools,
  hit: { side: TurnSide; moveType: string; category: string; reachedTarget: boolean },
) {
  const { mon, hp, name, event, holdsItem } = t;
  const { side, moveType, category } = hit;
  const target: TurnSide = side === 'player' ? 'foe' : 'player';
  const source = mon(side), defender = mon(target);
  if (source.item === `${moveType} Gem` && holdsItem(side)) {
    useUp(source);
    event('action', `${name(side)}'s ${moveType} Gem strengthened the move and is used up.`);
  }
  if (!hit.reachedTarget || !holdsItem(target)) return;
  const factor = typeFactor(b, source, defender, moveType);
  const berryType = RESIST_BERRIES[defender.item];
  if (berryType === moveType && (factor > 1 || moveType === 'Normal') && !UNNERVE.includes(source.ability)) {
    const berry = defender.item;
    useUp(defender);
    // Whether a resist berry counts for Belch is unconfirmed for Run & Bun.
    if (defender.ateBerry !== true) defender.ateBerry = null;
    event('action', `${name(target)} ate its ${berry}: the ${moveType} hit was weakened.`);
  }
  if (defender.item === 'Air Balloon') {
    useUp(defender);
    event('action', `${name(target)}'s Air Balloon popped.`);
  }
  if (hp(target) <= 0) return;
  if (defender.item === 'Weakness Policy' && factor > 1) {
    useUp(defender);
    const raised = applyBoosts(b, defender, defender, { atk: 2, spa: 2 }, false, sideKey(target));
    event('action', `${name(target)}'s Weakness Policy · ${raised.join(' · ')}.`);
  }
  const hitBerry = category === 'Physical' ? 'Kee Berry' : category === 'Special' ? 'Maranga Berry' : '';
  if (hitBerry && defender.item === hitBerry && !UNNERVE.includes(source.ability))
    event('action', eatBerry(b, defender, source) + '.');
}

/** White Herb: once its holder has a lowered stat, it is restored and the herb used up. */
export function whiteHerb(t: TurnTools, side: TurnSide) {
  const m = t.mon(side);
  if (!m || t.hp(side) <= 0 || m.item !== 'White Herb' || !t.holdsItem(side)) return;
  const lowered = Object.entries(m.boosts).filter(([, n]) => n < 0).map(([k]) => k);
  const hidden = (['accuracy', 'evasion'] as const).filter((k) => (m[k] ?? 0) < 0);
  if (!lowered.length && !hidden.length) return;
  for (const k of lowered) (m.boosts as Record<string, number>)[k] = 0;
  for (const k of hidden) m[k] = 0;
  useUp(m);
  t.event('action', `${t.name(side)}'s White Herb restored its lowered stats.`);
}
