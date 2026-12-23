// Moves with an extra rule the plain damage step doesn't cover, checked against pokeemerald-expansion
// (the engine Run & Bun is built on): Future Sight / Doom Desire, Focus Punch, Dream Eater, Poltergeist,
// Steel Roller, Last Resort, Natural Gift, Fling, Clear Smog, Rapid Spin, Throat Chop, Jaw Lock and the
// moves that trap on hit, Burning Jealousy, Tri Attack, Secret Power and Relic Song.
import { rollName } from './damageMode';
import { damage, pokemon, type Battle, type Mon } from './engine';
import { inflict, statusBlocked } from './statusActions';
import { eatBerry, isBerry } from './berryMoves';
import { ESCAPE_BIT } from './faintMoves';
import type { TurnAction, TurnSide } from './turns';
import type { TurnTools } from './turnSteps';

export const FUTURE_MOVES = ['Future Sight', 'Doom Desire'];
/** Moves whose secondary effect keeps the target from switching out (expansion MOVE_EFFECT_PREVENT_ESCAPE). */
const TRAP_ON_HIT = ['Anchor Shot', 'Spirit Shackle', 'Thousand Waves'];

const otherSide = (side: TurnSide): TurnSide => (side === 'player' ? 'foe' : 'player');
const fieldOf = (b: Battle, side: TurnSide) => (side === 'player' ? b.playerSide : b.foeSide);
const holds = (m: Mon) => !!m.item && !m.itemSuppressed && m.ability !== 'Klutz' && !m.embargoTurnsRemaining;
const typesOf = (b: Battle, m: Mon) => m.currentTypes ?? (pokemon(m, b.mode).types as string[]);

/** Items Fling can't throw: ones bound to their holder's species. */
function flingable(m: Mon): boolean {
  const item = m.item;
  if (!item) return false;
  if (/ite( [XY])?$/.test(item) && item !== 'Eviolite') return false; // Mega Stones
  if (/ Memory$/.test(item) && m.species.startsWith('Silvally')) return false;
  if (/ Plate$/.test(item) && m.species.startsWith('Arceus')) return false;
  if (['Red Orb', 'Blue Orb'].includes(item)) return false;
  if (item === 'Griseous Orb' && m.species.startsWith('Giratina')) return false;
  return true;
}

/**
 * Why the move fails before it does anything (expansion attackcanceler / move-specific checks),
 * or undefined. `hitThisTurn`: the user took damage from a move earlier this turn (not through a substitute).
 */
export function failsBefore(b: Battle, user: Mon, target: Mon, move: string, ctx: { hitThisTurn: boolean }): string | undefined {
  switch (move) {
    case 'Focus Punch':
      return ctx.hitThisTurn ? 'it lost its focus (it was hit earlier this turn)' : undefined;
    case 'Dream Eater':
      return target.status === 'slp' || target.ability === 'Comatose' ? undefined : `${target.nickname || target.species} isn't asleep`;
    case 'Poltergeist':
      return target.item ? undefined : `${target.nickname || target.species} holds no item`;
    case 'Steel Roller':
      return b.terrain ? undefined : 'there is no terrain';
    case 'Burn Up':
      return typesOf(b, user).includes('Fire') ? undefined : `${user.nickname || user.species} isn't a Fire type`;
    case 'Natural Gift':
      return holds(user) && isBerry(user.item) && !b.magicRoom ? undefined : 'it needs a held berry';
    case 'Fling':
      return holds(user) && flingable(user) && !b.magicRoom ? undefined : "it has no item it can throw";
    case 'Last Resort': {
      // Expansion CanUseLastResort: knows 2+ moves and used every other one since it came in.
      const known = user.moves.filter(Boolean);
      if (known.length < 2) return 'it needs to know another move';
      const used = user.usedMoves ?? (user.firstTurn === false ? undefined : []);
      if (!used) return undefined; // Unknown (Live): checked by the note in the turn instead.
      const missing = known.filter((m) => m !== 'Last Resort' && !used.includes(m));
      return missing.length ? `${user.nickname || user.species} hasn't used ${missing.join(', ')} yet` : undefined;
    }
  }
  return undefined;
}

