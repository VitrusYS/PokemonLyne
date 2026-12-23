import { switchMoveAction } from './switchMoves';
import { type Battle, type Mon, pokemon } from './engine';
import { grounded, statusBerry } from './battleEffects';
import { moveEffects } from './moveEffects';
import { INFATUATION_BITS, UPROAR_BITS, isConfused } from './actionChance';
import { oppositeGenders } from './gender';
import { RNB_RULES } from './rnbRules';
import { recoveryAction } from './recovery';
import { faintMoveAction } from './faintMoves';
import { changeMoveAction } from './changeMoves';
import { fieldMoveAction } from './fieldMoves';
import { swapMoveAction } from './swapMoves';
import { transformAction } from './transform';
import { substituteAction } from './substitute';
import { conditionMoveAction } from './conditionMoves';
import { berryMoveAction } from './berryMoves';
import { iceFaceInHail } from './formChanges';

/** Game status2 bits for a curse (1/4 HP each turn) and Nightmare (1/4 HP each turn while asleep). */
export const CURSED_BIT = 1 << 28;
export const NIGHTMARE_BIT = 1 << 27;

export const STATUS_NAMES: Record<string, string> = { par: 'paralyzed', brn: 'burned', psn: 'poisoned', tox: 'badly poisoned', slp: 'asleep', frz: 'frozen' };
const name = (m: Mon) => m.nickname || m.species;
const STAT_NAMES: Record<string, string> = { atk: 'Attack', def: 'Defense', spa: 'Sp. Atk', spd: 'Sp. Def', spe: 'Speed', accuracy: 'accuracy', evasion: 'evasion' };

const sideOf = (b: Battle, m: Mon): 'playerSide' | 'foeSide' => (b.team.includes(m) ? 'playerSide' : 'foeSide');
/** Safeguard on the target's side stops status and confusion from the other side; Infiltrator ignores it. */
function safeguarded(b: Battle, own: Mon, target: Mon): boolean {
  const side = sideOf(b, target);
  return !!(b as any)[side]?.isSafeguard && side !== sideOf(b, own) && own.ability !== 'Infiltrator';
}

/** The Pokémon next to `m` on its side in a double battle (undefined in singles or when the slot is empty). */
function allyOf(b: Battle, m: Mon): Mon | undefined {
  if (!b.doubles) return undefined;
  const mine = b.team.includes(m);
  const slots = mine ? [b.emptyPlayer ? undefined : b.active, b.emptyPlayer2 ? undefined : b.active2] : [b.emptyFoe ? undefined : b.opponent, b.emptyFoe2 ? undefined : b.opponent2];
  const roster = mine ? b.team : b.foes;
  return slots.map((i) => (i === undefined ? undefined : roster[i])).find((x) => x && x !== m && x.hp > 0);
}
/** Flower Veil: Grass types on its side (itself too) can't have their stats lowered or get a status from others. */
function flowerVeil(b: Battle, target: Mon, broken: boolean): string {
  if (broken || !(pokemon(target, b.mode).types as string[]).includes('Grass')) return '';
  return [target, allyOf(b, target)].some((m) => m?.ability === 'Flower Veil') ? 'Flower Veil' : '';
}
/** Why a status can't land on the target, or '' when it can. */
const BREAKERS = ['Mold Breaker', 'Teravolt', 'Turboblaze'];
export function statusBlocked(b: Battle, own: Mon, target: Mon, status: string, move: string): string {
  const types = pokemon(target, b.mode).types;
  const powder = ['Poison Powder', 'Sleep Powder', 'Spore', 'Stun Spore'].includes(move);
  // Mold Breaker and its variants ignore the target's blocking abilities when they use the move (Comatose excepted).
  const ability = BREAKERS.includes(own.ability) && own !== target ? '' : target.ability;
  if (target.status) return 'it already has a status';
  if (safeguarded(b, own, target)) return 'Safeguard';
  if (target.ability === 'Comatose') return 'Comatose';
  if (own !== target && flowerVeil(b, target, BREAKERS.includes(own.ability))) return 'Flower Veil';
  if (ability === 'Shields Down' && target.species === 'Minior-Meteor') return 'Shields Down';
  if (grounded(b, target) && b.terrain === 'Misty') return 'Misty Terrain';
  if (ability === 'Leaf Guard' && ['Sun', 'Harsh Sunshine'].includes(b.weather)) return 'Leaf Guard';
  if (['tox', 'psn'].includes(status)) {
    if (types.some((t: string) => ['Poison', 'Steel'].includes(t)) && own.ability !== 'Corrosion') return 'Poison and Steel types can\'t be poisoned';
    if (['Immunity', 'Pastel Veil'].includes(ability)) return ability;
  }
  if (status === 'brn' && types.includes('Fire')) return 'Fire types can\'t be burned';
  if (status === 'brn' && ['Water Veil', 'Water Bubble'].includes(ability)) return ability;
  if (status === 'par' && types.includes('Electric')) return 'Electric types can\'t be paralyzed';
  if (status === 'par' && ability === 'Limber') return 'Limber';
  if (status === 'frz' && types.includes('Ice')) return 'Ice types can\'t be frozen';
  if (status === 'frz' && ability === 'Magma Armor') return 'Magma Armor';
  if (status === 'slp' && ['Insomnia', 'Vital Spirit', 'Sweet Veil'].includes(ability)) return ability;
  if (status === 'slp' && grounded(b, target) && b.terrain === 'Electric') return 'Electric Terrain';
  if (status === 'slp' && [b.team[b.active], b.foes[b.opponent]].some((m) => (m?.volatileStatus ?? 0) & UPROAR_BITS)) return 'an Uproar is going on';
  const effect = moveEffects(move);
  if (effect?.category === 'Status') {
    if (own.ability === 'Prankster' && types.includes('Dark') && !b.allyView && own !== target) return 'Dark types ignore Prankster moves';
    if (effect.flags?.sound && ability === 'Soundproof') return 'Soundproof';
    if (move === 'Thunder Wave' && (types.includes('Ground') || ['Volt Absorb', 'Lightning Rod', 'Motor Drive'].includes(ability))) return types.includes('Ground') ? 'Ground types are immune' : ability;
    if (powder && (types.includes('Grass') || ability === 'Overcoat' || (target.item === 'Safety Goggles' && !target.itemSuppressed && target.ability !== 'Klutz'))) return 'immune to powder';
  }
  return '';
}
/**
 * Curse: a Ghost type cuts its own HP in half to curse the target (1/4 of its max HP each
 * turn until it switches out); any other type raises Attack and Defense and lowers Speed.
 */
