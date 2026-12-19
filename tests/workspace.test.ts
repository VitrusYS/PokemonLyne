import test from 'node:test';
import assert from 'node:assert/strict';
import { makeMon, type Battle } from '../src/engine';
import { emptyRun } from '../src/workspace';
import {
  addProfile, assignNewGame, confirmReset, currentAttempt, dismissReset, endAttempt, ignoreNewGame,
  initialWorkspace, latestAttempt, observe, trackEncounters, unfreezeAttempt, updateRun, validateWorkspace, type Workspace,
} from '../src/workspace';

const mon = (species: string, hp = 30) => ({ ...makeMon(species, 'rnb', { level: 10 }), hp });
const feed = (saveKey: string | undefined, team = [mon('Treecko')], box: any[] = [], phase = 'outside'): Battle =>
  ({
    mode: 'rnb', team, foes: [], box, active: 0, opponent: 0, weather: '', terrain: '', doubles: false,
    trickRoom: false, gravity: false, playerSide: {}, foeSide: {},
    pc: { status: 'complete' },
    liveInfo: { session: 's', sequence: 1, phase, unknown: [], warnings: [], ...(saveKey ? { saveKey } : {}) },
  }) as any;
const T = 1000;

test('a fresh profile adopts the first connected game', () => {
  const ws = observe(initialWorkspace(T), feed('game-a'), T).ws;
  const a = currentAttempt(ws);
  assert.equal(a.number, 1);
  assert.equal(a.saveKey, 'game-a');
  assert.equal(a.run.party[0].species, 'Treecko');
  assert.equal(ws.prompt, undefined);
});

test('a new game while a run is active asks which profile it belongs to', () => {
  let ws = observe(initialWorkspace(T), feed('game-a'), T).ws;
  ws = addProfile(ws, 'Testing', undefined, T);
  const testing = ws.activeProfileId;
  ws = observe({ ...ws, activeProfileId: ws.profiles[0].id }, feed('game-b'), T).ws;
  assert.deepEqual(ws.prompt, { kind: 'new-game', saveKey: 'game-b' });
  const result = observe(ws, feed('game-b'), T);
  assert.equal(result.recording, false);
  ws = assignNewGame(ws, testing, T + 1);
  assert.equal(ws.prompt, undefined);
  assert.equal(ws.activeProfileId, testing);
  assert.equal(currentAttempt(ws).saveKey, 'game-b');
  assert.equal(currentAttempt(ws).number, 1, 'empty first attempt is reused');
});

test('assigning a new game to a profile mid-run resets its running attempt', () => {
  let ws = observe(initialWorkspace(T), feed('game-a', [mon('Treecko'), mon('Zigzagoon')]), T).ws;
  ws = observe(ws, feed('game-b'), T).ws;
  ws = assignNewGame(ws, ws.profiles[0].id, T + 5);
  const [first, second] = ws.profiles[0].attempts;
  assert.equal(first.status, 'reset');
  assert.equal(first.endReason, 'New game started');
  assert.equal(second.number, 2);
  assert.equal(second.saveKey, 'game-b');
});

test('after a finished attempt, a new game continues in the active profile without asking', () => {
  let ws = observe(initialWorkspace(T), feed('game-a'), T).ws;
  ws = endAttempt(ws, currentAttempt(ws).id, 'Ended manually', T + 1);
  ws = observe(ws, feed('game-c'), T + 2).ws;
  assert.equal(ws.prompt, undefined);
  assert.equal(currentAttempt(ws).number, 2);
  assert.equal(currentAttempt(ws).saveKey, 'game-c');
});

test('a full party faint freezes the attempt; unfreezing resumes recording', () => {
  let ws = observe(initialWorkspace(T), feed('game-a'), T).ws;
  ws = observe(ws, feed('game-a', [mon('Treecko', 0), mon('Wurmple', 0)], [], 'active'), T + 1).ws;
  const a = currentAttempt(ws);
  assert.equal(a.status, 'wiped');
  assert.equal(a.endReason, 'Team wiped');
  const frozen = observe(ws, feed('game-a', [mon('Treecko')]), T + 2);
  assert.equal(frozen.recording, false);
  assert.equal(currentAttempt(frozen.ws).run.party[0].hp, 0, 'frozen attempt is not overwritten');
  ws = unfreezeAttempt(ws, a.id);
  assert.equal(currentAttempt(ws).status, 'active');
  assert.equal(observe(ws, feed('game-a', [mon('Treecko'), mon('Wurmple')]), T + 3).recording, true);
});

