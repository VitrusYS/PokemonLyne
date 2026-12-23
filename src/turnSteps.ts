import { applyBoosts, attract, confuse, contactChances, contactOptions, inflict, statusBlocked, STATUS_NAMES } from './statusActions';
import { grounded, switchEntry } from './battleEffects';
import { eatBerry, isBerry, stealBerry, PINCH_BERRIES } from './berryMoves';
import { absorbMove, MOLD_BREAKERS, onHitAbility } from './abilityTriggers';
import { RNB_RULES, SURGE_TERRAIN } from './rnbRules';
import { adrenalineOrb, incinerate, itemStaysOn, itemsAfterHit, knockOff, throatSpray } from './heldItems';
import { moveEffects, secondaryEffects } from './moveEffects';
import { hitExtras } from './moveExtras';
import { KINGS_ROCK_CHANCE, pct } from './chanceOdds';
import { entryForms, iceFaceInHail } from './formChanges';
import { breakIllusion, illusion, imposter, neutralizingGas, pokemonOut, screenCleaner, trace } from './entryAbilities';
import { checkIntimidate, checkDownload } from '../vendor/run-and-bun/src/mechanics/util';
import { generation, pokemon, type Battle, type Mon } from './engine';
import type { TurnAction, TurnEvent, TurnSide } from './turns';

/**
 * Helpers shared by the steps of one turn. They always read the current battle through `getB`,
 * because a switch replaces the battle object mid-turn.
 */
export function turnTools(getB: () => Battle, events: TurnEvent[]) {
  const mon = (side: TurnSide) => (side === 'player' ? getB().team[getB().active] : getB().foes[getB().opponent]);
  const hp = (side: TurnSide) => pokemon(mon(side), getB().mode).originalCurHP as number;
  const maxHP = (side: TurnSide) => pokemon(mon(side), getB().mode).maxHP() as number;
  const name = (side: TurnSide) => mon(side).nickname || mon(side).species;
  const setHP = (side: TurnSide, n: number) => {
    mon(side).hp = (n / maxHP(side)) * 100;
  };
  const hpText = (side: TurnSide, before: number, after: number) =>
    `${before} → ${after} / ${maxHP(side)} HP (${((after / maxHP(side)) * 100).toFixed(1)}%)`;
  const event = (phase: TurnEvent['phase'], text: string) => events.push({ phase, text });
  const heal = (side: TurnSide, amount: number, source: string) => {
    if (hp(side) <= 0) return;
    if (mon(side).healBlockTurnsRemaining) {
      event('note', `${name(side)} · ${source}: no healing under Heal Block.`);
      return;
    }
    const before = hp(side),
      gain = Math.min(maxHP(side) - before, Math.max(1, Math.floor(amount)));
    setHP(side, before + gain);
    event(
      'recovery',
      `${name(side)} · ${source}: +${gain} HP (+${((gain / maxHP(side)) * 100).toFixed(1)}%). ${hpText(side, before, before + gain)}${gain === 0 ? ' · already at full HP' : ''}`,
    );
  };
  const holdsItem = (side: TurnSide) =>
    !mon(side).itemSuppressed && mon(side).ability !== 'Klutz';
  /**
   * The HP a held Sitrus Berry, Oran Berry or Berry Juice would give back, or 0 when it can't be used
   * now. Unnerve only stops berries; Berry Juice isn't one.
   */
  const berryHeal = (side: TurnSide) => {
    const other: TurnSide = side === 'player' ? 'foe' : 'player';
    const item = mon(side).item;
    if (!['Sitrus Berry', 'Oran Berry', 'Berry Juice'].includes(item) || !holdsItem(side) || mon(side).healBlockTurnsRemaining) return 0;
    if (item !== 'Berry Juice' && mon(other) && hp(other) > 0 && mon(other).ability === 'Unnerve') return 0;
    // Ripen doubles a berry's healing; Berry Juice isn't a berry (Bulbapedia, Ripen).
    const ripen = item !== 'Berry Juice' && mon(side).ability === 'Ripen' ? 2 : 1;
    return item === 'Sitrus Berry' ? Math.max(1, Math.floor((maxHP(side) / 4) * ripen)) : item === 'Berry Juice' ? 20 : 10 * ripen;
  };
  /**
   * Sitrus/Oran Berry and Berry Juice: used as soon as the holder is at half HP or less. Flavor and stat berries
   * (Iapapa, Salac, …) at a quarter or less, half with Gluttony.
   */
  const pinchBerry = (side: TurnSide) => {
    const item = mon(side).item;
    if (hp(side) <= 0) return;
    if (PINCH_BERRIES.includes(item)) {
      const other: TurnSide = side === 'player' ? 'foe' : 'player';
      const unnerved = mon(other) && hp(other) > 0 && mon(other).ability === 'Unnerve';
      const limit = maxHP(side) / (mon(side).ability === 'Gluttony' ? 2 : 4);
      if (holdsItem(side) && !unnerved && hp(side) <= limit) event('recovery', eatBerry(getB(), mon(side), mon(other)) + '.');
      return;
    }
    const gain = berryHeal(side);
    if (!gain || hp(side) > maxHP(side) / 2) return;
    mon(side).previousItem = item;
    mon(side).item = '';
    if (isBerry(item)) mon(side).ateBerry = true;
    heal(side, gain, `${item} consumed`);
    if (isBerry(item)) cheekPouch(side);
  };
  /** Cheek Pouch: eating any berry also restores 1/3 of the max HP (Gen 6+; expansion ABILITY_CHEEK_POUCH). */
  const cheekPouch = (side: TurnSide) => {
    if (mon(side).ability === 'Cheek Pouch') heal(side, maxHP(side) / 3, 'Cheek Pouch');
  };
  return { mon, hp, maxHP, name, setHP, hpText, event, heal, holdsItem, berryHeal, pinchBerry, cheekPouch };
}
export type TurnTools = ReturnType<typeof turnTools>;

