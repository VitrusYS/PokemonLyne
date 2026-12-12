import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeMon, type Battle, type Mon } from '../src/engine';
import { sleepTalkMoves } from '../src/sleep';
import { activationChoices } from '../src/activation';
import { resolveTurn, type TurnAction } from '../src/turns';

const battle = (player: Mon, foe: Mon): Battle =>
  ({
    mode: 'rnb', turn: 1, team: [player], foes: [foe], box: [], active: 0, opponent: 0,
    weather: '', terrain: '', doubles: false, trickRoom: false, gravity: false,
    playerSide: {}, foeSide: {},
  }) as Battle;
const act = (move: string, extra: Partial<TurnAction> = {}) =>
  ({ move, outcome: 'max', critical: false, manualDamage: 0, note: '', ...extra }) as TurnAction;
const sleeper = (opts: Partial<Mon> = {}) =>
  makeMon('Snorlax', 'rnb', {
    level: 50,
    moves: ['Sleep Talk', 'Snore', 'Body Slam', 'Solar Beam'],
    pp: [10, 15, 15, 10],
    status: 'slp',
    sleepTurnsRemaining: 3,
    ...opts,
  });
const foe = () => makeMon('Zigzagoon', 'rnb', { level: 50, moves: ['Growl', '', '', ''], pp: [40, 0, 0, 0] });

test('Sleep Talk calls the other moves except charging moves and itself', () => {
  assert.deepEqual(sleepTalkMoves(sleeper()), ['Snore', 'Body Slam']);
  assert.deepEqual(sleepTalkMoves({ moves: ['Sleep Talk', 'Solar Beam', '', ''] }), []);
});

test('Snore hits while asleep and the sleep still counts down', () => {
  const r = resolveTurn(battle(sleeper(), foe()), { player: act('Snore'), foe: act('Growl'), first: 'player', remaining: {} });
  assert.ok(!r.error, r.error);
  assert.equal(r.battle.team[0].sleepTurnsRemaining, 2);
  assert.ok(r.battle.foes[0].hp < 100);
  assert.ok(r.events.some((e) => e.text === 'Snorlax is asleep · wakes in 2 turns.'), r.events.map((e) => e.text).join('\n'));
});

test('waking up on the turn it uses Snore makes Snore fail', () => {
  const r = resolveTurn(battle(sleeper({ sleepTurnsRemaining: 1 }), foe()), { player: act('Snore'), foe: act('Growl'), first: 'player', remaining: {} });
  assert.ok(!r.error, r.error);
  assert.equal(r.battle.team[0].status, '');
  assert.equal(r.battle.foes[0].hp, 100);
  assert.ok(r.events.some((e) => e.text === 'Snorlax uses Snore · it fails: it only works while asleep.'));
});

test('Sleep Talk calls the chosen move; its own PP is spent', () => {
  const r = resolveTurn(battle(sleeper(), foe()), { player: act('Sleep Talk', { calledMove: 'Body Slam' }), foe: act('Growl'), first: 'player', remaining: {} });
  assert.ok(!r.error, r.error);
  assert.ok(r.events.some((e) => e.text === 'Snorlax uses Sleep Talk · calls Body Slam (1 in 2).'));
  assert.ok(r.events.some((e) => e.text.startsWith('Snorlax uses Body Slam')));
  assert.ok(r.battle.foes[0].hp < 100);
  assert.deepEqual(r.battle.team[0].pp, [9, 15, 15, 10]);
  assert.equal(r.battle.team[0].previousMove, 'Sleep Talk');
});

test('Sleep Talk without a chosen move says what it can call and assumes nothing', () => {
  const r = resolveTurn(battle(sleeper(), foe()), { player: act('Sleep Talk'), foe: act('Growl'), first: 'player', remaining: {} });
  assert.ok(!r.error, r.error);
  assert.equal(r.battle.foes[0].hp, 100);
  assert.ok(r.events.some((e) => e.text === 'Snorlax uses Sleep Talk · it calls Snore or Body Slam at random · not assumed.'));
});

test('Sleep Talk while awake fails', () => {
  const r = resolveTurn(battle(sleeper({ status: '', sleepTurnsRemaining: undefined }), foe()), { player: act('Sleep Talk', { calledMove: 'Body Slam' }), foe: act('Growl'), first: 'player', remaining: {} });
  assert.ok(!r.error, r.error);
  assert.equal(r.battle.foes[0].hp, 100);
  assert.ok(r.events.some((e) => e.text === 'Snorlax uses Sleep Talk · it fails: it only works while asleep.'));
});

test('with action checks chosen, Sleep Talk still calls its move while asleep', () => {
  const r = resolveTurn(battle(sleeper(), foe()), {
    player: act('Sleep Talk', { calledMove: 'Body Slam', activation: {} }),
    foe: act('Growl'),
    first: 'player',
    remaining: {},
  });
  assert.ok(!r.error, r.error);
  assert.ok(r.events.some((e) => e.text === 'Snorlax uses Sleep Talk · calls Body Slam (1 in 2).'), r.events.map((e) => e.text).join('\n'));
});

test('with action checks chosen, Snore while awake fails and spends its PP', () => {
  const r = resolveTurn(battle(sleeper({ status: '', sleepTurnsRemaining: undefined }), foe()), {
    player: act('Snore', { activation: {} }),
    foe: act('Growl'),
    first: 'player',
    remaining: {},
  });
  assert.ok(!r.error, r.error);
  assert.ok(r.events.some((e) => e.text === 'Snorlax uses Snore · it fails: it only works while asleep.'));
  assert.equal(r.battle.team[0].pp![1], 14);
});

test('the explorer branches a sleeping Sleep Talk user like any acting Pokémon', () => {
  const b = battle(sleeper(), foe());
  const { choices, error } = activationChoices(b, 'player', 'Sleep Talk');
  assert.equal(error, undefined);
  assert.equal(choices.length, 1);
});
