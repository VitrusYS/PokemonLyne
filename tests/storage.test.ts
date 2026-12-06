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
