// Held items that react to a hit in planned turns. The damage calculator already counts a Gem,
// a resist berry or an Air Balloon in the numbers; here they get used up so the next turn
// doesn't count them again. Weakness Policy, Kee/Maranga Berry and White Herb change stats.
import { extraEffectiveness, generation, pokemon, type Battle, type Mon } from './engine';
import { applyBoosts } from './statusActions';
import { eatBerry, isBerry } from './berryMoves';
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
    // Eating a resist berry counts for Belch like any other berry (Bulbapedia, Belch).
    defender.ateBerry = true;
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

/**
 * Items that stay on their holder (expansion CanBattlerGetOrLoseItem, mirrored by the calculator's
 * Knock Off check): a Mega Stone on the species it evolves, form items (Griseous Orb, Plates,
 * Drives, Memories, Primal orbs, Rusted Sword/Shield) and Z-Crystals.
 */
export function itemStaysOn(b: Battle, m: Mon): boolean {
  const item = m.item ?? '', species = m.species ?? '';
  if (!item) return false;
  const mega = (generation(b.mode).items.get(item.toLowerCase().replace(/[^a-z0-9]/g, '') as any) as any)?.megaEvolves as string | undefined;
  if (mega && species.includes(mega)) return true;
  return (
    (species.includes('Giratina') && item.includes('Griseous')) ||
    (species.includes('Arceus') && item.includes('Plate')) ||
    (species.includes('Genesect') && item.includes('Drive')) ||
    (species.includes('Silvally') && item.includes('Memory')) ||
    (species.startsWith('Groudon') && item === 'Red Orb') ||
    (species.startsWith('Kyogre') && item === 'Blue Orb') ||
    (species.startsWith('Zacian') && item === 'Rusted Sword') ||
    (species.startsWith('Zamazenta') && item === 'Rusted Shield') ||
    item.endsWith(' Z')
  );
}

/**
 * Knock Off (expansion TryKnockOffBattleScript, after the target's items reacted): the target loses
 * its held item for the rest of the battle unless it stays on (see itemStaysOn) or Sticky Hold keeps
 * it. Not when the hit went into a substitute.
 */
export function knockOff(b: Battle, t: TurnTools, side: TurnSide) {
  const target: TurnSide = side === 'player' ? 'foe' : 'player';
  const m = t.mon(target);
  if (!m?.item || itemStaysOn(b, m)) return;
  if (m.ability === 'Sticky Hold' && t.hp(target) > 0) {
    t.event('action', `${t.name(target)}'s Sticky Hold keeps its ${m.item}.`);
    return;
  }
  const lost = m.item;
  m.item = '';
  if (m.ability !== 'Gorilla Tactics') delete m.choiceMove;
  t.event('action', `${t.name(side)} knocked off ${t.name(target)}'s ${lost}.`);
}

/**
 * Incinerate (Gen 6+, B_INCINERATE_GEMS): burns up the target's berry or Gem; it isn't eaten.
 * Shield Dust stops it in newer expansion versions (1.6) but not in older ones (1.3); which one
 * Run & Bun uses is unconfirmed, so a Shield Dust target keeps its item with a note.
 */
export function incinerate(t: TurnTools, side: TurnSide) {
  const target: TurnSide = side === 'player' ? 'foe' : 'player';
  const m = t.mon(target);
  const item = m?.item ?? '';
  if (!item || !(isBerry(item) || item.endsWith(' Gem'))) return;
  if (m.ability === 'Shield Dust') {
    t.event('note', `${t.name(target)}'s Shield Dust may keep its ${item} from Incinerate (depends on the game's engine version) · not assumed.`);
    return;
  }
  m.item = '';
  t.event('action', `${t.name(target)}'s ${item} burned up.`);
}
