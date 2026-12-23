// Double battles: who is out in each of the four slots, and a view of the battle as one attacker
// against one target, so the singles damage and speed code can be used for every pairing.
import { battleSpeeds, damage, pokemon, type Battle, type Damage, type Mon } from './engine';

export type DSide = 'player' | 'foe';
export type Slot = { side: DSide; slot: 0 | 1; index: number; mon: Mon };

const list = (b: Battle, side: DSide) => (side === 'player' ? b.team : b.foes);
const alive = (m?: Mon) => !!m && m.hp > 0;

/** Index of the Pokémon in a slot (0: the first, 1: the second), or undefined when the slot is empty. */
export function slotIndex(b: Battle, side: DSide, slot: 0 | 1): number | undefined {
  if (slot === 0) {
    if (side === 'player' ? b.emptyPlayer : b.emptyFoe) return undefined;
    return side === 'player' ? b.active : b.opponent;
  }
  const i = side === 'player' ? b.active2 : b.opponent2;
  return i !== undefined && list(b, side)[i] ? i : undefined;
}

/** The Pokémon out, in slot order, both sides. Singles: one each. */
export function activeSlots(b: Battle): Slot[] {
  const out: Slot[] = [];
  for (const side of ['player', 'foe'] as DSide[])
    for (const slot of (b.doubles ? [0, 1] : [0]) as (0 | 1)[]) {
      const index = slotIndex(b, side, slot);
      if (index !== undefined) out.push({ side, slot, index, mon: list(b, side)[index] });
    }
  return out;
}

/** The first two Pokémon able to battle lead (the game sends out the first two of the party). */
export function withDefaultLeads(b: Battle): Battle {
  if (!b.doubles) return b;
  const second = (mons: Mon[], first: number) => {
    const i = mons.findIndex((m, k) => k !== first && alive(m));
    return i < 0 ? undefined : i;
  };
  return {
    ...b,
    active2: b.active2 ?? second(b.team, b.active),
    opponent2: b.opponent2 ?? second(b.foes, b.opponent),
  };
}

/** Puts a Pokémon into a slot; if it is already out in the other slot, the two swap. */
export function setSlot(b: Battle, side: DSide, slot: 0 | 1, index: number): Battle {
  const firstKey = side === 'player' ? 'active' : 'opponent', secondKey = side === 'player' ? 'active2' : 'opponent2';
  const first = b[firstKey], second = b[secondKey];
  if (slot === 0) return { ...b, [firstKey]: index, ...(second === index ? { [secondKey]: first } : {}) };
  return { ...b, [secondKey]: index, ...(first === index ? { [firstKey]: second ?? first } : {}) };
}

/** The battle seen as `attacker` (player or foe index) against `target`: what singles damage code reads. */
export function pairView(b: Battle, playerIndex: number, foeIndex: number): Battle {
  return { ...b, active: playerIndex, opponent: foeIndex, emptyPlayer: false, emptyFoe: false };
}

/** Speed of each Pokémon out (Tailwind, paralysis, boosts …), as the turn order uses it. */
export function slotSpeeds(b: Battle): { slot: Slot; speed: number }[] {
  const slots = activeSlots(b);
  return slots.map((s) => {
    const other = slots.find((o) => o.side !== s.side);
    if (!other) return { slot: s, speed: NaN };
    const view = s.side === 'player' ? pairView(b, s.index, other.index) : pairView(b, other.index, s.index);
    try {
      const [ps, fs] = battleSpeeds(view);
      return { slot: s, speed: s.side === 'player' ? ps : fs };
    } catch {
      return { slot: s, speed: NaN };
    }
  });
}

export type BoardCell = { target: Slot; best?: Damage & { name: string }; ko: string };
export type BoardRow = { attacker: Slot; speed: number; cells: BoardCell[] };

/** How many hits of a damage range it takes to KO the target from its current HP. */
function koText(r: Damage, hp: number): string {
  if (!r.max || hp <= 0) return '';
  const most = Math.ceil(hp / Math.max(1, r.max)), least = Math.ceil(hp / Math.max(1, r.min));
  const hits = (n: number) => (n === 1 ? 'OHKO' : `${n}HKO`);
  return most === least ? hits(most) : `${hits(most)}–${hits(least)}`;
}

/**
 * Every Pokémon out against each Pokémon out on the other side: its strongest move by highest roll
 * (spread moves already at 0.75× from the calculator), and its Speed. Rows are in Speed order, fastest first.
 */
export function doublesBoard(b: Battle, crit = false): BoardRow[] {
  const slots = activeSlots(b);
  const rows: BoardRow[] = [];
  for (const attacker of slots) {
    const targets = slots.filter((s) => s.side !== attacker.side);
    const cells: BoardCell[] = targets.map((target) => {
      const view = attacker.side === 'player' ? pairView(b, attacker.index, target.index) : pairView(b, target.index, attacker.index);
      let best: (Damage & { name: string }) | undefined;
      for (const name of attacker.mon.moves.filter(Boolean)) {
        let r: Damage;
        try {
          r = damage(view, attacker.side, name, crit);
        } catch {
          continue;
        }
        if (r.error || r.category === 'Status' || r.category === 'Manual' || !(r.max > 0)) continue;
        if (!best || r.max > best.max) best = { ...r, name };
      }
      return { target, best, ko: best ? koText(best, hpOf(view, target)) : '' };
    });
    const anyFoe = slots.find((s) => s.side !== attacker.side);
    const view = anyFoe
      ? attacker.side === 'player' ? pairView(b, attacker.index, anyFoe.index) : pairView(b, anyFoe.index, attacker.index)
      : b;
    let speed = NaN;
    try {
      const [ps, fs] = battleSpeeds(view);
      speed = attacker.side === 'player' ? ps : fs;
    } catch {}
    rows.push({ attacker, speed, cells });
  }
  return rows.sort((x, y) => (y.speed || 0) - (x.speed || 0));
}

function hpOf(view: Battle, target: Slot): number {
  // The target's current HP in points, as the damage numbers are.
  return pokemon(target.mon, view.mode).originalCurHP;
}
