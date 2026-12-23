// Moves that decide who stays in and who faints: Destiny Bond, Grudge, Perish Song, Mean Look/Block/
// Spider Web, Healing Wish and Lunar Dance. Destiny Bond and the escape block use the game's own
// status2 bits, so a bond or trap read from Live works in planned turns too.
import { type Battle, type Mon, pokemon } from './engine';
import ppData from './data/move-pp.json';
import { RNB_RULES } from './rnbRules';
import { grounded } from './battleEffects';

/** Base PP; PP Ups can't be seen, so restored PP never drops below what the Pokémon has. */
const basePp = (move: string) => (ppData as Record<string, number>)[move.toLowerCase().replace(/[^a-z0-9]/g, '')] ?? 0;

export const DESTINY_BOND_BIT = 1 << 25;
export const ESCAPE_BIT = 1 << 26;
type Side = 'player' | 'foe';
const name = (m: Mon) => m.nickname || m.species;
const has = (m: Mon, bit: number) => !!((m.volatileStatus ?? 0) & bit);
const set = (m: Mon, bit: number, on: boolean) => {
  m.volatileStatus = (on ? (m.volatileStatus ?? 0) | bit : (m.volatileStatus ?? 0) & ~bit) >>> 0;
};
const held = (m: Mon, item: string) => m.item === item && !m.itemSuppressed && m.ability !== 'Klutz';

export function faintMoveAction(b: Battle, side: Side, move: string): string[] | undefined {
  const own = side === 'player' ? b.team[b.active] : b.foes[b.opponent];
  const target = side === 'player' ? b.foes[b.opponent] : b.team[b.active];
  const ownSide = side === 'player' ? 'playerSide' : 'foeSide';
  switch (move) {
    case 'Destiny Bond':
      // From Gen 7 on it fails when used twice in a row; Run & Bun lets it repeat (Move Changes).
      if (own.previousMove === 'Destiny Bond' && !(b.mode === 'rnb' && RNB_RULES.destinyBondRepeats)) return ['Destiny Bond failed: it fails twice in a row'];
      set(own, DESTINY_BOND_BIT, true);
      return [`${name(own)}: Destiny Bond · if a move knocks it out before it moves again, the attacker faints too`];
    case 'Perish Song': {
      const hit = [own, target].filter((m) => m.perishCount === undefined && (m === own || m.ability !== 'Soundproof'));
      if (!hit.length) return ['Perish Song failed: both already hear it'];
      for (const m of hit) m.perishCount = 3;
      const spared = target.ability === 'Soundproof' ? ` · ${name(target)}: Soundproof` : '';
      return [`Perish Song: ${hit.map(name).join(' and ')} faint${hit.length === 1 ? 's' : ''} after three more turns unless switched out${spared}`];
    }
    case 'Grudge':
      own.grudge = true;
      return [`${name(own)}: Grudge · a move that knocks it out before it moves again loses all its PP`];
    case 'Mean Look':
    case 'Block':
    case 'Spider Web': {
      if (has(target, ESCAPE_BIT)) return [`${move} failed: ${name(target)} already can't escape`];
      if ((pokemon(target, b.mode).types as string[]).includes('Ghost')) return [`${move} failed: Ghost types can't be trapped`];
      set(target, ESCAPE_BIT, true);
      return [`${name(target)} can't switch out while ${name(own)} stays in`];
    }
    case 'Healing Wish':
    case 'Lunar Dance': {
      const party = side === 'player' ? b.team : b.foes;
      const index = side === 'player' ? b.active : b.opponent;
      if (!party.some((m, i) => i !== index && m.hp > 0)) return [`${move} failed: no Pokémon left to switch in`];
      b[ownSide].healingWish = move;
      return [`${move}: the next Pokémon to come in that needs it is fully healed`];
    }
  }
  return undefined;
}

/** Text that means the move failed, so a self-fainting move (Healing Wish) doesn't faint its user. */
export const faintMoveFailed = (text: string) => /^(Healing Wish|Lunar Dance) failed/.test(text);

