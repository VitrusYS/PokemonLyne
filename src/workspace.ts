import { type DamageMode, isDamageMode } from './damageMode';
// Profiles own numbered attempts. Every profile follows the same Nuzlocke rules.
// All functions are pure: they return a new workspace and never mutate their input.
import type { Battle, Mon } from './engine';
import type { CurrentFight, Death, MonStat, MoveStat, RunEvent } from './runEvents';
import { linesToLynes, type Lyne } from './lyne';

export type RunData = {
  cursor: number;
  wins: Record<string, number>;
  visited: Record<string, boolean>;
  claims: Record<string, any>;
  collected: Record<string, boolean>;
  party: Mon[];
  box: Mon[];
  enabledMethods: Record<string, boolean>;
  lines: Record<string, any[]>;
  recorded: Record<string, any[]>;
  /** Last wild encounter seen in this attempt, used to recognise the catch afterwards. */
  lastWild?: { areaKey: string; species: string; at: number };
  /** Append-only history: fights, deaths, encounters, revives. */
  events?: RunEvent[];
  /** Dead Pokémon by id. Nuzlocke rules: fainted means dead until the player revives it. */
  deaths?: Record<string, Death>;
  currentFight?: CurrentFight;
  /** Older per-move counter; newer data lives in moveStats. */
  moveUses?: Record<string, number>;
  monStats?: Record<string, MonStat>;
  moveStats?: Record<string, MoveStat>;
  /** Held items consumed in battle, by item. */
  itemUses?: Record<string, number>;
  /** Healing from the bag in battle (estimated). */
  bagUses?: number;
  /** First Pokémon seen in this attempt. */
  starter?: string;
  /** PC box names as the game shows them. */
  pcBoxes?: { index: number; name: string; wallpaper: number }[];
  /** Rule warnings the player dismissed, by warning id. */
  dismissedWarnings?: Record<string, number>;
  /** Illegal tag on Pokémon caught against the rules, by Pokémon id. The player can remove it. */
  illegal?: Record<string, { rule: 'used-area' | 'dupe-catch'; at: number }>;
  /** Which Elite Four this attempt fights: Run & Bun offers singles or doubles. */
  league?: 'singles' | 'doubles';
  /** Lynes from the profile library loaded into this attempt. */
  loadedLynes?: string[];
};
export type AttemptStatus = 'active' | 'wiped' | 'ended' | 'reset';
export type Attempt = {
  id: string;
  number: number;
  status: AttemptStatus;
  startedAt: number;
  endedAt?: number;
  endReason?: string;
  /** Save identity of the game this attempt follows, when the Lua feed reports one. */
  saveKey?: string;
  playerName?: string;
  run: RunData;
};
export type PlannerSettings = { grid: boolean; anyMove?: boolean; onlyLoaded?: boolean };
export type Profile = {
  id: string;
  name: string;
  color: string;
  createdAt: number;
  attempts: Attempt[];
  /** Library of fight plans; attempts choose which are loaded. */
  lynes?: Lyne[];
  planner?: PlannerSettings;
};
export type Prompt =
  | { kind: 'new-game'; saveKey: string; playerName?: string }
  | { kind: 'reset'; attemptId: string };
export type Workspace = {
  schema: 2;
  activeProfileId: string;
  profiles: Profile[];
  /** Live tracking runs by default; the player can pause it. */
  settings: { livePaused: boolean; damageMode?: DamageMode };
  prompt?: Prompt;
  /** Games the player chose not to track; the feed keeps showing but nothing is recorded. */
  ignoredSaveKeys?: string[];
};

export const PROFILE_COLORS = ['#8fd16a', '#5fb3e8', '#e8a65f', '#c58be8', '#e86f6f', '#e8d35f'];
export const emptyRun = (): RunData => ({
  cursor: 0,
  wins: {},
  visited: {},
  claims: {},
  collected: {},
  party: [],
  box: [],
  enabledMethods: {},
  lines: {},
  recorded: {},
});
const uid = () =>
  globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36) + Math.random().toString(36).slice(2);

