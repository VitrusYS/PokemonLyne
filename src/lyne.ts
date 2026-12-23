// A lyne is one fight plan: a start node (trainer + the team as planned) and the tree of turns
// that follows. Lynes live in a profile's library and are loaded into attempts. Every lyne keeps
// its own team, so two lynes against the same trainer can use different Pokémon.
// All functions are pure.
import type { Battle } from './engine';
import { branchIds, importLine, type PlanNode } from './lines';
import { switchEntry } from './battleEffects';
import { enterField, turnTools } from './turnSteps';
import type { TurnEvent } from './turns';
import { restartLeads } from './rnbFields';
import { benchOf } from './switchMoves';

export type Pos = { x: number; y: number };
export type Annotation = {
  id: string;
  kind: 'note' | 'text' | 'image';
  pos: Pos;
  size?: { w: number; h: number };
  text?: string;
  /** Picture: a file name in the picture folder, or "cache:<id>" for one kept inside the app. */
  file?: string;
  /** A web link to the picture, used instead of `file`. */
  url?: string;
};
/** `parent: 'start'` = the first turn after the start node. */
export type LyneNode = PlanNode & { pos?: Pos };
export type Lyne = {
  id: string;
  name: string;
  trainerId?: string;
  createdAt: number;
  updatedAt: number;
  /** Recorded fights shown as lynes; they can be looked at and branched from, not edited. */
  readOnly?: boolean;
  /** Id of the recorded fight this read-only lyne shows. */
  recordedFrom?: string;
  start: { battle: Battle; pos: Pos };
  nodes: LyneNode[];
  annotations: Annotation[];
};

export const START = 'start';
const STEP_X = 380, STEP_Y = 230;

export function createLyne(o: { id: string; name: string; trainerId?: string; battle: Battle; pos: Pos; now: number }): Lyne {
  return { id: o.id, name: o.name, trainerId: o.trainerId, createdAt: o.now, updatedAt: o.now, start: { battle: o.battle, pos: o.pos }, nodes: [], annotations: [] };
}

const posOf = (lyne: Lyne, id: string | undefined): Pos | undefined =>
  !id || id === START ? lyne.start.pos : lyne.nodes.find((n) => n.id === id)?.pos;

/** The spot right of a parent, below any child it already has. */
function nextSpot(lyne: Lyne, nodes: LyneNode[], parentId: string | undefined): Pos {
  const parent = posOf({ ...lyne, nodes }, parentId) ?? lyne.start.pos;
  const siblings = nodes.filter((n) => (n.parent ?? START) === (parentId ?? START) && n.pos);
  const lowest = siblings.reduce((y, n) => Math.max(y, n.pos!.y), -Infinity);
  return { x: parent.x + STEP_X, y: siblings.length ? lowest + STEP_Y : parent.y };
}
/** Places turns without a position right of their parent, below any sibling already there. */
function place(lyne: Lyne, nodes: LyneNode[]): LyneNode[] {
  const out = [...lyne.nodes];
  for (const node of nodes) out.push({ ...node, pos: node.pos ?? nextSpot(lyne, out, node.parent) });
  return out;
}
/** Where the next child (or the next `count` children) of a node will go: used for ghost turns. */
export function childPos(lyne: Lyne, parentId: string): Pos;
export function childPos(lyne: Lyne, parentId: string, count: number): Pos[];
export function childPos(lyne: Lyne, parentId: string, count?: number): Pos | Pos[] {
  const placed = place(lyne, Array.from({ length: count ?? 1 }, (_, i) => ({ id: '\u0000ghost' + i, parent: parentId, battle: lyne.start.battle })));
  const spots = placed.slice(lyne.nodes.length).map((n) => n.pos!);
  return count === undefined ? spots[0] : spots;
}

export const addTurns = (lyne: Lyne, turns: LyneNode[], now: number): Lyne => ({ ...lyne, nodes: place(lyne, turns), updatedAt: now });

export function moveItem(lyne: Lyne, id: string, pos: Pos, now: number): Lyne {
  if (id === START) return { ...lyne, start: { ...lyne.start, pos }, updatedAt: now };
  if (lyne.nodes.some((n) => n.id === id)) return { ...lyne, nodes: lyne.nodes.map((n) => (n.id === id ? { ...n, pos } : n)), updatedAt: now };
  if (lyne.annotations.some((a) => a.id === id))
    return { ...lyne, annotations: lyne.annotations.map((a) => (a.id === id ? { ...a, pos } : a)), updatedAt: now };
  return lyne;
}