export function curse(b: Battle, own: Mon, target: Mon): string {
  const user = pokemon(own, b.mode);
  if (!user.types.includes('Ghost'))
    return applyBoosts(b, own, own, { atk: 1, def: 1, spe: -1 }, false, sideOf(b, own)).join(' · ');
  if ((target.volatileStatus ?? 0) & CURSED_BIT) return `It failed: ${name(target)} is already cursed`;
  const max = user.maxHP() as number,
    before = user.originalCurHP as number,
    after = Math.max(0, before - Math.max(1, Math.floor(max / 2)));
  own.hp = (after / max) * 100;
  target.volatileStatus = ((target.volatileStatus ?? 0) | CURSED_BIT) >>> 0;
  return `${name(own)} cuts its HP to curse ${name(target)} (${before} → ${after} / ${max} HP${after ? '' : ' · fainted'}); ${name(target)} loses 1/4 of its HP each turn`;
}
/**
 * Gives the target the status and returns the event text. A held berry made for the status
 * cures it at once unless the opposing Pokémon (`by`) has Unnerve. With the battle given,
 * Synchronize passes burn, paralysis and poison back to `by`.
 */
export function inflict(target: Mon, status: string, by?: Mon, b?: Battle): string {
  target.status = status as Mon['status'];
  if (status === 'tox') target.toxicCounter = 0;
  if (status === 'slp') {
    delete target.sleepTurnsRemaining; // Duration is random; it isn't guessed.
    target.sleepTurnsElapsed = 0;
  }
  const cured = statusBerry(target, by);
  let text = `${name(target)}: ${STATUS_NAMES[status]}${cured ? ` · ${cured}` : ''}`;
  if (b && by && by !== target && target.ability === 'Synchronize' && ['brn', 'par', 'psn', 'tox'].includes(status)) {
    const why = statusBlocked(b, target, by, status, '');
    text += why ? ` · Synchronize fails: ${why}` : ` · Synchronize: ${inflict(by, status, target)}`;
  }
  return text;
}
/**
 * Yawn makes the target drowsy: it falls asleep at the end of the next turn unless it gets a
 * status first or switches out. It fails on a drowsy target and on one that can't fall asleep.
 */
export function yawn(b: Battle, own: Mon, target: Mon): string {
  const why = target.yawnTurnsRemaining ? 'already drowsy' : statusBlocked(b, own, target, 'slp', 'Yawn');
  if (why) return `Yawn failed: ${why}`;
  target.yawnTurnsRemaining = 2;
  return `${name(target)}: drowsy, falls asleep at the end of next turn`;
}
/**
 * Confuses the target, or says why it can't be. The game draws the counter (2–5) at random, so the
 * planned Pokémon is confused with an unread counter. A held Persim or Lum Berry cures it at once.
 */
