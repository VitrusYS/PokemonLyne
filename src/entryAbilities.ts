// Switch-in abilities beyond Intimidate, Download and weather/terrain, as pokeemerald-expansion 1.6.0 runs them:
// Neutralizing Gas, Illusion, Trace, Imposter, Screen Cleaner. Each works on the battle as the switch sees it:
// the Pokémon coming in is the one "out" on its side (b.active / b.opponent), partners in active2 / opponent2.
import { generation, pokemon, type Battle, type Mon } from './engine';
import { breakScreens } from './fieldMoves';
import { transformAction } from './transform';
import { applyBoosts } from './statusActions';
import { adrenalineOrb } from './heldItems';
import { entryFieldAbility } from './turnSteps';
import { checkDownload, checkIntimidate } from '../vendor/run-and-bun/src/mechanics/util';

type Side = 'player' | 'foe';
const name = (m: Mon) => m.nickname || m.species;

/** Stands in for a suppressed ability (an empty one would fall back to the species' default). */
const GASSED = '(No Ability)';

/** Abilities Neutralizing Gas doesn't suppress (expansion: the ones no move can change, and itself). */
const GAS_PROOF = ['Neutralizing Gas', 'Multitype', 'Stance Change', 'Schooling', 'Comatose', 'Shields Down', 'Disguise', 'RKS System', 'Battle Bond', 'Power Construct', 'Zen Mode', 'Ice Face', 'Gulp Missile', 'As One (Glastrier)', 'As One (Spectrier)'];
/** Abilities Trace can't copy (expansion sAbilitiesNotTraced). */
export const NOT_TRACED = ['As One (Glastrier)', 'As One (Spectrier)', 'Battle Bond', 'Comatose', 'Disguise', 'Flower Gift', 'Forecast', 'Gulp Missile', 'Hunger Switch', 'Ice Face', 'Illusion', 'Imposter', 'Multitype', 'Neutralizing Gas', '', GASSED, 'Power Construct', 'Power of Alchemy', 'Receiver', 'RKS System', 'Schooling', 'Shields Down', 'Stance Change', 'Trace', 'Zen Mode'];
/** Moves that leave their user out of reach (Imposter fails on it). */
const SEMI_INVULNERABLE = ['Fly', 'Bounce', 'Dig', 'Dive', 'Phantom Force', 'Shadow Force', 'Sky Drop'];

const own = (b: Battle, side: Side) => (side === 'player' ? b.team[b.active] : b.foes[b.opponent]);
const opposite = (b: Battle, side: Side) => (side === 'player' ? b.foes[b.opponent] : b.team[b.active]);
const isOut = (b: Battle, side: Side, slot: 0 | 1) =>
  side === 'player'
    ? slot === 0 ? !b.emptyPlayer : b.doubles && b.active2 !== undefined && !b.emptyPlayer2
    : slot === 0 ? !b.emptyFoe : b.doubles && b.opponent2 !== undefined && !b.emptyFoe2;
/** Every Pokémon out and standing: the pair in view and, in doubles, the partners. */
export function pokemonOut(b: Battle): Mon[] {
  const out: (Mon | undefined)[] = [
    isOut(b, 'player', 0) ? b.team[b.active] : undefined,
    isOut(b, 'foe', 0) ? b.foes[b.opponent] : undefined,
    isOut(b, 'player', 1) ? b.team[b.active2!] : undefined,
    isOut(b, 'foe', 1) ? b.foes[b.opponent2!] : undefined,
  ];
  return out.filter((m): m is Mon => !!m && m.hp > 0);
}

/**
 * Neutralizing Gas: while a Pokémon with it is out, every other Pokémon's ability stops working (also one that
 * comes in later). When none is out any more (it left or fainted), the abilities come back. `out`: the Pokémon out.
 */