const WEATHER_ABILITIES: Record<string, [string, string]> = {
  Drizzle: ['Rain', 'Damp Rock'],
  Drought: ['Sun', 'Heat Rock'],
  'Sand Stream': ['Sand', 'Smooth Rock'],
  'Snow Warning': ['Hail', 'Icy Rock'],
  // Primal weather lasts while its Pokémon is out (see primalWeather); no rock extends it.
  'Primordial Sea': ['Heavy Rain', ''],
  'Desolate Land': ['Harsh Sunshine', ''],
  'Delta Stream': ['Strong Winds', ''],
};
const PRIMAL: Record<string, string> = { 'Heavy Rain': 'Primordial Sea', 'Harsh Sunshine': 'Desolate Land', 'Strong Winds': 'Delta Stream' };

/**
 * A weather or terrain ability coming into play (on a switch-in or at the start of the battle):
 * sets the weather/terrain on `b` and returns the event text, or undefined for other abilities.
 */
/** Primal weather ends once no Pokémon with its ability is out (it left or fainted). */
export function primalWeather(b: Battle, out: Mon[], say: (text: string) => void) {
  const holder = PRIMAL[b.weather];
  if (!holder || out.some((m) => m.hp > 0 && m.ability === holder)) return;
  say(`The ${b.weather} ends: no Pokémon with ${holder} is out`);
  b.weather = '';
}

export function entryFieldAbility(b: Battle, ability: string, item: string): string | undefined {
  if (WEATHER_ABILITIES[ability] && PRIMAL[WEATHER_ABILITIES[ability][0]] && b.weather !== WEATHER_ABILITIES[ability][0]) {
    // Primal weather replaces any weather (another primal one too) and lasts while its Pokémon is out.
    const [kind] = WEATHER_ABILITIES[ability];
    b.weather = kind;
    const { weather: _, ...rest } = b.effectTurns ?? {};
    b.effectTurns = rest;
    return `${ability}: ${kind} while it stays in (normal weather can't replace it).`;
  }
  if (WEATHER_ABILITIES[ability] && !PRIMAL[WEATHER_ABILITIES[ability][0]] && !['Harsh Sunshine', 'Heavy Rain', 'Strong Winds'].includes(b.weather)) {
    const [kind, rock] = WEATHER_ABILITIES[ability];
    const began = b.weather !== kind;
    b.weather = kind;
    const ice = began && kind === 'Hail' ? iceFaceInHail(b).map((text) => ` ${text}.`).join('') : '';
    if (RNB_RULES.permanentAbilityWeather) {
      const { weather: _, ...rest } = b.effectTurns ?? {};
      b.effectTurns = rest;
      return `${ability}: ${kind} for good (weather abilities set permanent weather in Run & Bun).${ice}`;
    }
    b.effectTurns = { ...b.effectTurns, weather: item === rock ? 8 : 5 };
    return `${ability}: ${kind}, ${b.effectTurns.weather} turns.${ice}`;
  }
  if (SURGE_TERRAIN[ability]) {
    const terrain = SURGE_TERRAIN[ability];
    b.terrain = terrain;
    if (RNB_RULES.permanentAbilityTerrain) {
      const { terrain: _, ...rest } = b.effectTurns ?? {};
      b.effectTurns = rest;
      return `${ability}: ${terrain} Terrain for good (terrain abilities set permanent terrain in Run & Bun).`;
    }
    b.effectTurns = { ...b.effectTurns, terrain: item === 'Terrain Extender' ? 8 : 5 };
    return `${ability}: ${terrain} Terrain, ${b.effectTurns.terrain} turns.`;
  }
  return undefined;
}

const STAT_LABELS: Record<string, string> = { atk: 'Attack', def: 'Defense', spa: 'Sp. Atk', spd: 'Sp. Def', spe: 'Speed' };

/**
 * A switch: the outgoing Pokémon's exit abilities, entry hazards for the incoming one and its
 * entry abilities (Intimidate, Download, weather). Returns the battle after the switch.
 */
export function switchOut(
  start: Battle,
  t: TurnTools,
  warnings: string[],
  side: TurnSide,
  a: TurnAction,
  setB: (b: Battle) => void,
  /** 'dragged': Roar, Whirlwind, Dragon Tail or Circle Throw pulled it out. */
  how: 'switch' | 'dragged' = 'switch',
): Battle {
  const { mon, maxHP, name, event, heal, hp } = t;
  const target: TurnSide = side === 'player' ? 'foe' : 'player';
  let b = start;
  const outgoing = name(side);
  if (mon(side).ability === 'Regenerator')
    heal(side, maxHP(side) / 3, 'Regenerator on switching out');
  if (mon(side).ability === 'Natural Cure') mon(side).status = '';
  const entry = switchEntry(b, side, a.switchIndex!);
  b = entry.battle;
  setB(b); // the helpers read the battle through the caller, so they see the switched-in Pokémon
  event('action', how === 'dragged' ? `${name(side)} is dragged in.` : `${outgoing} switches to ${name(side)}.`);
  entry.report.events.forEach((text) => event('action', `${name(side)} · ${text}.`));
  warnings.push(
    ...entry.report.warnings.filter((text) => !text.startsWith('Entry abilities')),
  );
  enterField(b, t, warnings, side);
  return b;
}

/**
 * The switch-in abilities of the Pokémon that just came in on `side` (a switch, a replacement after a faint):
 * Neutralizing Gas first, then Illusion and Trace, then Intimidate, Download and weather/terrain, then Imposter and
 * Screen Cleaner. Mutates `b`.
 */