function newAttempt(number: number, now: number, saveKey?: string, playerName?: string, run = emptyRun()): Attempt {
  return {
    id: uid(),
    number,
    status: 'active',
    startedAt: now,
    ...(saveKey ? { saveKey } : {}),
    ...(playerName ? { playerName } : {}),
    run,
  };
}
export function newProfile(name: string, color = PROFILE_COLORS[0], now = Date.now()): Profile {
  return { id: uid(), name: name.trim() || 'Profile', color, createdAt: now, attempts: [newAttempt(1, now)] };
}
export function initialWorkspace(now = Date.now(), run?: Partial<RunData>): Workspace {
  const profile = newProfile('Main', PROFILE_COLORS[0], now);
  if (run) profile.attempts[0].run = { ...emptyRun(), ...run };
  return { schema: 2, activeProfileId: profile.id, profiles: [profile], settings: { livePaused: false } };
}

export const activeProfile = (ws: Workspace) =>
  ws.profiles.find((p) => p.id === ws.activeProfileId) ?? ws.profiles[0];
export const latestAttempt = (p: Profile) => p.attempts[p.attempts.length - 1];
export const currentAttempt = (ws: Workspace) => latestAttempt(activeProfile(ws));
export function findAttempt(ws: Workspace, attemptId: string) {
  for (const profile of ws.profiles) {
    const attempt = profile.attempts.find((a) => a.id === attemptId);
    if (attempt) return { profile, attempt };
  }
  return undefined;
}
/** The newest attempt bound to a game, in any profile. */
export function attemptForSave(ws: Workspace, saveKey: string) {
  let found: { profile: Profile; attempt: Attempt } | undefined;
  for (const profile of ws.profiles)
    for (const attempt of profile.attempts)
      if (attempt.saveKey === saveKey && (!found || attempt.startedAt >= found.attempt.startedAt))
        found = { profile, attempt };
  return found;
}

function mapAttempt(ws: Workspace, attemptId: string, fn: (a: Attempt) => Attempt): Workspace {
  return {
    ...ws,
    profiles: ws.profiles.map((p) =>
      p.attempts.some((a) => a.id === attemptId)
        ? { ...p, attempts: p.attempts.map((a) => (a.id === attemptId ? fn(a) : a)) }
        : p,
    ),
  };
}
function mapProfile(ws: Workspace, profileId: string, fn: (p: Profile) => Profile): Workspace {
  return { ...ws, profiles: ws.profiles.map((p) => (p.id === profileId ? fn(p) : p)) };
}

export function updateRun(ws: Workspace, attemptId: string, fn: (run: RunData) => RunData): Workspace {
  return mapAttempt(ws, attemptId, (a) => {
    const run = fn(a.run);
    return run === a.run ? a : { ...a, run };
  });
}

// ---- Profiles ----
export function addProfile(ws: Workspace, name: string, color?: string, now = Date.now()): Workspace {
  const profile = newProfile(name, color ?? PROFILE_COLORS[ws.profiles.length % PROFILE_COLORS.length], now);
  return { ...ws, profiles: [...ws.profiles, profile], activeProfileId: profile.id };
}
export function editProfile(ws: Workspace, profileId: string, patch: { name?: string; color?: string }): Workspace {
  return mapProfile(ws, profileId, (p) => ({
    ...p,
    ...(patch.name !== undefined && patch.name.trim() ? { name: patch.name.trim() } : {}),
    ...(patch.color ? { color: patch.color } : {}),
  }));
}
export function removeProfile(ws: Workspace, profileId: string): Workspace {
  if (ws.profiles.length <= 1) throw new Error('Keep at least one profile.');
  const profiles = ws.profiles.filter((p) => p.id !== profileId);
  return {
    ...ws,
    profiles,
    activeProfileId: ws.activeProfileId === profileId ? profiles[0].id : ws.activeProfileId,
  };
}
export const selectProfile = (ws: Workspace, profileId: string): Workspace =>
  ws.profiles.some((p) => p.id === profileId) ? { ...ws, activeProfileId: profileId } : ws;

