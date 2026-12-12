// Status moves that change types, abilities, stat stages, PP, items or the field in planned
// turns: Soak, Reflect Type, Conversion, Worry Seed, Simple Beam, Gastro Acid, Entrainment,
// Role Play, Skill Swap, Psych Up, Defog, Spite, Venom Drench, Focus Energy, Foresight, Miracle Eye,
// Recycle, Bestow, Splash, Magic Powder, Camouflage, Conversion 2, Flower Shield, Rototiller,
// Gear Up, Magnetic Flux and Court Change. Changed abilities come back when the Pokémon switches back in.
import { type Battle, type Mon, generation, pokemon } from './engine';
import { applyBoosts } from './statusActions';
import { grounded } from './battleEffects';

type Side = 'player' | 'foe';
export const FOCUS_ENERGY_BIT = 1 << 20;
export const IDENTIFIED_BIT = 1 << 29;
export const NO_ABILITY = 'No Ability';
const name = (m: Mon) => m.nickname || m.species;
const typesOf = (b: Battle, m: Mon) => pokemon(m, b.mode).types as string[];

const heldItem = (m: Mon, item: string) => m.item === item && !m.itemSuppressed && m.ability !== 'Klutz';
const TERRAIN_TYPES: Record<string, string> = { Electric: 'Electric', Grassy: 'Grass', Misty: 'Fairy', Psychic: 'Psychic' };
/** Side conditions Court Change swaps: screens, Tailwind, Safeguard, Mist, Lucky Chant and hazards. */
const COURT = [
  ['isReflect', 'Reflect'], ['isLightScreen', 'Light Screen'], ['isAuroraVeil', 'Aurora Veil'], ['isTailwind', 'Tailwind'],
  ['isSafeguard', 'Safeguard'], ['isMist', 'Mist'], ['isLuckyChant', 'Lucky Chant'],
  ['isSR', 'Stealth Rock'], ['spikes', 'Spikes'], ['toxicSpikes', 'Toxic Spikes'], ['isStickyWeb', 'Sticky Web'],
] as const;
/** Types that resist (or are immune to) an attacking type. */
function resisting(b: Battle, attackType: string): string[] {
  const gen = generation(b.mode);
  const chart = gen.types.get(attackType.toLowerCase() as any)?.effectiveness as Record<string, number> | undefined;
  if (!chart) return [];
  return Object.entries(chart).filter(([t, n]) => n < 1 && t !== '???' && t !== 'Stellar').map(([t]) => t);
}

/** Abilities no move can replace or suppress. */
const FIXED = ['Multitype', 'Stance Change', 'Schooling', 'Comatose', 'Shields Down', 'Disguise', 'RKS System', 'Battle Bond', 'Power Construct', 'Zen Mode', 'Ice Face', 'Gulp Missile'];
/** Abilities that can't be copied or handed over. */
const UNCOPYABLE = [...FIXED, 'Trace', 'Forecast', 'Flower Gift', 'Illusion', 'Imposter', 'Receiver', 'Power of Alchemy', 'Wonder Guard', 'Neutralizing Gas', 'Hunger Switch'];

/** Gives `m` a new ability for as long as it stays in; the original returns on its next switch-in. */
export function setAbility(m: Mon, ability: string) {
  if (m.originalAbility === undefined) m.originalAbility = m.ability;
  m.ability = ability;
  m.abilityOn = false;
}
/** Restores an ability changed in battle; called when the Pokémon switches in. */
export function restoreAbility(m: Mon) {
  if (m.originalAbility === undefined) return;
  m.ability = m.originalAbility;
  delete m.originalAbility;
}
const setBit = (m: Mon, bit: number) => {
  m.volatileStatus = ((m.volatileStatus ?? 0) | bit) >>> 0;
};

