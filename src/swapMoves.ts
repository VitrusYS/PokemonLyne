// Status moves that swap, split or reset stats and items in planned turns: Power Swap, Guard
// Swap, Heart Swap, Speed Swap, Power Split, Guard Split, Power Trick, Topsy-Turvy, Belly Drum,
// Trick, Switcheroo, Corrosive Gas and No Retreat, plus the "next move" setups Lock-On, Mind Reader and Laser Focus.
// Changed stats live in `battleStats`, which a switch-in clears, just like in the game.
import { type Battle, type Mon, type Stat, generation, pokemon } from './engine';
import { applyBoosts } from './statusActions';

type Side = 'player' | 'foe';
const name = (m: Mon) => m.nickname || m.species;
const STAGE_SWAPS: Record<string, (Stat | 'accuracy' | 'evasion')[]> = {
  'Power Swap': ['atk', 'spa'],
  'Guard Swap': ['def', 'spd'],
  'Heart Swap': ['atk', 'def', 'spa', 'spd', 'spe', 'accuracy', 'evasion'],
};
const SPLITS: Record<string, Stat[]> = { 'Power Split': ['atk', 'spa'], 'Guard Split': ['def', 'spd'] };

const stage = (m: Mon, s: Stat | 'accuracy' | 'evasion') =>
  s === 'accuracy' || s === 'evasion' ? (m[s] ?? 0) : (m.boosts[s] ?? 0);
const setStage = (m: Mon, s: Stat | 'accuracy' | 'evasion', v: number) => {
  if (s === 'accuracy' || s === 'evasion') m[s] = v;
  else m.boosts[s] = v;
};
/** The stats the battle uses now (read from the game, or calculated). */
const statsOf = (b: Battle, m: Mon): Record<Stat, number> => ({ ...(m.battleStats ?? pokemon(m, b.mode).rawStats) });

/** Items that never change hands: Mail, Mega Stones, Z-Crystals, primal orbs and form items. */
function fixedItem(item: string): boolean {
  if (!item) return false;
  const data = generation('rnb').items.get(item.toLowerCase().replace(/[^a-z0-9]/g, ''));
  return (
    !!data?.megaEvolves ||
    / Z$/.test(item) ||
    /Mail$/.test(item) ||
    / (Plate|Memory|Drive)$/.test(item) ||
    ['Red Orb', 'Blue Orb', 'Griseous Orb', 'Rusted Sword', 'Rusted Shield'].includes(item)
  );
}