// ---- Attempt lifecycle ----
function close(a: Attempt, status: Exclude<AttemptStatus, 'active'>, reason: string, now: number): Attempt {
  return a.status === 'active' ? { ...a, status, endedAt: now, endReason: reason } : a;
}
/** Ends the profile's running attempt (if any) and starts the next number. */
export function startAttempt(
  ws: Workspace,
  profileId: string,
  now = Date.now(),
  game?: { saveKey?: string; playerName?: string },
  reason = 'New attempt started',
): Workspace {
  return mapProfile(ws, profileId, (p) => {
    const attempts = p.attempts.map((a) => close(a, 'reset', reason, now));
    const number = Math.max(0, ...p.attempts.map((a) => a.number)) + 1;
    return { ...p, attempts: [...attempts, newAttempt(number, now, game?.saveKey, game?.playerName)] };
  });
}
export function endAttempt(ws: Workspace, attemptId: string, reason = 'Ended manually', now = Date.now()): Workspace {
  return mapAttempt(ws, attemptId, (a) => close(a, 'ended', reason, now));
}
export function markWiped(ws: Workspace, attemptId: string, now = Date.now()): Workspace {
  return mapAttempt(ws, attemptId, (a) => close(a, 'wiped', 'Team wiped', now));
}
/** Reopens a finished attempt. Only the newest attempt of a profile can continue. */
export function unfreezeAttempt(ws: Workspace, attemptId: string): Workspace {
  const found = findAttempt(ws, attemptId);
  if (!found) throw new Error('Attempt not found.');
  if (latestAttempt(found.profile).id !== attemptId)
    throw new Error('A newer attempt exists in this profile. Only the newest attempt can continue.');
  return mapAttempt(ws, attemptId, ({ endedAt, endReason, ...a }) => ({ ...a, status: 'active' }));
}

// ---- Live observations ----
const isEmptyRun = (run: RunData) =>
  !run.party.length && !run.box.length && !Object.keys(run.wins).length && !Object.keys(run.claims).length &&
  !Object.keys(run.recorded).length;
const owned = (party: Mon[], box: Mon[]) => party.length + box.length;
const HOMETOWN = /littleroot/i;
/** Live data reports current HP only; deaths are remembered by the run. */
const withDeaths = (mons: Mon[], run: RunData) =>
  mons.map((m) => (run.deaths?.[m.id] ? { ...m, dead: true } : m.dead ? { ...m, dead: false } : m));

export type Observation = {
  ws: Workspace;
  /** Attempt that receives this observation, if any. */
  attemptId?: string;
  /** False while the attempt is frozen, the game is unassigned or a prompt waits for an answer. */
  recording: boolean;
};

/**
 * Routes a live battle snapshot to an attempt and applies automatic lifecycle rules:
 * a new game starts or binds an attempt, a full party faint freezes the attempt as wiped,
 * and a drop to one owned Pokémon (or a fresh start in the hometown) asks whether the player reset.
 */
