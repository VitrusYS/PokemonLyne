import { Battle, Mon, clone, generation, lifted, pokemon, statTable } from './engine';
import { ESCAPE_BIT, healingWishEntry } from './faintMoves';
import { restoreAbility } from './changeMoves';
import { restoreTransform } from './transform';
import { leaveForms } from './formChanges';
import { applyBoosts } from './statusActions';

export type EffectReport = { events: string[]; warnings: string[] };
const keyFor = (side: 'player' | 'foe') => (side === 'player' ? 'playerSide' : 'foeSide');
export const fieldUnknown = (b: Battle, key: string) => !!b.liveInfo?.unknown.includes(key);
const held = (m: Mon, name: string) =>
  m.item === name && m.ability !== 'Klutz' && !m.itemSuppressed;

const CURE_BERRY: Record<string, string> = {
  par: 'Cheri Berry',
  slp: 'Chesto Berry',
  psn: 'Pecha Berry',
  tox: 'Pecha Berry',
  brn: 'Rawst Berry',
  frz: 'Aspear Berry',
};
/**
 * A held berry made for the status (or a Lum Berry) is eaten as soon as the status lands.
 * Unnerve on the opposing Pokémon keeps it from being eaten. Returns the event text, or ''.
 */
export function statusBerry(m: Mon, opponent?: Mon): string {
  const berry = m.item;
  if (!m.status || (berry !== 'Lum Berry' && CURE_BERRY[m.status] !== berry)) return '';
  if (!held(m, berry) || opponent?.ability === 'Unnerve') return '';
  m.status = '';
  delete m.toxicCounter;
  delete m.sleepTurnsElapsed;
  delete m.sleepTurnsRemaining;
  m.previousItem = berry;
  m.item = '';
  m.ateBerry = true;
  return `${berry} cures it`;
}

export function grounded(b: Battle, m: Mon): boolean {
  if (b.gravity || held(m, 'Iron Ball') || m.smackedDown) return true;
  return (
    !lifted(b, m) &&
    !pokemon(m, b.mode).types.includes('Flying') &&
    m.ability !== 'Levitate' &&
    !held(m, 'Air Balloon')
  );
}