/** Future Sight / Doom Desire: the attack lands on whoever is in the target's slot at the end of the turn after next. */
export function scheduleFuture(b: Battle, side: TurnSide, move: string, name: (s: TurnSide) => string, roll: string = 'max'): { text: string; failed: boolean } {
  const field = fieldOf(b, otherSide(side));
  if (field.futureSight) return { text: `${name(side)} uses ${move} · it fails: an attack is already coming for that spot`, failed: true };
  field.futureSight = { turns: 3, move, from: side, ...(roll !== 'max' ? { roll } : {}) };
  return { text: `${name(side)} uses ${move} · it lands at the end of the turn after next (on whoever is in then)`, failed: false };
}

/**
 * End of turn: counts Future Sight / Doom Desire down and lands it (expansion: damage worked out when it lands,
 * with whoever is in the user's slot as the attacker; the roll planned when it was used, highest if none).
 */
export function landFuture(b: Battle, s: TurnSide, hp: () => number, change: (amount: number, reason: string) => void, note: (text: string) => void) {
  const field = fieldOf(b, s);
  const f = field.futureSight as { turns: number; move: string; from: TurnSide; roll?: string } | undefined;
  if (!f) return;
  f.turns--;
  if (f.turns > 0) return;
  delete field.futureSight;
  if (hp() <= 0) return;
  const r = damage(b, f.from, f.move, false);
  if (r.category === 'Manual' || r.error) {
    note(`${f.move} lands now · its damage can't be worked out here (${r.note ?? r.error}); set it in the Full calculator.`);
    return;
  }
  if (!r.max) {
    note(`${f.move} lands now · it doesn't affect the target.`);
    return;
  }
  const roll = f.roll === 'min' || f.roll === 'mid' ? f.roll : 'max';
  change(-(roll === 'min' ? r.min : roll === 'mid' ? r.mid ?? r.min : r.max), `${f.move} (${rollName[roll]} roll; it can also miss)`);
}

/** Expansion multi-hit odds for 2–5 hit moves (Gen 5+): 2 and 3 hits 35% each, 4 and 5 hits 15% each. */
export const MULTI_HIT_ODDS: Record<number, number> = { 2: 0.35, 3: 0.35, 4: 0.15, 5: 0.15 };
/** Moves whose every hit checks accuracy and that stop at the first miss (expansion EFFECT_TRIPLE_KICK). */
export const TRIPLE_KICKS = ['Triple Axel', 'Triple Kick'];
/**
 * Triple Axel / Triple Kick: chance of 1, 2 or 3 hits once the first hit landed, each later hit checking the same
 * accuracy `p` (expansion Cmd_accuracycheck: no checks with Skill Link or Loaded Dice).
 */
export function tripleKickOdds(p: number): Record<number, number> {
  return { 1: 1 - p, 2: p * (1 - p), 3: p * p };
}
/** Chance of each hit count the player can pick (see hitChoices). */
export function hitCountOdds(choices: number[], move: string, p = 1): Record<number, number> {
  if (TRIPLE_KICKS.includes(move)) return tripleKickOdds(p);
  return Object.fromEntries(choices.map((n) => [n, choices.length === 2 ? 0.5 : MULTI_HIT_ODDS[n]]));
}
/**
 * The hit counts the player can pick for a 2–5 hit move (or Triple Axel / Triple Kick, whose later hits can miss),
 * or undefined when the count is fixed.
 */
export function hitChoices(m: Mon, multihit: unknown, move = ''): number[] | undefined {
  if (TRIPLE_KICKS.includes(move)) return m.ability === 'Skill Link' || (m.item === 'Loaded Dice' && holds(m)) ? undefined : [1, 2, 3];
  if (!Array.isArray(multihit) || multihit[0] !== 2 || multihit[1] !== 5) return undefined;
  if (m.ability === 'Skill Link') return undefined;
  if (m.item === 'Loaded Dice' && holds(m)) return [4, 5];
  return [2, 3, 4, 5];
}