export function removeTurns(lyne: Lyne, id: string, now: number): Lyne {
  const ids = branchIds(lyne.nodes, id);
  return { ...lyne, nodes: lyne.nodes.filter((n) => !ids.has(n.id)), updatedAt: now };
}
export const patchTurn = (lyne: Lyne, id: string, patch: Partial<Pick<LyneNode, 'title' | 'note' | 'tag'>>, now: number): Lyne => ({
  ...lyne,
  nodes: lyne.nodes.map((n) => (n.id === id ? { ...n, ...patch } : n)),
  updatedAt: now,
});
export function upsertAnnotation(lyne: Lyne, a: Annotation, now: number): Lyne {
  const exists = lyne.annotations.some((x) => x.id === a.id);
  return { ...lyne, annotations: exists ? lyne.annotations.map((x) => (x.id === a.id ? a : x)) : [...lyne.annotations, a], updatedAt: now };
}
export const removeAnnotation = (lyne: Lyne, id: string, now: number): Lyne => ({
  ...lyne,
  annotations: lyne.annotations.filter((a) => a.id !== id),
  updatedAt: now,
});

export const snap = (pos: Pos, grid: number, on: boolean): Pos =>
  on ? { x: Math.round(pos.x / grid) * grid, y: Math.round(pos.y / grid) * grid } : pos;

/** Turns whose parent is not part of the lyne (recorded turns, deleted turns) hang off the start. */
function attachOrphans(nodes: LyneNode[]): LyneNode[] {
  const ids = new Set(nodes.map((n) => n.id));
  return nodes.map((n) => (n.parent && ids.has(n.parent) ? n : { ...n, parent: START }));
}

/** Older runs kept plans per trainer in `run.lines`; each becomes one lyne. */
export function linesToLynes(
  run: { lines: Record<string, PlanNode[]>; lineNames?: Record<string, string> },
  o: { battleFor: (key: string, nodes: PlanNode[]) => Battle; nameFor: (key: string) => string; trainerIdFor: (key: string) => string | undefined; newId: () => string; now: number },
): Lyne[] {
  return Object.entries(run.lines ?? {})
    .filter(([, nodes]) => nodes?.length)
    .map(([key, nodes]) => {
      const lyne = createLyne({ id: o.newId(), name: run.lineNames?.[key] || o.nameFor(key), trainerId: o.trainerIdFor(key), battle: o.battleFor(key, nodes), pos: { x: 0, y: 0 }, now: o.now });
      return addTurns(lyne, attachOrphans(nodes.map(({ pos, ...n }: any) => n)), o.now);
    });
}

// ---- Sharing ----
const FORMAT = 'pokemon-lyne-lyne', LIBRARY = 'pokemon-lyne-library';
const NOT_LYNE = 'This is not a Pokémon Lyne line.';
const toBase64 = (text: string) => {
  const bytes = new TextEncoder().encode(text);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
const fromBase64 = (b64: string) => new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
const noLive = (b: Battle): Battle => {
  const { liveInfo, box, ...rest } = b as any;
  return { ...rest, liveInfo: undefined, box: box ?? undefined };
};
const clean = (l: Lyne): Lyne => ({
  ...l,
  readOnly: undefined,
  start: { ...l.start, battle: noLive(l.start.battle) },
  nodes: l.nodes.map((n) => ({ ...n, battle: noLive(n.battle) })),
});

export const exportLyne = (lyne: Lyne) => 'LYNE2:' + toBase64(JSON.stringify({ format: FORMAT, version: 2, lyne: clean(lyne) }));

type ImportOptions = { newId: () => string; now: number; takenNames: Set<string> };
function validLyne(l: any): l is Lyne {
  return l && typeof l.name === 'string' && l.start?.battle && Array.isArray(l.start.battle.team) && Array.isArray(l.nodes) &&
    l.nodes.every((n: any) => typeof n?.id === 'string' && Array.isArray(n.battle?.team) && Array.isArray(n.battle?.foes));
}
/** Fresh ids for the lyne and its turns, a free name, no recorded/read-only flag. */
function adopt(l: Lyne, o: ImportOptions): Lyne {
  const ids = new Map(l.nodes.map((n) => [n.id, o.newId()]));
  const name = o.takenNames.has(l.name) ? l.name + ' (imported)' : l.name;
  o.takenNames.add(name);
  return {
    ...clean(l),
    id: o.newId(),
    name,
    createdAt: o.now,
    updatedAt: o.now,
    annotations: (l.annotations ?? []).map((a) => ({ ...a, id: o.newId() })),
    start: { pos: l.start.pos ?? { x: 0, y: 0 }, battle: noLive(l.start.battle) },
    nodes: l.nodes.map((n) => ({ ...n, battle: noLive(n.battle), id: ids.get(n.id)!, parent: n.parent && ids.has(n.parent) ? ids.get(n.parent) : START })),
  };
}

export function importLyne(text: string, o: ImportOptions): Lyne {
  const raw = text.trim();
  if (raw.startsWith('LYNE1:')) {
    const line = importLine(raw, o.newId);
    const lyne = createLyne({ id: o.newId(), name: line.name, battle: line.nodes[0]?.battle, pos: { x: 0, y: 0 }, now: o.now });
    if (!lyne.start.battle) throw new Error(NOT_LYNE);
    return adopt(addTurns(lyne, line.nodes, o.now), o);
  }
  let value: any;
  try {
    value = JSON.parse(fromBase64(raw.replace(/^LYNE2:/, '')));
  } catch {
    throw new Error(NOT_LYNE);
  }
  if (value?.format !== FORMAT || value.version !== 2) throw new Error(NOT_LYNE);
  if (!validLyne(value.lyne)) throw new Error('This line is damaged and cannot be imported.');
  return adopt(value.lyne, o);
}

export const exportLibrary = (lynes: Lyne[]) => JSON.stringify({ format: LIBRARY, version: 1, lynes: lynes.map(clean) });
export function importLibrary(text: string, o: ImportOptions): Lyne[] {
  let value: any;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error('This is not a Pokémon Lyne library.');
  }
  if (value?.format !== LIBRARY || !Array.isArray(value.lynes)) throw new Error('This is not a Pokémon Lyne library.');
  return value.lynes.filter(validLyne).map((l: Lyne) => adopt(l, o));
}

