import test from 'node:test';
import assert from 'node:assert/strict';
import { makeMon } from '../src/engine';
import { exportLine, type PlanNode } from '../src/lines';
import {
  addTurns, createLyne, exportLibrary, exportLyne, importLibrary, importLyne, linesToLynes, moveItem,
  patchTurn, removeAnnotation, removeTurns, snap, upsertAnnotation, upcomingTrainers, type Lyne,
} from '../src/lyne';

const battle = { mode: 'rnb', team: [makeMon('Grovyle', 'rnb')], foes: [makeMon('Poochyena', 'rnb')], active: 0, opponent: 0, liveInfo: { session: 'x' } } as any;
let counter = 0;
const newId = () => 'id' + counter++;
const base = () => createLyne({ id: 'L', name: 'Roxanne', trainerId: 't1', battle, pos: { x: 0, y: 0 }, now: 1 });

test('a new lyne has a start state and no turns', () => {
  const l = base();
  assert.equal(l.start.battle, battle);
  assert.deepEqual(l.start.pos, { x: 0, y: 0 });
  assert.deepEqual(l.nodes, []);
  assert.deepEqual(l.annotations, []);
  assert.equal(l.trainerId, 't1');
});

test('new turns are placed right of their parent, siblings stacked below', () => {
  let l = addTurns(base(), [{ id: 'a', parent: 'start', battle }], 2);
  l = addTurns(l, [{ id: 'b', parent: 'start', battle }], 3);
  assert.deepEqual(l.nodes[0].pos, { x: 380, y: 0 });
  assert.deepEqual(l.nodes[1].pos, { x: 380, y: 230 });
  l = addTurns(l, [{ id: 'c', parent: 'a', battle }], 4);
  assert.deepEqual(l.nodes[2].pos, { x: 760, y: 0 });
  assert.equal(l.updatedAt, 4);
});

test('start, turns and notes can be moved; branches removed; turns renamed', () => {
  let l = addTurns(base(), [{ id: 'a', parent: 'start', battle }, { id: 'b', parent: 'a', battle }, { id: 'c', parent: 'start', battle }], 2);
  l = upsertAnnotation(l, { id: 'n', kind: 'note', pos: { x: 5, y: 5 }, text: 'Hi' }, 3);
  l = moveItem(l, 'start', { x: 10, y: 20 }, 4);
  l = moveItem(l, 'b', { x: 99, y: 98 }, 4);
  l = moveItem(l, 'n', { x: 1, y: 2 }, 4);
  assert.deepEqual(l.start.pos, { x: 10, y: 20 });
  assert.deepEqual(l.nodes.find((n) => n.id === 'b')!.pos, { x: 99, y: 98 });
  assert.deepEqual(l.annotations[0].pos, { x: 1, y: 2 });
  assert.equal(patchTurn(l, 'c', { title: 'Safe' }, 5).nodes.find((n) => n.id === 'c')!.title, 'Safe');
  assert.deepEqual(removeTurns(l, 'a', 5).nodes.map((n) => n.id), ['c']);
  assert.deepEqual(removeAnnotation(l, 'n', 5).annotations, []);
});

test('snapping rounds to the grid only when on', () => {
  assert.deepEqual(snap({ x: 13, y: 37 }, 24, true), { x: 24, y: 48 });
  assert.deepEqual(snap({ x: 13, y: 37 }, 24, false), { x: 13, y: 37 });
});

test('old per-trainer lines become lynes with their names, notes and tags', () => {
  const run = {
    lines: {
      t1: [{ id: 'a', parent: 'obs-1', battle, title: 'Open', note: 'n', tag: 'main' }, { id: 'b', parent: 'a', battle }] as PlanNode[],
      'shared:x': [{ id: 'c', parent: 'start', battle }] as PlanNode[],
      empty: [],
    },
    lineNames: { 'shared:x': 'From a friend' },
  };
  const lynes = linesToLynes(run, {
    battleFor: (_k, nodes) => nodes[0].battle, nameFor: (k) => run.lineNames[k as 'shared:x'] ?? 'Roxanne',
    trainerIdFor: (k) => (k === 't1' ? 't1' : undefined), newId, now: 9,
  });
  assert.equal(lynes.length, 2);
  assert.equal(lynes[0].name, 'Roxanne');
  assert.equal(lynes[0].trainerId, 't1');
  assert.deepEqual(lynes[0].nodes.map((n) => [n.id, n.parent]), [['a', 'start'], ['b', 'a']]);
  assert.equal(lynes[0].nodes[0].title, 'Open');
  assert.equal(lynes[0].nodes[0].tag, 'main');
  assert.ok(lynes[0].nodes[0].pos && lynes[0].nodes[1].pos!.x > lynes[0].nodes[0].pos!.x);
  assert.equal(lynes[1].name, 'From a friend');
});

test('lynes are shared as LYNE2 text with fresh ids and a new name when taken', () => {
  const l = addTurns(base(), [{ id: 'a', parent: 'start', battle, note: 'x' }], 2);
  const text = exportLyne(l);
  assert.match(text, /^LYNE2:/);
  const copy = importLyne(text, { newId, now: 5, takenNames: new Set(['Roxanne']) });
  assert.equal(copy.name, 'Roxanne (imported)');
  assert.notEqual(copy.id, 'L');
  assert.notEqual(copy.nodes[0].id, 'a');
  assert.equal(copy.nodes[0].parent, 'start');
  assert.equal(copy.nodes[0].note, 'x');
  assert.equal(copy.start.battle.liveInfo, undefined);
  assert.equal(copy.nodes[0].battle.liveInfo, undefined);
});