test('only the newest attempt of a profile can be unfrozen', () => {
  let ws = observe(initialWorkspace(T), feed('game-a'), T).ws;
  const first = currentAttempt(ws).id;
  ws = endAttempt(ws, first, 'x', T);
  ws = observe(ws, feed('game-b'), T + 1).ws;
  assert.throws(() => unfreezeAttempt(ws, first), /newer attempt/);
});

test('a drop from two to one owned Pokémon asks before treating it as a reset', () => {
  const two = [mon('Treecko'), mon('Zigzagoon')];
  let ws = observe(initialWorkspace(T), feed('game-a', two), T).ws;
  const before = currentAttempt(ws).id;
  ws = observe(ws, feed('game-a', [mon('Mudkip')]), T + 1).ws;
  assert.deepEqual(ws.prompt, { kind: 'reset', attemptId: before });
  assert.equal(currentAttempt(ws).run.party.length, 2, 'nothing changes until confirmed');
  const confirmed = confirmReset(ws, T + 2);
  assert.equal(confirmed.profiles[0].attempts[0].status, 'reset');
  assert.equal(currentAttempt(confirmed).number, 2);
  assert.equal(currentAttempt(confirmed).saveKey, 'game-a');
  assert.equal(observe(confirmed, feed('game-a', [mon('Mudkip')]), T + 3).ws.prompt, undefined);
  const dismissed = dismissReset(ws, feed('game-a', [mon('Mudkip')]));
  assert.equal(dismissed.prompt, undefined);
  assert.equal(latestAttempt(dismissed.profiles[0]).number, 1);
  assert.equal(currentAttempt(dismissed).run.party.length, 1);
});

test('ignored games are never recorded', () => {
  let ws = observe(initialWorkspace(T), feed('game-a', [mon('Treecko'), mon('Zigzagoon')]), T).ws;
  ws = ignoreNewGame(observe(ws, feed('game-z'), T).ws);
  const r = observe(ws, feed('game-z'), T);
  assert.equal(r.recording, false);
  assert.equal(r.ws.prompt, undefined);
});

test('workspace validation fills defaults and rejects broken data', () => {
  const ws: Workspace = initialWorkspace(T);
  const raw = JSON.parse(JSON.stringify(ws));
  delete raw.profiles[0].attempts[0].run.box;
  assert.deepEqual(validateWorkspace(raw).profiles[0].attempts[0].run.box, []);
  assert.throws(() => validateWorkspace({ schema: 1 }));
});

test('a one-Pokémon game back in the hometown after progress also asks about a reset', () => {
  const home = (b: Battle) => ({ ...b, liveInfo: { ...b.liveInfo!, location: { areaName: 'Littleroot Town' } } }) as any;
  let ws = observe(initialWorkspace(T), feed('game-a'), T).ws;
  assert.equal(observe(ws, home(feed('game-a')), T).ws.prompt, undefined, 'no progress yet: just the start of the run');
  ws = updateRun(ws, currentAttempt(ws).id, (r) => ({ ...r, wins: { calvin: 1 } }));
  assert.equal(observe(ws, home(feed('game-a')), T).ws.prompt?.kind, 'reset');
  assert.equal(observe(ws, feed('game-a'), T).ws.prompt, undefined, 'elsewhere one Pokémon after a win is normal');
});

