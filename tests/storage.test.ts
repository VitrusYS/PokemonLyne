import test from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import { ConflictError, LEGACY_RUN_KEY, backupText, loadWorkspace, openDatabase, parseBackup, saveWorkspace } from '../src/storage';
import { addProfile, currentAttempt, updateRun } from '../src/workspace';

const legacy = (value?: unknown) => ({ getItem: (k: string) => (k === LEGACY_RUN_KEY && value ? JSON.stringify(value) : null) });

test('first start copies the earlier V2 run into profile Main without touching it', async () => {
  const db = await openDatabase(new IDBFactory());
  const old = { cursor: 4, wins: { calvin: 1 }, useLive: true };
  const { ws, rev, migrated } = await loadWorkspace(db, legacy(old));
  assert.equal(migrated, true);
  assert.equal(rev, 0);
  assert.equal(ws.profiles[0].name, 'Main');
  assert.equal(ws.settings.livePaused, false, 'live tracking starts on');
  assert.deepEqual(currentAttempt(ws).run.wins, { calvin: 1 });
  assert.equal(currentAttempt(ws).run.cursor, 4);
});

test('saves round-trip, write only changed runs and survive reloads', async () => {
  const factory = new IDBFactory(), db = await openDatabase(factory);
  let { ws } = await loadWorkspace(db);
  let rev = await saveWorkspace(db, ws, undefined, 0);
  const prev = ws;
  ws = addProfile(ws, 'Streaming');
  ws = updateRun(ws, currentAttempt(ws).id, (r) => ({ ...r, cursor: 7 }));
  rev = await saveWorkspace(db, ws, prev, rev);
  const again = await loadWorkspace(await openDatabase(factory));
  assert.equal(again.rev, 2);
  assert.deepEqual(again.ws.profiles.map((p) => p.name), ['Main', 'Streaming']);
  assert.equal(currentAttempt(again.ws).run.cursor, 7);
  assert.equal(again.ws.activeProfileId, ws.activeProfileId);
});

test('a save from a stale tab is rejected instead of overwriting newer data', async () => {
  const db = await openDatabase(new IDBFactory());
  const { ws } = await loadWorkspace(db);
  await saveWorkspace(db, ws, undefined, 0);
  await assert.rejects(saveWorkspace(db, ws, undefined, 0), ConflictError);
});

test('backups restore the complete workspace and reject other files', async () => {
  const db = await openDatabase(new IDBFactory());
  let { ws } = await loadWorkspace(db);
  ws = addProfile(ws, 'Testing');
  const restored = parseBackup(backupText(ws));
  assert.deepEqual(restored.profiles.map((p) => p.name), ['Main', 'Testing']);
  assert.throws(() => parseBackup('{"hello":1}'), /not a Pokémon Lyne backup/);
  const rev = await saveWorkspace(db, restored, undefined, 0);
  assert.equal((await loadWorkspace(db)).ws.profiles.length, 2);
  assert.equal(rev, 1);
});

test('recorded fights are stored one per record; only changed fights are rewritten', async () => {
  const factory = new IDBFactory(), db = await openDatabase(factory);
  let { ws } = await loadWorkspace(db);
  const id = currentAttempt(ws).id;
  const line = (n: number) => [{ id: 'n' + n, battle: { turn: n } }];
  ws = updateRun(ws, id, (r) => ({ ...r, recorded: { a: line(1), b: line(2) } }));
  let rev = await saveWorkspace(db, ws, undefined, 0);
  const keys = async () => (await new Promise<IDBValidKey[]>((res) => { const r = db.transaction('records').objectStore('records').getAllKeys(); r.onsuccess = () => res(r.result); })).map(String).sort();
  assert.deepEqual((await keys()).filter((k) => k.startsWith('rec:')), [`rec:${id}:a`, `rec:${id}:b`]);
  const prev = ws;
  ws = updateRun(ws, id, (r) => { const { a, ...rest } = r.recorded; return { ...r, recorded: { ...rest, c: line(3) } }; });
  rev = await saveWorkspace(db, ws, prev, rev);
  assert.deepEqual((await keys()).filter((k) => k.startsWith('rec:')), [`rec:${id}:b`, `rec:${id}:c`]);
  const loaded = await loadWorkspace(await openDatabase(factory));
  assert.deepEqual(Object.keys(currentAttempt(loaded.ws).run.recorded).sort(), ['b', 'c']);
  assert.equal(loaded.fullWrite, false);
});

test('older saves with fights inside the run record load and ask for a full rewrite', async () => {
  const factory = new IDBFactory(), db = await openDatabase(factory);
  const { ws } = await loadWorkspace(db);
  const id = currentAttempt(ws).id;
  const tx = db.transaction('records', 'readwrite'), store = tx.objectStore('records');
  store.put({ rev: 1, savedAt: 0, workspace: { ...ws, profiles: ws.profiles.map((p) => ({ ...p, attempts: p.attempts.map(({ run, ...a }) => a) })) } }, 'meta');
  store.put({ ...currentAttempt(ws).run, recorded: { old: [{ id: 'x' }] } }, 'run:' + id);
  await new Promise((r) => (tx.oncomplete = r));
  const loaded = await loadWorkspace(db);
  assert.equal(loaded.fullWrite, true);
  assert.deepEqual(Object.keys(currentAttempt(loaded.ws).run.recorded), ['old']);
  await saveWorkspace(db, loaded.ws, undefined, loaded.rev);
  const again = await loadWorkspace(db);
  assert.equal(again.fullWrite, false);
  assert.deepEqual(Object.keys(currentAttempt(again.ws).run.recorded), ['old']);
});

test('lynes are saved per profile as their own records', async () => {
  const { createLyne } = await import('../src/lyne');
  const { updateLynes } = await import('../src/workspace');
  const factory = new IDBFactory(), db = await openDatabase(factory);
  let { ws } = await loadWorkspace(db);
  const pid = ws.profiles[0].id;
  const battle = { mode: 'rnb', team: [], foes: [], active: 0, opponent: 0 } as any;
  const a = createLyne({ id: 'a', name: 'A', battle, pos: { x: 0, y: 0 }, now: 1 }), b = createLyne({ id: 'b', name: 'B', battle, pos: { x: 0, y: 0 }, now: 1 });
  ws = updateLynes(ws, pid, () => [a, b]);
  let rev = await saveWorkspace(db, ws, undefined, 0);
  const keys = async () => {
    const tx = (await openDatabase(factory)).transaction('records'), r = tx.objectStore('records').getAllKeys();
    return new Promise<string[]>((res) => (r.onsuccess = () => res((r.result as string[]).filter((k) => k.startsWith('lyne:')).sort())));
  };
  assert.deepEqual(await keys(), [`lyne:${pid}:a`, `lyne:${pid}:b`]);
  const prev = ws;
  ws = updateLynes(ws, pid, (l) => [{ ...l[0], name: 'A2' }]);
  rev = await saveWorkspace(db, ws, prev, rev);
  assert.deepEqual(await keys(), [`lyne:${pid}:a`]);
  const again = await loadWorkspace(await openDatabase(factory));
  assert.deepEqual(again.ws.profiles[0].lynes!.map((l) => l.name), ['A2']);
  assert.deepEqual(parseBackup(backupText(again.ws)).profiles[0].lynes!.map((l) => l.name), ['A2']);
});
