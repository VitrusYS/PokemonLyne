// Live observations → run history. Each observation from the game is routed to an attempt
// (new game, reset and wipe detection), then recorded: visited areas, catches and failed
// encounters, level-ups, fights, deaths and the turn-by-turn line of the current battle.
// Pure: the page hands in the workspace and the current line and keeps what comes back.
import { areaFor, claimKey, effectiveness, keyOf, trainers } from './catalog';
import { isDupe } from './dupes';
import { looksLikeCrit } from './critEstimate';
import { pokemon, type Battle, type Mon } from './engine';
import type { LiveState } from './live';
import { recordBattle, recordLevelUps } from './runEvents';
import { attemptForSave, currentAttempt, observe, trackEncounters, updateRun, type RunData, type Workspace } from './workspace';

export type ObservedNode = { id: string; key: string; at: number; battle: Battle; events: string[] };
export type LiveLine = { attemptId: string | null; nodes: ObservedNode[] };

const activeMon = (battle: Battle, side: 'player' | 'foe'): Mon | undefined =>
  side === 'player' ? battle.team[battle.active] : battle.foes[battle.opponent];
const currentHp = (mon: Mon | undefined): number | undefined => {
  try {
    return mon ? pokemon(mon, 'rnb').originalCurHP : undefined;
  } catch {
    return undefined;
  }
};

export const matchTrainer = (name?: string) =>
  name ? trainers.find((t: any) => t.name === name || t.calculatorNames.some((n: string) => n.trim() === name)) : undefined;

/** The lyne a battle belongs to: the recognised trainer, the wild species, or the plain live line. */
export const lineKeyFor = (b?: Battle) =>
  matchTrainer(b?.trainerName)?.id ||
  (b?.liveInfo?.battleType === 'wild' ? 'wild:' + keyOf(b?.foes[b.opponent]?.species || '') : 'live');

/** Short readable changes between two recorded states: switch-ins, moves used, HP changes. */
export function observedEvents(from: Battle, to: Battle): string[] {
  return (['player', 'foe'] as const).flatMap((side) => {
    const before = activeMon(from, side),
      after = activeMon(to, side);
    if (!before || !after) return [];
    const events: string[] = [];
    if (before.id !== after.id || before.species !== after.species) events.push(after.species + ' switched in');
    if (after.previousMove && (before.previousMove !== after.previousMove || before.pp?.some((n, i) => after.pp?.[i] !== n)))
      events.push(after.species + ' · ' + after.previousMove);
    const a = currentHp(before),
      b = currentHp(after);
    if (before.id === after.id && a !== undefined && b !== undefined && a !== b) events.push(after.species + ' · ' + a + ' → ' + b + ' HP');
    return events;
  });
}

const sameFamily = (run: RunData) => (species: string) => isDupe(run, species);

/**
 * Applies observations in order. A finished battle's line is saved to the attempt's recorded
 * fights; the battle still running comes back as `line` for the next call.
 */
export function applyObservations(
  ws: Workspace,
  observations: LiveState[],
  line: LiveLine,
  { playerName, now = () => Date.now() }: { playerName?: string; now?: () => number } = {},
): { ws: Workspace; line: LiveLine } {
  let next = ws;
  let lineAttempt = line.attemptId,
    nodes = line.nodes;
  const finish = () => {
    if (nodes.length && lineAttempt) {
      const done = nodes;
      next = updateRun(next, lineAttempt, (r) => ({ ...r, recorded: { ...r.recorded, [done[0].id]: done } }));
    }
    nodes = [];
  };
  for (const observation of observations) {
    const b = observation.battle;
    const before = b.liveInfo?.saveKey ? attemptForSave(next, b.liveInfo.saveKey)?.attempt.run : currentAttempt(next).run;
    const routed = observe(next, b, now(), playerName);
    next = routed.ws;
    if (!routed.recording || !routed.attemptId) {
      finish();
      lineAttempt = null;
      continue;
    }
    if (lineAttempt !== routed.attemptId) {
      finish();
      lineAttempt = routed.attemptId;
    }
    const attemptId = lineAttempt;
    const area = areaFor(b.liveInfo?.location?.areaName || b.liveInfo?.observedArea || '');
    const areaKey = area ? claimKey(area) : undefined;
    if (areaKey) next = updateRun(next, attemptId, (r) => (r.visited[areaKey] ? r : { ...r, visited: { ...r.visited, [areaKey]: true } }));
    if (before) {
      next = trackEncounters(next, attemptId, before, b, areaKey, now(), sameFamily(before));
      next = updateRun(next, attemptId, (r) => recordLevelUps(r, before.party, { areaKey }, now()));
    }
    const trainer = matchTrainer(b.trainerName);
    next = updateRun(next, attemptId, (r) =>
      recordBattle(r, b, {
        areaKey,
        trainerId: trainer?.id,
        trainerName: trainer?.name || b.trainerName,
        trainerIndex: (id: string) => trainers.findIndex((t: any) => t.id === id),
        effectiveness,
        isCrit: looksLikeCrit,
        isDupe: sameFamily(r),
      }, now()),
    );
    if (observation.phase === 'outside') {
      finish();
      continue;
    }
    if (observation.phase !== 'active' || b.emptyPlayer || b.emptyFoe || b.liveInfo?.updating) continue;
    const key = lineKeyFor(b);
    const last = nodes.at(-1);
    if (last && (last.battle.liveInfo?.session !== observation.session || last.key !== key || (last.battle.turn || 1) > (b.turn || 1))) finish();
    else if (last && (last.battle.turn || 1) === (b.turn || 1)) continue;
    const { box, pc, entryReport, ...snapshot } = b as Battle & { entryReport?: unknown };
    nodes = [
      ...nodes,
      {
        id: 'obs-' + observation.session + '-' + observation.sequence,
        key,
        at: now(),
        battle: snapshot as Battle,
        events: nodes.length ? observedEvents(nodes.at(-1)!.battle, b) : [],
      },
    ];
  }
  return { ws: next, line: lineAttempt === line.attemptId && nodes === line.nodes ? line : { attemptId: lineAttempt, nodes } };
}
