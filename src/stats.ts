// Run statistics computed from attempt event logs, for one attempt, a profile or everything.
import type { RunEvent } from './runEvents';
import type { Attempt, Workspace } from './workspace';

export type Count = { label: string; count: number };
export type RunStats = {
  attempts: number;
  resets: number;
  wipes: number;
  wins: number;
  losses: number;
  caught: number;
  failed: number;
  deaths: number;
  kos: number;
  /** Most trainer wins reached in a single attempt. */
  furthest: number;
  killers: Count[];
  deathAreas: Count[];
  deathTrainers: Count[];
  koLeaders: Count[];
  moves: Count[];
  runEnders: Count[];
};

const top = (map: Map<string, number>, limit = 5): Count[] =>
  [...map.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, limit).map(([label, count]) => ({ label, count }));
const add = (map: Map<string, number>, key: string | undefined, n = 1) => {
  if (key) map.set(key, (map.get(key) ?? 0) + n);
};

/** `names` turns stored ids (areas, trainers) into readable labels. */
export function computeStats(
  attempts: Attempt[],
  names: { area?: (key: string) => string | undefined; trainer?: (id: string) => string | undefined } = {},
): RunStats {
  const killers = new Map<string, number>(), deathAreas = new Map<string, number>(), deathTrainers = new Map<string, number>();
  const koLeaders = new Map<string, number>(), moves = new Map<string, number>(), runEnders = new Map<string, number>();
  const s = { attempts: attempts.length, resets: 0, wipes: 0, wins: 0, losses: 0, caught: 0, failed: 0, deaths: 0, kos: 0, furthest: 0 };
  for (const attempt of attempts) {
    const run = attempt.run;
    if (attempt.status === 'reset') s.resets++;
    if (attempt.status === 'wiped') s.wipes++;
    const wins = Object.keys(run.wins).length;
    s.wins += wins;
    s.furthest = Math.max(s.furthest, wins);
    for (const claim of Object.values(run.claims)) {
      if (claim?.outcome === 'Caught') s.caught++;
      if (claim?.outcome === 'Failed') s.failed++;
    }
    for (const [move, n] of Object.entries(run.moveUses ?? {})) add(moves, move, n);
    let lastFight: RunEvent | undefined;
    for (const event of run.events ?? []) {
      if (event.kind === 'fight') {
        lastFight = event;
        if (event.result === 'lost') s.losses++;
      } else if (event.kind === 'death') {
        s.deaths++;
        add(killers, event.killer?.species);
        add(deathAreas, event.areaKey && (names.area?.(event.areaKey) ?? event.areaKey));
        add(deathTrainers, event.trainerId && (names.trainer?.(event.trainerId) ?? event.killer?.trainerName ?? event.trainerId));
      } else if (event.kind === 'ko') {
        s.kos++;
        add(koLeaders, event.nickname ? `${event.nickname} (${event.species})` : event.species);
      }
    }
    // Which fight ended a wiped attempt.
    if (attempt.status === 'wiped' && lastFight?.kind === 'fight' && lastFight.result === 'lost')
      add(runEnders, lastFight.trainerId ? names.trainer?.(lastFight.trainerId) ?? lastFight.trainerName ?? lastFight.trainerId : lastFight.trainerName);
  }
  return {
    ...s,
    killers: top(killers),
    deathAreas: top(deathAreas),
    deathTrainers: top(deathTrainers),
    koLeaders: top(koLeaders),
    moves: top(moves),
    runEnders: top(runEnders),
  };
}

export type StatsScope = 'attempt' | 'profile' | 'all';
export function attemptsFor(ws: Workspace, scope: StatsScope): Attempt[] {
  const profile = ws.profiles.find((p) => p.id === ws.activeProfileId) ?? ws.profiles[0];
  if (scope === 'attempt') return [profile.attempts[profile.attempts.length - 1]];
  if (scope === 'profile') return profile.attempts;
  return ws.profiles.flatMap((p) => p.attempts);
}
