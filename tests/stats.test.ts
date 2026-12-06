import test from 'node:test';
import assert from 'node:assert/strict';
import { computeStats, attemptsFor } from '../src/stats';
import { emptyRun, initialWorkspace, startAttempt, markWiped, currentAttempt, updateRun } from '../src/workspace';

test('stats combine attempts: resets, wipes, killers, death places, run enders, KO leaders and moves', () => {
  let ws = initialWorkspace(1);
  const pid = ws.activeProfileId;
  ws = updateRun(ws, currentAttempt(ws).id, (r) => ({
    ...r,
    wins: { a: 1, b: 2 },
    claims: { route101: { outcome: 'Caught' }, route102: { outcome: 'Failed' } },
    moveUses: { Absorb: 3, Pound: 1 },
    events: [
      { kind: 'ko', at: 1, monId: 'p1', species: 'Treecko', nickname: 'Leafy', foe: 'Poochyena' },
      { kind: 'death', at: 2, monId: 'p2', species: 'Wurmple', level: 5, killer: { species: 'Poochyena' }, areaKey: 'route102', trainerId: 'calvin' },
    ],
  }));
  ws = startAttempt(ws, pid, 2); // attempt 1 becomes "reset"
  ws = updateRun(ws, currentAttempt(ws).id, (r) => ({
    ...r,
    wins: { a: 3 },
    moveUses: { Absorb: 2 },
    events: [
      { kind: 'death', at: 3, monId: 'p9', species: 'Mudkip', level: 9, killer: { species: 'Poochyena' }, areaKey: 'route104', trainerId: 'roxanne' },
      { kind: 'fight', at: 4, startedAt: 3, trainerId: 'roxanne', result: 'lost' },
    ],
  }));
  ws = markWiped(ws, currentAttempt(ws).id, 5);
  const names = { area: (k: string) => ({ route102: 'Route 102', route104: 'Route 104' } as any)[k], trainer: (id: string) => ({ calvin: 'Youngster Calvin', roxanne: 'Leader Roxanne' } as any)[id] };
  const all = computeStats(attemptsFor(ws, 'profile'), names);
  assert.equal(all.attempts, 2);
  assert.equal(all.resets, 1);
  assert.equal(all.wipes, 1);
  assert.equal(all.furthest, 2);
  assert.equal(all.deaths, 2);
  assert.equal(all.losses, 1);
  assert.deepEqual(all.killers, [{ label: 'Poochyena', count: 2 }]);
  assert.deepEqual(all.deathAreas.map((c) => c.label), ['Route 102', 'Route 104']);
  assert.deepEqual(all.runEnders, [{ label: 'Leader Roxanne', count: 1 }]);
  assert.deepEqual(all.koLeaders, [{ label: 'Leafy (Treecko)', count: 1 }]);
  assert.deepEqual(all.moves[0], { label: 'Absorb', count: 5 });
  assert.equal(computeStats(attemptsFor(ws, 'attempt'), names).deaths, 1);
  assert.equal(computeStats([{ ...currentAttempt(ws), run: emptyRun() }]).deaths, 0);
});