/** `holder` is the Pokémon whose Unnerve would stop the target's berry (the user unless it confuses itself). */
export function confuse(b: Battle, own: Mon, target: Mon, move: string, unnerver: Mon = own): string {
  const effect = moveEffects(move),
    types = pokemon(target, b.mode).types;
  const why = isConfused(target) ? 'already confused'
    : target.ability === 'Own Tempo' && !(BREAKERS.includes(own.ability) && own !== target) ? 'Own Tempo'
    : safeguarded(b, own, target) ? 'Safeguard'
    : grounded(b, target) && b.terrain === 'Misty' ? 'Misty Terrain'
    : effect?.category !== 'Status' ? ''
    : effect.flags?.sound && target.ability === 'Soundproof' && !BREAKERS.includes(own.ability) ? 'Soundproof'
    : own.ability === 'Prankster' && types.includes('Dark') && !b.allyView && own !== target ? 'Dark types ignore Prankster moves'
    : '';
  if (why) return `Confusion failed: ${why}`;
  delete target.confusionTurnsRemaining;
  if (target.volatileStatus !== undefined) target.volatileStatus = (target.volatileStatus & ~7) >>> 0;
  target.confusionTurnsElapsed = 0;
  const berry = target.item;
  if (['Persim Berry', 'Lum Berry'].includes(berry) && !target.itemSuppressed && target.ability !== 'Klutz' && unnerver.ability !== 'Unnerve') {
    delete target.confusionTurnsElapsed;
    target.previousItem = berry;
    target.item = '';
    target.ateBerry = true;
    return `${name(target)}: confused · ${berry} cures it`;
  }
  return `${name(target)}: confused`;
}
const holdsItem = (m: Mon, item: string) => m.item === item && !m.itemSuppressed && m.ability !== 'Klutz';
/** Why Attract or Captivate can't work on the target, or ''. In Run & Bun both ignore gender. */
function infatuationBlocked(own: Mon, target: Mon): string {
  if (!RNB_RULES.infatuationIgnoresGender) return genderBlocked(own, target);
  return target.ability === 'Oblivious' ? 'Oblivious' : '';
}
/** Gen 8: Attract and Captivate need the opposite gender. Why they can't work, or ''. */
function genderBlocked(own: Mon, target: Mon): string {
  const opposite = oppositeGenders(own, target);
  if (opposite === undefined) return 'needs the opposite gender, and a gender is unknown';
  if (!opposite) return 'needs the opposite gender';
  return target.ability === 'Oblivious' ? 'Oblivious' : '';
}
/**
 * Infatuates the target with `own`, or says why it can't. The game keeps one bit per battler it is
 * infatuated with (singles: 0 = player, 1 = foe). Mental Herb cures it at once; Destiny Knot
 * infatuates the user back.
 */
export function attract(b: Battle, own: Mon, target: Mon): string {
  const why = (target.volatileStatus ?? 0) & INFATUATION_BITS ? 'already infatuated'
    : infatuationBlocked(own, target) || (target.ability === 'Aroma Veil' ? 'Aroma Veil' : '');
  if (why) return `Attract failed: ${why}`;
  const bit = (m: Mon) => (1 << (16 + (b.team.includes(m) ? 0 : 1))) >>> 0;
  target.volatileStatus = ((target.volatileStatus ?? 0) | bit(own)) >>> 0;
  let text = `${name(target)}: infatuated`;
  if (holdsItem(target, 'Mental Herb')) {
    target.volatileStatus = (target.volatileStatus & ~INFATUATION_BITS) >>> 0;
    target.previousItem = target.item;
    target.item = '';
    return `${text} · Mental Herb cures it`;
  }
  if (
    holdsItem(target, 'Destiny Knot') &&
    !((own.volatileStatus ?? 0) & INFATUATION_BITS) &&
    !['Oblivious', 'Aroma Veil'].includes(own.ability)
  ) {
    own.volatileStatus = ((own.volatileStatus ?? 0) | bit(target)) >>> 0;
    text += ` · Destiny Knot: ${name(own)}: infatuated`;
  }
  return text;
}
/**
 * Chance notes for abilities that trigger on contact: the defender's Static, Flame Body, Poison
 * Point, Effect Spore and Cute Charm hit the attacker; the attacker's Poison Touch hits the
 * defender. In pokeemerald-expansion each is a 1 in 3 roll (RandomWeighted(…, 2, 1) / Random() % 3, not
 * Gen 8's 30%); Effect Spore picks poison, paralysis or sleep (1 in 3) and then rolls 1 in 3, so 1 in 9
 * each. Nothing is applied; only chances that can still land are listed. The caller checks contact,
 * Long Reach and Protective Pads.
 */