export function observe(ws: Workspace, battle: Battle, now = Date.now(), playerName?: string): Observation {
  const saveKey = battle.liveInfo?.saveKey;
  if (saveKey && ws.ignoredSaveKeys?.includes(saveKey)) return { ws, recording: false };
  let target = saveKey ? attemptForSave(ws, saveKey) : undefined;

  if (!saveKey) {
    // Older readers send no identity: follow the attempt the player is looking at.
    const profile = activeProfile(ws), attempt = latestAttempt(profile);
    target = { profile, attempt };
  } else if (!target) {
    const profile = activeProfile(ws), latest = latestAttempt(profile);
    if (latest.status === 'active' && !latest.saveKey && isEmptyRun(latest.run)) {
      ws = mapAttempt(ws, latest.id, (a) => ({ ...a, saveKey, ...(playerName ? { playerName } : {}) }));
    } else if (latest.status !== 'active') {
      ws = startAttempt(ws, profile.id, now, { saveKey, playerName });
    } else {
      // The active profile is still mid-run: ask which profile this new game belongs to.
      if (ws.prompt?.kind !== 'new-game' || ws.prompt.saveKey !== saveKey)
        ws = { ...ws, prompt: { kind: 'new-game', saveKey, ...(playerName ? { playerName } : {}) } };
      return { ws, recording: false };
    }
    target = attemptForSave(ws, saveKey)!;
  }

  const { attempt } = target;
  if (attempt.status !== 'active') return { ws, attemptId: attempt.id, recording: false };
  if (ws.prompt?.kind === 'reset' && ws.prompt.attemptId === attempt.id)
    return { ws, attemptId: attempt.id, recording: false };

  const party = battle.team ?? [];
  const pcComplete = battle.pc?.status === 'complete';
  const box = pcComplete ? battle.box ?? [] : attempt.run.box;

  const ending = battle.liveInfo?.ending;
  const lostWatchedFight =
    !!ending && !!attempt.run.currentFight &&
    ending.foes.map((m) => m.id).join() === attempt.run.currentFight.foeIds.join() &&
    ending.team.filter((m) => !m.isEgg).every((m) => m.hp <= 0);
  if ((party.length && party.every((m) => m.hp <= 0)) || lostWatchedFight) {
    ws = markWiped(updateRun(ws, attempt.id, (r) => ({ ...r, party: withDeaths(party, r) })), attempt.id, now);
    return { ws, attemptId: attempt.id, recording: true };
  }
  const outside = battle.liveInfo?.phase === 'outside';
  const area = battle.liveInfo?.location?.areaName ?? battle.liveInfo?.observedArea ?? '';
  const before = owned(attempt.run.party, attempt.run.box);
  const progressed = before >= 2 || Object.keys(attempt.run.wins).length > 0 || Object.keys(attempt.run.claims).length > 0;
  // A reset shows up as owning at most one Pokémon after owning two or more, or as a
  // one-Pokémon game back in the hometown after the attempt already made progress.
  if (outside && pcComplete && owned(party, box) <= 1 && (before >= 2 || (HOMETOWN.test(area) && progressed))) {
    return { ws: { ...ws, prompt: { kind: 'reset', attemptId: attempt.id } }, attemptId: attempt.id, recording: false };
  }
  if (party.length)
    ws = updateRun(ws, attempt.id, (r) => ({
      ...r,
      party: withDeaths(party, r),
      ...(pcComplete ? { box: withDeaths(box, r), ...(battle.pc?.boxes?.length ? { pcBoxes: battle.pc.boxes } : {}) } : {}),
      ...(!r.starter && !r.party.length && !r.box.length ? { starter: party[0].species } : {}),
    }));
  return { ws, attemptId: attempt.id, recording: true };
}

// ---- Encounters ----
/**
 * Remembers the wild Pokémon the player is facing in an area and marks the area as caught when a
 * new Pokémon of that species shows up in the team or box afterwards. Areas that already have a
 * result keep it. Failed attempts are not inferred here.
 */
