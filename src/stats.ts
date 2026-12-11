// Run statistics computed from attempt history, for one attempt, a profile or everything.
// Categories and their data sources are described in the project's stats-categories notes.
import type { Death, MonStat } from './runEvents';
import type { Attempt, Workspace } from './workspace';

export type Count = { label: string; count: number; detail?: string };
export type Ranking = { id: string; title: string; items: Count[]; unit?: string; estimated?: boolean };
export type RankingGroup = { id: string; title: string; rankings: Ranking[] };
export type Fact = { label: string; value: number; estimated?: boolean };
export type GraveEntry = Death & { attempt: number };
export type RunStats = {
  attempts: number;
  resets: number;
  wipes: number;
  wins: number;
  losses: number;
  flawless: number;
  caught: number;
  failed: number;
  deaths: number;
  kos: number;
  bagUses: number;
  revives: number;
  ruleBreaks: number;
  /** Most trainer wins reached in a single attempt. */
  furthest: number;
  /** Trainer wins per attempt, one decimal. */
  averageWins: number;
  // Kept as direct fields for the overview tile and older callers.
  killers: Count[];
  deathAreas: Count[];
  deathTrainers: Count[];
  koLeaders: Count[];
  moves: Count[];
  runEnders: Count[];
  groups: RankingGroup[];
  graveyard: GraveEntry[];
};

type Names = {
  area?: (key: string) => string | undefined;
  trainer?: (id: string) => string | undefined;
  /** Progression split (gym section) a trainer belongs to. */
  split?: (trainerId: string) => string | undefined;
  /** Type of a move, for the type rankings; without it those rankings stay empty. */
  moveType?: (move: string) => string | undefined;
};
class Tally {
  map = new Map<string, { count: number; detail?: string }>();
  add(key: string | undefined, n = 1, detail?: string) {
    if (!key || !n) return;
    const current = this.map.get(key);
    this.map.set(key, { count: (current?.count ?? 0) + n, detail: detail ?? current?.detail });
  }
  max(key: string | undefined, n: number, detail?: string) {
    if (!key || !n) return;
    const current = this.map.get(key);
    if (!current || n > current.count) this.map.set(key, { count: n, detail });
  }
  top(limit = 5): Count[] {
    return [...this.map.entries()]
      .sort((a, b) => b[1].count - a[1].count || a[0].localeCompare(b[0]))
      .slice(0, limit)
      .map(([label, v]) => ({ label, count: v.count, ...(v.detail ? { detail: v.detail } : {}) }));
  }
}
const monLabel = (s: { species: string; nickname?: string }) => (s.nickname ? `${s.nickname} (${s.species})` : s.species);
const MON_FIELDS: [keyof MonStat, string, string, ('sum' | 'max')?, boolean?][] = [
  ['turns', 'Most turns on the field', 'turns'],
  ['fights', 'Most fights taken part in', 'fights'],
  ['kos', 'Most KOs', 'KOs'],
  ['dealt', 'Most damage dealt', 'HP'],
  ['taken', 'Most damage taken', 'HP'],
  ['biggestDealt', 'Biggest hit dealt', 'HP', 'max'],
  ['biggestTaken', 'Biggest hit taken', 'HP', 'max'],
  ['ohkos', 'One-hit KOs', 'OHKOs'],
  ['sweeps', 'Sweeps (3+ KOs in a fight)', 'sweeps'],
  ['clutchKos', 'Clutch KOs (at 15% HP or less)', 'KOs'],
  ['closeCalls', 'Close calls (survived at 10% HP or less)', 'turns'],
  ['superEffective', 'Super-effective hits', 'hits'],
  ['statusDealt', 'Statuses inflicted', 'times'],
  ['statusTaken', 'Statuses suffered', 'times'],
  ['boosts', 'Stat boosts set up', 'stages'],
  ['switchIns', 'Most switch-ins', 'times'],
  ['healed', 'Most HP healed in battle', 'HP'],
  ['itemsUsed', 'Held items used up', 'items'],
  ['critsLanded', 'Critical hits landed', 'crits', 'sum', true],
  ['critsTaken', 'Critical hits taken', 'crits', 'sum', true],
];

