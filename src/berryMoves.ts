// Moves that make a Pokémon eat its berry right away in planned turns: Stuff Cheeks (eat it,
// then Defense +2) and Teatime (every Pokémon on the field eats its berry). `eatBerry` applies
// the berry's effect; Ripen doubles it and Cheek Pouch heals 1/3 more.
import { type Battle, type Mon, pokemon } from './engine';
import { applyBoosts, confuse } from './statusActions';
import { isConfused } from './actionChance';
import { FOCUS_ENERGY_BIT } from './changeMoves';
import { RNB_RULES } from './rnbRules';
import movePP from './data/move-pp.json';

type Side = 'player' | 'foe';
const name = (m: Mon) => m.nickname || m.species;
const sideOf = (b: Battle, m: Mon): 'playerSide' | 'foeSide' => (b.team.includes(m) ? 'playerSide' : 'foeSide');

const CURES: Record<string, string[]> = {
  'Cheri Berry': ['par'],
  'Chesto Berry': ['slp'],
  'Pecha Berry': ['psn', 'tox'],
  'Rawst Berry': ['brn'],
  'Aspear Berry': ['frz'],
  'Lum Berry': ['par', 'slp', 'psn', 'tox', 'brn', 'frz'],
};
const STAT_BERRIES: Record<string, string> = {
  'Liechi Berry': 'atk',
  'Ganlon Berry': 'def',
  'Salac Berry': 'spe',
  'Petaya Berry': 'spa',
  'Apicot Berry': 'spd',
  'Kee Berry': 'def',
  'Maranga Berry': 'spd',
};
/** Flavor berries heal (1/2 in Run & Bun) and confuse a Pokémon whose nature lowers the stat the flavor matches. */
const FLAVOR_BERRIES: Record<string, string[]> = {
  'Figy Berry': ['Bold', 'Modest', 'Calm', 'Timid'],
  'Wiki Berry': ['Adamant', 'Impish', 'Careful', 'Jolly'],
  'Mago Berry': ['Brave', 'Relaxed', 'Quiet', 'Sassy'],
  'Aguav Berry': ['Naughty', 'Lax', 'Rash', 'Naive'],
  'Iapapa Berry': ['Lonely', 'Mild', 'Gentle', 'Hasty'],
};
const NOTE_ONLY: Record<string, string> = {
  'Starf Berry': 'a random stat +2 · not assumed',
  'Micle Berry': 'its next move is more accurate',
  'Custap Berry': 'it moves first next turn',
};

export const isBerry = (item: string) => / Berry$/.test(item);

/**
 * Belch can't be chosen until its user has eaten a berry this battle (pokeemerald-expansion
 * IsBelchPreventingMove; the berry may have been eaten before a switch). Positions read from Live
 * don't show it, so Belch stays possible there.
 */
export const belchUnusable = (b: Battle, m: Mon) => (!b.liveInfo || !!b.liveInfo.berriesTracked) && m.ateBerry !== true;
/** Berries eaten at a quarter of max HP or less (half with Gluttony). */
export const PINCH_BERRIES = [
  ...Object.keys(FLAVOR_BERRIES),
  ...Object.keys(STAT_BERRIES).filter((berry) => !['Kee Berry', 'Maranga Berry'].includes(berry)),
  'Lansat Berry',
  'Starf Berry',
  'Micle Berry',
];

/** Why `m` can't eat its berry now, or ''. */
function cantEat(m: Mon, opponent: Mon | undefined): string {
  if (!isBerry(m.item)) return `${name(m)} has no berry`;
  if (m.itemSuppressed || m.ability === 'Klutz') return `${name(m)} can't use its item`;
  if (opponent && opponent.ability === 'Unnerve' && opponent.hp > 0) return 'Unnerve';
  return '';
}

