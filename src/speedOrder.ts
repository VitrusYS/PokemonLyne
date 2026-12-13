// Who moves first between the two active Pokémon when both use moves of the same priority.
// Mirrors the Run & Bun order: "moves last" items and Stall beat speed (also under Trick Room),
// then speed decides, reversed by Trick Room. Chance effects (Quick Claw …) only add a note.
import { battleSpeeds, type Battle, type Mon } from './engine';
import { priorityFor } from './turns';

export type Side = 'player' | 'foe';
export type SpeedOrder = {
  first: Side | 'tie';
  player: number;
  foe: number;
  trickRoom: boolean;
  /** Short notes on things that can change the order this turn. */
  notes: string[];
};

const itemWorks = (m: Mon, name: string) => m.item === name && m.ability !== 'Klutz' && !m.itemSuppressed;
const movesLast = (m: Mon) =>
  itemWorks(m, 'Lagging Tail') || itemWorks(m, 'Full Incense') || m.ability === 'Stall';

export function speedOrder(b: Battle): SpeedOrder | null {
  if (b.emptyPlayer || b.emptyFoe) return null;
  const mons: Record<Side, Mon | undefined> = { player: b.team[b.active], foe: b.foes[b.opponent] };
  if (!mons.player || !mons.foe) return null;
  const [player, foe] = battleSpeeds(b);
  if (!Number.isFinite(player) || !Number.isFinite(foe)) return null;
  const trickRoom = !!b.trickRoom;
  const notes: string[] = [];
  const name = (m: Mon) => m.nickname || m.species;
  let first: SpeedOrder['first'] = player === foe ? 'tie' : player > foe !== trickRoom ? 'player' : 'foe';
  const last = { player: movesLast(mons.player), foe: movesLast(mons.foe) };
  if (last.player !== last.foe) {
    const slow = last.player ? mons.player : mons.foe;
    first = last.player ? 'foe' : 'player';
    notes.push(`${name(slow)} moves last (${slow.ability === 'Stall' ? 'Stall' : slow.item})`);
  }
  for (const m of [mons.player, mons.foe]) {
    if (itemWorks(m, 'Quick Claw')) notes.push(`${name(m)}'s Quick Claw: 20% to move first`);
    if (m.ability === 'Quick Draw') notes.push(`${name(m)}'s Quick Draw: 30% to move first`);
    const custapAt = m.ability === 'Gluttony' ? 50 : 25;
    if (itemWorks(m, 'Custap Berry') && m.hp <= custapAt) notes.push(`${name(m)}'s Custap Berry: moves first once`);
    // The game doesn't show whether Unburden is on; planned turns set it when the item is lost.
    if (b.liveInfo && m.ability === 'Unburden' && !m.item && !m.abilityOn)
      notes.push(`${name(m)}'s Unburden: Speed doubles if it lost its item this battle`);
  }
  return { first, player, foe, trickRoom, notes };
}

/** Priority bracket of a move for this side's active Pokémon; 0 when the move is unknown. */
export function movePriority(b: Battle, side: Side, move: string): number {
  const m = side === 'player' ? b.team[b.active] : b.foes[b.opponent];
  if (!m || !move) return 0;
  try {
    return priorityFor(b, m, move);
  } catch {
    return 0;
  }
}
