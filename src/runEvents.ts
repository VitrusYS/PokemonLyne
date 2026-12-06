// Turns live battle observations into run history: trainer wins and losses, deaths with the
// Pokémon that caused them, and failed wild encounters. Pure functions over RunData.
import type { Battle, Mon } from './engine';
import type { RunData } from './workspace';

export type Killer = { species: string; move?: string; trainerName?: string };
export type Death = {
  monId: string;
  species: string;
  nickname?: string;
  level: number;
  at: number;
  killer?: Killer;
  trainerId?: string;
  areaKey?: string;
  turn?: number;
};
export type RunEvent =
  | { kind: 'fight'; at: number; startedAt: number; trainerId?: string; trainerName?: string; result: 'won' | 'lost' }
  | ({ kind: 'death' } & Death)
  | { kind: 'encounter'; at: number; areaKey: string; species: string; outcome: 'Caught' | 'Failed'; reason?: string }
  | { kind: 'revive'; at: number; monId: string; species: string };

/** The fight in progress, kept with the run so a reload mid-battle does not lose it. */
export type CurrentFight = {
  kind: 'wild' | 'trainer' | 'unknown';
  startedAt: number;
  session: string;
  trainerId?: string;
  trainerName?: string;
  areaKey?: string;
  foeIds: string[];
  /** Player HP seen last, to notice the moment a Pokémon faints. */
  playerHp: Record<string, number>;
  activeFoe?: Killer;
};

export type BattleContext = {
  areaKey?: string;
  trainerId?: string;
  trainerName?: string;
  /** Position of a trainer in progression order, to move "next trainer" past a win. */
  trainerIndex?: (trainerId: string) => number;
  /** True when the species' evolution family is already claimed (dupes clause: no attempt used). */
  isDupe?: (species: string) => boolean;
};

const pushEvent = (run: RunData, event: RunEvent): RunData => ({ ...run, events: [...(run.events ?? []), event] });
const sameFoes = (a: string[], b: string[]) => a.length === b.length && a.every((id, i) => id === b[i]);
const killerFrom = (battle: Battle): Killer | undefined => {
  const foe = battle.foes?.[battle.opponent];
  return foe ? { species: foe.species, ...(foe.previousMove ? { move: foe.previousMove } : {}) } : undefined;
};

function recordDeath(run: RunData, mon: Mon, fight: CurrentFight, now: number, turn?: number): RunData {
  if (run.deaths?.[mon.id]) return run;
  const death: Death = {
    monId: mon.id,
    species: mon.species,
    ...(mon.nickname ? { nickname: mon.nickname } : {}),
    level: mon.level,
    at: now,
    ...(fight.activeFoe ? { killer: { ...fight.activeFoe, ...(fight.trainerName ? { trainerName: fight.trainerName } : {}) } } : {}),
    ...(fight.trainerId ? { trainerId: fight.trainerId } : {}),
    ...(fight.areaKey ? { areaKey: fight.areaKey } : {}),
    ...(turn ? { turn } : {}),
  };
  return pushEvent({ ...run, deaths: { ...(run.deaths ?? {}), [mon.id]: death } }, { kind: 'death', ...death });
}

/** Applies one observation to the run's history. */
export function recordBattle(run: RunData, battle: Battle, ctx: BattleContext = {}, now = Date.now()): RunData {
  const info = battle.liveInfo;
  if (!info) return run;
  let next = run;

  if (info.phase === 'active' && !battle.emptyPlayer && !battle.emptyFoe) {
    const foeIds = (battle.foes ?? []).map((m) => m.id);
    const kind = info.battleType ?? 'unknown';
    let fight = next.currentFight;
    if (!fight || fight.session !== info.session || !sameFoes(fight.foeIds, foeIds))
      fight = {
        kind,
        startedAt: now,
        session: info.session,
        foeIds,
        playerHp: {},
        ...(ctx.areaKey ? { areaKey: ctx.areaKey } : {}),
        ...(kind === 'trainer' && ctx.trainerId ? { trainerId: ctx.trainerId } : {}),
        ...(kind === 'trainer' && (ctx.trainerName || battle.trainerName) ? { trainerName: ctx.trainerName || battle.trainerName } : {}),
      };
    // A Pokémon that drops to 0 HP while we watch died to the foe that was in front of it.
    // The foe in this update is the one that just acted; its last move is the finishing blow.
    const attacker = { ...fight, activeFoe: killerFrom(battle) ?? fight.activeFoe };
    for (const mon of battle.team ?? [])
      if (mon.hp <= 0 && (fight.playerHp[mon.id] ?? 1) > 0) next = recordDeath(next, mon, attacker, now, battle.turn);
    fight = {
      ...fight,
      playerHp: Object.fromEntries((battle.team ?? []).map((m) => [m.id, m.hp])),
      ...(killerFrom(battle) ? { activeFoe: killerFrom(battle) } : {}),
    };
    return { ...next, currentFight: fight };
  }

  const ending = info.ending;
  const fight = next.currentFight;
  if (info.phase !== 'outside' || !ending || !fight) return next;
  // Exit evidence must belong to the fight we watched.
  if (!sameFoes(fight.foeIds, ending.foes.map((m) => m.id))) return next;

  for (const mon of ending.team)
    if (mon.hp <= 0 && (fight.playerHp[mon.id] ?? 1) > 0) next = recordDeath(next, mon, fight, now);

  const foesFainted = ending.foes.every((m) => m.hp <= 0);
  const playerFainted = ending.team.filter((m) => !m.isEgg).every((m) => m.hp <= 0);
  if (fight.kind === 'trainer' && (foesFainted || playerFainted)) {
    const result = playerFainted ? 'lost' : 'won';
    next = pushEvent(next, {
      kind: 'fight',
      at: now,
      startedAt: fight.startedAt,
      result,
      ...(fight.trainerId ? { trainerId: fight.trainerId } : {}),
      ...(fight.trainerName ? { trainerName: fight.trainerName } : {}),
    });
    if (result === 'won' && fight.trainerId && !next.wins[fight.trainerId])
      next = {
        ...next,
        wins: { ...next.wins, [fight.trainerId]: now },
        cursor: Math.max(next.cursor, (ctx.trainerIndex?.(fight.trainerId) ?? -1) + 1),
      };
  }
  if (fight.kind === 'wild' && fight.areaKey && !next.claims[fight.areaKey]) {
    const foe = ending.foes[0];
    // A fainted wild Pokémon cannot be caught: the area's attempt is used, the family stays free.
    // Duplicates don't use the attempt. Running away is not visible in the data, so it stays manual.
    if (foe && foe.hp <= 0 && !ctx.isDupe?.(foe.species)) {
      next = {
        ...next,
        claims: { ...next.claims, [fight.areaKey]: { outcome: 'Failed', species: foe.species, date: now, reason: 'Fainted', automatic: true } },
      };
      next = pushEvent(next, { kind: 'encounter', at: now, areaKey: fight.areaKey, species: foe.species, outcome: 'Failed', reason: 'Fainted' });
    }
  }
  const { currentFight, ...rest } = next;
  return rest;
}

/** Brings a dead Pokémon back after the player confirmed it (rule break, warned not blocked). */
export function revive(run: RunData, monId: string, now = Date.now()): RunData {
  const death = run.deaths?.[monId];
  if (!death) return run;
  const { [monId]: _, ...deaths } = run.deaths!;
  return pushEvent({ ...run, deaths }, { kind: 'revive', at: now, monId, species: death.species });
}