export type ContactChance = {
  /** What happens: a status ('par', 'brn', 'psn', 'slp') or 'attract'. */
  effect: string;
  /** Who gets it. */
  on: 'attacker' | 'defender';
  /** Chance in percent (1 in 3 = 33, Effect Spore 11 each). */
  chance: number;
  why: string;
  /** Cute Charm when the genders aren't known. */
  ifGendersDiffer?: boolean;
};
/** The contact-ability chances that can still land (see contactChances). */
export function contactOptions(b: Battle, attacker: Mon, defender: Mon, defenderAlive: boolean): ContactChance[] {
  const out: ContactChance[] = [];
  const status = (by: Mon, on: Mon, s: string, chance: number, why: string) => {
    if (!statusBlocked(b, by, on, s, '')) out.push({ effect: s, on: on === attacker ? 'attacker' : 'defender', chance, why });
  };
  const ability = defender.ability;
  if (ability === 'Static') status(defender, attacker, 'par', 33, ability);
  if (ability === 'Flame Body') status(defender, attacker, 'brn', 33, ability);
  if (ability === 'Poison Point') status(defender, attacker, 'psn', 33, ability);
  if (ability === 'Effect Spore') {
    const types = pokemon(attacker, b.mode).types;
    const immune = types.includes('Grass') || attacker.ability === 'Overcoat' || holdsItem(attacker, 'Safety Goggles');
    if (!immune) {
      status(defender, attacker, 'psn', 11, ability);
      status(defender, attacker, 'par', 11, ability);
      status(defender, attacker, 'slp', 11, ability);
    }
  }
  if (ability === 'Cute Charm' && !((attacker.volatileStatus ?? 0) & INFATUATION_BITS) && !['Oblivious', 'Aroma Veil'].includes(attacker.ability)) {
    const opposite = RNB_RULES.infatuationIgnoresGender || oppositeGenders(attacker, defender);
    if (opposite !== false) out.push({ effect: 'attract', on: 'attacker', chance: 33, why: 'Cute Charm', ...(opposite === undefined ? { ifGendersDiffer: true } : {}) });
  }
  if (attacker.ability === 'Poison Touch' && defenderAlive) status(attacker, defender, 'psn', 33, 'Poison Touch');
  return out;
}
/** Wording of a contact chance's result, e.g. "Pikachu gets paralyzed". */
export function contactWhat(c: ContactChance, attacker: Mon, defender: Mon): string {
  const who = c.on === 'attacker' ? attacker : defender;
  return c.effect === 'attract' ? `${name(who)} gets infatuated` : `${name(who)} ${c.effect === 'slp' ? 'falls asleep' : 'gets ' + STATUS_NAMES[c.effect]}`;
}
/**
 * Chance notes for abilities that trigger on contact: the defender's Static, Flame Body, Poison
 * Point, Effect Spore and Cute Charm hit the attacker; the attacker's Poison Touch hits the
 * defender. In pokeemerald-expansion each is a 1 in 3 roll (RandomWeighted(…, 2, 1) / Random() % 3, not
 * Gen 8's 30%); Effect Spore picks poison, paralysis or sleep (1 in 3) and then rolls 1 in 3, so 1 in 9
 * each. Nothing is applied here; only chances that can still land are listed. The caller checks contact,
 * Long Reach and Protective Pads.
 */
export function contactChances(b: Battle, attacker: Mon, defender: Mon, defenderAlive: boolean): string[] {
  return contactOptions(b, attacker, defender, defenderAlive).map((c) =>
    `${c.chance}% chance ${contactWhat(c, attacker, defender)} (${c.why})${c.ifGendersDiffer ? ' if their genders differ' : ''} · not assumed.`);
}
export type Restriction = 'taunt' | 'encore' | 'disable' | 'torment' | 'healblock';
const RESTRICTION_MOVES: Record<Restriction, string> = { taunt: 'Taunt', encore: 'Encore', disable: 'Disable', torment: 'Torment', healblock: 'Heal Block' };
/**
 * Taunt, Encore, Disable, Torment and Heal Block. Timers count down at the end of each turn like
 * the game's: Taunt gets 4 when the target already moved this turn (else 3), Encore 3, Disable 4,
 * Heal Block 5. Torment has no timer and lasts until the target switches out. Mental Herb cures at
 * once.
 */
