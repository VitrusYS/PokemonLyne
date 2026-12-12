import test from 'node:test';
import assert from 'node:assert/strict';
import { makeMon } from '../src/engine';
import { branchIds, describeAction, exportLine, importLine, patchNode, removeBranch, type PlanNode } from '../src/lines';

const b = { mode: 'rnb', team: [makeMon('Grovyle', 'rnb'), makeMon('Linoone', 'rnb')], foes: [makeMon('Poochyena', 'rnb')], active: 0, opponent: 0, liveInfo: { session: 'x' } } as any;
const n = (id: string, parent?: string): PlanNode => ({ id, parent, battle: b });

test('actions are described in short readable text', () => {
  const base = { move: 'Leaf Blade', critical: false, manualDamage: 0, note: '' };
  assert.equal(describeAction(b, 'player', { ...base, outcome: 'max' }), 'Leaf Blade (highest roll)');
  assert.equal(describeAction(b, 'player', { ...base, outcome: 'max', critical: true, rollIndex: 6 }, 16), 'Leaf Blade (crit, roll 7/16)');
  assert.equal(describeAction(b, 'player', { ...base, move: '', outcome: 'switch', switchIndex: 1 }), 'Switch to Linoone');
});

test('removing a turn removes everything planned after it, and only that', () => {
  const nodes = [n('a', 'obs1'), n('b', 'a'), n('c', 'b'), n('d', 'a'), n('e', 'obs2')];
  assert.deepEqual([...branchIds(nodes, 'b')].sort(), ['b', 'c']);
  assert.deepEqual(removeBranch(nodes, 'a').map((x) => x.id), ['e']);
  assert.equal(patchNode(nodes, 'c', { title: 'Safe', tag: 'main' })[2].title, 'Safe');
});

test('lines round-trip as text with fresh ids, without live links, and reject other text', () => {
  const nodes = [{ ...n('a', 'obs1'), title: 'Open with Leaf Blade', tag: 'main' as const }, n('b', 'a')];
  const text = exportLine('Calvin plan', nodes);
  assert.match(text, /^LYNE1:/);
  let i = 0;
  const imported = importLine(text, () => 'new' + i++);
  assert.equal(imported.name, 'Calvin plan');
  assert.deepEqual(imported.nodes.map((x) => [x.id, x.parent]), [['new0', 'start'], ['new1', 'new0']]);
  assert.equal(imported.nodes[0].title, 'Open with Leaf Blade');
  assert.equal(imported.nodes[0].battle.liveInfo, undefined);
  assert.throws(() => importLine('hello', () => 'x'), /not a Pokémon Lyne line/);
});

test('describeAction names who comes in after a pivot move or a dragging move', () => {
  const m = (species: string) => makeMon(species, 'rnb', { level: 20 });
  const b = { mode: 'rnb', team: [m('Ninjask'), m('Aggron')], foes: [m('Linoone'), m('Zigzagoon')], active: 0, opponent: 0 } as any;
  const base = { critical: false, manualDamage: 0, note: '' };
  assert.equal(describeAction(b, 'player', { ...base, move: 'U-turn', outcome: 'max', switchIndex: 1 }), 'U-turn (highest roll), then Aggron');
  assert.equal(describeAction(b, 'player', { ...base, move: 'Roar', outcome: 'max', forcedIndex: 1 }), 'Roar, drags in Zigzagoon');
});
