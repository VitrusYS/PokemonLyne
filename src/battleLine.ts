// Layout and comparison helpers for the battle line: recorded turns on top, planned turns below,
// each planned branch starting in the column after the turn it branches from.
import { pokemon, type Battle } from './engine';

type LineNode = { id: string; parent?: string; battle: Battle };
export type Lane = { parent: string; column: number; nodes: LineNode[] };

/** Groups planned nodes by parent and gives each group the column after its parent. */
export function planLanes(observed: LineNode[], planned: LineNode[]): Lane[] {
  const column = new Map<string, number>(observed.map((n, i) => [n.id, i]));
  const groups = new Map<string, LineNode[]>();
  for (const node of planned) groups.set(node.parent || 'start', [...(groups.get(node.parent || 'start') ?? []), node]);
  const lanes: Lane[] = [];
  const placed = new Set<string>();
  // Parents may themselves be planned nodes: place lanes once their parent has a column.
  for (let pass = 0; pass < planned.length + 1 && placed.size < groups.size; pass++)
    for (const [parent, nodes] of groups) {
      if (placed.has(parent)) continue;
      const base = parent === 'start' ? -1 : column.get(parent);
      if (base === undefined) continue;
      placed.add(parent);
      lanes.push({ parent, column: base + 1, nodes });
      nodes.forEach((n) => column.set(n.id, base + 1));
    }
  // Orphans (parent no longer present) start at the beginning instead of disappearing.
  for (const [parent, nodes] of groups) if (!placed.has(parent)) lanes.push({ parent, column: 0, nodes });
  return lanes.sort((a, b) => a.column - b.column);
}

const hpOf = (b: Battle, side: 'player' | 'foe') => {
  const m = side === 'player' ? b.team[b.active] : b.foes[b.opponent];
  try {
    return m ? { species: m.species, hp: pokemon(m, b.mode).originalCurHP as number, max: pokemon(m, b.mode).maxHP() as number } : undefined;
  } catch {
    return undefined;
  }
};
/** Did the recorded turn after the parent end the way this plan said? Same Pokémon, HP within 5%. */
export function planOutcome(plan: LineNode, observed: LineNode[]): 'happened' | 'different' | undefined {
  const at = observed.findIndex((n) => n.id === plan.parent);
  const actual = at >= 0 ? observed[at + 1] : undefined;
  if (!actual) return undefined;
  for (const side of ['player', 'foe'] as const) {
    const p = hpOf(plan.battle, side), a = hpOf(actual.battle, side);
    if (!p || !a || p.species !== a.species || Math.abs(p.hp - a.hp) > Math.max(1, a.max * 0.05)) return 'different';
  }
  return 'happened';
}