export function restrict(own: Mon, target: Mon, kind: Restriction, targetActed: boolean): string {
  const move = RESTRICTION_MOVES[kind];
  const last = target.previousMove,
    slot = last ? target.moves.indexOf(last) : -1;
  const why = target.ability === 'Aroma Veil' ? 'Aroma Veil'
    : kind === 'taunt' ? (target.tauntTurnsRemaining ? 'already taunted' : target.ability === 'Oblivious' ? 'Oblivious' : '')
    : kind === 'torment' ? (target.tormented ? 'already tormented' : '')
    : kind === 'healblock' ? (target.healBlockTurnsRemaining ? 'already blocked' : '')
    : kind === 'encore' && target.encoreTurnsRemaining ? 'already encored'
    : kind === 'disable' && target.disableTurnsRemaining ? 'a move is already disabled'
    : !last || slot < 0 || last === 'Struggle' ? 'no last move to target'
    : target.pp?.[slot] === 0 ? `${last} has no PP left`
    : kind === 'encore' && moveEffects(last)?.flags?.failencore ? `${last} can't be encored`
    : '';
  if (why) return `${move} failed: ${why}`;
  let text: string;
  if (kind === 'taunt') {
    target.tauntTurnsRemaining = targetActed ? 4 : 3;
    text = `${name(target)}: taunted for 3 turns`;
  } else if (kind === 'healblock') {
    target.healBlockTurnsRemaining = 5;
    text = `${name(target)}: can't heal for 5 turns`;
  } else if (kind === 'torment') {
    target.tormented = true;
    text = `${name(target)}: tormented, can't use a move twice in a row`;
  } else if (kind === 'encore') {
    target.encoreTurnsRemaining = 3;
    target.encoreMove = last;
    text = `${name(target)}: must use ${last}`;
  } else {
    target.disableTurnsRemaining = 4;
    target.disabledMove = last;
    text = `${name(target)}: ${last} disabled`;
  }
  if (holdsItem(target, 'Mental Herb')) {
    delete target.tauntTurnsRemaining;
    delete target.tormented;
    delete target.healBlockTurnsRemaining;
    delete target.encoreTurnsRemaining;
    delete target.encoreMove;
    delete target.disableTurnsRemaining;
    delete target.disabledMove;
    target.previousItem = target.item;
    target.item = '';
    return `${text} · Mental Herb cures it`;
  }
  return text;
}
/** Stat stage changes with the usual ability checks. `byFoe` is true when the opponent causes them. */
export function applyBoosts(b: Battle, target: Mon, source: Mon, boosts: Record<string, number>, byFoe: boolean, targetSide: 'playerSide' | 'foeSide'): string[] {
  const events: string[] = [];
  let dropped = false;
  // A foe's Mold Breaker ignores the target's Contrary, Simple and stat-guarding abilities (not Full Metal Body).
  const broken = byFoe && source !== target && BREAKERS.includes(source.ability);
  const ability = broken && target.ability !== 'Full Metal Body' ? '' : target.ability;
  for (const [stat, raw] of Object.entries(boosts)) {
    let n = raw * (ability === 'Contrary' ? -1 : 1) * (ability === 'Simple' ? 2 : 1);
    if (n < 0 && byFoe) {
      const guard = ['Clear Body', 'White Smoke', 'Full Metal Body'].includes(ability) ? ability
        : ability === 'Hyper Cutter' && stat === 'atk' ? 'Hyper Cutter'
        : ability === 'Big Pecks' && stat === 'def' ? 'Big Pecks'
        : ability === 'Keen Eye' && stat === 'accuracy' ? 'Keen Eye'
        : (b as any)[targetSide]?.isMist && source.ability !== 'Infiltrator' ? 'Mist' : '';
      const veil = flowerVeil(b, target, broken);
      if (guard || veil) { events.push(`${name(target)}'s ${STAT_NAMES[stat]} isn't lowered (${guard || veil})`); continue; }
      // Mirror Armor (expansion): the drop goes back to the Pokémon that caused it (unless that one has Mirror Armor too).
      if (ability === 'Mirror Armor') {
        events.push(`${name(target)}'s Mirror Armor reflects the ${STAT_NAMES[stat]} drop`);
        if (source !== target && source.ability !== 'Mirror Armor' && source.hp > 0)
          events.push(...applyBoosts(b, source, target, { [stat]: raw }, true, sideOf(b, source)));
        continue;
      }
    }
    const key = stat as keyof Mon['boosts'];
    const before = stat === 'accuracy' || stat === 'evasion' ? ((target as any)[stat] || 0) : target.boosts[key] || 0;
    const after = Math.max(-6, Math.min(6, before + n));
    if (stat === 'accuracy' || stat === 'evasion') (target as any)[stat] = after;
    else target.boosts[key] = after;
    if (after === before) events.push(`${name(target)}'s ${STAT_NAMES[stat]} won't go any ${n > 0 ? 'higher' : 'lower'}`);
    else {
      events.push(`${name(target)}'s ${STAT_NAMES[stat]} ${n > 0 ? '+' : ''}${after - before} (now ${after > 0 ? '+' : ''}${after})`);
      if (after < before) dropped = true;
      else target.statsRose = true;
    }
  }
  if (dropped && byFoe && ['Defiant', 'Competitive'].includes(target.ability)) {
    const stat = target.ability === 'Defiant' ? 'atk' : 'spa';
    const before = target.boosts[stat];
    target.boosts[stat] = Math.min(6, before + 2);
    events.push(`${target.ability}: ${name(target)}'s ${STAT_NAMES[stat]} +${target.boosts[stat] - before}`);
  }
  return events;
}