/** After a move that hit: the extra effects listed at the top of this file. */
export function hitExtras(
  b: Battle,
  t: TurnTools,
  hit: { side: TurnSide; a: TurnAction; actual: number; first: TurnSide; flinched: Set<TurnSide>; intoSubstitute?: boolean },
) {
  const { mon, hp, name, event } = t;
  const { side, a, actual } = hit;
  const target = otherSide(side);
  const user = mon(side), foe = mon(target);
  const reached = actual > 0 && !hit.intoSubstitute;
  const sheer = user.ability === 'Sheer Force';
  const shielded = (foe.ability === 'Shield Dust' && !['Mold Breaker', 'Teravolt', 'Turboblaze'].includes(user.ability)) || (foe.item === 'Covert Cloak' && holds(foe));
  switch (a.move) {
    case 'Clear Smog':
      if (reached && hp(target) > 0) {
        foe.boosts = { ...foe.boosts, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 };
        foe.accuracy = 0;
        foe.evasion = 0;
        event('action', `${name(target)}'s stat changes are reset.`);
      }
      break;
    case 'Rapid Spin':
      if (actual > 0 && hp(side) > 0) {
        const field = fieldOf(b, side), gone: string[] = [];
        for (const [key, label] of [['isSR', 'Stealth Rock'], ['spikes', 'Spikes'], ['toxicSpikes', 'Toxic Spikes'], ['isStickyWeb', 'Sticky Web'], ['isSeeded', 'Leech Seed']] as const)
          if (field[key]) {
            field[key] = key === 'spikes' || key === 'toxicSpikes' ? 0 : false;
            gone.push(label);
          }
        if (user.trappingTurnsRemaining) {
          gone.push(user.trappingMove || 'the binding');
          for (const k of ['trappingTurnsRemaining', 'trappingMove', 'trappedBy', 'trappingUnsure'] as const) delete user[k];
        }
        if (gone.length) event('action', `${name(side)}'s Rapid Spin clears ${gone.join(', ')}.`);
      }
      break;
    case 'Steel Roller':
      if (actual > 0 && b.terrain) {
        const was = b.terrain;
        b.terrain = '';
        const { terrain: _, ...rest } = b.effectTurns ?? {};
        b.effectTurns = rest;
        event('action', `Steel Roller ends the ${was} Terrain (even a permanent one in Run & Bun).`);
      }
      break;
    case 'Throat Chop':
      if (reached && hp(target) > 0 && !sheer && !shielded) {
        foe.throatChopTurns = 2;
        event('action', `${name(target)} can't use sound moves this turn and next (Throat Chop).`);
      }
      break;
    case 'Jaw Lock':
      if (reached && hp(target) > 0 && hp(side) > 0) {
        const caught = [user, foe].filter((m) => !typesOf(b, m).includes('Ghost'));
        if (caught.length === 2 && !((user.volatileStatus ?? 0) & ESCAPE_BIT) && !((foe.volatileStatus ?? 0) & ESCAPE_BIT)) {
          for (const m of caught) m.volatileStatus = ((m.volatileStatus ?? 0) | ESCAPE_BIT) >>> 0;
          event('action', `Neither ${name(side)} nor ${name(target)} can switch out while both stay in (Jaw Lock).`);
        }
      }
      break;
    case 'Burning Jealousy':
      if (reached && hp(target) > 0 && !sheer && !shielded && foe.statsRose) {
        const why = statusBlocked(b, user, foe, 'brn', a.move);
        if (!why) event('action', inflict(foe, 'brn', user, b) + ' (its stats rose this turn).');
      }
      break;
    case 'Tri Attack':
      if (reached && hp(target) > 0 && !sheer && !shielded && !foe.status) {
        // The player may pick one of the three (each a third of the 20%, 40% with Serene Grace).
        const pick = a.assume?.triAttack;
        const why = pick && statusBlocked(b, user, foe, pick, a.move);
        if (pick && !why) event('action', `Tri Attack (chosen; ${user.ability === 'Serene Grace' ? 13 : 7}% chance) · ${inflict(foe, pick, user, b)}.`);
        else event('note', `${user.ability === 'Serene Grace' ? 40 : 20}% chance ${name(target)} gets burned, paralyzed or frozen (one of the three at random) · not assumed.`);
      }
      break;
    case 'Burn Up':
      // The user stops being a Fire type until it switches out (a pure Fire type becomes typeless).
      if (actual > 0 && hp(side) > 0) {
        const left = typesOf(b, user).filter((type: string) => type !== 'Fire');
        user.currentTypes = left.length ? left : ['???'];
        event('action', `${name(side)} burned itself out: it's no longer a Fire type.`);
      }
      break;
    case 'Relic Song':
      if (actual > 0 && !sheer && hp(side) > 0 && user.species.startsWith('Meloetta')) {
        const was = name(side);
        user.species = user.species === 'Meloetta' ? 'Meloetta-Pirouette' : 'Meloetta';
        delete user.battleStats;
        event('action', `${was} changes to its ${user.species === 'Meloetta' ? 'Aria' : 'Pirouette'} Forme.`);
      }
      break;
    case 'Natural Gift':
      // The berry is used up only when the move had an effect (expansion: jumpifmovehadnoeffect before removeitem).
      if (user.item && (actual > 0 || hit.intoSubstitute)) {
        event('action', `${name(side)}'s ${user.item} is used up by Natural Gift.`);
        user.previousItem = user.item;
        user.item = '';
      }
      break;
    case 'Fling': {
      const item = user.item;
      if (!item) break;
      user.previousItem = item;
      user.item = '';
      event('action', `${name(side)} flings its ${item}.`);
      if (!reached || hp(target) <= 0) break;
      const status = ({ 'Flame Orb': 'brn', 'Toxic Orb': 'tox', 'Poison Barb': 'psn', 'Light Ball': 'par' } as Record<string, string>)[item];
      if (status) {
        const why = statusBlocked(b, user, foe, status, a.move);
        event('action', why ? `${item}: no effect (${why}).` : inflict(foe, status, user, b) + '.');
      } else if (['King\'s Rock', 'Razor Fang'].includes(item)) {
        if (side === hit.first && !['Inner Focus'].includes(foe.ability)) {
          hit.flinched.add(target);
          event('action', `${name(target)} flinches (${item}).`);
        }
      } else if (item === 'White Herb') {
        const lowered = Object.entries(foe.boosts).filter(([, v]) => (v ?? 0) < 0);
        for (const [k] of lowered) (foe.boosts as any)[k] = 0;
        if (lowered.length) event('action', `${name(target)}'s lowered stats are restored (White Herb).`);
      } else if (item === 'Mental Herb') {
        event('note', `Mental Herb cures ${name(target)} of infatuation, Taunt, Encore, Torment, Disable and Heal Block · only infatuation and Taunt are simulated here.`);
        foe.volatileStatus = ((foe.volatileStatus ?? 0) & ~0xf0000) >>> 0;
        delete foe.tauntTurnsRemaining;
      } else if (isBerry(item)) {
        // The target gets the berry's effect, as if it ate it (not Unnerve-blocked, expansion FlingItem).
        const own = foe.item, ownPrevious = foe.previousItem, ownAte = foe.ateBerry;
        foe.item = item;
        const text = eatBerry(b, foe, undefined);
        foe.item = own;
        foe.previousItem = ownPrevious;
        foe.ateBerry = ownAte;
        if (text) event('action', `${name(target)} gets the ${item}'s effect: ${text}.`);
      }
      break;
    }
  }
  if (TRAP_ON_HIT.includes(a.move) && reached && hp(target) > 0 && !sheer && !shielded && hp(side) > 0) {
    if (typesOf(b, foe).includes('Ghost')) event('note', `${name(target)} can't be trapped: Ghost types can always switch out.`);
    else if (!((foe.volatileStatus ?? 0) & ESCAPE_BIT)) {
      foe.volatileStatus = ((foe.volatileStatus ?? 0) | ESCAPE_BIT) >>> 0;
      event('action', `${name(target)} can't switch out while ${name(side)} stays in (${a.move}).`);
    }
  }
  if (a.move === 'Secret Power' && reached && !sheer && !shielded)
    event('note', `30% chance of an extra effect that depends on where the battle is (paralysis on most ground) · not simulated.`);
}
