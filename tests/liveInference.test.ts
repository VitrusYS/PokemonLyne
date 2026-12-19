// Live: Safeguard, Mist, Yawn, Flash Fire and eaten berries worked out from two settled updates.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeMon, type Battle, type Mon } from '../src/engine';
import { applyMemo, newMemo, observe, type LiveMemo } from '../src/liveInference';
import { belchUnusable } from '../src/berryMoves';

const mon = (id: string, species: string, moves: string[], extra: Partial<Mon> = {}) =>
  ({ ...makeMon(species, 'rnb', { level: 40, moves, pp: moves.map(() => 10), ...extra }), id }) as Mon;
let seq = 0;
const state = (turn: number, player: Mon[], foes: Mon[], extra: Partial<Battle> = {}): Battle => ({
  mode: 'rnb', turn, team: player, foes, box: [], active: 0, opponent: 0, weather: '', terrain: '', doubles: false,
  trickRoom: false, gravity: false, playerSide: {}, foeSide: {},
  liveInfo: { session: 's', sequence: ++seq, phase: 'active', battleType: 'trainer', unknown: [], warnings: [] }, ...extra,
} as unknown as Battle);
/** The same Pokémon after it used move `i` (one PP less) with changes. */
const used = (m: Mon, i: number, extra: Partial<Mon> = {}) => ({ ...m, pp: m.pp!.map((p, k) => (k === i ? p - 1 : p)), ...extra });
const run = (...states: Battle[]): [LiveMemo, Battle] => {
  let memo = newMemo();
  for (const s of states) memo = observe(memo, s);
  return [memo, applyMemo(memo, states[states.length - 1])];
};

test('Safeguard used by the opponent: up for 5 turns counting the turn it was used', () => {
  const me = mon('p1', 'Pikachu', ['Thunder Wave']), them = mon('f1', 'Bronzong', ['Safeguard', 'Gyro Ball']);
  const t1 = state(1, [me], [them]);
  const t2 = state(2, [me], [used(them, 0)]);
  let [memo, b] = run(t1, t2);
  assert.equal(b.foeSide.isSafeguard, true);
  assert.equal(b.effectTurns!['foeSide.isSafeguard'], 4);
  // Turn 6: used on turn 1, it lasted through the end of turn 5.
  const later = state(6, [me], [used(them, 0)]);
  memo = observe(memo, later);
  assert.equal(applyMemo(memo, later).foeSide.isSafeguard, false);
});

test('joining a fight midway: Safeguard and Mist stay unknown unless seen', () => {
  const me = mon('p1', 'Pikachu', ['Tackle']), them = mon('f1', 'Bronzong', ['Mist']);
  const [, b] = run(state(4, [me], [them]), state(5, [used(me, 0)], [them]));
  assert.ok(b.liveInfo!.unknown.includes('foeSide.isSafeguard'));
  const [, fromStart] = run(state(1, [me], [them]), state(2, [used(me, 0)], [them]));
  assert.ok(!fromStart.liveInfo!.unknown.includes('foeSide.isSafeguard'));
});

test('Yawn: the target is drowsy on the next turn, not when it can’t fall asleep or left', () => {
  const me = mon('p1', 'Slowbro', ['Yawn']), them = mon('f1', 'Machamp', ['Bulk Up']), back = mon('f2', 'Geodude', ['Tackle']);
  let [, b] = run(state(1, [me], [them, back]), state(2, [used(me, 0)], [used(them, 0), back]));
  assert.equal(b.foes[0].yawnTurnsRemaining, 1);
  const insomniac = mon('f1', 'Hypno', ['Calm Mind'], { ability: 'Insomnia' });
  [, b] = run(state(1, [me], [insomniac]), state(2, [used(me, 0)], [used(insomniac, 0)]));
  assert.equal(b.foes[0].yawnTurnsRemaining, undefined);
  const protect = mon('f1', 'Machamp', ['Protect']);
  [, b] = run(state(1, [me], [protect]), state(2, [used(me, 0)], [used(protect, 0)]));
  assert.equal(b.foes[0].yawnTurnsRemaining, undefined, 'Protect may have blocked it');
});

test('Flash Fire: on after a sure-hit Fire move left the holder unhurt; not after an 85% move', () => {
  const me = mon('p1', 'Charizard', ['Flamethrower', 'Fire Blast']), them = mon('f1', 'Heatran', ['Stealth Rock'], { ability: 'Flash Fire' });
  let [, b] = run(state(1, [me], [them]), state(2, [used(me, 0)], [used(them, 0)]));
  assert.equal(b.foes[0].abilityOn, true);
  [, b] = run(state(1, [me], [them]), state(2, [used(me, 1)], [used(them, 0)]));
  assert.notEqual(b.foes[0].abilityOn, true, 'Fire Blast may have missed');
});

test('eaten berries: a berry that vanished on its own was eaten; Knock Off doesn’t count', () => {
  const me = mon('p1', 'Pikachu', ['Thunderbolt', 'Knock Off']);
  const them = mon('f1', 'Snorlax', ['Belch', 'Rest'], { item: 'Sitrus Berry' }), other = mon('f2', 'Muk', ['Belch']);
  let [, b] = run(state(1, [me], [them, other]), state(2, [used(me, 0)], [{ ...them, item: '' }, other]));
  assert.equal(b.foes[0].ateBerry, true);
  assert.equal(belchUnusable(b, b.foes[0]), false);
  // Followed from the start: Muk ate nothing, so its Belch can't be used.
  assert.equal(belchUnusable(b, b.foes[1]), true);
  [, b] = run(state(1, [me], [them]), state(2, [used(me, 1)], [{ ...them, item: '' }]));
  assert.notEqual(b.foes[0].ateBerry, true);
});