export function enterField(b: Battle, t: TurnTools, warnings: string[], side: TurnSide) {
  const { mon, name, event, hp } = t;
  const target: TurnSide = side === 'player' ? 'foe' : 'player';
  const say = (text: string) => event('action', text + '.');
  primalWeather(b, pokemonOut(b), say);
  neutralizingGas(b, pokemonOut(b), say);
  if (hp(side) > 0 && b.mode === 'rnb') {
    entryForms(b, mon(side), say);
    illusion(b, side, say);
    trace(b, side, say);
    const source = pokemon(mon(side), b.mode),
      opponent = pokemon(mon(target), b.mode);
    source.abilityOn = true;
    const before = { [side]: { ...mon(side).boosts }, [target]: { ...mon(target).boosts } };
    checkIntimidate(generation(b.mode), source, opponent);
    checkDownload(source, opponent);
    mon(target).boosts = { ...mon(target).boosts, ...opponent.boosts };
    mon(side).boosts = { ...mon(side).boosts, ...source.boosts };
    for (const who of [target, side])
      for (const [stat, label] of Object.entries(STAT_LABELS)) {
        const was = before[who][stat] || 0,
          now = (mon(who).boosts as any)[stat] || 0;
        if (now !== was)
          event('action', `${source.ability}: ${name(who)}'s ${label} ${now > was ? '+' : ''}${now - was} (now ${now > 0 ? '+' : ''}${now}).`);
      }
    // Gen 8 Intimidate (B_UPDATED_INTIMIDATE, the same setting that lets Own Tempo and Inner Focus
    // ignore it) also sets off Rattled when it lowers Attack.
    if (source.ability === 'Intimidate' && mon(target).ability === 'Rattled' && mon(target).boosts.atk < before[target].atk)
      applyBoosts(b, mon(target), mon(target), { spe: 1 }, false, target === 'player' ? 'playerSide' : 'foeSide')
        .forEach((text) => event('action', `Rattled: ${text}.`));
    if (source.ability === 'Intimidate' && hp(target) > 0) adrenalineOrb(b, mon(target), target, before[target].atk || 0, say);
    // Entry effects are already stored; keep the calculator from applying them a second time.
    mon(side).abilityOn = false;
    const fieldText = entryFieldAbility(b, source.ability, source.item);
    if (fieldText) event('action', fieldText);
    imposter(b, side, say);
    screenCleaner(b, side, say);
    if (
      ![
        'Neutralizing Gas',
        '(No Ability)',
        'Illusion',
        'Trace',
        'Imposter',
        'Screen Cleaner',
        'Intimidate',
        'Download',
        ...Object.keys(WEATHER_ABILITIES),
        ...Object.keys(SURGE_TERRAIN),
        'Regenerator',
        'Natural Cure',
        'Levitate',
        'Magic Guard',
        'Klutz',
        'Clear Body',
        'Overgrow',
        'Blaze',
        'Torrent',
        'Swarm',
        'Swift Swim',
        'Chlorophyll',
        'Sand Rush',
      ].includes(source.ability)
    )
      warnings.push(`${source.ability}: any additional entry effect is not modeled.`);
  }
}

/**
 * Everything that follows a move's damage: flinch, secondary effects, pinch berries, drain,
 * recoil, contact abilities and items, Shell Bell and Life Orb.
 */
/** Whether this move touches the target (Long Reach and Protective Pads stop it). */
export function makesContact(b: Battle, source: Mon, move: string) {
  const data = generation(b.mode).moves.get(move.toLowerCase().replace(/[^a-z0-9]/g, ''));
  return (
    !!data?.flags?.contact &&
    source.ability !== 'Long Reach' &&
    !(source.item === 'Protective Pads' && !source.itemSuppressed && source.ability !== 'Klutz')
  );
}

/** What hurts an attacker that touches this Pokémon: Rough Skin/Iron Barbs (1/8), Rocky Helmet (1/6). */
export function contactHurt(defender: Mon): [string, number][] {
  const out: [string, number][] = [];
  if (['Rough Skin', 'Iron Barbs'].includes(defender.ability)) out.push([defender.ability, 1 / 8]);
  if (defender.item === 'Rocky Helmet' && !defender.itemSuppressed && defender.ability !== 'Klutz')
    out.push(['Rocky Helmet', 1 / 6]);
  return out;
}

/** HP a contact hit costs the attacker (0 when it doesn't touch, or Magic Guard). */
export function contactRecoilPerHit(b: Battle, t: TurnTools, side: TurnSide, move: string) {
  const source = t.mon(side),
    target: TurnSide = side === 'player' ? 'foe' : 'player';
  if (!makesContact(b, source, move) || source.ability === 'Magic Guard') return 0;
  return contactHurt(t.mon(target)).reduce((sum, [, f]) => sum + Math.max(1, Math.floor(t.maxHP(side) * f)), 0);
}

const CURING_HITS: Record<string, { status: string; text: string }> = {
  'Smelling Salts': { status: 'par', text: 'is cured of its paralysis' },
  'Wake-Up Slap': { status: 'slp', text: 'wakes up' },
  'Sparkling Aria': { status: 'brn', text: 'is cured of its burn' },
};

/**
 * Gulp Missile: Cramorant catches an Arrokuda (above half HP) or a Pikachu (at half or less) after its Surf
 * hits or when it dives (expansion 1.3.0 ShouldChangeFormHpBased with Surf/STATUS3_UNDERWATER).
 */
export function catchPrey(t: TurnTools, side: TurnSide) {
  const m = t.mon(side);
  if (m.ability !== 'Gulp Missile' || !/^Cramorant/.test(m.species) || m.gulp || !t.hp(side)) return;
  m.gulp = t.hp(side) > t.maxHP(side) / 2 ? 'Gulping' : 'Gorging';
  t.event('action', `${t.name(side)} caught ${m.gulp === 'Gulping' ? 'an Arrokuda' : 'a Pikachu'} (Gulp Missile): the next Pokémon that hits it takes 1/4 of its HP and ${m.gulp === 'Gulping' ? 'loses 1 Defense' : 'is paralyzed'}.`);
}

/** The Pokémon out in a double battle besides the two in view (the partners); none in singles. */
function partnersOut(b: Battle): Mon[] {
  if (!b.doubles) return [];
  const out: Mon[] = [];
  if (b.active2 !== undefined && !b.emptyPlayer2 && b.team[b.active2]?.hp > 0) out.push(b.team[b.active2]);
  if (b.opponent2 !== undefined && !b.emptyFoe2 && b.foes[b.opponent2]?.hp > 0) out.push(b.foes[b.opponent2]);
  return out;
}
const typesOf = (b: Battle, m: Mon): string[] => m.currentTypes ?? (pokemon(m, b.mode).types as string[]);

/**
 * The target's abilities that react to a hit (expansion ABILITYEFFECT_MOVE_END, MOVEEND_MAGICIAN, MOVEEND_PICKPOCKET):
 * Color Change, Berserk, Aftermath, Innards Out, Cotton Down, Sand Spit, Perish Body, Mummy / Lingering Aroma,
 * Wandering Spirit, Pickpocket, and the attacker's Magician.
 */