export function computeStats(attempts: Pick<Attempt, 'status' | 'run' | 'number'>[], names: Names = {}): RunStats {
  const furthestRuns = new Tally();
  const many = attempts.length > 1;
  const t = {
    killers: new Tally(), killerMoves: new Tally(), deathAreas: new Tally(), deathTrainers: new Tally(), runEnders: new Tally(),
    koEvents: new Tally(), sacrificed: new Tally(), caughtSpecies: new Tally(), starters: new Tally(), speciesTurns: new Tally(),
    speciesFights: new Tally(), moveUses: new Tally(), moveDamage: new Tally(), moveBiggest: new Tally(), items: new Tally(),
    longest: new Tally(), fastest: new Tally(), toughest: new Tally(), levels: new Tally(), lifespan: new Tally(), deathSplits: new Tally(),
    koMoves: new Tally(), koFoes: new Tally(), koTypes: new Tally(), killerTypes: new Tally(), fallenLevels: new Tally(), speciesKos: new Tally(),
    speciesKoEvents: new Tally(), revived: new Tally(),
  };
  const typeOf = (move?: string) => (move ? names.moveType?.(move) : undefined);
  const mon = Object.fromEntries(MON_FIELDS.map(([key]) => [key, new Tally()])) as Record<keyof MonStat, Tally>;
  const s = { attempts: attempts.length, resets: 0, wipes: 0, wins: 0, losses: 0, flawless: 0, caught: 0, failed: 0, deaths: 0, kos: 0, bagUses: 0, revives: 0, ruleBreaks: 0, furthest: 0 };
  const graveyard: GraveEntry[] = [];
  const trainerName = (id?: string, fallback?: string) => (id ? names.trainer?.(id) ?? fallback ?? id : fallback);
  const fastestWins: { label: string; turns: number }[] = [];

  for (const attempt of attempts) {
    const run = attempt.run;
    const suffix = many && attempt.number ? ` · #${attempt.number}` : '';
    if (attempt.status === 'reset') s.resets++;
    if (attempt.status === 'wiped') s.wipes++;
    const wins = Object.keys(run.wins).length;
    s.wins += wins;
    s.furthest = Math.max(s.furthest, wins);
    if (many && attempt.number) furthestRuns.max(`Attempt ${attempt.number}${attempt.status === 'active' ? ' (current)' : ''}`, wins);
    s.bagUses += run.bagUses ?? 0;
    t.starters.add(run.starter);
    for (const claim of Object.values(run.claims)) {
      if (claim?.outcome === 'Caught') {
        s.caught++;
        t.caughtSpecies.add(claim.species);
      }
      if (claim?.outcome === 'Failed') s.failed++;
    }
    // Moves: newer per-turn stats, older plain counters as fallback.
    if (run.moveStats)
      for (const [move, m] of Object.entries(run.moveStats)) {
        t.moveUses.add(move, m.uses);
        t.moveDamage.add(move, m.damage);
        t.moveBiggest.max(move, m.biggest);
      }
    else for (const [move, n] of Object.entries(run.moveUses ?? {})) t.moveUses.add(move, n);
    for (const [item, n] of Object.entries(run.itemUses ?? {})) t.items.add(item, n);
    for (const [, stat] of Object.entries(run.monStats ?? {})) {
      const label = monLabel(stat) + suffix;
      for (const [key, , , mode] of MON_FIELDS) {
        const value = (stat[key] as number | undefined) ?? 0;
        if (mode === 'max') mon[key].max(label, value);
        else mon[key].add(label, value);
      }
      t.speciesTurns.add(stat.species, stat.turns);
      t.speciesFights.add(stat.species, stat.fights);
      t.speciesKos.add(stat.species, stat.kos);
    }
    let lastFight: any;
    // Revive events carry no nickname; the death before them does.
    const fallen = new Map<string, string>();
    for (const event of run.events ?? []) {
      if (event.kind === 'fight') {
        lastFight = event;
        const who = trainerName(event.trainerId, event.trainerName) ?? 'Trainer';
        if (event.result === 'lost') s.losses++;
        if (event.result === 'won' && event.deaths === 0) s.flawless++;
        if (event.turns) {
          t.longest.max(who + suffix, event.turns);
          if (event.result === 'won') fastestWins.push({ label: who + suffix, turns: event.turns });
        }
        if (event.taken) t.toughest.max(who + suffix, event.taken);
      } else if (event.kind === 'death') {
        s.deaths++;
        t.killers.add(event.killer?.species);
        t.killerMoves.add(event.killer?.move);
        t.killerTypes.add(typeOf(event.killer?.move));
        t.fallenLevels.max(monLabel(event) + suffix, event.level);
        t.sacrificed.add(event.species);
        t.deathAreas.add(event.areaKey && (names.area?.(event.areaKey) ?? event.areaKey));
        t.deathTrainers.add(trainerName(event.trainerId, event.killer?.trainerName));
        graveyard.push({ ...event, attempt: attempt.number });
        fallen.set(event.monId, monLabel(event));
        if (event.trainerId) t.deathSplits.add(names.split?.(event.trainerId));
        const fights = run.monStats?.[event.monId]?.fights;
        if (fights) t.lifespan.max(monLabel(event) + suffix, fights);
      } else if (event.kind === 'level') {
        t.levels.add(monLabel(event) + suffix, event.to - event.from);
      } else if (event.kind === 'revive') {
        s.revives++;
        t.revived.add((fallen.get(event.monId) ?? monLabel(run.monStats?.[event.monId] ?? event)) + suffix);
      } else if (event.kind === 'rule') {
        s.ruleBreaks++;
      } else if (event.kind === 'ko') {
        s.kos++;
        t.koEvents.add(monLabel(event) + suffix);
        t.koMoves.add(event.move);
        t.koFoes.add(event.foe);
        t.koTypes.add(typeOf(event.move));
        t.speciesKoEvents.add(event.species);
      }
    }
    if (attempt.status === 'wiped' && lastFight?.result === 'lost')
      t.runEnders.add(trainerName(lastFight.trainerId, lastFight.trainerName));
  }
  const fastest = fastestWins.sort((a, b) => a.turns - b.turns || a.label.localeCompare(b.label)).slice(0, 5).map((f) => ({ label: f.label, count: f.turns }));
  const koLeaders = mon.kos.map.size ? mon.kos.top() : t.koEvents.top();
  const ranking = (id: string, title: string, items: Count[], unit?: string, estimated = false): Ranking => ({ id, title, items, unit, ...(estimated ? { estimated } : {}) });
  const monRankings = [
    ...MON_FIELDS.map(([key, title, unit, , estimated]) => ranking('mon-' + key, title, key === 'kos' ? koLeaders : mon[key].top(), unit, estimated)),
    ranking('levels', 'Most levels gained', t.levels.top(), 'levels'),
    ranking('lifespan', 'Longest-lived fallen', t.lifespan.top(), 'fights'),
    ranking('fallen-levels', 'Highest-level losses', t.fallenLevels.top(), 'level'),
    ranking('revived', 'Most revived', t.revived.top(), 'revives'),
  ];
  const groups: RankingGroup[] = [
    { id: 'pokemon', title: 'Your Pokémon', rankings: monRankings },
    {
      id: 'moves',
      title: 'Moves and items',
      rankings: [
        ranking('move-uses', 'Most used moves', t.moveUses.top(), 'uses'),
        ranking('move-damage', 'Most damage by move', t.moveDamage.top(), 'HP'),
        ranking('move-biggest', 'Hardest-hitting moves', t.moveBiggest.top(), 'HP'),
        ranking('ko-moves', 'Finishing moves', t.koMoves.top(), 'KOs'),
        ranking('ko-types', 'KOs by move type', t.koTypes.top(), 'KOs'),
        ranking('items', 'Held items used up', t.items.top(), 'times'),
      ],
    },
    {
      id: 'opponents',
      title: 'Opponents and fights',
      rankings: [
        ranking('killers', 'Deadliest opponents', t.killers.top(), 'kills'),
        ranking('killer-moves', 'Deadliest enemy moves', t.killerMoves.top(), 'kills'),
        ranking('killer-types', 'Deadliest move types', t.killerTypes.top(), 'kills'),
        ranking('ko-foes', 'Most defeated opponents', t.koFoes.top(), 'KOs'),
        ranking('death-trainers', 'Deadliest trainers', t.deathTrainers.top(), 'deaths'),
        ranking('death-areas', 'Where Pokémon died', t.deathAreas.top(), 'deaths'),
        ranking('death-splits', 'Deaths per split', t.deathSplits.top(8), 'deaths'),
        ranking('longest', 'Longest fights', t.longest.top(), 'turns'),
        ranking('fastest', 'Fastest wins', fastest, 'turns'),
        ranking('toughest', 'Toughest fights', t.toughest.top(), 'HP lost'),
        ...(many ? [ranking('run-enders', 'Runs ended by', t.runEnders.top(), 'runs')] : []),
        ...(many ? [ranking('furthest-runs', 'Furthest attempts', furthestRuns.top(), 'wins')] : []),
      ],
    },
    {
      id: 'species',
      title: many ? 'Across runs' : 'Species',
      rankings: [
        ranking('species-turns', 'Most used Pokémon (turns)', t.speciesTurns.top(), 'turns'),
        ranking('species-fights', 'Most used Pokémon (fights)', t.speciesFights.top(), 'fights'),
        ranking('species-kos', 'Most KOs by species', (t.speciesKos.map.size ? t.speciesKos : t.speciesKoEvents).top(), 'KOs'),
        ranking('sacrificed', 'Most sacrificed', t.sacrificed.top(), 'deaths'),
        ranking('caught', 'Most caught', t.caughtSpecies.top(), 'catches'),
        ...(many ? [ranking('starters', 'Favourite starters', t.starters.top(), 'runs')] : []),
      ],
    },
  ];
  return {
    ...s,
    averageWins: attempts.length ? Math.round((s.wins / attempts.length) * 10) / 10 : 0,
    killers: t.killers.top(),
    deathAreas: t.deathAreas.top(),
    deathTrainers: t.deathTrainers.top(),
    koLeaders,
    moves: t.moveUses.top(),
    runEnders: t.runEnders.top(),
    groups,
    graveyard: graveyard.sort((a, b) => b.at - a.at),
  };
}

export type StatsScope = 'attempt' | 'profile' | 'all';
export function attemptsFor(ws: Workspace, scope: StatsScope): Attempt[] {
  const profile = ws.profiles.find((p) => p.id === ws.activeProfileId) ?? ws.profiles[0];
  if (scope === 'attempt') return [profile.attempts[profile.attempts.length - 1]];
  if (scope === 'profile') return profile.attempts;
  return ws.profiles.flatMap((p) => p.attempts);
}