export function swapMoveAction(b: Battle, side: Side, move: string): string[] | undefined {
  const own = side === 'player' ? b.team[b.active] : b.foes[b.opponent];
  const target = side === 'player' ? b.foes[b.opponent] : b.team[b.active];
  const swaps = STAGE_SWAPS[move];
  if (swaps) {
    for (const s of swaps) {
      const mine = stage(own, s);
      setStage(own, s, stage(target, s));
      setStage(target, s, mine);
    }
    return [`${name(own)} and ${name(target)} swap their ${move === 'Heart Swap' ? 'stat changes' : move === 'Power Swap' ? 'Attack and Sp. Atk changes' : 'Defense and Sp. Def changes'}`];
  }
  if (b.mode !== 'rnb' && (SPLITS[move] || ['Speed Swap', 'Power Trick'].includes(move))) return undefined;
  const split = SPLITS[move];
  if (split) {
    const mine = statsOf(b, own),
      theirs = statsOf(b, target);
    for (const s of split) mine[s] = theirs[s] = Math.floor((mine[s] + theirs[s]) / 2);
    own.battleStats = mine;
    target.battleStats = theirs;
    const [x, y] = split;
    return [`${move}: both now have ${mine[x]} ${x === 'atk' ? 'Attack' : 'Defense'} and ${mine[y]} ${y === 'spa' ? 'Sp. Atk' : 'Sp. Def'}`];
  }
  if (move === 'Speed Swap') {
    const mine = statsOf(b, own),
      theirs = statsOf(b, target);
    [mine.spe, theirs.spe] = [theirs.spe, mine.spe];
    own.battleStats = mine;
    target.battleStats = theirs;
    return [`${name(own)} now has ${mine.spe} Speed · ${name(target)} has ${theirs.spe}`];
  }
  if (move === 'Power Trick') {
    const mine = statsOf(b, own);
    [mine.atk, mine.def] = [mine.def, mine.atk];
    own.battleStats = mine;
    return [`${name(own)} swaps Attack and Defense: ${mine.atk} Attack, ${mine.def} Defense`];
  }
  if (move === 'Topsy-Turvy') {
    const stats = ['atk', 'def', 'spa', 'spd', 'spe', 'accuracy', 'evasion'] as const;
    if (stats.every((s) => !stage(target, s))) return [`Topsy-Turvy failed: ${name(target)} has no stat changes`];
    for (const s of stats) setStage(target, s, -stage(target, s) || 0);
    return [`${name(target)}'s stat changes are reversed`];
  }
  if (move === 'Belly Drum') {
    const p = pokemon(own, b.mode);
    const max = p.maxHP() as number,
      now = p.originalCurHP as number;
    const cost = Math.floor(max / 2);
    const goal = own.ability === 'Contrary' ? -6 : 6;
    if (now <= cost || own.boosts.atk === goal) return [`Belly Drum failed: ${now <= cost ? 'not enough HP' : 'Attack is already maxed'}`];
    own.hp = ((now - cost) * 100) / max;
    own.boosts.atk = goal;
    return [`${name(own)} cuts its HP by ${cost} (${now - cost} / ${max}) · Attack ${goal > 0 ? '+6' : '−6'}`];
  }
  if (move === 'Trick' || move === 'Switcheroo') {
    if (!own.item && !target.item) return [`${move} failed: neither holds an item`];
    if (fixedItem(own.item) || fixedItem(target.item)) return [`${move} failed: that item can't be swapped`];
    if (target.ability === 'Sticky Hold') return [`${move} failed: Sticky Hold`];
    [own.item, target.item] = [target.item, own.item];
    delete own.choiceMove;
    delete target.choiceMove;
    return [
      own.item && target.item ? `${name(own)} gets ${own.item} · ${name(target)} gets ${target.item}`
      : own.item ? `${name(own)} takes ${name(target)}'s ${own.item}`
      : `${name(target)} receives ${target.item}`,
    ];
  }
  if (move === 'Corrosive Gas') {
    // The target's item melts away for the rest of the battle; Recycle can't bring it back.
    if (!target.item) return [`Corrosive Gas failed: ${name(target)} holds no item`];
    if (fixedItem(target.item)) return [`Corrosive Gas failed: ${target.item} can't be removed`];
    if (target.ability === 'Sticky Hold') return ['Corrosive Gas failed: Sticky Hold'];
    const lost = target.item;
    target.item = '';
    delete target.choiceMove;
    return [`${name(target)}'s ${lost} melts away`];
  }
  if (move === 'No Retreat') {
    if (own.noRetreat) return [`No Retreat failed: ${name(own)} already can't switch out`];
    const ownSide = side === 'player' ? 'playerSide' : 'foeSide';
    const events = applyBoosts(b, own, own, { atk: 1, def: 1, spa: 1, spd: 1, spe: 1 }, false, ownSide);
    // Ghost types can always switch out.
    if ((pokemon(own, b.mode).types as string[]).includes('Ghost')) return events;
    own.noRetreat = true;
    return [...events, `${name(own)} can't switch out`];
  }
  if (move === 'Lock-On' || move === 'Mind Reader') return [`${name(own)}'s next move can't miss ${name(target)}`];
  if (move === 'Laser Focus') {
    // Expansion: STATUS3_LASER_FOCUS with a 2-turn timer counted down at the end of each turn.
    own.laserFocusTurns = 2;
    return [`${name(own)}'s moves this turn and next turn are critical hits`];
  }
  return undefined;
}
