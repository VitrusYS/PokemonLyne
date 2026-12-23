// Planned battle lines: the turns a player plans under a fight, kept per trainer (or wild/free key).
// Pure helpers for describing, editing, removing and sharing them.
import type { Battle } from './engine';
import { moveEffects } from './moveEffects';
import { statName } from './statusActions';
import type { TurnAction } from './turns';

export type LineTag = 'main' | 'risk';
export type PlanNode = {
  id: string;
  parent?: string;
  battle: Battle;
  events?: string[];
  /** Short description of the actions this turn was planned from. */
  plan?: { player: string; foe: string };
  title?: string;
  note?: string;
  tag?: LineTag;
};

const outcomeText: Record<string, string> = { min: 'lowest roll', mid: 'middle roll', max: 'highest roll', miss: 'misses', skip: 'no action' };
/** "Leaf Blade (crit, roll 7/16)", "Switch to Linoone". */
export function describeAction(battle: Battle, side: 'player' | 'foe', action: TurnAction, rolls?: number): string {
  if (action.outcome === 'switch') {
    const mon = (side === 'player' ? battle.team : battle.foes)[action.switchIndex ?? -1];
    // Onto Sticky Web with an Eject Pack: it switches straight out again.
    const packed = (side === 'player' ? battle.team : battle.foes)[action.ejectPackIndex ?? -1];
    return `Switch to ${mon?.nickname || mon?.species || '?'}${packed ? `, Eject Pack brings in ${packed.nickname || packed.species}` : ''}`;
  }
  const details = [
    action.critical && 'crit',
    action.protect === 'fails' && 'fails',
    action.rollIndex !== undefined
      ? `roll ${action.rollIndex + 1}${rolls ? '/' + rolls : ''}`
      : moveEffects(action.move)?.category === 'Status' && ['min', 'mid', 'max'].includes(action.outcome)
        ? ''
        : outcomeText[action.outcome],
  ].filter(Boolean);
  const move = action.calledMove
    ? `${action.move} → ${action.calledMove}`
    : action.raisedStat
      ? `${action.move} → ${statName(action.raisedStat).replace(/^./, (c) => c.toUpperCase())}`
      : action.move;
  const own = (side === 'player' ? battle.team : battle.foes)[action.switchIndex ?? -1];
  /** What switched the Pokémon hit out: its Eject Button, or Emergency Exit / Wimp Out. */
  const ejectReason = (b: typeof battle, s: typeof side) => {
    const hit = s === 'player' ? b.foes[b.opponent] : b.team[b.active];
    return hit?.item === 'Eject Button' ? 'Eject Button' : ['Emergency Exit', 'Wimp Out'].includes(hit?.ability ?? '') ? hit!.ability : 'Eject Button';
  };
  const dragged = (side === 'player' ? battle.foes : battle.team)[action.forcedIndex ?? -1];
  const ejectedIn = (side === 'player' ? battle.foes : battle.team)[action.ejectIndex ?? -1];
  const carded = (side === 'player' ? battle.team : battle.foes)[action.redCardIndex ?? -1];
  const packed = (side === 'player' ? battle.team : battle.foes)[action.ejectPackIndex ?? -1];
  const then = carded ? `, Red Card brings in ${carded.nickname || carded.species}`
    : (own ? `, then ${own.nickname || own.species}` : dragged ? `, drags in ${dragged.nickname || dragged.species}` : '')
    + (ejectedIn ? `, ${ejectReason(battle, side)} brings in ${ejectedIn.nickname || ejectedIn.species}` : '')
    + (packed ? `, Eject Pack brings in ${packed.nickname || packed.species}` : '');
  return `${move}${details.length ? ` (${details.join(', ')})` : ''}${then}`;
}

/** Ids of a node and every planned turn that follows from it. */
export function branchIds(nodes: PlanNode[], id: string): Set<string> {
  const ids = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const n of nodes) if (n.parent && ids.has(n.parent) && !ids.has(n.id)) ids.add(n.id), (grew = true);
  }
  return ids;
}
export const removeBranch = (nodes: PlanNode[], id: string) => {
  const ids = branchIds(nodes, id);
  return nodes.filter((n) => !ids.has(n.id));
};
export const patchNode = (nodes: PlanNode[], id: string, patch: Partial<Pick<PlanNode, 'title' | 'note' | 'tag'>>) =>
  nodes.map((n) => (n.id === id ? { ...n, ...patch } : n));

// ---- Sharing a line as text ----
const FORMAT = 'pokemon-lyne-line';
const toBase64 = (text: string) => btoa(String.fromCharCode(...new TextEncoder().encode(text)));
const fromBase64 = (b64: string) => new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));

/** A copyable string with the line's planned turns. Game links and recorded turns are left out. */
export function exportLine(name: string, nodes: PlanNode[]): string {
  const clean = nodes.map(({ battle, ...n }) => ({ ...n, battle: { ...battle, liveInfo: undefined } }));
  return 'LYNE1:' + toBase64(JSON.stringify({ format: FORMAT, version: 1, name, nodes: clean }));
}
/** Reads a shared line. Every turn gets a fresh id so it never collides with existing turns. */
export function importLine(text: string, newId: () => string): { name: string; nodes: PlanNode[] } {
  const raw = text.trim();
  let value: any;
  try {
    value = JSON.parse(fromBase64(raw.replace(/^LYNE1:/, '')));
  } catch {
    throw new Error('This is not a Pokémon Lyne line.');
  }
  if (value?.format !== FORMAT || value.version !== 1 || !Array.isArray(value.nodes)) throw new Error('This is not a Pokémon Lyne line.');
  for (const n of value.nodes)
    if (typeof n?.id !== 'string' || !n.battle || !Array.isArray(n.battle.team) || !Array.isArray(n.battle.foes))
      throw new Error('This line is damaged and cannot be imported.');
  const ids = new Map<string, string>(value.nodes.map((n: PlanNode) => [n.id, newId()]));
  const nodes = value.nodes.map((n: PlanNode) => ({
    ...n,
    id: ids.get(n.id)!,
    // Parents outside the shared line (recorded turns of someone else's fight) become line starts.
    parent: n.parent && ids.has(n.parent) ? ids.get(n.parent) : 'start',
  }));
  return { name: typeof value.name === 'string' ? value.name : 'Shared line', nodes };
}