/** Resolves entry hazards only; never called merely to select an editable matchup. */
export function switchEntry(b: Battle, side: 'player' | 'foe', index: number) {
  const next = clone(b),
    roster = side === 'player' ? next.team : next.foes;
  if (!Number.isInteger(index) || !roster[index])
    throw new Error('Choose a Pokémon from this roster.');
  const m = roster[index],
    report: EffectReport = { events: [], warnings: [] };
  // Meloetta goes back to its Aria Forme when it leaves the field.
  const leaving = side === 'player' ? next.team[next.active] : next.foes[next.opponent];
  // An ability Neutralizing Gas stopped works again once its Pokémon is off the field (the gas is checked again on entry).
  for (const x of [leaving, m]) if (x && x.gasAbility !== undefined) { x.ability = x.gasAbility; delete x.gasAbility; }
  if (leaving && leaving !== m && leaving.species === 'Meloetta-Pirouette') leaving.species = 'Meloetta';
  if (leaving && leaving !== m) leaveForms(leaving);
  const before = pokemon(m, b.mode).originalCurHP;
  if (before <= 0) throw new Error('A fainted Pokémon cannot enter.');
  delete m.currentTypes;
  delete m.battleStats;
  delete m.itemSuppressed;
  m.boosts = statTable(0);
  m.abilityOn = false;
  // Run & Bun (Mechanic Changes): a Pokémon that enters asleep starts its sleep count again, as on its first sleep turn.
  if (m.status === 'slp' && (m.sleepTurnsElapsed !== undefined || m.sleepTurnsRemaining !== undefined)) {
    m.sleepTurnsElapsed = 0;
    delete m.sleepTurnsRemaining;
  }
  restoreAbility(m);
  restoreTransform(m);
  for (const key of [
    'accuracy',
    'evasion',
    'volatileStatus',
    'confusionTurnsRemaining',
    'confusionTurnsElapsed',
    'trappingTurnsRemaining',
    'trappingMove',
    'trappedBy',
    'trappingUnsure',
    'encoreTurnsRemaining',
    'encoreMove',
    'disableTurnsRemaining',
    'disabledMove',
    'tauntTurnsRemaining',
    'throatChopTurns',
    'usedMoves',
    'bide',
    'statsRose',
    'tormented',
    'healBlockTurnsRemaining',
    'yawnTurnsRemaining',
    'aquaRing',
    'perishCount',
    'seededBy',
    'illusion',
    'ingrained',
    'noRetreat',
    'laserFocusTurns',
    'rollout',
    'rampage',
    'lastMoveFailed',
    'defenseCurl',
    'grudge',
    'magnetRiseTurnsRemaining',
    'telekinesisTurnsRemaining',
    'embargoTurnsRemaining',
    'tarShot',
    'miracleEyed',
    'electrified',
    'powdered',
    'addedType',
    'octolocked',
    'substituteHp',
    'stockpile',
    'roost',
    'choiceMove',
    'chargingMove',
    'imprisoning',
    'previousMove',
    'sameMoveTurns',
    'gulp',
    'smackedDown',
    'calledBy',
    'protectPreviousTwo',
    'protectStreak',
  ] as const)
    delete m[key];
  m.firstTurn = true;
  m.usedMoves = [];
  if (m.status === 'tox') m.toxicCounter = 0;
  // Infatuation is toward the Pokémon that leaves; it ends when that Pokémon switches out.
  const other = side === 'player' ? next.foes[next.opponent] : next.team[next.active];
  // The same goes for Mean Look and Block: the trapped Pokémon is free once its trapper leaves.
  if (other?.volatileStatus) other.volatileStatus = (other.volatileStatus & ~(0xf0000 | ESCAPE_BIT)) >>> 0;
  if (other) delete other.octolocked;
  if (side === 'player') next.active = index;
  else next.opponent = index;
  const slot = side === 'player' ? 'emptyPlayer' : 'emptyFoe';
  next[slot] = false;
  next.entryReport = { side, species: m.species, ...report };
  if (b.mode !== 'rnb') return { battle: next, report };
  const key = keyFor(side),
    effects = next[key],
    p = pokemon(m, b.mode),
    max = p.maxHP();
  effects.isSeeded = false;
  effects.isForesight = false;
  effects.isProtected = false;
  effects.isHelpingHand = false;
  effects.isSubstitute = false;
  delete effects.isMagicCoat;
  delete effects.isSnatch;
  if (next.liveInfo)
    next.liveInfo.unknown = next.liveInfo.unknown.filter(
      (k) => !['isSeeded', 'isProtected', 'isHelpingHand'].some((name) => k === key + '.' + name),
    );
  let hp = before;
  const wish = healingWishEntry(next, side, m, max, hp);
  hp = wish.hp;
  if (wish.text) report.events.push(wish.text);
  const unknown = (name: string) => {
    if (fieldUnknown(b, key + '.' + name)) {
      report.warnings.push(name + ' unknown');
      return true;
    }
    return false;
  };
  const lose = (name: string, amount: number) => {
    const loss = Math.min(hp, Math.max(1, Math.floor(amount)));
    hp -= loss;
    report.events.push(`${name}: −${loss} HP`);
  };
  const boots = held(m, 'Heavy-Duty Boots');
  if (!boots && m.ability !== 'Magic Guard') {
    if (!unknown('isSR') && effects.isSR) {
      const rock = generation('rnb').types.get('rock');
      const effectiveness = p.types.reduce((n: number, t: string) => n * rock.effectiveness[t], 1);
      lose('Stealth Rock', (max * effectiveness) / 8);
    }
    if (hp > 0 && !unknown('spikes') && effects.spikes && grounded(b, m))
      lose('Spikes', max / [0, 8, 6, 4][Math.min(3, effects.spikes)]);
  }
  if (hp > 0 && grounded(b, m)) {
    if (!unknown('toxicSpikes') && effects.toxicSpikes) {
      if (p.types.includes('Poison')) {
        // A grounded Poison type absorbs them, Heavy-Duty Boots or not (expansion: absorption comes before the
        // Boots check in the hazard script).
        effects.toxicSpikes = 0;
        report.events.push('Toxic Spikes absorbed');
      } else if (
        !boots &&
        !m.status &&
        !effects.isSafeguard &&
        !p.types.includes('Steel') &&
        !['Immunity', 'Pastel Veil'].includes(m.ability) &&
        !(m.ability === 'Leaf Guard' && ['Sun', 'Harsh Sunshine'].includes(b.weather)) &&
        b.terrain !== 'Misty'
      ) {
        if (fieldUnknown(b, 'terrain'))
          report.warnings.push('Terrain unknown: Toxic Spikes status conditional');
        else {
          m.status = effects.toxicSpikes >= 2 ? 'tox' : 'psn';
          if (m.status === 'tox') m.toxicCounter = 0;
          const poisoned = m.status === 'tox' ? 'Badly poisoned' : 'Poisoned';
          const cured = statusBerry(m, other);
          report.events.push(cured ? `${poisoned} · ${cured}` : poisoned);
        }
      }
    }
    if (
      !boots &&
      !unknown('isStickyWeb') &&
      effects.isStickyWeb &&
      !['Clear Body', 'White Smoke', 'Full Metal Body'].includes(m.ability)
    ) {
      if (m.ability === 'Mirror Armor') {
        // The drop goes back to the Pokémon that set the web if it's still out; otherwise nobody's Speed falls.
        const foes = side === 'player' ? next.foes : next.team;
        const out = side === 'player' ? [next.opponent, next.doubles ? next.opponent2 : undefined] : [next.active, next.doubles ? next.active2 : undefined];
        const setter = out.map((i) => (i === undefined ? undefined : foes[i])).find((x) => x && x.hp > 0 && x.id === effects.stickyWebBy);
        if (!effects.stickyWebBy) report.events.push("Sticky Web: Mirror Armor sends the Speed drop back to the Pokémon that set the web, if it's still out");
        else if (!setter) report.events.push('Sticky Web: Mirror Armor reflects it, and the Pokémon that set it is gone · no Speed drop');
        else applyBoosts(next, setter, m, { spe: -1 }, true, side === 'player' ? 'foeSide' : 'playerSide')
          .forEach((text) => report.events.push(`Sticky Web: Mirror Armor reflects it · ${text}`));
      } else {
        m.boosts.spe = m.ability === 'Contrary' ? 1 : m.ability === 'Simple' ? -2 : -1;
        report.events.push(`Sticky Web: Speed ${m.boosts.spe > 0 ? '+' : ''}${m.boosts.spe}`);
        // Eject Pack reads this right after the switch (turns.ts ejectPack); transient.
        if (m.boosts.spe < 0) m.entryStatFell = true;
        if (m.ability === 'Defiant') {
          m.boosts.atk = 2;
          report.events.push('Defiant: Attack +2');
        }
        if (m.ability === 'Competitive') {
          m.boosts.spa = 2;
          report.events.push('Competitive: Sp. Atk +2');
        }
      }
    }
  }
  if (fieldUnknown(b, 'gravity')) report.warnings.push('Gravity unknown: grounding conditional');
  m.hp = hp === before ? m.hp : (hp / max) * 100;
  if (!hp) {
    next[slot] = true;
    report.events.push('KO on entry');
  }
  if (hp > 0 && m.item === 'White Herb' && m.ability !== 'Klutz' && m.boosts.spe < 0) {
    m.boosts.spe = 0;
    m.previousItem = m.item;
    m.item = '';
    report.events.push('White Herb consumed: Speed restored');
  }
  report.warnings.push('Entry abilities and opposing switch choices are not simulated');
  return { battle: next, report };
}

