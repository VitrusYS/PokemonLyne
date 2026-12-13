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

test('land, fishing and Rock Smash are always open; Surf waits for Norman', () => {
  const run = emptyRun();
  assert.deepEqual(methodAccess('land', run, order), { open: true, how: 'always' });
  assert.deepEqual(methodAccess('fishing', run, order), { open: true, how: 'always' });
  assert.equal(methodAccess('surf', run, order).open, false);
  assert.deepEqual(methodAccess('rock-smash', run, order), { open: true, how: 'always' });
  const locked = methodAccess('surf', run, order);
  assert.ok(!locked.open && locked.after === 'Norman');
});

test('a gym win or a cursor past the gym opens the method', () => {
  const won = { ...emptyRun(), wins: { [METHOD_RULES.surf.trainerId]: 1 } };
  assert.deepEqual(methodAccess('surf', won, order), { open: true, how: 'badge' });
  const skipped = { ...emptyRun(), cursor: order.indexOf(METHOD_RULES.surf.trainerId) + 1 };
  assert.deepEqual(methodAccess('surf', skipped, order), { open: true, how: 'badge' });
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

test('R&B Pokémon Locations: Dive’s underwater encounters on Routes 124 and 126 open after Tate & Liza', async () => {
  const { default: routes } = await import('../src/data/routes.json', { with: { type: 'json' } });
  const under = (name: string) => (routes as any).areas.find((a: any) => a.name === name).methods.find((m: any) => m.id === 'underwater');
  assert.deepEqual(under('Route 124').slots.map((s: any) => [s.species, s.minLevel, s.weight]), [['Armaldo', 75, 30], ['Armaldo', 75, 30], ['Cradily', 75, 20], ['Kabutops', 75, 10], ['Dhelmise', 75, 10]]);
  assert.deepEqual(under('Route 126').slots.map((s: any) => s.species), ['Cradily', 'Cradily', 'Armaldo', 'Omastar', 'Dhelmise']);
  assert.equal(methodAccess('underwater', emptyRun(), order).open, false);
  assert.deepEqual(methodAccess('underwater', { ...emptyRun(), wins: { [METHOD_RULES.underwater.trainerId]: 1 } }, order), { open: true, how: 'badge' });
});