export function onHitTargetAbilities(
  b: Battle,
  t: TurnTools,
  hit: { side: TurnSide; a: TurnAction; actual: number; landed: number; firstHit?: number; intoSubstitute: boolean; contact: boolean; moveType?: string; power: number; hpAfterHit: number; gemmed: boolean },
) {
  const { mon, hp, maxHP, name, setHP, hpText, event } = t;
  const { side, a, actual, landed, intoSubstitute, contact } = hit;
  const target: TurnSide = side === 'player' ? 'foe' : 'player';
  const source = mon(side), holder = mon(target);
  if (actual <= 0 || intoSubstitute || !source || !holder) return;
  const sideKey = (s: TurnSide) => (s === 'player' ? 'playerSide' : 'foeSide') as 'playerSide' | 'foeSide';
  const sheerBoosted = source.ability === 'Sheer Force' && secondaryEffects(moveEffects(a.move)).length > 0;
  const hurt = (s: TurnSide, n: number, reason: string) => {
    const before = hp(s), loss = Math.min(before, Math.max(1, Math.floor(n)));
    if (!before) return;
    setHP(s, before - loss);
    event('action', `${name(s)} · ${reason}: −${loss} HP. ${hpText(s, before, hp(s))}${hp(s) === 0 ? ' · fainted' : ''}.`);
  };
  const ability = holder.ability;
  // Color Change: the holder becomes the move's type (not Struggle, not if it already has that type).
  if (ability === 'Color Change' && hp(target) > 0 && hit.moveType && hit.power > 0 && a.move !== 'Struggle' && !typesOf(b, holder).includes(hit.moveType)) {
    holder.currentTypes = [hit.moveType];
    event('action', `${name(target)}'s Color Change: it becomes ${hit.moveType}-type.`);
  }
  // Berserk: +1 Sp. Atk when the hit takes it from half HP or more to below half (not on a Sheer Force-boosted move).
  if (ability === 'Berserk' && hit.hpAfterHit > 0 && !sheerBoosted) {
    const half = Math.floor(maxHP(target) / 2), before = hit.hpAfterHit + actual;
    if (before >= half && hit.hpAfterHit < half) {
      // The game checks only the last hit of a multi-hit move against the HP before that hit.
      if (landed > 1) event('note', `${name(target)}'s Berserk: +1 Sp. Atk if the last of the ${landed} hits takes it below half HP · not assumed.`);
      else applyBoosts(b, holder, holder, { spa: 1 }, false, sideKey(target)).forEach((text) => event('action', `${name(target)}'s Berserk: ${text}.`));
    }
  }
  // Aftermath: a contact move that knocks the holder out costs the attacker 1/4 of its max HP, unless a Pokémon with Damp is out.
  if (ability === 'Aftermath' && hp(target) === 0 && hp(side) > 0 && contact) {
    const damp = [source, holder, ...partnersOut(b)].find((m) => m.ability === 'Damp');
    if (damp) event('action', `${name(target)}'s Aftermath is stopped by ${damp.nickname || damp.species}'s Damp.`);
    else hurt(side, Math.max(1, Math.floor(maxHP(side) / 4)), `${name(target)}'s Aftermath`);
  }
  // Innards Out: when the holder is knocked out, the attacker loses as much HP as the holder had left.
  if (ability === 'Innards Out' && hp(target) === 0 && hp(side) > 0) {
    // A multi-hit move: the game uses the HP the first hit took (expansion gSpecialStatuses.dmg is set once per move).
    const first = landed > 1 ? hit.firstHit : actual;
    if (first === undefined) event('note', `${name(target)}'s Innards Out: ${name(side)} loses as much HP as the first hit took · set it by hand if it matters.`);
    else hurt(side, first, `${name(target)}'s Innards Out`);
  }
  // Cotton Down: every other Pokémon out loses 1 Speed (the holder may have fainted; the attacker must still stand).
  if (ability === 'Cotton Down' && hp(side) > 0) {
    for (const m of [source, ...partnersOut(b)]) {
      if (m === holder || m.hp <= 0) continue;
      const key: 'playerSide' | 'foeSide' = b.team.includes(m) ? 'playerSide' : 'foeSide';
      applyBoosts(b, m, holder, { spe: -1 }, true, key).forEach((text) => event('action', `${name(target)}'s Cotton Down: ${text}.`));
    }
  }
  // Sand Spit: a sandstorm starts (not during one already, nor in primal weather). Weather abilities set
  // permanent weather in Run & Bun.
  if (ability === 'Sand Spit' && b.weather !== 'Sand') {
    if (['Harsh Sunshine', 'Heavy Rain', 'Strong Winds'].includes(b.weather)) event('action', `${name(target)}'s Sand Spit: the ${b.weather} stops the sandstorm.`);
    else event('action', entryFieldAbility(b, 'Sand Stream', holder.item ?? '')!.replace('Sand Stream', `${name(target)}'s Sand Spit`));
  }
  // Perish Body: a contact hit gives both Pokémon a perish count of 3 (not if the attacker already has one).
  if (ability === 'Perish Body' && hp(target) > 0 && contact && source.perishCount === undefined) {
    if (holder.perishCount === undefined) holder.perishCount = 3;
    source.perishCount = 3;
    event('action', `${name(target)}'s Perish Body: ${name(side)}${holder.perishCount === 3 ? ` and ${name(target)}` : ''} faint in 3 turns unless they switch out.`);
  }
  // Mummy / Lingering Aroma: a contact hit passes the ability on to the attacker.
  if (['Mummy', 'Lingering Aroma'].includes(ability) && hp(side) > 0 && contact && source.ability !== ability &&
    !['Mummy', 'Battle Bond', 'Comatose', 'Disguise', 'Multitype', 'Power Construct', 'RKS System', 'Schooling', 'Shields Down', 'Stance Change'].includes(source.ability)) {
    if (source.item === 'Ability Shield') event('action', `${name(side)}'s Ability Shield keeps its ${source.ability}.`);
    else {
      event('action', `${name(target)}'s ${ability}: ${name(side)}'s ${source.ability} becomes ${ability}.`);
      source.ability = ability;
    }
  }
  // Wandering Spirit: a contact hit swaps the two abilities.
  if (ability === 'Wandering Spirit' && hp(side) > 0 && contact &&
    !['Disguise', 'Flower Gift', 'Gulp Missile', 'Hunger Switch', 'Ice Face', 'Illusion', 'Imposter', 'Receiver', 'RKS System', 'Schooling', 'Stance Change', 'Wonder Guard', 'Zen Mode'].includes(source.ability)) {
    if (source.item === 'Ability Shield') event('action', `${name(side)}'s Ability Shield keeps its ${source.ability}.`);
    else {
      event('action', `${name(target)}'s Wandering Spirit: it swaps abilities with ${name(side)} (${source.ability} ↔ Wandering Spirit).`);
      holder.ability = source.ability;
      source.ability = 'Wandering Spirit';
    }
  }
  // Magician: the attacker without an item takes the target's (not Fling / Natural Gift; Sticky Hold keeps it while standing).
  if (source.ability === 'Magician' && !source.item && holder.item && hp(side) > 0 && !hit.gemmed && !['Fling', 'Natural Gift'].includes(a.move) &&
    !itemStaysOn(b, holder) && !itemStaysOn(b, { ...source, item: holder.item } as Mon)) {
    if (holder.ability === 'Sticky Hold' && hp(target) > 0) event('action', `${name(target)}'s Sticky Hold keeps its ${holder.item}.`);
    else {
      source.item = holder.item;
      holder.item = '';
      if (holder.ability !== 'Gorilla Tactics') delete holder.choiceMove;
      event('action', `${name(side)}'s Magician takes ${name(target)}'s ${source.item}.`);
    }
  }
  // Pickpocket: a contact hit lets the holder without an item take the attacker's (not on a Sheer Force-boosted move).
  if (ability === 'Pickpocket' && hp(target) > 0 && hp(side) > 0 && contact && !holder.item && source.item && !sheerBoosted &&
    !itemStaysOn(b, source) && !itemStaysOn(b, { ...holder, item: source.item } as Mon)) {
    if (source.ability === 'Sticky Hold') event('action', `${name(side)}'s Sticky Hold keeps its ${source.item}.`);
    else {
      holder.item = source.item;
      source.item = '';
      if (source.ability !== 'Gorilla Tactics') delete source.choiceMove;
      event('action', `${name(target)}'s Pickpocket takes ${name(side)}'s ${holder.item}.`);
    }
  }
}

