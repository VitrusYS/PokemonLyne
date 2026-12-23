// Held items that react to a hit in planned turns. The damage calculator already counts a Gem,
// a resist berry or an Air Balloon in the numbers; here they get used up so the next turn
// doesn't count them again. Weakness Policy, Kee/Maranga Berry and White Herb change stats.
import { extraEffectiveness, generation, pokemon, type Battle, type Mon } from './engine';
import { applyBoosts } from './statusActions';
import { eatBerry, isBerry } from './berryMoves';
import type { TurnSide } from './turns';
import movePP from './data/move-pp.json';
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
    t.cheekPouch(target);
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
 * Incinerate (Gen 6+): burns up the target's berry or Gem; it isn't eaten. Gen 8: part of the hit,
 * not a secondary effect, so Shield Dust doesn't stop it.
 */
export function incinerate(t: TurnTools, side: TurnSide) {
  const target: TurnSide = side === 'player' ? 'foe' : 'player';
  const m = t.mon(target);
  const item = m?.item ?? '';
  if (!item || !(isBerry(item) || item.endsWith(' Gem'))) return;
  m.item = '';
  t.event('action', `${t.name(target)}'s ${item} burned up.`);
}

const holds = (b: Battle, m: Mon, item: string) => m.item === item && !m.itemSuppressed && m.ability !== 'Klutz' && !b.magicRoom;
const sideOf = (b: Battle, m: Mon) => (b.team.includes(m) ? 'playerSide' : 'foeSide');

/** Blunder Policy: +2 Speed after its holder's move misses an accuracy check (in a planned turn: an assumed miss). */
export function blunderPolicy(b: Battle, m: Mon, side: TurnSide, say: (text: string) => void) {
  if (!m || m.hp <= 0 || !holds(b, m, 'Blunder Policy') || (m.boosts.spe ?? 0) >= 6) return;
  useUp(m);
  say(`${m.nickname || m.species}'s Blunder Policy · ${applyBoosts(b, m, m, { spe: 2 }, false, sideKey(side)).join(' · ')}`);
}

/**
 * Throat Spray: +1 Sp. Atk after its holder uses a sound move that affected a target (damaging or not), unless
 * the battle is over (expansion HOLD_EFFECT_THROAT_SPRAY).
 */
export function throatSpray(b: Battle, m: Mon, side: TurnSide, say: (text: string) => void) {
  if (!m || m.hp <= 0 || !holds(b, m, 'Throat Spray') || (m.boosts.spa ?? 0) >= 6) return;
  const foes = side === 'player' ? b.foes : b.team, own = side === 'player' ? b.team : b.foes;
  if (!foes.some((x) => x.hp > 0) || !own.some((x) => x.hp > 0)) return;
  useUp(m);
  say(`${m.nickname || m.species}'s Throat Spray · ${applyBoosts(b, m, m, { spa: 1 }, false, sideKey(side)).join(' · ')}`);
}

const SEEDS: Record<string, [string, 'def' | 'spd']> = {
  'Electric Seed': ['Electric', 'def'], 'Grassy Seed': ['Grassy', 'def'], 'Misty Seed': ['Misty', 'spd'], 'Psychic Seed': ['Psychic', 'spd'],
};
/**
 * Items that react to the field, checked for every Pokémon out (on entry and whenever the field changes): a
 * terrain Seed (+1 Defense or Sp. Def on its terrain) and Room Service (−1 Speed in Trick Room). Both are used up.
 */
/** Unburden doubles Speed once its holder's item is used up (also at the start of a battle, e.g. a Seed). */
function unburdened(m: Mon, item: string, say: (text: string) => void) {
  if (m.ability !== 'Unburden' || m.abilityOn || m.item) return;
  m.abilityOn = true;
  say(`${m.nickname || m.species}'s Unburden: its Speed doubles now that it lost its ${item}`);
}
export function fieldItems(b: Battle, out: Mon[], say: (text: string) => void) {
  for (const m of out) {
    if (m.hp <= 0) continue;
    const seed = SEEDS[m.item];
    if (seed && holds(b, m, m.item) && b.terrain === seed[0] && (m.boosts[seed[1]] ?? 0) < 6) {
      const item = m.item;
      useUp(m);
      say(`${m.nickname || m.species}'s ${item} · ${applyBoosts(b, m, m, { [seed[1]]: 1 }, false, sideOf(b, m)).join(' · ')}`);
      unburdened(m, item, say);
    }
    if (holds(b, m, 'Room Service') && b.trickRoom && (m.boosts.spe ?? 0) > -6) {
      useUp(m);
      say(`${m.nickname || m.species}'s Room Service · ${applyBoosts(b, m, m, { spe: -1 }, false, sideOf(b, m)).join(' · ')}`);
      unburdened(m, 'Room Service', say);
    }
    // Leppa Berry: a move with no PP left gets 10 back (Ripen 20), up to its max (expansion ItemRestorePp).
    if (holds(b, m, 'Leppa Berry') && !out.some((x) => x.hp > 0 && sideOf(b, x) !== sideOf(b, m) && UNNERVE.includes(x.ability))) {
      const slot = m.pp?.findIndex((pp, i) => pp === 0 && !!m.moves[i]) ?? -1;
      if (slot >= 0) {
        const max = (movePP as Record<string, number>)[m.moves[slot].toLowerCase().replace(/[^a-z0-9]/g, '')] ?? 5;
        m.pp![slot] = Math.min(max, m.ability === 'Ripen' ? 20 : 10);
        useUp(m);
        m.ateBerry = true;
        say(`${m.nickname || m.species}'s Leppa Berry · ${m.moves[slot]} gets ${m.pp![slot]} PP back`);
      }
    }
  }
}

/**
 * Adrenaline Orb: +1 Speed when Intimidate is used on its holder — when its Attack dropped, or Hyper Cutter, Inner
 * Focus, Scrappy, Own Tempo, Oblivious or Guard Dog stopped the drop (expansion BattleScript_TryAdrenalineOrb).
 */
export function adrenalineOrb(b: Battle, m: Mon, side: TurnSide, atkBefore: number, say: (text: string) => void) {
  if (!m || m.hp <= 0 || !holds(b, m, 'Adrenaline Orb') || (m.substituteHp ?? 0) > 0 || (m.boosts.spe ?? 0) >= 6) return;
  const prevented = ['Hyper Cutter', 'Inner Focus', 'Scrappy', 'Own Tempo', 'Oblivious', 'Guard Dog'].includes(m.ability);
  if (m.boosts.atk === atkBefore && !prevented) return;
  useUp(m);
  say(`${m.nickname || m.species}'s Adrenaline Orb · ${applyBoosts(b, m, m, { spe: 1 }, false, sideKey(side)).join(' · ')}`);
}
