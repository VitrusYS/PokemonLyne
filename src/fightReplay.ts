// Turn-by-turn replays of recorded fights: which recorded turns belong to which trainer fight or
// wild battle, and on which turn each Pokémon died. Pure functions over RunData.
import type { Battle } from './engine';
import type { Death, RunEvent } from './runEvents';
import type { RunData } from './workspace';

/** One saved observation of a recorded fight (see main.jsx: one per turn). */
export type RecordedNode = { id: string; key: string; battle: Battle; events?: string[]; at?: number };
export type FightEvent = Extract<RunEvent, { kind: 'fight' }>;
export type ReplaySide = { species: string; nickname?: string; hp: number; status?: string };
export type ReplayTurn = {
  node: RecordedNode;
  turn: number;
  player?: ReplaySide;
  foe?: ReplaySide;
  events: string[];
  /** Deaths recorded on this turn. */
  deaths: Death[];
};
export type FightReplay = { fight: FightEvent; index: number; turns: ReplayTurn[]; deaths: Death[] };
/** A wild battle in which at least one of your Pokémon died. */
export type WildReplay = { index: number; at: number; foe?: string; turns: ReplayTurn[]; deaths: Death[] };
type Replay = { index: number; turns: ReplayTurn[]; deaths: Death[] };

/** Slack between the fight's recorded start/end and the observations and deaths around it. */
const SLACK = 5000;
/** A death seen at a wild battle's exit can come a while after its last recorded turn. */
const EXIT_SLACK = 30000;

const sessionOf = (line: RecordedNode[]) => line[0]?.battle?.liveInfo?.session;

/** Recorded lines (each a list of turns) for one trainer, oldest first. */
export function linesFor(run: RunData, trainerId: string): RecordedNode[][] {
  return Object.values((run.recorded ?? {}) as Record<string, RecordedNode[]>)
    .filter((line) => line.length && line[0].key === trainerId)
    .sort((a, b) => (a[0].at ?? 0) - (b[0].at ?? 0));
}

/** The trainer's finished fights, oldest first, as stored in the run's history. */
export function fightsFor(run: RunData, trainerId: string): FightEvent[] {
  return (run.events ?? []).filter((e): e is FightEvent => e.kind === 'fight' && e.trainerId === trainerId);
}

function within(fight: FightEvent, at: number | undefined) {
  return at !== undefined && at >= fight.startedAt - SLACK && at <= fight.at + SLACK;
}

/**
 * Lines that belong to the fight. Newer saves carry the game session and a time for every
 * observation; older ones only match when there is exactly one line per fight, in order.
 */
function linesOfFight(fight: FightEvent, index: number, fights: FightEvent[], lines: RecordedNode[][]) {
  const timed = lines.filter((line) => line[0].at !== undefined);
  if (timed.length)
    return timed.filter(
      (line) => (!fight.session || sessionOf(line) === fight.session) && line.some((node) => within(fight, node.at)),
    );
  if (lines.length === fights.length) return [lines[index]];
  return [];
}

/** Deaths during this fight: same trainer, between start and end. */
export function deathsInFight(run: RunData, fight: FightEvent): Death[] {
  return Object.values(run.deaths ?? {}).filter(
    (d) => !d.illegal && d.trainerId === fight.trainerId && within(fight, d.at),
  );
}

const side = (battle: Battle, which: 'player' | 'foe'): ReplaySide | undefined => {
  const mon = which === 'player' ? battle.team?.[battle.active] : battle.foes?.[battle.opponent];
  if (!mon) return undefined;
  return {
    species: mon.species,
    ...(mon.nickname ? { nickname: mon.nickname } : {}),
    hp: Math.max(0, Math.round(mon.hp)),
    ...(mon.status ? { status: mon.status } : {}),
  };
};

/**
 * Rows like the planner: the first observation is the start, every later one the state after the
 * turn before it, with what changed during that turn. Deaths go on the turn they happened.
 */
