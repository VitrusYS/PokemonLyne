// Turns live battle observations into run history: trainer wins and losses, deaths with the
// Pokémon that caused them, and failed wild encounters. Pure functions over RunData.
import { pokemon, type Battle, type Mon } from './engine';
import type { CritInput, PreState } from './critEstimate';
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
  /** Marked dead because it was caught against the rules (no fight caused it). */
  illegal?: 'used-area' | 'dupe-catch';
};
/** Running totals for one owned Pokémon in one attempt. */
export type MonStat = {
  species: string;
  nickname?: string;
  turns: number;
  fights: number;
  kos: number;
  dealt: number;
  taken: number;
  healed: number;
  biggestDealt: number;
  biggestTaken: number;
  ohkos: number;
  clutchKos: number;
  closeCalls: number;
  switchIns: number;
  statusDealt: number;
  statusTaken: number;
  boosts: number;
  itemsUsed: number;
  superEffective: number;
  sweeps: number;
  /** Hits clearly above the move's highest normal roll (estimated). Missing in older runs. */
  critsLanded?: number;
  critsTaken?: number;
};
export type MoveStat = { uses: number; damage: number; biggest: number };
/** Summary of a finished fight. */
export type FightSummary = { turns: number; dealt: number; taken: number; deaths: number; kos: number };
export type RunEvent =
  /** `session`: the game session the fight was watched in (missing in older saves). */
  | ({ kind: 'fight'; at: number; startedAt: number; session?: string; trainerId?: string; trainerName?: string; result: 'won' | 'lost' } & Partial<FightSummary>)
  | ({ kind: 'death' } & Death)
  | { kind: 'encounter'; at: number; areaKey: string; species: string; outcome: 'Caught' | 'Failed'; reason?: string }
  | { kind: 'revive'; at: number; monId: string; species: string }
  | { kind: 'ko'; at: number; monId: string; species: string; nickname?: string; move?: string; foe: string; trainerId?: string; areaKey?: string }
  | { kind: 'level'; at: number; monId: string; species: string; nickname?: string; from: number; to: number; areaKey?: string; trainerId?: string }
  /** A rule break seen while the game was watched. Warned about, never blocked. */
  /** `marked`: the caught Pokémon got the Illegal tag instead of a warning. */
  | { kind: 'rule'; at: number; rule: 'used-area' | 'dupe-catch' | 'dead-used'; marked?: boolean; species: string; monId?: string; nickname?: string; areaKey?: string; trainerId?: string; trainerName?: string };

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
  /** Foe HP seen last, to credit KOs. */
  foeHp?: Record<string, number>;
  lastTurn?: number;
  activeFoe?: Killer;
  /** Our active and the foe at the previous update, to measure what changed in between. */
  last?: TurnSnapshot;
  participants?: string[];
  summary?: FightSummary;
  kosBy?: Record<string, number>;
  /** Rule breaks already reported in this fight. */
  ruleFlags?: string[];
};
type TurnSnapshot = {
  ownId: string;
  foeId: string;
  ownHp: number;
  foeHp: number;
  ownPct: number;
  foePct: number;
  ownStatus: string;
  foeStatus: string;
  ownItem: string;
  ownBoosts: number;
  readiness?: string;
  /** Full state of both sides before the turn, for the crit estimate. Missing in older saves. */
  pre?: { player: PreState; foe: PreState; weather: string; terrain: string };
};

export type BattleContext = {
  areaKey?: string;
  trainerId?: string;
  trainerName?: string;
  /** Position of a trainer in progression order, to move "next trainer" past a win. */
  trainerIndex?: (trainerId: string) => number;
  /** True when the species' evolution family is already claimed (dupes clause: no attempt used). */
  isDupe?: (species: string) => boolean;
  /** Type effectiveness of a move against the given types (2 = super effective). */
  effectiveness?: (move: string, types: string[]) => number | undefined;
  /** True when a hit was clearly bigger than any normal roll (see critEstimate.ts). */
  isCrit?: (input: CritInput) => boolean;
};

