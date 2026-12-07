// Turn-by-turn replays of recorded trainer fights: which recorded turns belong to which fight,
// and on which turn each Pokémon died. Pure functions over RunData.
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

/** Slack between the fight's recorded start/end and the observations and deaths around it. */
const SLACK = 5000;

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
    // Like the planner: the first observation is the start, every later one the state after the
    // turn before it, with what changed during that turn.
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
    return { fight, index, turns, deaths };
  });
}

/** Where a death can be looked at: the fight it happened in and the recorded turn, if any. */
export function deathLocation(replays: FightReplay[], monId: string) {
  for (const replay of replays) {
    if (!replay.deaths.some((d) => d.monId === monId)) continue;
    const turn = replay.turns.find((t) => t.deaths.some((d) => d.monId === monId));
    return { fight: replay.index, turn: turn?.turn };
  }
  return undefined;
}