function replayTurns(nodes: RecordedNode[], deaths: Death[]): ReplayTurn[] {
  const turns: ReplayTurn[] = nodes.map((node, i) => ({
    node,
    turn: i ? (nodes[i - 1].battle.turn ?? i) : 0,
    player: side(node.battle, 'player'),
    foe: side(node.battle, 'foe'),
    events: i ? (node.events ?? []) : [],
    deaths: [],
  }));
  // A death is seen while the game still counts the turn it happened in. Deaths without a
  // turn (seen only at the battle's exit) or past the last recorded turn go on the last row.
  const last = turns.at(-1);
  for (const death of deaths) {
    const row = turns.find((t) => t.turn > 0 && t.turn === death.turn) ?? last;
    row?.deaths.push(death);
  }
  return turns;
}

/** Every recorded fight against the trainer with its turns, oldest first. */
export function fightReplays(run: RunData, trainerId: string): FightReplay[] {
  const fights = fightsFor(run, trainerId);
  const lines = linesFor(run, trainerId);
  return fights.map((fight, index) => {
    // One fight can be split over several lines (a page reload mid-fight); one row per turn number.
    const byTurn = new Map<number, RecordedNode>();
    for (const line of linesOfFight(fight, index, fights, lines))
      for (const node of line) byTurn.set(node.battle.turn ?? 1, node);
    const deaths = deathsInFight(run, fight);
    const nodes = [...byTurn.entries()].sort((a, b) => a[0] - b[0]).map(([, node]) => node);
    const turns = replayTurns(nodes, deaths);
    return { fight, index, turns, deaths };
  });
}

/** Where a death can be looked at: the fight it happened in and the recorded turn, if any. */
export function deathLocation(replays: Replay[], monId: string) {
  for (const replay of replays) {
    if (!replay.deaths.some((d) => d.monId === monId)) continue;
    const turn = replay.turns.find((t) => t.deaths.some((d) => d.monId === monId));
    return { fight: replay.index, turn: turn?.turn };
  }
  return undefined;
}

/**
 * Wild battles in the area where one of your Pokémon died, oldest first. Each death is matched to
 * the recorded wild battle around its time; a death without a recording gets an entry of its own.
 */
export function wildDeathReplays(run: RunData, areaKey: string): WildReplay[] {
  const deaths = Object.values(run.deaths ?? {}).filter((d) => !d.illegal && !d.trainerId && d.areaKey === areaKey);
  if (!deaths.length) return [];
  const lines = Object.values((run.recorded ?? {}) as Record<string, RecordedNode[]>).filter(
    (line) => line.length && String(line[0].key).startsWith('wild:') && line[0].at !== undefined,
  );
  const groups = new Map<RecordedNode[] | Death, Death[]>();
  for (const death of deaths) {
    const line = lines
      .filter((l) => l[0].at! - SLACK <= death.at && death.at <= (l.at(-1)!.at ?? l[0].at!) + EXIT_SLACK)
      // A battle already running when the death was seen wins over one that began just after it.
      .sort((a, b) => Number(a[0].at! <= death.at) - Number(b[0].at! <= death.at) || a[0].at! - b[0].at!)
      .at(-1);
    const key = line ?? death;
    groups.set(key, [...(groups.get(key) ?? []), death]);
  }
  return [...groups.entries()]
    .map(([key, grouped]) => {
      const line = Array.isArray(key) ? key : [];
      const byTurn = new Map<number, RecordedNode>();
      for (const node of line) byTurn.set(node.battle.turn ?? 1, node);
      const nodes = [...byTurn.entries()].sort((a, b) => a[0] - b[0]).map(([, node]) => node);
      const first = nodes[0]?.battle;
      const foe = first?.foes?.[first.opponent]?.species ?? grouped.find((d) => d.killer)?.killer?.species;
      return { at: line[0]?.at ?? Math.min(...grouped.map((d) => d.at)), foe, turns: replayTurns(nodes, grouped), deaths: grouped };
    })
    .sort((a, b) => a.at - b.at)
    .map((replay, index) => ({ index, ...replay }));
}