/** The bond ends as soon as its user moves again. */
export function endBond(m: Mon) {
  if (has(m, DESTINY_BOND_BIT)) set(m, DESTINY_BOND_BIT, false);
  delete m.grudge;
}
/** Grudge: the move that knocked `victim` out loses all its PP. Returns the text, or '' when nothing happens. */
export function grudgeTriggers(victim: Mon, attacker: Mon, move: string): string {
  if (victim === attacker || !victim.grudge) return '';
  const slot = attacker.moves.indexOf(move);
  if (slot < 0 || !attacker.pp) return '';
  attacker.pp[slot] = 0;
  return `${name(attacker)}'s ${move} lost all its PP · Grudge`;
}
/** After a move knocked `victim` out: whether its Destiny Bond takes the attacker down. */
export const bondTriggers = (victim: Mon, attacker: Mon) => victim !== attacker && has(victim, DESTINY_BOND_BIT);

/** Escape block from Mean Look and friends: Ghost types and Shed Shell get away. */
export function escapeBlocked(b: Battle, m: Mon): boolean {
  return has(m, ESCAPE_BIT) && !(pokemon(m, b.mode).types as string[]).includes('Ghost') && !held(m, 'Shed Shell');
}
/**
 * Run & Bun's permanent Magma Storm (Magma Hideout, Groudon's room) on the player's side: it binds like
 * Magma Storm, so Ghost types and Shed Shell still switch out (expansion CanBattlerEscape).
 */
export function fieldBound(b: Battle, side: 'player' | 'foe', m: Mon): boolean {
  return side === 'player' && !!b.playerMagmaStorm;
}
export function fieldTrapped(b: Battle, side: 'player' | 'foe', m: Mon): boolean {
  return fieldBound(b, side, m) && !(pokemon(m, b.mode).types as string[]).includes('Ghost') && !held(m, 'Shed Shell');
}
/**
 * Shadow Tag, Arena Trap (grounded targets) and Magnet Pull (Steel types) keep the other side from switching
 * out; Ghost types (Gen 6+) and Shed Shell escape (expansion IsAbilityPreventingEscape / CanBattlerEscape).
 */
export function trappingAbility(b: Battle, m: Mon, opponent: Mon | undefined): string {
  if (!opponent || held(m, 'Shed Shell')) return '';
  const types = pokemon(m, b.mode).types as string[];
  if (types.includes('Ghost')) return '';
  if (opponent.ability === 'Shadow Tag' && m.ability !== 'Shadow Tag') return 'Shadow Tag';
  if (opponent.ability === 'Arena Trap' && grounded(b, m)) return 'Arena Trap';
  if (opponent.ability === 'Magnet Pull' && types.includes('Steel')) return 'Magnet Pull';
  return '';
}
/** The trapper left: whoever it held can switch again. */
export function releaseEscape(m: Mon | undefined) {
  if (m && has(m, ESCAPE_BIT)) set(m, ESCAPE_BIT, false);
  if (m) delete m.octolocked;
}

/**
 * Healing Wish and Lunar Dance waiting on a side: the Pokémon coming in gets full HP and loses its
 * status (Lunar Dance also restores PP). From Gen 8 on the wish waits for one that is hurt or statused.
 */
export function healingWishEntry(b: Battle, side: Side, m: Mon, maxHp: number, hp: number): { hp: number; text?: string } {
  const field = side === 'player' ? b.playerSide : b.foeSide;
  const move = field.healingWish as string | undefined;
  if (!move) return { hp };
  if (hp >= maxHp && !m.status) return { hp };
  delete field.healingWish;
  m.status = '';
  delete m.toxicCounter;
  delete m.sleepTurnsElapsed;
  delete m.sleepTurnsRemaining;
  if (move === 'Lunar Dance' && m.pp) m.pp = m.pp.map((n, i) => Math.max(n, m.moves[i] ? basePp(m.moves[i]) : 0));
  return { hp: maxHp, text: `${move}: fully healed${move === 'Lunar Dance' ? ' with full PP' : ''}` };
}