/** Trainer picker order: not yet beaten from the current progress on, then skipped ones, then beaten ones. */
export function upcomingTrainers<T extends { id: string }>(run: { cursor: number; wins: Record<string, number> }, trainers: T[]): T[] {
  const beaten = (t: T) => !!run.wins?.[t.id];
  const ahead = trainers.slice(run.cursor), behind = trainers.slice(0, run.cursor);
  return [...ahead.filter((t) => !beaten(t)), ...behind.filter((t) => !beaten(t)), ...trainers.filter(beaten)];
}

/** Moves a whole lyne (start, turns, notes) by an offset. */
export function shiftLyne(lyne: Lyne, dx: number, dy: number): Lyne {
  const by = (p: Pos | undefined) => (p ? { x: p.x + dx, y: p.y + dy } : p);
  return { ...lyne, start: { ...lyne.start, pos: by(lyne.start.pos)! }, nodes: lyne.nodes.map((n) => ({ ...n, pos: by(n.pos) })), annotations: lyne.annotations.map((a) => ({ ...a, pos: by(a.pos)! })) };
}
/** Where the next new lyne starts: below everything on the canvas. */
export function freeSpot(lynes: Lyne[], gap = 320): Pos {
  const ys = lynes.flatMap((l) => [l.start.pos.y, ...l.nodes.map((n) => n.pos?.y ?? l.start.pos.y), ...l.annotations.map((a) => a.pos.y + (a.size?.h ?? 0))]);
  return { x: 0, y: ys.length ? Math.max(...ys) + gap : 0 };
}

// ---- Editing states ----
export const nodeBattle = (lyne: Lyne, nodeId: string): Battle =>
  nodeId === START ? lyne.start.battle : lyne.nodes.find((n) => n.id === nodeId)?.battle ?? lyne.start.battle;
export function setNodeBattle(lyne: Lyne, nodeId: string, battle: Battle, now: number): Lyne {
  if (nodeId === START) return { ...lyne, start: { ...lyne.start, battle }, updatedAt: now };
  return { ...lyne, nodes: lyne.nodes.map((n) => (n.id === nodeId ? { ...n, battle } : n)), updatedAt: now };
}
/** Set-up of a Pokémon that belongs to the team (kept between turns), not its battle state. */
export const TEAM_FIELDS = ['item', 'moves', 'ability', 'nature', 'level'] as const;
export type TeamField = (typeof TEAM_FIELDS)[number];
export function teamChanges(before: any, after: any): TeamField[] {
  if (!before || !after) return [];
  return TEAM_FIELDS.filter((k) => JSON.stringify(before[k] ?? '') !== JSON.stringify(after[k] ?? ''));
}
/** Writes team set-up changes of one Pokémon into the lyne's start team, box and every turn. */
export function applyToTeam(lyne: Lyne, monId: string, patch: Partial<Record<TeamField, any>>, now: number): Lyne {
  const fix = (b: Battle): Battle => {
    const map = (list?: any[]) => list?.map((m) => (m.id === monId ? { ...m, ...patch, battleStats: undefined } : m));
    return { ...b, team: map(b.team)!, ...(b.box ? { box: map(b.box) } : {}) };
  };
  return { ...lyne, start: { ...lyne.start, battle: fix(lyne.start.battle) }, nodes: lyne.nodes.map((n) => ({ ...n, battle: fix(n.battle) })), updatedAt: now };
}