const KO_BOOSTS: Record<string, 'atk' | 'spa' | 'best'> = {
  Moxie: 'atk', 'Chilling Neigh': 'atk', 'As One (Glastrier)': 'atk', 'Grim Neigh': 'spa', 'As One (Spectrier)': 'spa', 'Beast Boost': 'best',
};
/** Beast Boost's stat: the highest stat without stages; a tie goes to the first in the game's order Atk, Def, Spe, SpA, SpD. */
export function highestStat(b: Battle, m: Mon): 'atk' | 'def' | 'spe' | 'spa' | 'spd' {
  const stats = { ...(m.battleStats ?? pokemon(m, b.mode).rawStats) };
  let best: 'atk' | 'def' | 'spe' | 'spa' | 'spd' = 'atk';
  for (const s of ['def', 'spe', 'spa', 'spd'] as const) if (stats[s] > stats[best]) best = s;
  return best;
}

export function afterHit(
  b: Battle,
  t: TurnTools,
  warnings: string[],
  hit: {
    side: TurnSide;
    a: TurnAction;
    actual: number;
    first: TurnSide;
    flinched: Set<TurnSide>;
    /** Multi-hit moves: the hits that connected. Their berry was already handled per hit. */
    landed?: number;
    /** Multi-hit moves: HP the first hit took (unknown when it went into a substitute). */
    firstHit?: number;
    /** The hit went into a substitute: nothing reaches the target, only the user's own effects happen. */
    intoSubstitute?: boolean;
    /** The move's type as the damage calculator resolved it; Gems, resist berries and the like use it. */
    moveType?: string;
  },
) {
  const { mon, hp, maxHP, name, setHP, hpText, event, heal, holdsItem, pinchBerry } = t;
  const { side, a, actual, first, flinched } = hit;
  const landed = hit.landed ?? 1;
  const target: TurnSide = side === 'player' ? 'foe' : 'player';
  const source = mon(side);
  // HP right after the hit, before berries heal (Berserk compares this with the HP before the move).
  const targetHpAfterHit = hp(target);
  // A Gem used by this move blocks Magician (expansion: the Gem is used up after Magician would take an item).
  const gemmed = !!hit.moveType && source.item === `${hit.moveType} Gem`;
  const data = generation(b.mode).moves.get(a.move.toLowerCase().replace(/[^a-z0-9]/g, ''));
  // Mold Breaker and its variants ignore the target's Inner Focus and Shield Dust.
  const breaks = MOLD_BREAKERS.includes(source.ability);
  if (actual > 0 && hp(target) > 0 && side === first && source.ability !== 'Sheer Force' && !hit.intoSubstitute) {
    const flinch = secondaryEffects(moveEffects(a.move)).find((e) => e.volatileStatus === 'flinch');
    if (flinch) {
      const chance = Math.min(100, (flinch.chance ?? 100) * (source.ability === 'Serene Grace' ? 2 : 1));
      const blocker =
        ['Inner Focus', 'Shield Dust'].includes(mon(target).ability) && !breaks ? mon(target).ability
        : mon(target).item === 'Covert Cloak' && holdsItem(target) ? 'Covert Cloak' : '';
      if (blocker) event('action', `${name(target)} · ${blocker} prevents flinching.`);
      else if (chance >= 100) {
        flinched.add(target);
        event('action', `${name(target)} flinches.`);
      } else if (a.assume?.flinch) {
        flinched.add(target);
        event('action', `${name(target)} flinches (chosen; ${chance}% chance).`);
      } else event('note', `${chance}% chance ${name(target)} flinches · not assumed.`);
    }
    // Stench: 10% flinch on damaging moves (Serene Grace doesn't double it); Gen 8: not on a move that can already flinch.
    if (source.ability === 'Stench' && data?.category !== 'Status') {
      const blocker = (['Inner Focus', 'Shield Dust'].includes(mon(target).ability) && !breaks) || (mon(target).item === 'Covert Cloak' && holdsItem(target));
      if (!blocker && !flinch && a.assume?.flinch) {
        flinched.add(target);
        event('action', `${name(target)} flinches (Stench; chosen, 10% chance).`);
      } else if (!blocker && !flinch) event('note', `10% chance ${name(target)} flinches (Stench) · not assumed.`);
    }
    // King's Rock / Razor Fang: 10% per hit (20% with Serene Grace); Gen 8: not with Stench or on a move that can
    // already flinch.
    const rock = ["King's Rock", 'Razor Fang'].find((item) => source.item === item && holdsItem(side) && !b.magicRoom);
    if (rock && data?.category !== 'Status' && source.ability !== 'Stench' && !flinch) {
      const blocker = (['Inner Focus', 'Shield Dust'].includes(mon(target).ability) && !breaks) || (mon(target).item === 'Covert Cloak' && holdsItem(target));
      const per = KINGS_ROCK_CHANCE * (source.ability === 'Serene Grace' ? 2 : 1);
      const chance = 1 - (1 - per) ** landed;
      if (!blocker && a.assume?.flinch) {
        flinched.add(target);
        event('action', `${name(target)} flinches (${rock}; chosen, ${pct(chance)} chance).`);
      } else if (!blocker) event('note', `${pct(chance)} chance ${name(target)} flinches (${rock}${landed > 1 ? `, ${landed} hits` : ''}) · not assumed.`);
    }
  }
  // Fell Stinger: +3 Attack when it knocks the target out (expansion, Gen 7+), not through a substitute.
  if (a.move === 'Fell Stinger' && actual > 0 && hp(target) === 0 && hp(side) > 0 && !hit.intoSubstitute)
    applyBoosts(b, source, source, { atk: 3 }, false, side === 'player' ? 'playerSide' : 'foeSide').forEach((t) => event('action', t + '.'));
  // Moxie and friends: a stat stage when the user's move knocks the target out (expansion: on the attacker's KO,
  // once per Pokémon knocked out). Beast Boost raises the highest stat; ties go in the game's stat order.
  const koBoost = KO_BOOSTS[source.ability];
  if (koBoost && actual > 0 && hp(target) === 0 && hp(side) > 0 && !hit.intoSubstitute) {
    const stat = koBoost === 'best' ? highestStat(b, source) : koBoost;
    applyBoosts(b, source, source, { [stat]: 1 }, false, side === 'player' ? 'playerSide' : 'foeSide').forEach((t) => event('action', `${source.ability}: ${t}.`));
  }
  if (actual > 0) {
    const fx = moveEffects(a.move);
    const sheer = source.ability === 'Sheer Force';
    // A spread move in doubles changes its user's stats once, after its last target (see spreadMoveEnd).
    if (fx?.self?.boosts && b.spreadMove) b.spreadMove.selfBoosts = fx.self.boosts;
    else if (fx?.self?.boosts) applyBoosts(b, source, source, fx.self.boosts, false, side === 'player' ? 'playerSide' : 'foeSide').forEach((t) => event('action', t + '.'));
    if (!sheer && hp(target) > 0) {
      const shielded = (mon(target).ability === 'Shield Dust' && !breaks) || (mon(target).item === 'Covert Cloak' && holdsItem(target));
      for (const sec of secondaryEffects(fx)) {
        if (sec.volatileStatus === 'flinch') continue;
        // Sparkling Aria's burn cure is handled below; Secret Power's effect depends on the battle location (moveExtras).
        if (sec.volatileStatus === 'sparklingaria' || a.move === 'Secret Power') continue;
        const chance = Math.min(100, (sec.chance ?? 100) * (source.ability === 'Serene Grace' ? 2 : 1));
        const onSelf = !!sec.self;
        if (!onSelf && (shielded || hit.intoSubstitute)) continue;
        const what = sec.status ? `${name(target)} ${sec.status === 'slp' ? 'falls asleep' : 'gets ' + STATUS_NAMES[sec.status]}`
          : sec.boosts ? `${name(target)}'s ${Object.entries(sec.boosts).map(([k, v]) => `${k.toUpperCase()} ${v > 0 ? '+' : ''}${v}`).join(', ')}`
          : sec.self?.boosts ? `${name(side)}'s ${Object.entries(sec.self.boosts).map(([k, raw]) => { const v = raw * (source.ability === 'Simple' ? 2 : 1) * (source.ability === 'Contrary' ? -1 : 1); return `${k.toUpperCase()} ${v > 0 ? '+' : ''}${v}`; }).join(', ')}`
          : sec.volatileStatus ? `${name(target)} gets ${sec.volatileStatus}` : '';
        if (!what) continue;
        // A status the target can't get (already statused, type or ability immunity) isn't a chance at all.
        if (sec.status && !onSelf && statusBlocked(b, source, mon(target), sec.status, a.move)) continue;
        if (chance < 100 && !a.assume?.effect) { event('note', `${chance}% chance ${what} · not assumed.`); continue; }
        if (chance < 100) event('note', `${what}: chosen (${chance}% chance).`);
        if (sec.status) {
          const why = statusBlocked(b, source, mon(target), sec.status, a.move);
          if (!why) event('action', inflict(mon(target), sec.status, source, b) + '.');
        } else if (sec.boosts) applyBoosts(b, mon(target), source, sec.boosts, true, target === 'player' ? 'playerSide' : 'foeSide').forEach((t) => event('action', t + '.'));
        else if (sec.self?.boosts) applyBoosts(b, source, source, sec.self.boosts, false, side === 'player' ? 'playerSide' : 'foeSide').forEach((t) => event('action', t + '.'));
        else if (sec.volatileStatus === 'confusion') event('action', confuse(b, source, mon(target), a.move) + '.');
        else event('note', `${what} · not simulated yet.`);
      }
    }
  }
  if (actual === 0 && !hit.intoSubstitute && absorbMove(t, side, a.move, hit.moveType)) return;
  if (actual > 0 && a.outcome !== 'manual') onHitAbility(t, side, hit.moveType, data?.category ?? '', hit.intoSubstitute ? 0 : landed);
  if (actual > 0 && !hit.intoSubstitute && hp(target) > 0 && moveEffects(a.move)?.volatileStatus === 'partiallytrapped' && !mon(target).trappingTurnsRemaining) {
    // Binding moves last 4–5 turns at random (7 with Grip Claw), damaging at the end of all but the
    // last (expansion wrapTurns). A planned turn never assumes the short one: it lasts 5 until the
    // player picks the early end (Assume.freed, see resolveEndTurn).
    const gripClaw = source.item === 'Grip Claw' && holdsItem(side);
    Object.assign(mon(target), {
      trappingTurnsRemaining: gripClaw ? 7 : 5,
      trappingMove: a.move,
      trappedBy: { id: source.id, band: source.item === 'Binding Band' && holdsItem(side) },
      ...(gripClaw ? {} : { trappingUnsure: true }),
    });
    event('action', `${name(target)} is trapped by ${a.move}: it can't switch out and loses ${source.item === 'Binding Band' && holdsItem(side) ? '1/6' : '1/8'} of its HP at the end of each turn while ${name(side)} stays in · ${gripClaw ? '7 turns (Grip Claw)' : '4 or 5 turns at random; the shorter one is never assumed'}.`);
  }
  if (actual > 0 && !hit.intoSubstitute && ['Bug Bite', 'Pluck'].includes(a.move)) {
    const stolen = stealBerry(b, source, mon(target));
    if (stolen) event('action', stolen + '.');
  }
  if (actual > 0 && hit.moveType && a.outcome !== 'manual')
    itemsAfterHit(b, t, { side, moveType: hit.moveType, category: data?.category ?? '', reachedTarget: !hit.intoSubstitute });
  // Knock Off comes after the target's item reactions but before HP berries (expansion moveend order),
  // so a berry it knocks off isn't eaten.
  if (actual > 0 && !hit.intoSubstitute && a.move === 'Knock Off') knockOff(b, t, side);
  if (actual > 0 && !hit.intoSubstitute && a.move === 'Incinerate' && hp(target) > 0) incinerate(t, side);
  // Smelling Salts cures paralysis, Wake-Up Slap wakes the target, Sparkling Aria cures a burn
  // (expansion MOVE_EFFECT_REMOVE_STATUS: not through a substitute, not on a fainted target).
  const cures = CURING_HITS[a.move];
  if (actual > 0 && !hit.intoSubstitute && cures && hp(target) > 0 && mon(target).status === cures.status) {
    const m = mon(target);
    m.status = '';
    delete m.sleepTurnsRemaining;
    delete m.sleepTurnsElapsed;
    event('action', `${name(target)} ${cures.text}.`);
  }
  hitExtras(b, t, { side, a, actual, first, flinched, intoSubstitute: hit.intoSubstitute });
  if (hit.landed === undefined && !hit.intoSubstitute && actual > 0) pinchBerry(target);
  const lose = (s: TurnSide, n: number, reason: string) => {
    const before = hp(s),
      loss = Math.min(before, Math.max(1, Math.floor(n)));
    if (!before) return;
    setHP(s, before - loss);
    event(
      'action',
      `${name(s)} · ${reason}: −${loss} HP. ${hpText(s, before, hp(s))}${hp(s) === 0 ? ' · fainted' : ''}.`,
    );
  };
  if (actual > 0 && a.outcome !== 'manual' && data?.drain) {
    const gain = Math.max(1, Math.round((actual * data.drain[0]) / data.drain[1]));
    if (mon(target).ability === 'Liquid Ooze') lose(side, gain, 'Liquid Ooze');
    else
      heal(
        side,
        gain *
          (source.item === 'Big Root' && !source.itemSuppressed && source.ability !== 'Klutz'
            ? 1.3
            : 1),
        `${a.move} drain`,
      );
  }
  if (
    actual > 0 &&
    a.outcome !== 'manual' &&
    data?.recoil &&
    !['Rock Head', 'Magic Guard'].includes(source.ability)
  )
    lose(side, Math.round((actual * data.recoil[0]) / data.recoil[1]), `${a.move} recoil`);
  const contact = actual > 0 && !hit.intoSubstitute && makesContact(b, source, a.move);
  if (contact && hp(side) > 0) {
    // A contact ability's effect the player picked for this turn (`assume.contact` = "attacker:par" …) happens once.
    const options = contactOptions(b, source, mon(target), hp(target) > 0);
    const picked = options.find((c) => `${c.on}:${c.effect}` === a.assume?.contact);
    if (picked) {
      const who = picked.on === 'attacker' ? source : mon(target);
      const by = picked.on === 'attacker' ? mon(target) : source;
      event('action', `${picked.why} (chosen; ${picked.chance}% chance) · ${picked.effect === 'attract' ? attract(b, by, who) : inflict(who, picked.effect, by, b)}.`);
    }
    contactChances(b, source, mon(target), hp(target) > 0).forEach((note, i) => {
      if (picked && options[i] === picked) return;
      event('note', landed > 1 ? note.replace(' · not assumed.', `, on each of ${landed} hits · not assumed.`) : note);
    });
  }
  // Cursed Body (expansion ABILITYEFFECT_MOVE_END: Random() % 3, so 1 in 3, not Gen 8's 30%): any damaging
  // hit may disable the move for 4 turns, unless the attacker already has a disabled move.
  if (actual > 0 && !hit.intoSubstitute && hp(side) > 0 && mon(target).ability === 'Cursed Body' && source.ability !== 'Aroma Veil' && !source.disabledMove && !source.disableTurnsRemaining) {
    if (a.assume?.cursedBody) {
      source.disabledMove = a.move;
      source.disableTurnsRemaining = 4;
      event('action', `${name(target)}'s Cursed Body disables ${name(side)}'s ${a.move} for 4 turns (chosen; 1 in 3 chance).`);
    } else event('note', `1 in 3 chance ${a.move} gets disabled for 4 turns (Cursed Body) · not assumed.`);
  }
  // Rough Skin, Iron Barbs and Rocky Helmet hurt once per contact hit, until the attacker faints.
  if (contact && source.ability !== 'Magic Guard')
    for (let i = 1; i <= landed && hp(side) > 0; i++) {
      const after = landed > 1 ? ` (hit ${i})` : '';
      for (const [reason, fraction] of contactHurt(mon(target)))
        if (hp(side) > 0) lose(side, maxHP(side) * fraction, reason + after);
    }
  // Gooey / Tangling Hair: each contact hit lowers the attacker's Speed by 1 (expansion: even if the holder faints).
  if (contact && ['Gooey', 'Tangling Hair'].includes(mon(target).ability))
    for (let i = 1; i <= landed && hp(side) > 0; i++)
      applyBoosts(b, source, mon(target), { spe: -1 }, true, side === 'player' ? 'playerSide' : 'foeSide').forEach((text) => event('action', `${text} (${mon(target).ability}).`));
  if (actual > 0 && !hit.intoSubstitute) breakIllusion(mon(target), (text) => event('action', text + '.'));
  // Sticky Barb (expansion HOLD_EFFECT_STICKY_BARB, move end): a contact hit moves it to an attacker that holds nothing.
  const barb = mon(target);
  if (contact && barb.item === 'Sticky Barb' && holdsItem(target) && !b.magicRoom && hp(side) > 0 && !source.item && !itemStaysOn(b, barb)) {
    source.item = barb.item;
    barb.previousItem = barb.item;
    barb.item = '';
    event('action', `${name(target)}'s Sticky Barb sticks to ${name(side)}.`);
  }
  onHitTargetAbilities(b, t, { side, a, actual, landed, firstHit: hit.firstHit, intoSubstitute: !!hit.intoSubstitute, contact: !!contact, moveType: hit.moveType, power: data?.basePower ?? 0, hpAfterHit: targetHpAfterHit, gemmed });
  // Gulp Missile: a damaging hit on a Cramorant holding its prey (and still standing) makes it spit it out.
  const prey = mon(target).gulp;
  if (prey && actual > 0 && !hit.intoSubstitute && hp(target) > 0) {
    delete mon(target).gulp;
    if (source.ability !== 'Magic Guard') lose(side, maxHP(side) / 4, `${name(target)}'s Gulp Missile`);
    if (hp(side) > 0) {
      if (prey === 'Gulping') applyBoosts(b, source, mon(target), { def: -1 }, true, side === 'player' ? 'playerSide' : 'foeSide').forEach((text) => event('action', text + '.'));
      else if (!statusBlocked(b, mon(target), source, 'par', '')) event('action', inflict(source, 'par', mon(target), b) + '.');
    }
  }
  if (a.move === 'Surf' && actual > 0 && !hit.intoSubstitute) catchPrey(t, side);
  // Plasma Fists (expansion applyplasmafists, after the hit): Normal moves are Electric for the rest of the turn, as Ion Deluge.
  if (a.move === 'Plasma Fists' && (actual > 0 || hit.intoSubstitute) && !b.ionDeluge) {
    b.ionDeluge = true;
    event('action', 'Plasma Fists: Normal-type moves become Electric type for the rest of the turn.');
  }
  // A Fire move, or Scald / Steam Eruption / Scorching Sands (Gen 6+), thaws a frozen target (expansion MOVEEND_DEFROST).
  if ((actual > 0 || hit.intoSubstitute) && mon(target).status === 'frz' && hp(target) > 0 &&
    (hit.moveType === 'Fire' || ['Scald', 'Steam Eruption', 'Scorching Sands', 'Sandsear Storm'].includes(a.move))) {
    mon(target).status = '';
    event('action', `${name(target)} is thawed out by ${a.move}.`);
  }
  // Smack Down / Thousand Arrows knock an airborne target to the ground until it switches out (expansion
  // MOVE_EFFECT_SMACK_DOWN): Ground moves hit it, Magnet Rise and Telekinesis end, Fly and Bounce are cut short.
  if (['Smack Down', 'Thousand Arrows'].includes(a.move) && actual > 0 && !hit.intoSubstitute && hp(target) > 0 && !grounded(b, mon(target))) {
    const m = mon(target);
    m.smackedDown = true;
    delete m.magnetRiseTurnsRemaining;
    delete m.telekinesisTurnsRemaining;
    if (m.chargingMove && ['Fly', 'Bounce'].includes(m.chargingMove)) delete m.chargingMove;
    event('action', `${name(target)} falls to the ground: Ground moves hit it until it switches out.`);
  }
  if (
    source.item === 'Shell Bell' &&
    actual > 0 &&
    source.ability !== 'Klutz' &&
    !source.itemSuppressed &&
    generation(b.mode).num >= 3
  )
    heal(side, actual / 8, 'Shell Bell immediately after damage');
  // Life Orb: −1/10 of max HP after a hit; Sheer Force skips it only when it boosted the move (a move with an
  // added effect, expansion TestSheerForceFlag).
  const sheerForced = source.ability === 'Sheer Force' && secondaryEffects(moveEffects(a.move)).length > 0;
  if (
    actual > 0 &&
    source.item === 'Life Orb' &&
    !source.itemSuppressed &&
    !b.magicRoom &&
    !['Klutz', 'Magic Guard'].includes(source.ability) &&
    !sheerForced
  ) {
    if (b.spreadMove) b.spreadMove.lifeOrb = true;
    else lose(side, maxHP(side) / 10, 'Life Orb');
  }
  // Throat Spray after a sound move that hit (expansion ITEMEFFECT_MOVE_END, after Life Orb).
  if ((actual > 0 || hit.intoSubstitute) && moveEffects(a.move)?.flags?.sound) {
    if (b.spreadMove) b.spreadMove.throatSpray = true;
    else throatSpray(b, source, side, (text) => event('action', text + '.'));
  }
  if (a.outcome === 'manual')
    warnings.push(
      `${a.move}: only the entered damage is applied; any other effects in the note require manual edits.`,
    );
}

/**
 * Double battles: what a spread move does to its user once it has hit all its targets (expansion MOVEEND): its
 * own stat changes (Clanging Scales), Life Orb recoil and Throat Spray, each once. The view must show the user on `side`.
 */
export function spreadMoveEnd(b: Battle, t: TurnTools, side: TurnSide) {
  const done = b.spreadMove;
  delete b.spreadMove;
  const user = t.mon(side);
  if (!done || !user || t.hp(side) <= 0) return;
  if (done.selfBoosts) applyBoosts(b, user, user, done.selfBoosts, false, side === 'player' ? 'playerSide' : 'foeSide').forEach((text) => t.event('action', text + '.'));
  if (done.lifeOrb) {
    const before = t.hp(side), loss = Math.min(before, Math.max(1, Math.floor(t.maxHP(side) / 10)));
    t.setHP(side, before - loss);
    t.event('action', `${t.name(side)} · Life Orb: −${loss} HP. ${t.hpText(side, before, t.hp(side))}${t.hp(side) === 0 ? ' · fainted' : ''}.`);
  }
  if (done.throatSpray) throatSpray(b, user, side, (text) => t.event('action', text + '.'));
}