/** Eats the held berry now and applies its effect. Returns the event text. */
export function eatBerry(b: Battle, m: Mon, opponent: Mon | undefined): string {
  const berry = m.item;
  const ripen = m.ability === 'Ripen' ? 2 : 1;
  const p = pokemon(m, b.mode),
    max = p.maxHP() as number;
  let hp = p.originalCurHP as number;
  m.previousItem = berry;
  m.item = '';
  m.ateBerry = true;
  const parts: string[] = [];
  const heal = (amount: number, source: string) => {
    if (m.healBlockTurnsRemaining) return parts.push(`${source}: no healing under Heal Block`);
    const gain = Math.min(max - hp, Math.max(1, Math.floor(amount)));
    if (gain <= 0) return parts.push(`${source}: HP is already full`);
    parts.push(`${source}: +${gain} HP (${hp} → ${hp + gain} / ${max})`);
    hp += gain;
    m.hp = (hp / max) * 100;
  };
  if (berry === 'Sitrus Berry') heal((max / 4) * ripen, berry);
  else if (berry === 'Oran Berry') heal(10 * ripen, berry);
  else if (FLAVOR_BERRIES[berry]) {
    heal(max * RNB_RULES.confusionBerryHeal * ripen, berry);
    if (FLAVOR_BERRIES[berry].includes(m.nature)) parts.push(`it dislikes the flavor · ${confuse(b, m, m, '')}`);
  } else if (CURES[berry]) {
    const cured = CURES[berry].includes(m.status);
    if (cured) {
      m.status = '';
      delete m.toxicCounter;
      delete m.sleepTurnsElapsed;
      delete m.sleepTurnsRemaining;
    }
    const unconfused = berry === 'Lum Berry' && isConfused(m);
    if (unconfused) {
      delete m.confusionTurnsRemaining;
      delete m.confusionTurnsElapsed;
      if (m.volatileStatus !== undefined) m.volatileStatus = (m.volatileStatus & ~7) >>> 0;
    }
    parts.push(cured || unconfused ? `${berry} cures it` : `${berry}: nothing to cure`);
  } else if (berry === 'Persim Berry') {
    const confused = isConfused(m);
    delete m.confusionTurnsRemaining;
    delete m.confusionTurnsElapsed;
    if (m.volatileStatus !== undefined) m.volatileStatus = (m.volatileStatus & ~7) >>> 0;
    parts.push(confused ? 'Persim Berry cures its confusion' : 'Persim Berry: nothing to cure');
  } else if (STAT_BERRIES[berry]) {
    parts.push(...applyBoosts(b, m, m, { [STAT_BERRIES[berry]]: ripen }, false, sideOf(b, m)).map((t) => `${berry}: ${t}`));
  } else if (berry === 'Lansat Berry') {
    m.volatileStatus = ((m.volatileStatus ?? 0) | FOCUS_ENERGY_BIT) >>> 0;
    parts.push('Lansat Berry: critical hits much more likely');
  } else if (berry === 'Leppa Berry') {
    // Eaten through Bug Bite, Pluck or Fling: the first move missing PP gets 10 back (expansion ItemRestorePp).
    const maxOf = (move: string) => (movePP as Record<string, number>)[move.toLowerCase().replace(/[^a-z0-9]/g, '')] ?? 5;
    const slot = m.pp?.findIndex((pp, i) => !!m.moves[i] && pp < maxOf(m.moves[i])) ?? -1;
    if (slot >= 0) {
      m.pp![slot] = Math.min(maxOf(m.moves[slot]), m.pp![slot] + 10 * ripen);
      parts.push(`Leppa Berry: ${m.moves[slot]} back to ${m.pp![slot]} PP`);
    } else parts.push('Leppa Berry: no PP to restore');
  } else parts.push(`${berry}${NOTE_ONLY[berry] ? `: ${NOTE_ONLY[berry]}` : ': no effect now'}`);
  if (m.ability === 'Cheek Pouch') heal(max / 3, 'Cheek Pouch');
  return `${name(m)} eats its ${berry} · ${parts.join(' · ')}`;
}

/**
 * Bug Bite and Pluck: the user takes the target's berry and eats it at once, whatever its HP
 * (pokeemerald-expansion MOVE_EFFECT_BUG_BITE). Sticky Hold keeps it. The berry is gone for the
 * target, and the user can't Recycle it later. Returns the event text, or '' when nothing is taken.
 */
export function stealBerry(b: Battle, thief: Mon, victim: Mon): string {
  if (!isBerry(victim.item) || victim.ability === 'Sticky Hold') return '';
  const berry = victim.item;
  victim.item = '';
  const own = { item: thief.item, previousItem: thief.previousItem };
  thief.item = berry;
  const ate = eatBerry(b, thief, undefined).replace(`eats its ${berry}`, `takes ${name(victim)}'s ${berry} and eats it`);
  thief.item = own.item;
  thief.previousItem = own.previousItem;
  if (own.previousItem === undefined) delete thief.previousItem;
  return ate;
}

export function berryMoveAction(b: Battle, side: Side, move: string): string[] | undefined {
  const own = side === 'player' ? b.team[b.active] : b.foes[b.opponent];
  const target = side === 'player' ? b.foes[b.opponent] : b.team[b.active];
  if (move === 'Stuff Cheeks') {
    const why = cantEat(own, target);
    if (why) return [`Stuff Cheeks failed: ${why}`];
    if (own.boosts.def >= 6 && own.ability !== 'Contrary') return [`Stuff Cheeks failed: ${name(own)}'s Defense won't go any higher`];
    const ate = eatBerry(b, own, target);
    return [ate, ...applyBoosts(b, own, own, { def: 2 }, false, sideOf(b, own))];
  }
  if (move === 'Teatime') {
    const eaters = [own, target].filter((m) => m && m.hp > 0 && isBerry(m.item));
    if (!eaters.length) return ['Teatime failed: nobody holds a berry'];
    return eaters.map((m) => {
      const why = cantEat(m, m === own ? target : own);
      return why ? `${name(m)} doesn't eat its berry: ${why}` : eatBerry(b, m, m === own ? target : own);
    });
  }
  return undefined;
}