test('older LYNE1 lines still import; other text is rejected', () => {
  const text = exportLine('Old plan', [{ id: 'a', parent: 'obs', battle }, { id: 'b', parent: 'a', battle }]);
  const l = importLyne(text, { newId, now: 1, takenNames: new Set() });
  assert.equal(l.name, 'Old plan');
  assert.equal(l.nodes.length, 2);
  assert.equal(l.nodes[0].parent, 'start');
  assert.ok(l.start.battle.team.length);
  assert.throws(() => importLyne('hello', { newId, now: 1, takenNames: new Set() }), /not a Pokémon Lyne line/);
});

test('a whole library exports and imports', () => {
  const a = base(), b: Lyne = { ...base(), id: 'M', name: 'Brawly' };
  const back = importLibrary(exportLibrary([a, b]), { newId, now: 2, takenNames: new Set() });
  assert.deepEqual(back.map((l) => l.name), ['Roxanne', 'Brawly']);
  assert.throws(() => importLibrary('{}', { newId, now: 2, takenNames: new Set() }), /not a Pokémon Lyne/);
});

test('upcoming trainers come first, beaten ones after', () => {
  const list = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }] as any[];
  const order = upcomingTrainers({ cursor: 2, wins: { a: 1, c: 1 } } as any, list).map((t) => t.id);
  assert.deepEqual(order, ['d', 'b', 'a', 'c']);
});

test('new and imported lynes go below everything already on the canvas', async () => {
  const { shiftLyne, freeSpot } = await import('../src/lyne');
  const l = addTurns(base(), [{ id: 'a', parent: 'start', battle }, { id: 'b', parent: 'start', battle }], 2);
  assert.deepEqual(freeSpot([]), { x: 0, y: 0 });
  assert.deepEqual(freeSpot([l]), { x: 0, y: 230 + 320 });
  const moved = shiftLyne(l, 10, 500);
  assert.deepEqual(moved.start.pos, { x: 10, y: 500 });
  assert.deepEqual(moved.nodes[1].pos, { x: 390, y: 730 });
});

test('a turn state can be read and replaced; team changes can be saved to the whole lyne', async () => {
  const { nodeBattle, setNodeBattle, applyToTeam, teamChanges } = await import('../src/lyne');
  const mon = { ...makeMon('Grovyle', 'rnb'), id: 'g', item: 'Oran Berry', moves: ['Pound', '', '', ''] };
  const start = { ...battle, team: [mon], box: [{ ...makeMon('Linoone', 'rnb'), id: 'z' }] };
  let l = createLyne({ id: 'L', name: 'x', battle: start, pos: { x: 0, y: 0 }, now: 1 });
  l = addTurns(l, [{ id: 'a', parent: 'start', battle: structuredClone(start) }], 2);
  assert.equal(nodeBattle(l, 'start'), l.start.battle);
  assert.equal(nodeBattle(l, 'a'), l.nodes[0].battle);
  const edited = { ...nodeBattle(l, 'a'), team: [{ ...mon, item: 'Sitrus Berry', status: 'brn' }] };
  l = setNodeBattle(l, 'a', edited, 3);
  assert.equal(l.nodes[0].battle.team[0].item, 'Sitrus Berry');
  assert.deepEqual(teamChanges(l.start.battle.team[0], l.nodes[0].battle.team[0]), ['item']);
  l = applyToTeam(l, 'g', { item: 'Sitrus Berry' }, 4);
  assert.equal(l.start.battle.team[0].item, 'Sitrus Berry');
  assert.equal(l.nodes[0].battle.team[0].status, 'brn', 'only the saved fields change');
  assert.equal(setNodeBattle(l, 'start', { ...l.start.battle, active: 0 }, 5).start.battle.active, 0);
});

test('a recorded fight becomes a read-only lyne: first state is the start, turns follow in order', async () => {
  const { recordedToLyne } = await import('../src/lyne');
  const rec = [
    { id: 'obs-1', key: 't1', battle: { ...battle, turn: 1 }, events: [] },
    { id: 'obs-2', key: 't1', battle: { ...battle, turn: 2 }, events: ['Grovyle used Leaf Blade', 'Poochyena fainted'] },
    { id: 'obs-3', key: 't1', battle: { ...battle, turn: 3 }, events: [] },
  ];
  const l = recordedToLyne(rec as any, { id: 'R', name: 'Calvin (recorded)', trainerId: 't1', pos: { x: 0, y: 900 }, now: 7 });
  assert.equal(l.readOnly, true);
  assert.equal(l.start.battle.turn, 1);
  assert.deepEqual(l.nodes.map((n) => [n.id, n.parent]), [['obs-2', 'start'], ['obs-3', 'obs-2']]);
  assert.equal(l.nodes[0].note, 'Grovyle used Leaf Blade\nPoochyena fainted');
  assert.equal(l.nodes[0].title, 'Turn 1');
  assert.equal(l.nodes[1].pos!.x > l.nodes[0].pos!.x, true);
  assert.equal(l.recordedFrom, 'obs-1');
});

test('the spot for the next child is where addTurns will put it', async () => {
  const { childPos } = await import('../src/lyne');
  let l = base();
  assert.deepEqual(childPos(l, 'start'), { x: 380, y: 0 });
  l = addTurns(l, [{ id: 'a', parent: 'start', battle }], 2);
  assert.deepEqual(childPos(l, 'start'), l.nodes.length === 1 ? { x: 380, y: 230 } : null);
  assert.deepEqual(childPos(l, 'a'), { x: 760, y: 0 });
  assert.deepEqual(childPos(l, 'start', 2), [{ x: 380, y: 230 }, { x: 380, y: 460 }]);
});