test('a new Pokémon after a wild battle marks the area as caught', () => {
  const wild = (species: string) => {
    const b = feed('game-a', [mon('Treecko'), mon('Zigzagoon')], [], 'active');
    b.foes = [mon(species)];
    (b.liveInfo as any).battleType = 'wild';
    return b;
  };
  let ws = observe(initialWorkspace(T), feed('game-a', [mon('Treecko'), mon('Zigzagoon')]), T).ws;
  const id = currentAttempt(ws).id;
  const step = (battle: Battle, area?: string) => {
    const before = currentAttempt(ws).run;
    ws = observe(ws, battle, T).ws;
    ws = trackEncounters(ws, id, before, battle, area, T);
  };
  step(wild('Poochyena'), 'route101');
  assert.equal(currentAttempt(ws).run.lastWild?.species, 'Poochyena');
  const after = feed('game-a', [mon('Treecko'), mon('Zigzagoon'), { ...mon('Poochyena'), id: 'new-1', nickname: 'Bite' }]);
  step(after, 'route101');
  assert.deepEqual(
    { ...currentAttempt(ws).run.claims.route101, date: 0 },
    { outcome: 'Caught', species: 'Poochyena', nickname: 'Bite', date: 0, automatic: true },
  );
  assert.equal(currentAttempt(ws).run.lastWild, undefined);
  // A second catch in a used area keeps the first result.
  step(wild('Wurmple'), 'route101');
  step(feed('game-a', [...after.team, { ...mon('Wurmple'), id: 'new-2' }]), 'route101');
  assert.equal(currentAttempt(ws).run.claims.route101.species, 'Poochyena');
});

test('a catch seen after the exit replaces the automatic Failed, but not a manual result', () => {
  const base = { ...emptyRun(), party: [mon('Treecko')], lastWild: { areaKey: 'route101', species: 'Poochyena', at: T } };
  const ws0 = updateRun(initialWorkspace(T), currentAttempt(initialWorkspace(T)).id, (r) => r);
  const auto = { ...base, claims: { route101: { outcome: 'Failed', species: 'Poochyena', automatic: true, date: T } }, events: [{ kind: 'encounter', at: T, areaKey: 'route101', species: 'Poochyena', outcome: 'Failed' }] } as any;
  const manual = { ...base, claims: { route101: { outcome: 'Failed', species: 'Poochyena', date: T } } } as any;
  const withRun = (run: any) => updateRun(ws0, currentAttempt(ws0).id, () => run);
  const caught = (ws: Workspace, run: any) => trackEncounters(ws, currentAttempt(ws).id, run, { ...feed('g', [mon('Treecko'), { ...mon('Poochyena'), id: 'c1' }]), box: [] } as any, undefined, T + 1);
  const a = caught(withRun({ ...auto, party: [mon('Treecko'), { ...mon('Poochyena'), id: 'c1' }] }), auto);
  assert.equal(currentAttempt(a).run.claims.route101.outcome, 'Caught');
  assert.deepEqual(currentAttempt(a).run.events?.map((e: any) => e.outcome), ['Caught']);
  const m = caught(withRun({ ...manual, party: [mon('Treecko'), { ...mon('Poochyena'), id: 'c1' }] }), manual);
  assert.equal(currentAttempt(m).run.claims.route101.outcome, 'Failed');
});

test('old per-trainer lines move into the profile library once, loaded in their attempt', async () => {
  const { migrateLines, initialWorkspace, currentAttempt: cur, loadedLynes } = await import('../src/workspace');
  const battle = { mode: 'rnb', team: [], foes: [], active: 0, opponent: 0 } as any;
  const ws = initialWorkspace(1, { lines: { t1: [{ id: 'x', parent: 'obs', battle }], t2: [{ id: 'y', battle }], t3: [] } } as any);
  let i = 0;
  const o = { battleFor: (_k: string, n: any[]) => n[0].battle, nameFor: (k: string) => k, trainerIdFor: (k: string) => k, newId: () => 'n' + i++, now: 2 };
  const once = migrateLines(ws, o), twice = migrateLines(once, o);
  assert.equal(once.profiles[0].lynes!.length, 2);
  assert.deepEqual(cur(once).run.lines, {});
  assert.deepEqual(loadedLynes(once, cur(once).id).map((l) => l.trainerId), ['t1', 't2']);
  assert.equal(twice, once);
});
