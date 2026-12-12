// Browser persistence for the workspace. IndexedDB keeps profile metadata in one record and each
// attempt's run in its own record, so ordinary saves only write what changed.
import { initialWorkspace, validateWorkspace, type Attempt, type RunData, type Workspace } from './workspace';
import type { Lyne } from './lyne';

const DB_NAME = 'pokemon-lyne';
const STORE = 'records';
export const LEGACY_RUN_KEY = 'pokemon-lyne-v2.run';
export const BACKUP_FORMAT = 'pokemon-lyne-backup';

type Meta = { rev: number; savedAt: number; workspace: Omit<Workspace, 'profiles'> & { profiles: any[] } };
export class ConflictError extends Error {
  constructor() {
    super('Pokémon Lyne was changed in another tab. Reload this tab to continue saving.');
  }
}

function request<T>(r: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
function done(tx: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new ConflictError());
  });
}
export function openDatabase(factory: IDBFactory = indexedDB, name = DB_NAME) {
  const open = factory.open(name, 1);
  open.onupgradeneeded = () => open.result.createObjectStore(STORE);
  return request(open);
}

// Lynes hold battle snapshots for every planned turn, so each is its own record too.
const strip = (ws: Workspace): Meta['workspace'] => ({
  ...ws,
  profiles: ws.profiles.map(({ lynes, ...p }) => ({ ...p, lyneIds: (lynes ?? []).map((l) => l.id), attempts: p.attempts.map(({ run, ...a }) => a) })),
});
const lyneKey = (profileId: string, lyneId: string) => `lyne:${profileId}:${lyneId}`;
const lynesByKey = (ws: Workspace | undefined) =>
  new Map<string, Lyne>(ws?.profiles.flatMap((p) => (p.lynes ?? []).map((l): [string, Lyne] => [lyneKey(p.id, l.id), l])) ?? []);
const runsById = (ws: Workspace | undefined) =>
  new Map<string, RunData>(ws?.profiles.flatMap((p) => p.attempts.map((a): [string, RunData] => [a.id, a.run])) ?? []);
// Recorded fights hold a full battle snapshot per turn and grow all run long, so each one is its
// own record: a save rewrites the small run record and only the fights that changed.
type StoredRun = Omit<RunData, 'recorded'> & { recorded?: RunData['recorded']; recordedIds?: string[] };
const lineKey = (attemptId: string, lineId: string) => `rec:${attemptId}:${lineId}`;
const baseRun = ({ recorded, ...run }: RunData): StoredRun => ({ ...run, recordedIds: Object.keys(recorded ?? {}) });

/** `fullWrite`: older data kept fights inside the run record; the next save must write everything. */
export type Loaded = { ws: Workspace; rev: number; migrated: boolean; fullWrite?: boolean };

export async function loadWorkspace(db: IDBDatabase, legacy?: Pick<Storage, 'getItem'>): Promise<Loaded> {
  const tx = db.transaction(STORE, 'readonly'), store = tx.objectStore(STORE);
  const meta = (await request(store.get('meta'))) as Meta | undefined;
  if (meta) {
    let fullWrite = false;
    const readRun = async (attemptId: string): Promise<Partial<RunData>> => {
      const stored = (await request(store.get('run:' + attemptId))) as StoredRun | undefined;
      if (!stored) return {};
      const { recordedIds, recorded: inline, ...run } = stored;
      if (inline) fullWrite = true;
      const lines = await Promise.all((recordedIds ?? []).map(async (id) => [id, await request(store.get(lineKey(attemptId, id)))] as const));
      return { ...run, recorded: { ...(inline ?? {}), ...Object.fromEntries(lines.filter(([, line]) => line)) } };
    };
    const readLynes = async (p: any): Promise<Lyne[]> =>
      (await Promise.all((p.lyneIds ?? []).map((id: string) => request(store.get(lyneKey(p.id, id)))))).filter(Boolean) as Lyne[];
    const profiles = await Promise.all(
      meta.workspace.profiles.map(async ({ lyneIds, ...p }: any) => ({
        ...p,
        lynes: await readLynes({ ...p, lyneIds }),
        attempts: await Promise.all(p.attempts.map(async (a: Omit<Attempt, 'run'>) => ({ ...a, run: await readRun(a.id) }))),
      })),
    );
    return { ws: validateWorkspace({ ...meta.workspace, profiles }), rev: meta.rev, migrated: false, fullWrite };
  }
  // First start: copy the earlier single-run V2 save into profile "Main", attempt 1.
  let saved: any;
  try {
    saved = JSON.parse(legacy?.getItem(LEGACY_RUN_KEY) ?? 'null');
  } catch {}
  if (saved && typeof saved === 'object') {
    const { useLive, ...run } = saved;
    return { ws: initialWorkspace(Date.now(), run), rev: 0, migrated: true };
  }
  return { ws: initialWorkspace(), rev: 0, migrated: false };
}