export function neutralizingGas(b: Battle, out: Mon[], say: (text: string) => void) {
  const gas = out.find((m) => m.hp > 0 && m.ability === 'Neutralizing Gas');
  if (gas) {
    const hit = out.filter((m) => m !== gas && m.gasAbility === undefined && !GAS_PROOF.includes(m.ability));
    for (const m of hit) {
      m.gasAbility = m.ability;
      m.ability = GASSED;
      m.abilityOn = false;
    }
    if (hit.length) say(`${name(gas)}'s Neutralizing Gas: ${hit.map((m) => `${name(m)}'s ${m.gasAbility}`).join(', ')} stop${hit.length > 1 ? '' : 's'} working`);
    return;
  }
  const back = [...b.team, ...b.foes].filter((m) => m.gasAbility !== undefined);
  for (const m of back) {
    if (m.ability === GASSED) m.ability = m.gasAbility!;
    delete m.gasAbility;
  }
  const returning = back.filter((m) => out.includes(m));
  if (returning.length) {
    say(`The Neutralizing Gas is gone: ${returning.map((m) => `${name(m)}'s ${m.ability}`).join(', ')} work${returning.length > 1 ? '' : 's'} again`);
    // Their switch-in abilities activate again, battler by battler (expansion BattleScript_NeutralizingGasExits:
    // switchinabilities for every battler): Intimidate, Download, weather and terrain here.
    for (const m of out.filter((x) => returning.includes(x))) {
      const side: Side = b.team.includes(m) ? 'player' : 'foe';
      const key = side === 'player' ? 'active' : 'opponent', key2 = side === 'player' ? 'active2' : 'opponent2';
      const second = b.doubles && (side === 'player' ? b.team : b.foes)[b[key2] ?? -1] === m;
      const view = (second ? { ...b, [key]: b[key2], [key2]: b[key] } : b) as Battle;
      const field = entryFieldAbility(view, m.ability, m.item);
      if (field) say(`${name(m)} · ${field.replace(/\.$/, '')}`);
      leadStatAbility(view, side, say);
      if (second) {
        b.weather = view.weather;
        b.terrain = view.terrain;
        b.effectTurns = view.effectTurns;
      }
    }
    const entry = returning.filter((m) => ['Trace', 'Screen Cleaner', 'Imposter'].includes(m.ability));
    if (entry.length) say(`${entry.map((m) => `${name(m)}'s ${m.ability}`).join(', ')} activate${entry.length > 1 ? '' : 's'} again · not simulated`);
  }
}

/**
 * Illusion: the Pokémon looks like the last Pokémon in its party that is still standing (not itself, not its
 * partner) until a damaging hit breaks it. Not when it is the last in its party itself.
 */
export function illusion(b: Battle, side: Side, say: (text: string) => void) {
  const m = own(b, side);
  delete m.illusion;
  if (m.ability !== 'Illusion') return;
  const party = side === 'player' ? b.team : b.foes;
  if (party[party.length - 1] === m) return;
  const partner = b.doubles ? (side === 'player' ? (b.emptyPlayer2 ? undefined : b.team[b.active2!]) : (b.emptyFoe2 ? undefined : b.foes[b.opponent2!])) : undefined;
  for (let i = party.length - 1; i >= 0; i--) {
    const p = party[i];
    if (p && p.hp > 0 && p !== m && p !== partner) {
      m.illusion = p.species;
      say(`${name(m)}'s Illusion: it looks like ${name(p)} until a damaging hit breaks it`);
      return;
    }
  }
}

/** A damaging hit breaks the target's Illusion. */
export function breakIllusion(m: Mon, say: (text: string) => void) {
  if (!m.illusion) return;
  say(`${name(m)}'s Illusion breaks: it was ${name(m)}, not ${m.illusion}`);
  delete m.illusion;
}

/**
 * Trace: copies the opposing Pokémon's ability (doubles: one of the two at random when both can be copied).
 * Returns the ability copied, if any.
 */
export function trace(b: Battle, side: Side, say: (text: string) => void): string | undefined {
  const m = own(b, side);
  if (m.ability !== 'Trace') return;
  const other: Side = side === 'player' ? 'foe' : 'player';
  const foes = ([0, 1] as const)
    .filter((slot) => isOut(b, other, slot))
    .map((slot) => (other === 'player' ? (slot ? b.team[b.active2!] : b.team[b.active]) : (slot ? b.foes[b.opponent2!] : b.foes[b.opponent])))
    .filter((f): f is Mon => !!f && f.hp > 0 && !NOT_TRACED.includes(f.ability));
  if (!foes.length) {
    say(`${name(m)}'s Trace has nothing it can copy`);
    return;
  }
  if (foes.length > 1 && foes[0].ability !== foes[1].ability) {
    say(`${name(m)}'s Trace copies ${name(foes[0])}'s ${foes[0].ability} or ${name(foes[1])}'s ${foes[1].ability} (50% each) · not assumed`);
    return;
  }
  const copied = foes[0].ability;
  if (m.originalAbility === undefined) m.originalAbility = m.ability;
  m.ability = copied;
  say(`${name(m)}'s Trace copies ${name(foes[0])}'s ${copied}`);
  return copied;
}

/** Imposter: transforms into the Pokémon opposite (not behind a substitute, transformed, disguised or out of reach). */
export function imposter(b: Battle, side: Side, say: (text: string) => void) {
  const m = own(b, side), target = opposite(b, side);
  if (m.ability !== 'Imposter' || !target || target.hp <= 0) return;
  if (m.transformed || target.transformed || (target.substituteHp ?? 0) > 0 || target.illusion || (target.chargingMove && SEMI_INVULNERABLE.includes(target.chargingMove))) {
    say(`${name(m)}'s Imposter can't transform into ${name(target)}`);
    return;
  }
  for (const text of transformAction(b, side, 'Transform') ?? []) say(`Imposter: ${text}`);
}

/** Screen Cleaner: Reflect, Light Screen and Aurora Veil end on both sides. */
export function screenCleaner(b: Battle, side: Side, say: (text: string) => void) {
  if (own(b, side).ability !== 'Screen Cleaner') return;
  const gone = [...breakScreens(b, 'player').map((s) => `your ${s}`), ...breakScreens(b, 'foe').map((s) => `the opponent's ${s}`)];
  if (gone.length) say(`${name(own(b, side))}'s Screen Cleaner removes ${gone.join(', ')}`);
}

const STAT_NAMES: Record<string, string> = { atk: 'Attack', def: 'Defense', spa: 'Sp. Atk', spd: 'Sp. Def', spe: 'Speed' };
/** The foes out opposite `side` (both in doubles). */
function foesOut(b: Battle, side: Side): Mon[] {
  const other: Side = side === 'player' ? 'foe' : 'player';
  return ([0, 1] as const)
    .filter((slot) => isOut(b, other, slot))
    .map((slot) => (other === 'player' ? (slot ? b.team[b.active2!] : b.team[b.active]) : (slot ? b.foes[b.opponent2!] : b.foes[b.opponent])))
    .filter((f): f is Mon => !!f && f.hp > 0);
}

/**
 * A lead's Intimidate or Download when the battle starts (a switch-in uses enterField in turnSteps). Intimidate
 * lowers the Attack of every foe out (Gen 8: Clear Body & co., Inner Focus, Own Tempo, Oblivious, Scrappy stop it;
 * Contrary/Defiant/Guard Dog raise it; Rattled +1 Speed; Adrenaline Orb +1 Speed). Download compares the foes'
 * Defense and Sp. Def (summed in doubles). An Eject Pack holder whose Attack fell would switch out: that is a note,
 * as who comes in is a choice.
 */
export function leadStatAbility(b: Battle, side: Side, say: (text: string) => void) {
  const m = own(b, side);
  if (!m || m.hp <= 0 || !['Intimidate', 'Download'].includes(m.ability)) return;
  const foes = foesOut(b, side);
  if (!foes.length) return;
  const gen = generation(b.mode);
  const source = pokemon(m, b.mode);
  source.abilityOn = true;
  if (m.ability === 'Download') {
    const views = foes.map((f) => pokemon(f, b.mode));
    const def = views.reduce((n, v) => n + v.stats.def, 0), spd = views.reduce((n, v) => n + v.stats.spd, 0);
    const before = { ...m.boosts };
    // checkDownload reads one target's stats: hand it the sums.
    checkDownload(source, { stats: { def, spd } } as never, false);
    m.boosts = { ...m.boosts, atk: source.boosts.atk, spa: source.boosts.spa };
    for (const stat of ['atk', 'spa'] as const)
      if (m.boosts[stat] !== before[stat]) say(`${name(m)}'s Download: ${STAT_NAMES[stat]} +1 (now +${m.boosts[stat]})`);
    return;
  }
  const otherKey = side === 'player' ? 'foeSide' : 'playerSide';
  for (const f of foes) {
    const before = { ...f.boosts };
    const target = pokemon(f, b.mode);
    checkIntimidate(gen, source, target);
    f.boosts = { ...f.boosts, atk: target.boosts.atk, spa: target.boosts.spa };
    const changed = (['atk', 'spa'] as const).filter((stat) => f.boosts[stat] !== before[stat]);
    if (!changed.length) say(`${name(m)}'s Intimidate: ${name(f)}'s Attack doesn't drop`);
    for (const stat of changed) {
      const d = f.boosts[stat] - (before[stat] || 0);
      say(`${name(m)}'s Intimidate: ${name(f)}'s ${STAT_NAMES[stat]} ${d > 0 ? '+' : ''}${d} (now ${f.boosts[stat] > 0 ? '+' : ''}${f.boosts[stat]})`);
    }
    if (f.ability === 'Rattled' && f.boosts.atk < (before.atk || 0))
      applyBoosts(b, f, f, { spe: 1 }, false, otherKey).forEach((text) => say(`Rattled: ${text}`));
    adrenalineOrb(b, f, side === 'player' ? 'foe' : 'player', before.atk || 0, say);
    if (f.item === 'Eject Pack' && !f.itemSuppressed && f.ability !== 'Klutz' && !b.magicRoom && f.boosts.atk < (before.atk || 0)) {
      const roster = b.team.includes(f) ? b.team : b.foes;
      const out = pokemonOut(b);
      if (roster.some((x) => x.hp > 0 && !out.includes(x)))
        b.fieldNotes = [...(b.fieldNotes ?? []), `${name(f)}'s Eject Pack switches it out at the start (Intimidate lowered its Attack) · pick who comes in as the lead.`];
    }
  }
}