export type Residual = { name: string; min: number; max: number };
/** Next residual tick, before recovery; a display forecast, never an HP mutation. */
export function residualDamage(b: Battle, side: 'player' | 'foe', m?: Mon) {
  m ??= side === 'player' ? b.team[b.active] : b.foes[b.opponent];
  const p = pokemon(m, b.mode),
    maxHP = p.maxHP(),
    sources: Residual[] = [],
    warnings: string[] = [];
  const add = (name: string, min: number, max = min) =>
    sources.push({ name, min: Math.max(1, Math.floor(min)), max: Math.max(1, Math.floor(max)) });
  if (b.mode !== 'rnb' || p.originalCurHP <= 0 || m.ability === 'Magic Guard')
    return { sources, warnings, min: 0, max: 0 };
  if (m.status === 'psn' && m.ability !== 'Poison Heal') add('Poison', maxHP / 8);
  if (m.status === 'tox' && m.ability !== 'Poison Heal') {
    const unit = Math.max(1, Math.floor(maxHP / 16));
    if (m.toxicCounter === undefined) {
      add('Toxic (counter unknown)', unit, unit * 15);
      warnings.push('Toxic counter unknown');
    } else add('Toxic', unit * Math.min(15, m.toxicCounter + 1));
  }
  if (m.status === 'brn') add('Burn', maxHP / (m.ability === 'Heatproof' ? 32 : 16));
  const opponent = side === 'player' ? b.foes[b.opponent] : b.team[b.active];
  const weatherSuppressed = [m.ability, opponent?.ability].some((a) =>
    ['Air Lock', 'Cloud Nine'].includes(a),
  );
  if (fieldUnknown(b, 'weather')) warnings.push('Weather unknown');
  else if (!weatherSuppressed && !held(m, 'Safety Goggles') && m.ability !== 'Overcoat') {
    if (
      b.weather === 'Sand' &&
      !p.types.some((t: string) => ['Rock', 'Ground', 'Steel'].includes(t)) &&
      !['Sand Force', 'Sand Rush', 'Sand Veil'].includes(m.ability)
    )
      add('Sandstorm', maxHP / 16);
    if (
      b.weather === 'Hail' &&
      !p.types.includes('Ice') &&
      !['Ice Body', 'Snow Cloak'].includes(m.ability)
    )
      add('Hail', maxHP / 16);
  }
  if (m.trappingTurnsRemaining && m.trappingTurnsRemaining > 1) {
    if (m.trappedBy) add(m.trappingMove || 'Trapping', maxHP / (m.trappedBy.band ? 6 : 8));
    else add(`${m.trappingMove || 'Trapping'} (Binding Band unknown)`, maxHP / 8, maxHP / 6);
  } else if (side === 'player' && b.playerMagmaStorm) add('Magma Storm (this area)', maxHP / 8);
  const key = keyFor(side);
  if (!fieldUnknown(b, key + '.isSeeded') && b[key].isSeeded) add('Leech Seed', maxHP / 8);
  const bits = m.volatileStatus ?? 0;
  if (bits & (1 << 27) && (m.status === 'slp' || m.ability === 'Comatose')) add('Nightmare', maxHP / 4);
  // Bad Dreams: each opposing Pokémon out with it costs a sleeping Pokémon (or one with Comatose) 1/8 of its max HP.
  if (m.status === 'slp' || m.ability === 'Comatose') {
    const partner = b.doubles ? (side === 'player' ? (b.emptyFoe2 ? undefined : b.foes[b.opponent2!]) : (b.emptyPlayer2 ? undefined : b.team[b.active2!])) : undefined;
    for (const f of [opponent, partner]) if (f && f.hp > 0 && f.ability === 'Bad Dreams') add('Bad Dreams', maxHP / 8);
  }
  if (bits & (1 << 28)) add('Curse', maxHP / 4);
  if (held(m, 'Sticky Barb')) add('Sticky Barb', maxHP / 8);
  if (held(m, 'Black Sludge') && !p.types.includes('Poison')) add('Black Sludge', maxHP / 8);
  return {
    sources,
    warnings,
    min: sources.reduce((n, s) => n + s.min, 0),
    max: sources.reduce((n, s) => n + s.max, 0),
  };
}