/** Nightmare: a sleeping target loses 1/4 of its max HP at the end of each turn until it wakes. */
function nightmare(target: Mon): string {
  if (target.status !== 'slp' && target.ability !== 'Comatose') return `Nightmare failed: ${name(target)} isn't asleep`;
  if ((target.volatileStatus ?? 0) & NIGHTMARE_BIT) return `Nightmare failed: ${name(target)} already has one`;
  target.volatileStatus = ((target.volatileStatus ?? 0) | NIGHTMARE_BIT) >>> 0;
  return `${name(target)} has a nightmare: −1/4 max HP each turn while it sleeps`;
}
/** Setup moves whose stat changes come from the move data; this adds what else they do. */
const SELF_SETUP: Record<string, (b: Battle, own: Mon) => string> = {
  defensecurl: () => '',
  minimize: (_b, own) => `Stomp, Body Slam and Heavy Slam now hit ${name(own)} for double damage`,
  charge: (_b, own) => `${name(own)}'s next Electric move has double power`,
  stockpile: (b, own) => {
    const pile = own.stockpile ?? { count: 0, def: 0, spd: 0 };
    if (pile.count >= 3) return 'Stockpile failed: it already has 3';
    const before = { def: own.boosts.def, spd: own.boosts.spd };
    const text = applyBoosts(b, own, own, { def: 1, spd: 1 }, false, sideOf(b, own));
    own.stockpile = { count: pile.count + 1, def: pile.def + own.boosts.def - before.def, spd: pile.spd + own.boosts.spd - before.spd };
    return [`${name(own)} stockpiles ${own.stockpile.count}`, ...text].join(' · ');
  },
};

type Side = 'player' | 'foe';
/** Acupressure raises one of these by 2 at random, never one already at +6. */
export const ACUPRESSURE_STATS = ['atk', 'def', 'spa', 'spd', 'spe', 'accuracy', 'evasion'] as const;
export const acupressureStats = (m: Mon) =>
  ACUPRESSURE_STATS.filter((stat) => ((m.boosts as Record<string, number>)[stat] ?? 0) < 6);
export const statName = (stat: string) => STAT_NAMES[stat] ?? stat;
/** Acupressure with the stat the planner chose (each stat is its own branch). */
export function acupressure(b: Battle, side: Side, stat?: string): string[] {
  const own = side === 'player' ? b.team[b.active] : b.foes[b.opponent];
  const open = acupressureStats(own);
  if (!open.length) return ['it fails: every stat is already at +6'];
  if (!stat || !(open as string[]).includes(stat))
    return [`it raises ${open.map(statName).join(', ').replace(/, ([^,]*)$/, ' or $1')} by 2 at random · not assumed`];
  return [`raises ${statName(stat)} (1 in ${open.length})`, ...applyBoosts(b, own, own, { [stat]: 2 }, false, side === 'player' ? 'playerSide' : 'foeSide')];
}
/**
 * Magic Bounce sends a reflectable move back at its user, which then takes the effect.
 * A bounced move is never bounced again.
 */
function bounce(b: Battle, side: Side, move: string): string[] | undefined {
  const targetSide = side === 'player' ? 'foeSide' : 'playerSide';
  const by = b[targetSide]?.isMagicCoat ? 'Magic Coat' : 'Magic Bounce';
  const back = statusAction(b, side === 'player' ? 'foe' : 'player', move, true);
  return back && [`Bounced back by ${by}`, ...back];
}
/** Magic Bounce, or a Magic Coat used earlier this turn, reflects the move. */
const reflects = (b: Battle, target: Mon, targetSide: 'playerSide' | 'foeSide') =>
  target.ability === 'Magic Bounce' || !!b[targetSide]?.isMagicCoat;

