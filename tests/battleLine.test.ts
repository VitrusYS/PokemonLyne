import test from 'node:test';
import assert from 'node:assert/strict';
import { makeMon, type Battle } from '../src/engine';
import { planLanes, planOutcome } from '../src/battleLine';

const state = (myHp: number, foeHp: number, foe = 'Poochyena'): Battle =>
  ({ mode: 'rnb', team: [{ ...makeMon('Treecko', 'rnb', { level: 10 }), hp: myHp }], foes: [{ ...makeMon(foe, 'rnb', { level: 5 }), hp: foeHp }], active: 0, opponent: 0 }) as any;
const node = (id: string, parent: string | undefined, b: Battle) => ({ id, parent, battle: b });

test('planned branches start in the column after their parent, also when the parent is planned', () => {
  const observed = [node('o0', undefined, state(100, 100)), node('o1', undefined, state(80, 50)), node('o2', undefined, state(80, 0))];
  const planned = [node('p1', 'o1', state(80, 10)), node('p2', 'p1', state(70, 0)), node('p0', 'start', state(100, 100)), node('px', 'gone', state(1, 1))];
  const lanes = planLanes(observed, planned);
  const col = (id: string) => lanes.find((l) => l.nodes.some((n) => n.id === id))!.column;
  assert.equal(col('p0'), 0);
  assert.equal(col('p1'), 2);
  assert.equal(col('p2'), 3);
  assert.equal(col('px'), 0, 'orphans stay visible');
});

test('a plan is marked as happened when the next recorded turn matches it', () => {
  const observed = [node('o0', undefined, state(100, 100)), node('o1', undefined, state(80, 52))];
  assert.equal(planOutcome(node('p', 'o0', state(80, 50)), observed), 'happened');
  assert.equal(planOutcome(node('p', 'o0', state(80, 10)), observed), 'different');
  assert.equal(planOutcome(node('p', 'o0', state(80, 52, 'Lillipup')), observed), 'different');
  assert.equal(planOutcome(node('p', 'o1', state(1, 1)), observed), undefined, 'no recorded turn yet');
});