export function changeMoveAction(b: Battle, side: Side, move: string): string[] | undefined {
  const own = side === 'player' ? b.team[b.active] : b.foes[b.opponent];
  const target = side === 'player' ? b.foes[b.opponent] : b.team[b.active];
  const targetSide = side === 'player' ? 'foeSide' : 'playerSide';
  switch (move) {
    case 'Splash':
    case 'Celebrate':
    case 'Hold Hands':
    case 'Happy Hour':
      return ['nothing happens'];
    case 'Soak': {
      const types = typesOf(b, target);
      if (types.length === 1 && types[0] === 'Water') return [`Soak failed: ${name(target)} is already pure Water`];
      target.currentTypes = ['Water'];
      return [`${name(target)} becomes Water type`];
    }
    case 'After You':
    case 'Quash':
    case 'Ally Switch':
    // Moves that only help or redirect for a partner do nothing without one.
    case 'Helping Hand':
    case 'Follow Me':
    case 'Rage Powder':
    case 'Spotlight':
    case 'Aromatic Mist':
    case 'Coaching':
      return [`${move} fails in a single battle`];
    case 'Magic Powder': {
      const types = typesOf(b, target);
      if (types.length === 1 && types[0] === 'Psychic') return [`Magic Powder failed: ${name(target)} is already pure Psychic`];
      if (target.ability === 'Overcoat' || types.includes('Grass') || heldItem(target, 'Safety Goggles'))
        return [`Magic Powder failed: ${types.includes('Grass') ? 'Grass types' : target.ability === 'Overcoat' ? 'Overcoat' : 'Safety Goggles'} block powder`];
      target.currentTypes = ['Psychic'];
      return [`${name(target)} becomes Psychic type`];
    }
    case 'Camouflage': {
      // With a terrain up the type follows it; otherwise it depends on where the battle is.
      const type = b.terrain ? TERRAIN_TYPES[b.terrain] : undefined;
      if (!type) return [`${name(own)}'s new type depends on where the battle takes place · not assumed`];
      if (typesOf(b, own).length === 1 && typesOf(b, own)[0] === type) return ['Camouflage failed'];
      own.currentTypes = [type];
      return [`${name(own)} becomes ${type} type`];
    }
    case 'Conversion 2': {
      // A random type that resists the type of the target's last move.
      const last = target.previousMove && generation(b.mode).moves.get(target.previousMove.toLowerCase().replace(/[^a-z0-9]/g, ''));
      if (!last || last.name === 'Struggle') return [`Conversion 2 failed: ${name(target)} hasn't used a move yet`];
      const current = typesOf(b, own);
      const choices = resisting(b, last.type).filter((t) => !(current.length === 1 && current[0] === t));
      if (!choices.length) return ['Conversion 2 failed'];
      if (choices.length > 1)
        return [`${name(own)} becomes ${choices.join(', ').replace(/, ([^,]*)$/, ' or $1')} type at random (resists ${last.type}) · not assumed`];
      own.currentTypes = [choices[0]];
      return [`${name(own)} becomes ${choices[0]} type`];
    }
    case 'Flower Shield':
    case 'Rototiller': {
      // Raises the stats of every Grass-type Pokémon on the field (Rototiller: grounded ones only).
      const boost = move === 'Flower Shield' ? { def: 1 } : { atk: 1, spa: 1 };
      const sides = [[own, side === 'player' ? 'playerSide' : 'foeSide'], [target, targetSide]] as const;
      const hit = sides.filter(([m]) => typesOf(b, m).includes('Grass') && (move === 'Flower Shield' || grounded(b, m)));
      if (!hit.length) return [`${move} failed: no ${move === 'Rototiller' ? 'grounded ' : ''}Grass-type Pokémon on the field`];
      return hit.flatMap(([m, s]) => applyBoosts(b, m, own, boost, m !== own, s));
    }
    case 'Gear Up':
    case 'Magnetic Flux': {
      // Only Pokémon with Plus or Minus on the user's side get the boost.
      if (!['Plus', 'Minus'].includes(own.ability)) return [`${move} failed: ${name(own)} doesn't have Plus or Minus`];
      const boost = move === 'Gear Up' ? { atk: 1, spa: 1 } : { def: 1, spd: 1 };
      return applyBoosts(b, own, own, boost, false, side === 'player' ? 'playerSide' : 'foeSide');
    }
    case 'Court Change': {
      const swapped: string[] = [];
      b.effectTurns ??= {};
      for (const [key, label] of COURT) {
        const mine = b.playerSide[key], theirs = b.foeSide[key];
        if (!mine && !theirs) continue;
        b.playerSide[key] = theirs;
        b.foeSide[key] = mine;
        const t1 = b.effectTurns[`playerSide.${key}`], t2 = b.effectTurns[`foeSide.${key}`];
        delete b.effectTurns[`playerSide.${key}`];
        delete b.effectTurns[`foeSide.${key}`];
        if (t2) b.effectTurns[`playerSide.${key}`] = t2;
        if (t1) b.effectTurns[`foeSide.${key}`] = t1;
        swapped.push(label);
      }
      return [swapped.length ? `Court Change swaps ${swapped.join(', ').replace(/, ([^,]*)$/, ' and $1')} between the sides` : 'Court Change: nothing to swap'];
    }
    case 'Reflect Type': {
      const types = typesOf(b, target);
      own.currentTypes = [...types];
      return [`${name(own)} becomes ${types.join('/')} type`];
    }
    case 'Conversion': {
      // Gen 6+: the type of its first move.
      const first = own.moves.find(Boolean);
      const type = first && generation(b.mode).moves.get(first.toLowerCase().replace(/[^a-z0-9]/g, ''))?.type;
      if (!type || (typesOf(b, own).length === 1 && typesOf(b, own)[0] === type)) return ['Conversion failed'];
      own.currentTypes = [type];
      return [`${name(own)} becomes ${type} type`];
    }
    case 'Worry Seed':
    case 'Simple Beam': {
      const ability = move === 'Worry Seed' ? 'Insomnia' : 'Simple';
      if (target.ability === ability || FIXED.includes(target.ability) || (move === 'Worry Seed' && target.ability === 'Truant'))
        return [`${move} failed: ${target.ability}`];
      setAbility(target, ability);
      const woke = ability === 'Insomnia' && target.status === 'slp';
      if (woke) {
        target.status = '';
        delete target.sleepTurnsRemaining;
        delete target.sleepTurnsElapsed;
      }
      return [`${name(target)}'s ability becomes ${ability}${woke ? ' · it wakes up' : ''}`];
    }
    case 'Gastro Acid':
      if (!target.ability || target.ability === NO_ABILITY || FIXED.includes(target.ability))
        return [`Gastro Acid failed${target.ability && target.ability !== NO_ABILITY ? `: ${target.ability}` : ''}`];
      // An empty ability would fall back to the species' default, so a name with no effect stands in.
      setAbility(target, NO_ABILITY);
      return [`${name(target)}'s ability stops working`];
    case 'Entrainment':
      if (own.ability === target.ability || UNCOPYABLE.includes(own.ability) || FIXED.includes(target.ability) || target.ability === 'Truant')
        return ['Entrainment failed'];
      setAbility(target, own.ability);
      return [`${name(target)}'s ability becomes ${own.ability}`];
    case 'Role Play':
      if (own.ability === target.ability || UNCOPYABLE.includes(target.ability) || FIXED.includes(own.ability)) return ['Role Play failed'];
      setAbility(own, target.ability);
      return [`${name(own)} copies ${target.ability}`];
    case 'Skill Swap': {
      if (UNCOPYABLE.includes(own.ability) || UNCOPYABLE.includes(target.ability)) return ['Skill Swap failed'];
      const mine = own.ability;
      setAbility(own, target.ability);
      setAbility(target, mine);
      return [`${name(own)} gets ${own.ability} · ${name(target)} gets ${target.ability}`];
    }
    case 'Psych Up':
      own.boosts = { ...target.boosts };
      own.accuracy = target.accuracy ?? 0;
      own.evasion = target.evasion ?? 0;
      return [`${name(own)} copies ${name(target)}'s stat changes`];
    case 'Defog': {
      const out = applyBoosts(b, target, own, { evasion: -1 }, true, targetSide);
      const cleared: string[] = [];
      const clear = (sideKey: 'playerSide' | 'foeSide', key: string, label: string) => {
        if (!b[sideKey][key]) return;
        b[sideKey][key] = typeof b[sideKey][key] === 'number' ? 0 : false;
        delete b.effectTurns?.[`${sideKey}.${key}`];
        if (!cleared.includes(label)) cleared.push(label);
      };
      for (const [key, label] of [['isReflect', 'Reflect'], ['isLightScreen', 'Light Screen'], ['isAuroraVeil', 'Aurora Veil'], ['isSafeguard', 'Safeguard'], ['isMist', 'Mist']])
        clear(targetSide, key, label);
      for (const sideKey of ['playerSide', 'foeSide'] as const)
        for (const [key, label] of [['isSR', 'Stealth Rock'], ['spikes', 'Spikes'], ['toxicSpikes', 'Toxic Spikes'], ['isStickyWeb', 'Sticky Web']])
          clear(sideKey, key, label);
      if (b.terrain) {
        cleared.push(`${b.terrain} Terrain`);
        b.terrain = '';
        delete b.effectTurns?.terrain;
      }
      return [...out, ...(cleared.length ? [`Defog clears ${cleared.join(', ')}`] : [])];
    }
    case 'Spite': {
      const slot = target.previousMove ? target.moves.indexOf(target.previousMove) : -1;
      const pp = slot >= 0 ? target.pp?.[slot] : undefined;
      if (!pp) return [`Spite failed${slot < 0 ? ': no last move' : ''}`];
      const after = Math.max(0, pp - 4);
      target.pp![slot] = after;
      return [`${name(target)}'s ${target.previousMove}: −${pp - after} PP (${after} left)`];
    }
    case 'Venom Drench':
      if (!['psn', 'tox'].includes(target.status)) return [`Venom Drench failed: ${name(target)} isn't poisoned`];
      return applyBoosts(b, target, own, { atk: -1, spa: -1, spe: -1 }, true, targetSide);
    case 'Focus Energy':
      if ((own.volatileStatus ?? 0) & FOCUS_ENERGY_BIT) return ['Focus Energy failed: already pumped'];
      setBit(own, FOCUS_ENERGY_BIT);
      return [`${name(own)}: critical hits much more likely (+2 stages)`];
    case 'Foresight':
    case 'Odor Sleuth':
      setBit(target, IDENTIFIED_BIT);
      b[targetSide].isForesight = true;
      return [`${name(target)} is identified: Normal and Fighting moves hit it, evasion ignored`];
    case 'Miracle Eye':
      target.miracleEyed = true;
      return [`${name(target)} is identified: Psychic moves hit it, evasion ignored`];
    case 'Recycle':
      if (own.item || !own.previousItem) return ['Recycle failed'];
      own.item = own.previousItem;
      delete own.previousItem;
      return [`${name(own)} gets its ${own.item} back`];
    case 'Bestow':
      if (!own.item || target.item) return ['Bestow failed'];
      target.item = own.item;
      own.item = '';
      return [`${name(target)} receives ${target.item}`];
  }
  return undefined;
}
