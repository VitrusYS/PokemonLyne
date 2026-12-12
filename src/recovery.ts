// Healing and cleansing status moves in planned turns: Recover and friends, weather healing,
// Rest, Swallow, Wish, Aqua Ring/Ingrain, Strength Sap, Pain Split, Refresh, Heal Bell/Aromatherapy,
// Psycho Shift, Haze, Floral Healing, Purify and Jungle Healing. Amounts follow the game: rounded down, at least 1 HP.
import { type Battle, type Mon, pokemon, statWithModifier } from './engine';
import { moveEffects } from './moveEffects';
import { applyBoosts, inflict, STATUS_NAMES, statusBlocked } from './statusActions';
import { grounded, statusBerry } from './battleEffects';
import { UPROAR_BITS } from './actionChance';

type Side = 'player' | 'foe';
const name = (m: Mon) => m.nickname || m.species;
const held = (m: Mon, item: string) => m.item === item && !m.itemSuppressed && m.ability !== 'Klutz';
const hpOf = (b: Battle, m: Mon) => {
  const p = pokemon(m, b.mode);
  return { now: p.originalCurHP as number, max: p.maxHP() as number };
};
const setHp = (b: Battle, m: Mon, value: number) => {
  const { max } = hpOf(b, m);
  m.hp = (Math.max(0, Math.min(max, value)) * 100) / max;
};
/** Heals `amount` HP (capped at max HP); returns the text for the event. */
function restore(b: Battle, m: Mon, amount: number, source: string): string {
  const { now, max } = hpOf(b, m);
  const after = Math.min(max, now + Math.max(1, amount));
  setHp(b, m, after);
  return `${source}: +${after - now} HP (${after} / ${max})`;
}
/** Swallow and Spit Up use up the stockpile: the Defense and Sp. Def it raised go back down. */
export function releaseStockpile(m: Mon): string[] {
  const pile = m.stockpile;
  if (!pile) return [];
  m.boosts.def = Math.max(-6, Math.min(6, m.boosts.def - pile.def));
  m.boosts.spd = Math.max(-6, Math.min(6, m.boosts.spd - pile.spd));
  delete m.stockpile;
  return [`${name(m)}'s stockpile is used up · Defense and Sp. Def lose what it gave`];
}
/** Big Root raises HP drained or restored by roots and rings by 30%. */
export const bigRoot = (m: Mon, amount: number) => (held(m, 'Big Root') ? Math.floor(amount * 1.3) : amount);

/** The weather as healing moves see it: none under Cloud Nine/Air Lock; Utility Umbrella ignores sun and rain. */
function weatherFor(b: Battle, m: Mon): string {
  const active = [b.team[b.active], b.foes[b.opponent]];
  if (active.some((x) => x && ['Cloud Nine', 'Air Lock'].includes(x.ability))) return '';
  const w = b.weather || '';
  if (held(m, 'Utility Umbrella') && /Sun|Rain/i.test(w)) return '';
  return w;
}
const SUN = ['Sun', 'Harsh Sunshine'];

/** Share of max HP a plain healing move restores, or undefined when the move isn't one. */
function healShare(b: Battle, m: Mon, move: string): [number, number] | undefined {
  if (['Moonlight', 'Morning Sun', 'Synthesis'].includes(move)) {
    const w = weatherFor(b, m);
    return SUN.includes(w) ? [2, 3] : w ? [1, 4] : [1, 2];
  }
  if (move === 'Shore Up') return weatherFor(b, m) === 'Sand' ? [2, 3] : [1, 2];
  const effect = moveEffects(move);
  const share = effect?.category === 'Status' ? effect.heal : undefined;
  return share && ['self', 'allies'].includes(String(effect?.target)) ? [share[0], share[1]] : undefined;
}