/** Shows a recorded fight on the canvas. Each recorded turn is the state after that turn. */
export function recordedToLyne(
  rec: { id: string; battle: Battle; events?: string[] }[],
  o: { id: string; name: string; trainerId?: string; pos: Pos; now: number },
): Lyne {
  const lyne = createLyne({ id: o.id, name: o.name, trainerId: o.trainerId, battle: rec[0].battle, pos: o.pos, now: o.now });
  const turns = rec.slice(1).map((r, i) => ({
    id: r.id,
    parent: i ? rec[i].id : START,
    battle: r.battle,
    title: `Turn ${rec[i].battle.turn ?? i + 1}`,
    ...(r.events?.length ? { note: r.events.join('\n') } : {}),
  }));
  return { ...addTurns(lyne, turns, o.now), readOnly: true, recordedFrom: rec[0].id };
}

/**
 * Choose which Pokémon is out on a side. A fainted one can't be chosen. When the slot is empty
 * after a faint, the newcomer enters properly (entry hazards and effects); otherwise this just
 * changes who is out, like picking the lead on a start node.
 */
/** The replacement's switch-in abilities (Intimidate, weather, Trace, …) on the battle where it is the one out. */
function entered(next: Battle, side: 'player' | 'foe'): Battle {
  const events: TurnEvent[] = [];
  enterField(next, turnTools(() => next, events), [], side);
  // An Eject Pack holder sent in onto Sticky Web switches straight out again: its slot waits for another pick.
  const m = side === 'player' ? next.team[next.active] : next.foes[next.opponent];
  const fell = !!m?.entryStatFell;
  if (m) delete m.entryStatFell;
  if (!next.doubles && fell && m.hp > 0 && m.item === 'Eject Pack' && !m.itemSuppressed && m.ability !== 'Klutz' && !next.magicRoom && benchOf(next, side).length) {
    m.previousItem = m.item;
    m.item = '';
    next[side === 'player' ? 'emptyPlayer' : 'emptyFoe'] = true;
    const text = `${m.nickname || m.species}'s Eject Pack switches it out · choose who comes in`;
    if (next.entryReport) next.entryReport = { ...next.entryReport, events: [...(next.entryReport.events ?? []), text] };
  }
  return next;
}
function placeIn(b: Battle, side: 'player' | 'foe', index: number, slot: 0 | 1 = 0): Battle {
  const list = side === 'player' ? b.team : b.foes;
  const mon = list[index];
  if (!mon || mon.hp <= 0) return b;
  if (b.doubles && slot === 1) {
    // The second slot: the same switch-in, done on a view where that slot is the one "out".
    const key = side === 'player' ? 'active' : 'opponent', key2 = side === 'player' ? 'active2' : 'opponent2';
    const empty = side === 'player' ? 'emptyPlayer' : 'emptyFoe', empty2 = side === 'player' ? 'emptyPlayer2' : 'emptyFoe2';
    if (index === b[key] && !b[empty]) return b;
    if (!b[empty2]) return { ...b, [key2]: index };
    const view = { ...b, [key]: b[key2] ?? b[key], [empty]: true, [key2]: b[key] } as Battle;
    const after = entered(switchEntry(view, side, index).battle, side);
    const out = { ...after, [key]: b[key], [key2]: after[key], [empty]: b[empty] } as Battle;
    delete (out as Record<string, unknown>)[empty2];
    if (!out[empty]) delete (out as Record<string, unknown>)[empty];
    return out;
  }
  if (b.doubles && index === (side === 'player' ? b.active2 : b.opponent2)) return b;
  const empty = side === 'player' ? b.emptyPlayer : b.emptyFoe;
  if (empty) return entered(switchEntry(b, side, index).battle, side);
  return side === 'player' ? { ...b, active: index } : { ...b, opponent: index };
}
/**
 * Choose which Pokémon is out on a side (see placeIn). Before the first turn of a battle that startOfBattle set up,
 * a new lead also redoes the leads' entry effects.
 */
export function sendIn(b: Battle, side: 'player' | 'foe', index: number, slot: 0 | 1 = 0): Battle {
  const next = placeIn(b, side, index, slot);
  const wasEmpty = side === 'player' ? (slot ? b.emptyPlayer2 : b.emptyPlayer) : (slot ? b.emptyFoe2 : b.emptyFoe);
  return next === b || wasEmpty ? next : restartLeads(next);
}
/** True when that side's slot waits for a replacement. */
export const isEmpty = (b: Battle, side: 'player' | 'foe') =>
  !!(side === 'player' ? b.emptyPlayer || b.emptyPlayer2 : b.emptyFoe || b.emptyFoe2);