export function trackEncounters(
  ws: Workspace,
  attemptId: string,
  before: RunData,
  battle: Battle,
  areaKey?: string,
  now = Date.now(),
  /** True when the species' family was already owned before this catch. */
  isDupe?: (species: string) => boolean,
): Workspace {
  return updateRun(ws, attemptId, (run) => {
    let next = run;
    const foe = battle.foes?.[battle.opponent];
    if (battle.liveInfo?.phase === 'active' && battle.liveInfo.battleType === 'wild' && areaKey && foe)
      if (next.lastWild?.areaKey !== areaKey || next.lastWild.species !== foe.species)
        next = { ...next, lastWild: { areaKey, species: foe.species, at: now } };
    // Catch evidence only follows the wild battle in the same place: a trainer battle or walking
    // into another area ends the wait, so a later gift, trade or egg of that species is not a catch.
    const phase = battle.liveInfo?.phase;
    if (
      next.lastWild &&
      ((phase === 'active' && battle.liveInfo?.battleType === 'trainer') ||
        (phase === 'outside' && areaKey && areaKey !== next.lastWild.areaKey))
    ) {
      const { lastWild, ...rest } = next;
      next = rest;
    }
    const wild = next.lastWild;
    if (!wild) return next;
    const seen = new Set([...before.party, ...before.box].map((m) => m.id));
    const caught = [...next.party, ...next.box].find((m) => !seen.has(m.id) && m.species === wild.species);
    if (!caught) return next;
    const { lastWild, ...rest } = next;
    const existing = rest.claims[wild.areaKey];
    // Catch evidence can arrive after the battle-exit update (e.g. sent to the PC): it replaces an
    // automatic "Failed" for this same Pokémon, never a result the player entered.
    const replaceable = existing?.automatic && existing.outcome === 'Failed' && existing.species === wild.species;
    const who = { species: caught.species, monId: caught.id, ...(caught.nickname ? { nickname: caught.nickname } : {}), areaKey: wild.areaKey };
    if (existing && !replaceable) {
      // The same catch the player already entered by hand is not a second encounter.
      if (existing.outcome === 'Caught' && existing.species === caught.species) return rest;
      return markIllegal({ ...rest, events: [...(rest.events ?? []), { kind: 'rule', rule: 'used-area', marked: true, at: now, ...who }] }, caught, 'used-area', wild.areaKey, now);
    }
    // Owner's rule: an illegal catch (duplicate family) leaves the area as it was; the encounter is
    // still free. Only the Pokémon gets the Illegal tag.
    if (isDupe?.(caught.species))
      return markIllegal({ ...rest, events: [...(rest.events ?? []), { kind: 'rule', rule: 'dupe-catch', marked: true, at: now, ...who }] }, caught, 'dupe-catch', wild.areaKey, now);
    const claimed: RunData = {
      ...rest,
      claims: {
        ...rest.claims,
        [wild.areaKey]: {
          outcome: 'Caught',
          species: caught.species,
          ...(caught.nickname ? { nickname: caught.nickname } : {}),
          date: now,
          automatic: true,
        },
      },
      events: [
        ...(rest.events ?? []).filter((e) => !(replaceable && e.kind === 'encounter' && e.areaKey === wild.areaKey && e.outcome === 'Failed')),
        { kind: 'encounter', at: now, areaKey: wild.areaKey, species: caught.species, outcome: 'Caught' },
      ],
    };
    return claimed;
  });
}

/**
 * Owner's rule: a Pokémon caught against the rules (used area, duplicate family) counts as dead and
 * carries an Illegal tag. The player can remove the tag or bring it back in Team & Box.
 */
function markIllegal(run: RunData, mon: Mon, rule: 'used-area' | 'dupe-catch', areaKey: string, now: number): RunData {
  const death: Death = {
    monId: mon.id,
    species: mon.species,
    ...(mon.nickname ? { nickname: mon.nickname } : {}),
    level: mon.level,
    at: now,
    areaKey,
    illegal: rule,
  };
  return {
    ...run,
    deaths: { ...(run.deaths ?? {}), [mon.id]: death },
    illegal: { ...(run.illegal ?? {}), [mon.id]: { rule, at: now } },
  };
}

