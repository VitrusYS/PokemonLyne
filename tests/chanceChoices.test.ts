import test from 'node:test';
import assert from 'node:assert/strict';
import { makeMon, type Battle } from '../src/engine';
import { resolveTurn, type TurnAction } from '../src/turns';
import { sleepOdds, confusionOdds } from '../src/chanceOdds';
import { setConfusion } from '../src/activation';

const act = (move: string, assume?: TurnAction['assume']): TurnAction => ({ move, outcome: 'max', critical: false, manualDamage: 0, note: '', ...(assume ? { assume } : {}) } as TurnAction);
const battle = (player: any, foe: any): Battle => ({ mode: 'rnb', turn: 1, team: [player], foes: [foe], active: 0, opponent: 0, weather: '', terrain: '', doubles: false, trickRoom: false, gravity: false, playerSide: {}, foeSide: {} } as Battle);
const turn = (b: Battle, p: TurnAction, f: TurnAction) => resolveTurn(b, { player: p, foe: f, first: 'auto', remaining: {} });
const texts = (r: any) => r.events.map((e: any) => e.text).join('\n');

test('sleep odds: 1–3 turns asleep, Early Bird halves, a read counter is exact', () => {
  assert.deepEqual(sleepOdds({ status: 'slp', sleepTurnsElapsed: 0, ability: '' }), { wake: 0, certain: false, maxLeft: 3, known: false });
  assert.equal(sleepOdds({ status: 'slp', sleepTurnsElapsed: 1, ability: '' })!.wake, 1 / 3);
  assert.equal(sleepOdds({ status: 'slp', sleepTurnsElapsed: 2, ability: '' })!.wake, 1 / 2);
  assert.equal(sleepOdds({ status: 'slp', sleepTurnsElapsed: 3, ability: '' })!.certain, true);
  assert.equal(sleepOdds({ status: 'slp', sleepTurnsElapsed: 0, ability: 'Early Bird' })!.wake, 1 / 3);
  assert.equal(sleepOdds({ status: 'slp', sleepTurnsElapsed: 1, ability: 'Early Bird' })!.certain, true);
  assert.deepEqual(sleepOdds({ status: 'slp', sleepTurnsRemaining: 1, ability: '' }), { wake: 1, certain: true, maxLeft: 0, known: true });
});

test('a sleeping Pokémon stays asleep until the player picks waking or the last possible turn', () => {
  const foe = makeMon('Lapras', 'rnb', { level: 30, moves: ['Body Press'] });
  foe.status = 'slp'; foe.sleepTurnsElapsed = 1;
  const b = battle(makeMon('Pachirisu', 'rnb', { level: 32, moves: ['Tail Whip'] }), foe);
  let r = turn(b, act('Tail Whip'), act('Body Press'));
  assert.equal(r.battle.foes[0].status, 'slp');
  assert.match(texts(r), /33% chance to wake this turn, asleep 2 more turns at most/);
  r = turn(b, act('Tail Whip'), act('Body Press', { wake: true }));
  assert.equal(r.battle.foes[0].status, '');
  assert.ok(r.battle.team[0].hp < 100);
  foe.sleepTurnsElapsed = 3;
  r = turn(b, act('Tail Whip'), act('Body Press'));
  assert.equal(r.battle.foes[0].status, '', 'the 4th attempt always wakes');
});

test('waking can not be picked on the first turn asleep', () => {
  const foe = makeMon('Lapras', 'rnb', { level: 30, moves: ['Body Press'] });
  foe.status = 'slp'; foe.sleepTurnsElapsed = 0;
  const r = turn(battle(makeMon('Pachirisu', 'rnb', { level: 32, moves: ['Tail Whip'] }), foe), act('Tail Whip'), act('Body Press', { wake: true }));
  assert.equal(r.battle.foes[0].status, 'slp');
  assert.match(texts(r), /can't wake up yet/);
});

test('freeze only ends when the player picks thawing', () => {
  const foe = makeMon('Lapras', 'rnb', { level: 30, moves: ['Body Press'] }); foe.status = 'frz';
  const b = battle(makeMon('Pachirisu', 'rnb', { level: 32, moves: ['Tail Whip'] }), foe);
  let r = turn(b, act('Tail Whip'), act('Body Press'));
  assert.equal(r.battle.foes[0].status, 'frz');
  assert.match(texts(r), /20% chance to thaw each turn, no limit/);
  r = turn(b, act('Tail Whip'), act('Body Press', { thaw: true }));
  assert.equal(r.battle.foes[0].status, '');
});

test('paralysis and infatuation stop the move only when picked', () => {
  const foe = makeMon('Lapras', 'rnb', { level: 30, moves: ['Body Press'] }); foe.status = 'par';
  const b = battle(makeMon('Pachirisu', 'rnb', { level: 32, moves: ['Tail Whip'] }), foe);
  let r = turn(b, act('Tail Whip'), act('Body Press'));
  assert.ok(r.battle.team[0].hp < 100);
  assert.match(texts(r), /25% chance it can't move/);
  r = turn(b, act('Tail Whip'), act('Body Press', { fullPara: true }));
  assert.equal(r.battle.team[0].hp, 100);
});

test('confusion: the player picks a self-hit or snapping out; the 5th turn always ends it', () => {
  const foe = makeMon('Lapras', 'rnb', { level: 30, moves: ['Body Press'] }); foe.confusionTurnsElapsed = 1;
  const b = battle(makeMon('Pachirisu', 'rnb', { level: 32, moves: ['Tail Whip'] }), foe);
  let r = turn(b, act('Tail Whip'), act('Body Press'));
  assert.match(texts(r), /33% chance it hits itself · 25% chance to snap out, confused 3 more turns at most/);
  assert.ok(r.battle.team[0].hp < 100);
  r = turn(b, act('Tail Whip'), act('Body Press', { selfHit: true }));
  assert.equal(r.battle.team[0].hp, 100);
  assert.ok(r.battle.foes[0].hp < 100);
  r = turn(b, act('Tail Whip'), act('Body Press', { snapOut: true }));
  assert.equal(r.battle.foes[0].confusionTurnsElapsed, undefined);
  assert.match(texts(r), /snaps out of confusion \(chosen; 25% chance\)/);
  assert.equal(confusionOdds({ confusionTurnsElapsed: 4 }, 0)!.certain, true);
  const known = makeMon('Lapras', 'rnb', { level: 30, moves: ['Body Press'] }); setConfusion(known, 3);
  assert.deepEqual(confusionOdds(known, 3), { snapOut: 0, certain: false, maxLeft: 2, known: true });
});