const emptyMonStat = (mon: Mon): MonStat => ({
  species: mon.species, ...(mon.nickname ? { nickname: mon.nickname } : {}),
  turns: 0, fights: 0, kos: 0, dealt: 0, taken: 0, healed: 0, biggestDealt: 0, biggestTaken: 0, ohkos: 0,
  clutchKos: 0, closeCalls: 0, switchIns: 0, statusDealt: 0, statusTaken: 0, boosts: 0, itemsUsed: 0, superEffective: 0, sweeps: 0,
});
/** Exact HP points from the live percentage and the max HP the reader reports. */
export const hpPoints = (mon: Mon) => Math.round((maxHpOf(mon) * mon.hp) / 100);
/** Older readers send no battle stats; the calculated max HP stands in, never the percentage. */
function maxHpOf(mon: Mon): number {
  if (mon.battleStats?.hp) return mon.battleStats.hp;
  try {
    return pokemon(mon, 'rnb').maxHP();
  } catch {
    return 100;
  }
}
const boostSum = (mon: Mon) => Object.entries(mon.boosts ?? {}).reduce((n, [k, v]) => n + (k === 'hp' ? 0 : Math.max(0, v as number)), 0);
const preState = (mon: Mon): PreState => ({
  pct: mon.hp, boosts: { ...mon.boosts }, item: mon.item || '', status: mon.status || '', confused: (mon.confusionTurnsRemaining ?? 0) > 0,
});
const snapshot = (battle: Battle, own: Mon, foe: Mon): TurnSnapshot => ({
  ownId: own.id, foeId: foe.id, ownHp: hpPoints(own), foeHp: hpPoints(foe), ownPct: own.hp, foePct: foe.hp,
  ownStatus: own.status || '', foeStatus: foe.status || '', ownItem: own.item || '', ownBoosts: boostSum(own),
  ...(battle.liveInfo?.readiness ? { readiness: battle.liveInfo.readiness } : {}),
  pre: { player: preState(own), foe: preState(foe), weather: battle.weather || '', terrain: battle.terrain || '' },
});
function bumpMon(run: RunData, mon: Mon, patch: (s: MonStat) => Partial<MonStat>): RunData {
  const current = run.monStats?.[mon.id] ?? emptyMonStat(mon);
  const updated = { ...current, species: mon.species, ...(mon.nickname ? { nickname: mon.nickname } : {}), ...patch(current) };
  return { ...run, monStats: { ...(run.monStats ?? {}), [mon.id]: updated } };
}
function bumpMove(run: RunData, move: string, patch: (s: MoveStat) => Partial<MoveStat>): RunData {
  const current = run.moveStats?.[move] ?? { uses: 0, damage: 0, biggest: 0 };
  return { ...run, moveStats: { ...(run.moveStats ?? {}), [move]: { ...current, ...patch(current) } } };
}

/**
 * Compares this update with the previous one in the same fight and credits what happened in
 * between to the Pokémon that were facing each other: damage, healing, statuses, boosts,
 * consumed items, switch-ins and close calls. Updates arrive at decision points, so one step is
 * normally one turn; recoil and residual damage are counted with the attack of that turn.
 */