/** Explicit supported effects. Hit/accuracy is chosen by the turn branch, not guessed here. */
/** `targetActed`: the target already moved this turn (Taunt lasts a turn longer then). */
export function statusAction(b: Battle, side: Side, move: string, bounced = false, targetActed = false): string[] | undefined {
  const own = side === 'player' ? b.team[b.active] : b.foes[b.opponent];
  const target = side === 'player' ? b.foes[b.opponent] : b.team[b.active];
  const ownSide: 'playerSide' | 'foeSide' = side === 'player' ? 'playerSide' : 'foeSide';
  const targetSide = side === 'player' ? 'foeSide' : 'playerSide';
  if (b.mode !== 'rnb') return;
  const types = pokemon(target, b.mode).types;
  b.effectTurns ??= {};
  const reflectable = [
    'Toxic',
    'Will-O-Wisp',
    'Thunder Wave',
    'Glare',
    'Poison Powder',
    'Poison Gas',
    'Leech Seed',
    'Spore',
    'Sleep Powder',
    'Hypnosis',
    'Sing',
    'Lovely Kiss',
    'Grass Whistle',
  ];
  if (move === 'Magic Coat') {
    b[ownSide].isMagicCoat = true;
    return [`${name(own)} will bounce status moves back this turn`];
  }
  if (move === 'Snatch') {
    b[ownSide].isSnatch = true;
    return [`${name(own)} waits to snatch a move this turn`];
  }
  // Snatch takes the next self-help move (healing, stat boosts, screens…) and uses it for its user.
  if (b[targetSide]?.isSnatch && moveEffects(move)?.flags?.snatch) {
    delete b[targetSide].isSnatch;
    const stolen = statusAction(b, side === 'player' ? 'foe' : 'player', move, true);
    return [`${name(target)} snatches it`, ...(stolen ?? [])];
  }
  if (move === 'Imprison') {
    if (own.imprisoning) return ['it fails: already in effect'];
    own.imprisoning = true;
    const shared = target.moves.filter((m) => m && own.moves.includes(m));
    return [shared.length
      ? `${name(target)} can't use ${shared.join(', ').replace(/, ([^,]*)$/, ' or $1')} while ${name(own)} stays in`
      : `${name(own)} seals its moves; ${name(target)} knows none of them`];
  }
  if (reflectable.includes(move) && reflects(b, target, targetSide) && !bounced) return bounce(b, side, move);
  if (reflectable.includes(move) && b[targetSide].isProtected) return ['Blocked by Protect'];
  if (reflectable.includes(move) && b[targetSide].isSubstitute && !moveEffects(move)?.flags?.bypasssub)
    return ['Blocked by Substitute'];
  const statuses: Record<string, string> = {
    Toxic: 'tox',
    'Will-O-Wisp': 'brn',
    'Thunder Wave': 'par',
    Glare: 'par',
    'Poison Powder': 'psn',
    'Poison Gas': 'psn',
    Spore: 'slp',
    'Sleep Powder': 'slp',
    Hypnosis: 'slp',
    Sing: 'slp',
    'Lovely Kiss': 'slp',
    'Grass Whistle': 'slp',
  };
  if (statuses[move]) {
    const status = statuses[move];
    const why = statusBlocked(b, own, target, status, move);
    if (why) return [`Status failed: ${why}`];
    return [inflict(target, status, own, b)];
  }
  if (move === 'Leech Seed') {
    if (types.includes('Grass') || b[targetSide].isSeeded) return ['Leech Seed failed'];
    b[targetSide].isSeeded = true;
    return [`${name(target)}: Leech Seed`];
  }
  const weather: Record<string, [string, string]> = {
    'Rain Dance': ['Rain', 'Damp Rock'],
    'Sunny Day': ['Sun', 'Heat Rock'],
    Sandstorm: ['Sand', 'Smooth Rock'],
    Hail: ['Hail', 'Icy Rock'],
  };
  if (weather[move]) {
    if (['Harsh Sunshine', 'Heavy Rain', 'Strong Winds'].includes(b.weather))
      return ['Primal weather prevents this weather change'];
    const [value, rock] = weather[move];
    if (b.weather === value) return [`${value} is already active`];
    b.weather = value;
    b.effectTurns.weather =
      own.item === rock && !own.itemSuppressed && own.ability !== 'Klutz' ? 8 : 5;
    return [`${value}: ${b.effectTurns.weather} turns`, ...iceFaceInHail(b)];
  }
  const screens: Record<string, string> = {
    Reflect: 'isReflect',
    'Light Screen': 'isLightScreen',
    'Aurora Veil': 'isAuroraVeil',
    Tailwind: 'isTailwind',
    Safeguard: 'isSafeguard',
    Mist: 'isMist',
  };
  if (screens[move]) {
    const key = screens[move];
    if (b[ownSide][key]) return [`${move} already active`];
    if (move === 'Aurora Veil' && b.weather !== 'Hail') return ['Aurora Veil needs Hail'];
    b[ownSide][key] = true;
    b.effectTurns[ownSide + '.' + key] =
      move === 'Tailwind'
        ? 4
        : move === 'Safeguard' || move === 'Mist'
          ? 5
          : own.item === 'Light Clay' && !own.itemSuppressed && own.ability !== 'Klutz'
          ? 8
          : 5;
    return [`${move}: ${b.effectTurns[ownSide + '.' + key]} turns`];
  }
  if (['Stealth Rock', 'Sticky Web', 'Spikes', 'Toxic Spikes'].includes(move)) {
    if (reflects(b, target, targetSide) && !bounced) return bounce(b, side, move);
    const key = {
      'Stealth Rock': 'isSR',
      'Sticky Web': 'isStickyWeb',
      Spikes: 'spikes',
      'Toxic Spikes': 'toxicSpikes',
    }[move]!;
    if (key === 'spikes' || key === 'toxicSpikes') {
      const max = key === 'spikes' ? 3 : 2;
      const layers = b[targetSide][key] || 0;
      if (layers >= max) return [`${move} are already at ${max} layers`];
      b[targetSide][key] = layers + 1;
      return [`${move}: ${layers + 1} layer${layers ? 's' : ''}`];
    }
    if (b[targetSide][key]) return [`${move} is already up`];
    b[targetSide][key] = true;
    // Mirror Armor sends Sticky Web's Speed drop back to the Pokémon that set it (expansion stickyWebBattlerId).
    if (key === 'isStickyWeb') b[targetSide].stickyWebBy = own.id;
    return [`${move} set`];
  }
  // Damage dex's boost metadata is used only for the explicit pure setup set.
  const boosts: Record<string, Record<string, number>> = {
    'Swords Dance': { atk: 2 },
    'Nasty Plot': { spa: 2 },
    Agility: { spe: 2 },
    'Dragon Dance': { atk: 1, spe: 1 },
    'Calm Mind': { spa: 1, spd: 1 },
    'Bulk Up': { atk: 1, def: 1 },
    'Iron Defense': { def: 2 },
    Amnesia: { spd: 2 },
    'Quiver Dance': { spa: 1, spd: 1, spe: 1 },
    'Shell Smash': { atk: 2, spa: 2, spe: 2, def: -1, spd: -1 },
    'Work Up': { atk: 1, spa: 1 },
    'Hone Claws': { atk: 1, accuracy: 1 },
    // Howl raises the user and its partners; in a single battle that is only the user.
    Howl: { atk: 1 },
  };
  if (boosts[move]) return applyBoosts(b, own, own, boosts[move], false, ownSide);
  const effect = moveEffects(move);
  if (effect && effect.category === 'Status') {
    const hitsTarget = effect.target !== 'self' && !String(effect.target).startsWith('ally');
    if (hitsTarget && effect.flags?.reflectable && reflects(b, target, targetSide) && !bounced) return bounce(b, side, move);
    if (hitsTarget && effect.flags?.protect && b[targetSide].isProtected) return ['Blocked by Protect'];
    if (hitsTarget && b[targetSide].isSubstitute && !effect.flags?.bypasssub) return ['Blocked by Substitute'];
    if (move === 'Captivate') {
      const why = infatuationBlocked(own, target);
      if (why) return [`Captivate failed: ${why}`];
    }
    if (move === 'Electrify') {
      if (targetActed) return [`Electrify failed: ${name(target)} already moved this turn`];
      target.electrified = true;
      return [`${name(target)}'s move this turn becomes Electric type`];
    }
    if (move === 'Powder') {
      const types = pokemon(target, b.mode).types as string[];
      if (types.includes('Grass') || target.ability === 'Overcoat' || (target.item === 'Safety Goggles' && !target.itemSuppressed && target.ability !== 'Klutz'))
        return [`Powder failed: ${name(target)} is immune to powder`];
      target.powdered = true;
      return [`${name(target)} is covered in powder: a Fire move this turn explodes and hurts it`];
    }
    const healing = substituteAction(b, side, move) ?? faintMoveAction(b, side, move) ?? recoveryAction(b, side, move) ?? changeMoveAction(b, side, move) ?? fieldMoveAction(b, side, move) ?? swapMoveAction(b, side, move) ?? transformAction(b, side, move) ?? conditionMoveAction(b, side, move) ?? berryMoveAction(b, side, move) ?? switchMoveAction(b, side, move);
    if (healing) return healing;
    const events: string[] = [];
    let handled = false;
    if (effect.status) {
      handled = true;
      const why = statusBlocked(b, own, target, effect.status, move);
      events.push(why ? `Status failed: ${why}` : inflict(target, effect.status, own, b));
    }
    if (effect.boosts) {
      handled = true;
      // Growth: +2 Attack and Sp. Atk in sun (not under Cloud Nine/Air Lock or with a Utility Umbrella).
      const sunny = /Sun/.test(b.weather || '') && ![own, target].some((m) => m && ['Cloud Nine', 'Air Lock'].includes(m.ability)) &&
        !(own.item === 'Utility Umbrella' && !own.itemSuppressed && own.ability !== 'Klutz');
      const boosts = move === 'Growth' && sunny ? { atk: 2, spa: 2 } : effect.boosts;
      events.push(...applyBoosts(b, effect.target === 'self' ? own : target, own, boosts, effect.target !== 'self', side === 'player' ? (effect.target === 'self' ? 'playerSide' : 'foeSide') : effect.target === 'self' ? 'foeSide' : 'playerSide'));
    }
    if (effect.self?.boosts) {
      handled = true;
      events.push(...applyBoosts(b, own, own, effect.self.boosts, false, ownSide));
    }
    if (effect.volatileStatus) {
      handled = true;
      events.push(
        effect.volatileStatus === 'confusion'
          ? confuse(b, own, target, move)
          : effect.volatileStatus === 'curse'
            ? curse(b, own, target)
          : effect.volatileStatus === 'attract'
            ? attract(b, own, target)
          : effect.volatileStatus === 'yawn'
            ? yawn(b, own, target)
          : effect.volatileStatus === 'nightmare'
            ? nightmare(target)
          : effect.volatileStatus in SELF_SETUP
            ? SELF_SETUP[effect.volatileStatus](b, own)
            : effect.volatileStatus in RESTRICTION_MOVES
              ? restrict(own, target, effect.volatileStatus as Restriction, targetActed)
              : `${effect.volatileStatus} isn't simulated yet`,
      );
    }
    if (handled) return events.filter(Boolean);
  }
  return undefined;
}
