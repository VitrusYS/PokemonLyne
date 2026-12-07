import test from 'node:test';
import assert from 'node:assert/strict';
import { METHOD_RULES, hasOpenEncounters, methodAccess } from '../src/access';
import { areas, trainers } from '../src/catalog';
import { emptyRun } from '../src/workspace';

const order = trainers.map((t: { id: string }) => t.id);
const route = (name: string) => areas.find((a: { name: string }) => a.name === name);

test('every method rule points at a trainer in the progression', () => {
  for (const rule of Object.values(METHOD_RULES)) assert.ok(order.includes(rule.trainerId), rule.trainerId);
});

test('land and fishing are always open; Surf and Rock Smash wait for their gym', () => {
  const run = emptyRun();
  assert.deepEqual(methodAccess('land', run, order), { open: true, how: 'always' });
  assert.deepEqual(methodAccess('fishing', run, order), { open: true, how: 'always' });
  assert.equal(methodAccess('surf', run, order).open, false);
  assert.equal(methodAccess('rock-smash', run, order).open, false);
  const locked = methodAccess('surf', run, order);
  assert.ok(!locked.open && locked.after === 'Norman');
});

test('a gym win or a cursor past the gym opens the method', () => {
  const won = { ...emptyRun(), wins: { [METHOD_RULES.surf.trainerId]: 1 } };
  assert.deepEqual(methodAccess('surf', won, order), { open: true, how: 'badge' });
  assert.equal(methodAccess('rock-smash', won, order).open, false);
  const skipped = { ...emptyRun(), cursor: order.indexOf(METHOD_RULES['rock-smash'].trainerId) + 1 };
  assert.deepEqual(methodAccess('rock-smash', skipped, order), { open: true, how: 'badge' });
});

test('the player can open a method by hand', () => {
  const run = { ...emptyRun(), enabledMethods: { surf: true } };
  assert.deepEqual(methodAccess('surf', run, order), { open: true, how: 'manual' });
});

test('areas with only Surf encounters have nothing open before Norman', () => {
  const run = emptyRun();
  const littleroot = route('Littleroot Town');
  assert.ok(littleroot);
  // Fishing is open from the start, so Littleroot (Fishing + Surf) still has encounters.
  assert.equal(hasOpenEncounters(littleroot, run, order), true);
  const surfOnly = { methods: [{ id: 'surf', slots: [{}] }], specials: [] };
  assert.equal(hasOpenEncounters(surfOnly, run, order), false);
  assert.equal(hasOpenEncounters({ ...surfOnly, specials: [{}] }, run, order), true);
});