// ---- Prompt answers ----
/** New game belongs to the chosen profile: its running attempt ends as a reset. */
export function assignNewGame(ws: Workspace, profileId: string, now = Date.now()): Workspace {
  if (ws.prompt?.kind !== 'new-game') return ws;
  const { saveKey, playerName } = ws.prompt;
  const profile = ws.profiles.find((p) => p.id === profileId);
  if (!profile) return ws;
  const latest = latestAttempt(profile);
  let next: Workspace = { ...ws, prompt: undefined, activeProfileId: profileId };
  next =
    latest.status === 'active' && !latest.saveKey && isEmptyRun(latest.run)
      ? mapAttempt(next, latest.id, (a) => ({ ...a, saveKey, ...(playerName ? { playerName } : {}) }))
      : startAttempt(next, profileId, now, { saveKey, playerName }, 'New game started');
  return next;
}
export function ignoreNewGame(ws: Workspace): Workspace {
  if (ws.prompt?.kind !== 'new-game') return ws;
  return { ...ws, prompt: undefined, ignoredSaveKeys: [...(ws.ignoredSaveKeys ?? []), ws.prompt.saveKey] };
}
/** Player confirmed a reset: the attempt ends and the same game continues as the next attempt. */
export function confirmReset(ws: Workspace, now = Date.now()): Workspace {
  if (ws.prompt?.kind !== 'reset') return ws;
  const found = findAttempt(ws, ws.prompt.attemptId);
  if (!found) return { ...ws, prompt: undefined };
  const { saveKey, playerName } = found.attempt;
  return startAttempt({ ...ws, prompt: undefined }, found.profile.id, now, { saveKey, playerName }, 'Reset');
}
/** Not a reset (e.g. Pokémon moved somewhere the reader cannot see): keep recording. */
export function dismissReset(ws: Workspace, battle?: Battle): Workspace {
  if (ws.prompt?.kind !== 'reset') return ws;
  const attemptId = ws.prompt.attemptId;
  let next: Workspace = { ...ws, prompt: undefined };
  if (battle?.team?.length)
    next = updateRun(next, attemptId, (r) => ({
      ...r,
      party: battle.team,
      ...(battle.pc?.status === 'complete' ? { box: battle.box ?? [] } : {}),
    }));
  return next;
}

// ---- Validation and summaries ----
export function validateWorkspace(value: any): Workspace {
  if (!value || value.schema !== 2 || !Array.isArray(value.profiles) || !value.profiles.length)
    throw new Error('Not a Pokémon Lyne workspace.');
  for (const p of value.profiles) {
    if (typeof p.id !== 'string' || typeof p.name !== 'string' || !Array.isArray(p.attempts) || !p.attempts.length)
      throw new Error('Invalid profile.');
    for (const a of p.attempts)
      if (typeof a.id !== 'string' || !Number.isInteger(a.number) || !['active', 'wiped', 'ended', 'reset'].includes(a.status) || !a.run)
        throw new Error('Invalid attempt.');
  }
  const ws = value as Workspace;
  return {
    ...ws,
    settings: { livePaused: !!ws.settings?.livePaused, ...(isDamageMode(ws.settings?.damageMode) ? { damageMode: ws.settings.damageMode } : {}) },
    activeProfileId: ws.profiles.some((p) => p.id === ws.activeProfileId) ? ws.activeProfileId : ws.profiles[0].id,
    profiles: ws.profiles.map((p) => ({
      ...p,
      lynes: Array.isArray(p.lynes) ? p.lynes : [],
      planner: { grid: p.planner?.grid ?? true, ...(p.planner?.anyMove ? { anyMove: true } : {}), ...(p.planner?.onlyLoaded ? { onlyLoaded: true } : {}) },
      attempts: p.attempts.map((a) => ({ ...a, run: { ...emptyRun(), ...a.run } })),
    })),
  };
}
// ---- Lyne library ----
export function updateLynes(ws: Workspace, profileId: string, fn: (lynes: Lyne[]) => Lyne[]): Workspace {
  return mapProfile(ws, profileId, (p) => {
    const lynes = fn(p.lynes ?? []);
    return lynes === p.lynes ? p : { ...p, lynes };
  });
}
export const setPlannerSettings = (ws: Workspace, profileId: string, patch: Partial<PlannerSettings>): Workspace =>
  mapProfile(ws, profileId, (p) => ({ ...p, planner: { grid: true, ...p.planner, ...patch } }));