/** Writes changed runs and metadata atomically. Rejects if another tab saved in between. */
export async function saveWorkspace(db: IDBDatabase, ws: Workspace, previous: Workspace | undefined, rev: number) {
  const tx = db.transaction(STORE, 'readwrite'), store = tx.objectStore(STORE), finished = done(tx);
  const meta = (await request(store.get('meta'))) as Meta | undefined;
  if ((meta?.rev ?? 0) !== rev) {
    tx.abort();
    await finished.catch(() => {});
    throw new ConflictError();
  }
  const before = runsById(previous), after = runsById(ws);
  for (const [id, run] of after) {
    const old = before.get(id);
    if (old === run) continue;
    store.put(baseRun(run), 'run:' + id);
    const oldLines = old?.recorded ?? {};
    for (const [lineId, line] of Object.entries(run.recorded ?? {}))
      if (oldLines[lineId] !== line) store.put(line, lineKey(id, lineId));
    for (const lineId of Object.keys(oldLines)) if (!run.recorded?.[lineId]) store.delete(lineKey(id, lineId));
  }
  for (const [id, run] of before)
    if (!after.has(id)) {
      store.delete('run:' + id);
      for (const lineId of Object.keys(run.recorded ?? {})) store.delete(lineKey(id, lineId));
    }
  const lynesBefore = lynesByKey(previous), lynesAfter = lynesByKey(ws);
  for (const [key, lyne] of lynesAfter) if (lynesBefore.get(key) !== lyne) store.put(lyne, key);
  for (const key of lynesBefore.keys()) if (!lynesAfter.has(key)) store.delete(key);
  if (!previous) {
    // Full replace (first save or backup restore): remove records of attempts or fights that no longer exist.
    const keys = (await request(store.getAllKeys())) as string[];
    for (const key of keys) {
      if (key.startsWith('run:') && !after.has(key.slice(4))) store.delete(key);
      if (key.startsWith('lyne:') && !lynesAfter.has(key)) store.delete(key);
      if (key.startsWith('rec:')) {
        const [, attemptId, lineId] = key.split(':');
        if (!after.get(attemptId)?.recorded?.[lineId]) store.delete(key);
      }
    }
  }
  store.put({ rev: rev + 1, savedAt: Date.now(), workspace: strip(ws) } satisfies Meta, 'meta');
  await finished;
  return rev + 1;
}

export function backupText(ws: Workspace, now = new Date()) {
  return JSON.stringify({ format: BACKUP_FORMAT, version: 1, exportedAt: now.toISOString(), workspace: ws });
}
export function parseBackup(text: string): Workspace {
  let value: any;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error('This file is not a Pokémon Lyne backup.');
  }
  if (value?.format !== BACKUP_FORMAT || value.version !== 1) throw new Error('This file is not a Pokémon Lyne backup.');
  return validateWorkspace(value.workspace);
}