export function recoveryAction(b: Battle, side: Side, move: string): string[] | undefined {
  const own = side === 'player' ? b.team[b.active] : b.foes[b.opponent];
  const target = side === 'player' ? b.foes[b.opponent] : b.team[b.active];
  const ownSide = side === 'player' ? 'playerSide' : 'foeSide';
  const targetSide = side === 'player' ? 'foeSide' : 'playerSide';
  const effect = moveEffects(move);
  if (effect?.flags?.heal && own.healBlockTurnsRemaining) return [`${move} failed: Heal Block`];
  const { now, max } = hpOf(b, own);

  const share = healShare(b, own, move);
  if (share) {
    if (now >= max) return [`${move} failed: HP is already full`];
    const text = [restore(b, own, Math.floor((max * share[0]) / share[1]), move)];
    if (move === 'Roost') {
      const types = pokemon(own, b.mode).types as string[];
      if (types.includes('Flying')) {
        // Roost grounds the user until the end of the turn; advanceTurn gives the type back.
        own.roost = { types: own.currentTypes ? [...own.currentTypes] : undefined };
        const rest = types.filter((t) => t !== 'Flying');
        own.currentTypes = rest.length ? rest : ['Normal'];
        text.push(`${name(own)} loses its Flying type until the end of the turn`);
      }
    }
    return text;
  }

  switch (move) {
    case 'Heal Pulse': {
      const foe = hpOf(b, target);
      if (target.healBlockTurnsRemaining) return ['Heal Pulse failed: Heal Block'];
      if (foe.now >= foe.max) return [`Heal Pulse failed: ${name(target)}'s HP is already full`];
      const share = own.ability === 'Mega Launcher' ? 0.75 : 0.5;
      return [restore(b, target, Math.floor(foe.max * share), `Heal Pulse on ${name(target)}`)];
    }
    case 'Floral Healing': {
      const foe = hpOf(b, target);
      if (target.healBlockTurnsRemaining) return ['Floral Healing failed: Heal Block'];
      if (foe.now >= foe.max) return [`Floral Healing failed: ${name(target)}'s HP is already full`];
      const [n, d] = b.terrain === 'Grassy' ? [2, 3] : [1, 2];
      return [restore(b, target, Math.floor((foe.max * n) / d), `Floral Healing on ${name(target)}`)];
    }
    case 'Purify': {
      // Cures the target's status; the user heals half its max HP for it.
      if (!target.status) return [`Purify failed: ${name(target)} has no status to cure`];
      const cured = cure(target);
      return now >= max ? [cured] : [cured, restore(b, own, Math.floor(max / 2), 'Purify')];
    }
    case 'Jungle Healing': {
      // Heals a quarter of max HP and cures the status of the user (and its ally in doubles).
      if (now >= max && !own.status) return ['Jungle Healing failed: HP is full and there is no status to cure'];
      const text: string[] = [];
      if (now < max) text.push(restore(b, own, Math.floor(max / 4), 'Jungle Healing'));
      if (own.status) text.push(cure(own));
      return text;
    }
    case 'Swallow': {
      const pile = own.stockpile;
      if (!pile?.count) return ['Swallow failed: nothing stockpiled'];
      if (now >= max) return ['Swallow failed: HP is already full'];
      const text = [restore(b, own, Math.floor((max * [0, 1, 2, 4][pile.count]) / 4), 'Swallow')];
      return [...text, ...releaseStockpile(own)];
    }
    case 'Rest': {
      if (now >= max) return ['Rest failed: HP is already full'];
      if (own.status === 'slp') return ['Rest failed: already asleep'];
      const why = restBlocked(b, own);
      if (why) return [`Rest failed: ${why}`];
      setHp(b, own, max);
      own.status = 'slp';
      delete own.toxicCounter;
      // The game puts the user to sleep for exactly two turns: it wakes and moves on the third.
      own.sleepTurnsRemaining = 3;
      own.sleepTurnsElapsed = 0;
      const berry = statusBerry(own, target);
      const asleep = own.ability === 'Early Bird' ? 'asleep for 1 turn (Early Bird)' : 'asleep for 2 turns';
      return [`Rest: +${max - now} HP (${max} / ${max}) · ${berry ? `asleep · ${berry}` : asleep}`];
    }
    case 'Wish': {
      const field = b[ownSide];
      if (field.wishTurns) return ['Wish failed: a Wish is already coming'];
      field.wishTurns = 2;
      field.wishHp = Math.max(1, Math.floor(max / 2));
      return [`Wish: whoever is in at the end of next turn gets ${field.wishHp} HP`];
    }
    case 'Aqua Ring':
      if (own.aquaRing) return ['Aqua Ring failed: already surrounded by water'];
      own.aquaRing = true;
      return [`${name(own)}: Aqua Ring · +${bigRoot(own, Math.max(1, Math.floor(max / 16)))} HP at the end of each turn`];
    case 'Ingrain':
      if (own.ingrained) return ['Ingrain failed: already rooted'];
      own.ingrained = true;
      return [`${name(own)}: rooted · +${bigRoot(own, Math.max(1, Math.floor(max / 16)))} HP at the end of each turn; it can't switch out`];
    case 'Refresh':
      if (!['brn', 'par', 'psn', 'tox'].includes(own.status)) return ['Refresh failed: nothing to cure'];
      return [cure(own)];
    case 'Heal Bell':
    case 'Aromatherapy': {
      const party = side === 'player' ? b.team : b.foes;
      const cured = party.filter((m) => m.hp > 0 && m.status).map(cure);
      return cured.length ? [`${move}: ${cured.join(' · ')}`] : [`${move} failed: nothing to cure`];
    }
    case 'Haze': {
      for (const m of [own, target]) {
        for (const stat of Object.keys(m.boosts) as (keyof Mon['boosts'])[]) m.boosts[stat] = 0;
        m.accuracy = 0;
        m.evasion = 0;
      }
      return ['Haze: all stat changes are gone'];
    }
    case 'Pain Split': {
      const foe = hpOf(b, target);
      const average = Math.floor((now + foe.now) / 2);
      setHp(b, own, average);
      setHp(b, target, average);
      const a = hpOf(b, own).now,
        t = hpOf(b, target).now;
      return [`Pain Split: ${name(own)} ${now} → ${a} HP · ${name(target)} ${foe.now} → ${t} HP`];
    }
    case 'Strength Sap': {
      const reversed = target.ability === 'Contrary';
      if (target.boosts.atk === (reversed ? 6 : -6)) return [`Strength Sap failed: ${name(target)}'s Attack can't go lower`];
      const attack = statWithModifier(pokemon(target, b.mode).stats.atk, target.boosts.atk);
      const amount = bigRoot(own, attack);
      const drop = applyBoosts(b, target, own, { atk: -1 }, true, targetSide);
      if (target.ability === 'Liquid Ooze') {
        setHp(b, own, now - amount);
        const after = hpOf(b, own).now;
        return [...drop, `Liquid Ooze: ${name(own)} −${now - after} HP (${after} / ${max})${after ? '' : ' · fainted'}`];
      }
      if (now >= max) return [...drop, `${name(own)}'s HP is already full`];
      return [...drop, restore(b, own, amount, 'Strength Sap')];
    }
    case 'Psycho Shift': {
      if (!own.status) return ['Psycho Shift failed: no status to pass on'];
      const status = own.status;
      const why = statusBlocked(b, own, target, status, move);
      if (why) return [`Psycho Shift failed: ${why}`];
      const passed = inflict(target, status, own, b);
      return [`${passed} · ${cure(own)}`];
    }
  }
  return undefined;
}

/** Why Rest can't put its user to sleep (Safeguard doesn't stop it), or ''. */
function restBlocked(b: Battle, m: Mon): string {
  if (['Insomnia', 'Vital Spirit', 'Sweet Veil', 'Comatose'].includes(m.ability)) return m.ability;
  if (grounded(b, m) && b.terrain === 'Electric') return 'Electric Terrain';
  if (grounded(b, m) && b.terrain === 'Misty') return 'Misty Terrain';
  if ([b.team[b.active], b.foes[b.opponent]].some((x) => (x?.volatileStatus ?? 0) & UPROAR_BITS)) return 'an Uproar is going on';
  return '';
}

function cure(m: Mon): string {
  const was = STATUS_NAMES[m.status] ?? m.status;
  m.status = '';
  delete m.toxicCounter;
  delete m.sleepTurnsElapsed;
  delete m.sleepTurnsRemaining;
  return `${name(m)} is no longer ${was}`;
}

/** Ends Roost's lost Flying type; called when the turn advances. */
export function endRoost(m: Mon) {
  if (!m.roost) return;
  if (m.roost.types) m.currentTypes = m.roost.types;
  else delete m.currentTypes;
  delete m.roost;
}