/** Loads or unloads lynes for one attempt. */
export const setLoaded = (ws: Workspace, attemptId: string, ids: string[]): Workspace =>
  updateRun(ws, attemptId, (r) => ({ ...r, loadedLynes: [...new Set(ids)] }));
/** Lynes of the attempt's profile that are loaded into it. */
export function loadedLynes(ws: Workspace, attemptId: string): Lyne[] {
  const found = findAttempt(ws, attemptId);
  if (!found) return [];
  const ids = new Set(found.attempt.run.loadedLynes ?? []);
  return (found.profile.lynes ?? []).filter((l) => ids.has(l.id));
}

type MigrateOptions = Omit<Parameters<typeof linesToLynes>[1], 'newId' | 'now'> & { newId: () => string; now: number };
/** Older runs kept plans in `run.lines`. They move into the profile's library, loaded in their attempt. */
export function migrateLines(ws: Workspace, o: MigrateOptions): Workspace {
  let next = ws;
  for (const profile of ws.profiles)
    for (const attempt of profile.attempts) {
      const run = attempt.run;
      if (!Object.values(run.lines ?? {}).some((nodes) => nodes?.length)) continue;
      const lynes = linesToLynes(run, o);
      next = updateLynes(next, profile.id, (list) => [...list, ...lynes]);
      next = updateRun(next, attempt.id, (r) => ({ ...r, lines: {}, loadedLynes: [...(r.loadedLynes ?? []), ...lynes.map((l) => l.id)] }));
    }
  return next;
}

export function attemptSummary(a: Attempt) {
  const run = a.run;
  return {
    wins: Object.keys(run.wins).length,
    caught: Object.values(run.claims).filter((c: any) => c?.outcome === 'Caught').length,
    deaths: Object.keys(run.deaths ?? {}).length,
  };
}

// ---- Undo for manual corrections ----
/** What a manual correction changed, so it can be reverted without touching anything recorded since. */
export type Correction = (
  | { key: string; kind: 'value'; before: unknown }
  | { key: string; kind: 'record'; before: Record<string, unknown> }
  | { key: string; kind: 'append'; added: unknown[] }
)[];
const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

export function correctionOf(before: RunData, after: RunData): Correction {
  const changes: Correction = [];
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  for (const key of keys) {
    const a = (before as any)[key], b = (after as any)[key];
    if (a === b) continue;
    if (Array.isArray(b) && (a === undefined || Array.isArray(a)) && (a ?? []).every((x: unknown, i: number) => x === b[i]))
      changes.push({ key, kind: 'append', added: b.slice((a ?? []).length) });
    else if (isRecord(b) && (a === undefined || isRecord(a))) {
      const old: Record<string, unknown> = {};
      for (const k of new Set([...Object.keys(a ?? {}), ...Object.keys(b)])) if (a?.[k] !== b[k]) old[k] = a?.[k];
      changes.push({ key, kind: 'record', before: old });
    } else changes.push({ key, kind: 'value', before: a });
  }
  return changes;
}

/** Reverts a correction on the current run, keeping everything else that happened since. */
export function undoCorrection(run: RunData, correction: Correction): RunData {
  const next: any = { ...run };
  for (const change of correction) {
    if (change.kind === 'value') {
      if (change.before === undefined) delete next[change.key];
      else next[change.key] = change.before;
    } else if (change.kind === 'append') {
      const added = new Set(change.added);
      next[change.key] = (next[change.key] ?? []).filter((x: unknown) => !added.has(x));
    } else {
      const record = { ...(next[change.key] ?? {}) };
      for (const [k, v] of Object.entries(change.before)) {
        if (v === undefined) delete record[k];
        else record[k] = v;
      }
      next[change.key] = record;
    }
  }
  return next;
}