function tallyTurn(run: RunData, fight: CurrentFight, battle: Battle, ctx: BattleContext): { run: RunData; fight: CurrentFight } {
  const own = battle.team?.[battle.active], foe = battle.foes?.[battle.opponent];
  if (!own || !foe) return { run, fight };
  let next = run;
  const summary = { ...(fight.summary ?? { turns: 0, dealt: 0, taken: 0, deaths: 0, kos: 0 }) };
  const participants = new Set(fight.participants ?? []);
  if (!participants.has(own.id)) {
    participants.add(own.id);
    next = bumpMon(next, own, (s) => ({ fights: s.fights + 1 }));
  }
  const last = fight.last;
  if (!last || last.ownId !== own.id) next = bumpMon(next, own, (s) => ({ switchIns: s.switchIns + 1 }));
  const turnAdvanced = !!battle.turn && !!fight.lastTurn && battle.turn > fight.lastTurn;
  if (last) {
    // Look both Pokémon up by identity: after a KO or switch, someone else is in front now.
    const attacker = (battle.team ?? []).find((m) => m.id === last.ownId);
    const target = (battle.foes ?? []).find((m) => m.id === last.foeId);
    const move = attacker?.previousMove;
    if (attacker && target) {
      const dealt = Math.max(0, last.foeHp - hpPoints(target));
      if (dealt > 0) {
        const effective = move ? ctx.effectiveness?.(move, target.currentTypes ?? []) : undefined;
        summary.dealt += dealt;
        next = bumpMon(next, attacker, (s) => ({
          dealt: s.dealt + dealt,
          biggestDealt: Math.max(s.biggestDealt, dealt),
          ...(target.hp <= 0 && last.foePct >= 95 ? { ohkos: s.ohkos + 1 } : {}),
          ...(target.hp <= 0 && attacker.hp > 0 && attacker.hp <= 15 ? { clutchKos: s.clutchKos + 1 } : {}),
          ...(effective !== undefined && effective > 1 ? { superEffective: s.superEffective + 1 } : {}),
        }));
        if (move) next = bumpMove(next, move, (m) => ({ damage: m.damage + dealt, biggest: Math.max(m.biggest, dealt) }));
      }
      if (!last.foeStatus && target.status) next = bumpMon(next, attacker, (s) => ({ statusDealt: s.statusDealt + 1 }));
    }
    if (attacker) {
      const lost = last.ownHp - hpPoints(attacker);
      if (lost > 0) {
        summary.taken += lost;
        next = bumpMon(next, attacker, (s) => ({ taken: s.taken + lost, biggestTaken: Math.max(s.biggestTaken, lost) }));
      } else if (lost < 0 && attacker.id === own.id) {
        next = bumpMon(next, attacker, (s) => ({ healed: s.healed - lost }));
        // Back from the bag with more HP and no move of its own: most likely a healing item.
        if (last.readiness === 'bag') next = { ...next, bagUses: (next.bagUses ?? 0) + 1 };
      }
      if (!last.ownStatus && attacker.status) next = bumpMon(next, attacker, (s) => ({ statusTaken: s.statusTaken + 1 }));
      const boosts = boostSum(attacker) - last.ownBoosts;
      if (attacker.id === own.id && boosts > 0) next = bumpMon(next, attacker, (s) => ({ boosts: s.boosts + boosts }));
      if (last.ownItem && !attacker.item) {
        next = bumpMon(next, attacker, (s) => ({ itemsUsed: s.itemsUsed + 1 }));
        next = { ...next, itemUses: { ...(next.itemUses ?? {}), [last.ownItem]: (next.itemUses?.[last.ownItem] ?? 0) + 1 } };
      }
    }
  }
  // Crits: only across exactly one turn with the same two Pokémon in front before and after.
  const oneTurn = turnAdvanced && battle.turn === (fight.lastTurn ?? 0) + 1;
  if (oneTurn && last?.pre && ctx.isCrit && last.ownId === own.id && last.foeId === foe.id) {
    const check = (side: 'player' | 'foe', move: string | undefined, lost: number) =>
      !!move && lost > 0 && ctx.isCrit!({ battle, side, move, lost, before: last.pre! });
    if (check('player', own.previousMove, last.foeHp - hpPoints(foe)))
      next = bumpMon(next, own, (s) => ({ critsLanded: (s.critsLanded ?? 0) + 1 }));
    if (check('foe', foe.previousMove, last.ownHp - hpPoints(own)))
      next = bumpMon(next, own, (s) => ({ critsTaken: (s.critsTaken ?? 0) + 1 }));
  }
  if (turnAdvanced) {
    summary.turns += 1;
    const previous = last && (battle.team ?? []).find((m) => m.id === last.ownId);
    if (previous) next = bumpMon(next, previous, (s) => ({ turns: s.turns + 1 }));
    if (own.hp > 0 && own.hp <= 10) next = bumpMon(next, own, (s) => ({ closeCalls: s.closeCalls + 1 }));
    if (previous?.previousMove) next = bumpMove(next, previous.previousMove, (m) => ({ uses: m.uses + 1 }));
  }
  return {
    run: next,
    fight: { ...fight, summary, participants: [...participants], last: snapshot(battle, own, foe) },
  };
}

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
      if (mon.hp <= 0 && (fight.playerHp[mon.id] ?? 1) > 0) {
        next = recordDeath(next, mon, attacker, now, battle.turn);
        fight = { ...fight, summary: { ...(fight.summary ?? { turns: 0, dealt: 0, taken: 0, deaths: 0, kos: 0 }), deaths: (fight.summary?.deaths ?? 0) + 1 } };
      }
    // A Pokémon that died earlier is in front again (revived in battle or never boxed): rule break.
    const own = battle.team?.[battle.active];
    const death = own && own.hp > 0 ? next.deaths?.[own.id] : undefined;
    if (own && death && !(fight.ruleFlags ?? []).includes('dead:' + own.id)) {
      fight = { ...fight, ruleFlags: [...(fight.ruleFlags ?? []), 'dead:' + own.id] };
      next = pushEvent(next, {
        kind: 'rule',
        rule: 'dead-used',
        at: now,
        monId: own.id,
        species: own.species,
        ...(own.nickname ? { nickname: own.nickname } : {}),
        ...(fight.trainerId ? { trainerId: fight.trainerId } : {}),
        ...(fight.trainerName ? { trainerName: fight.trainerName } : {}),
        ...(fight.areaKey ? { areaKey: fight.areaKey } : {}),
      });
    }
    // A foe dropping to 0 HP is a KO for our active Pokémon and the move it last used.
    for (const foe of battle.foes ?? [])
      if (own && foe.hp <= 0 && (fight.foeHp?.[foe.id] ?? 1) > 0) {
        next = bumpMon(next, own, (s) => ({ kos: s.kos + 1 }));
        fight = {
          ...fight,
          summary: { ...(fight.summary ?? { turns: 0, dealt: 0, taken: 0, deaths: 0, kos: 0 }), kos: (fight.summary?.kos ?? 0) + 1 },
          kosBy: { ...(fight.kosBy ?? {}), [own.id]: (fight.kosBy?.[own.id] ?? 0) + 1 },
        };
        next = pushEvent(next, {
          kind: 'ko',
          at: now,
          monId: own.id,
          species: own.species,
          ...(own.nickname ? { nickname: own.nickname } : {}),
          ...(own.previousMove ? { move: own.previousMove } : {}),
          foe: foe.species,
          ...(fight.trainerId ? { trainerId: fight.trainerId } : {}),
          ...(fight.areaKey ? { areaKey: fight.areaKey } : {}),
        });
      }
    const tallied = tallyTurn(next, fight, battle, ctx);
    next = tallied.run;
    fight = tallied.fight;
    fight = {
      ...fight,
      ...(battle.turn ? { lastTurn: battle.turn } : {}),
      foeHp: Object.fromEntries((battle.foes ?? []).map((m) => [m.id, m.hp])),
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

  const summary = { ...(fight.summary ?? { turns: 0, dealt: 0, taken: 0, deaths: 0, kos: 0 }) };
  for (const mon of ending.team)
    if (mon.hp <= 0 && (fight.playerHp[mon.id] ?? 1) > 0) {
      next = recordDeath(next, mon, fight, now);
      summary.deaths += 1;
    }
  for (const [monId, kos] of Object.entries(fight.kosBy ?? {}))
    if (kos >= 3 && next.monStats?.[monId])
      next = { ...next, monStats: { ...next.monStats, [monId]: { ...next.monStats[monId], sweeps: next.monStats[monId].sweeps + 1 } } };

  const foesFainted = ending.foes.every((m) => m.hp <= 0);
  const playerFainted = ending.team.filter((m) => !m.isEgg).every((m) => m.hp <= 0);
  if (fight.kind === 'trainer' && (foesFainted || playerFainted)) {
    const result = playerFainted ? 'lost' : 'won';
    next = pushEvent(next, {
      kind: 'fight',
      at: now,
      startedAt: fight.startedAt,
      ...(fight.session ? { session: fight.session } : {}),
      result,
      ...summary,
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
    // Owner's rule: a wild battle against an unclaimed family that ends without a catch uses the
    // area's encounter (fainted, fled or ran). The family stays free. Dupes don't use it. A catch
    // seen in the same update is already recorded; one seen later overrides this (trackEncounters).
    if (foe && !ctx.isDupe?.(foe.species)) {
      const reason = foe.hp <= 0 ? 'Fainted' : 'Ended without a catch';
      next = {
        ...next,
        claims: { ...next.claims, [fight.areaKey]: { outcome: 'Failed', species: foe.species, date: now, reason, automatic: true } },
      };
      next = pushEvent(next, { kind: 'encounter', at: now, areaKey: fight.areaKey, species: foe.species, outcome: 'Failed', reason });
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
  // An illegal catch was only marked dead; bringing it back is not a revive.
  if (death.illegal) return { ...run, deaths };
  return pushEvent({ ...run, deaths }, { kind: 'revive', at: now, monId, species: death.species });
}

/**
 * Level-ups between two looks at the same team: a Pokémon (same identity) whose level rose.
 * Credited to the fight in progress when there is one.
 */
export function recordLevelUps(run: RunData, before: Mon[], ctx: { areaKey?: string } = {}, now = Date.now()): RunData {
  const old = new Map(before.map((m) => [m.id, m.level]));
  let next = run;
  for (const mon of run.party) {
    const from = old.get(mon.id);
    if (mon.isEgg || from === undefined || !(mon.level > from)) continue;
    const fight = run.currentFight;
    const areaKey = fight?.areaKey ?? ctx.areaKey;
    next = pushEvent(next, {
      kind: 'level',
      at: now,
      monId: mon.id,
      species: mon.species,
      ...(mon.nickname ? { nickname: mon.nickname } : {}),
      from,
      to: mon.level,
      ...(areaKey ? { areaKey } : {}),
      ...(fight?.trainerId ? { trainerId: fight.trainerId } : {}),
    });
  }
  return next;
}
