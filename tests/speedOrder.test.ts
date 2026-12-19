import test from 'node:test';
import assert from 'node:assert/strict';
import { makeMon, matchup, type Battle, type Mon } from '../src/engine';
import { movePriority, speedOrder } from '../src/speedOrder';

const battle = (own: Mon, foe: Mon, extra: Partial<Battle> = {}): Battle =>
  ({
    mode: 'rnb', turn: 1, team: [own], foes: [foe], active: 0, opponent: 0, weather: '', terrain: '',
    doubles: false, trickRoom: false, gravity: false, playerSide: {}, foeSide: {}, ...extra,
  }) as Battle;
const fast = (extra = {}) => makeMon('Jolteon', 'rnb', { level: 30, moves: ['Thunderbolt'], ...extra });
const slow = (extra = {}) => makeMon('Snorlax', 'rnb', { level: 30, moves: ['Body Slam'], ...extra });

test('the faster Pokémon moves first', () => {
  assert.equal(speedOrder(battle(fast(), slow()))?.first, 'player');
  assert.equal(speedOrder(battle(slow(), fast()))?.first, 'foe');
});

test('Trick Room reverses the order', () => {
  const order = speedOrder(battle(fast(), slow(), { trickRoom: true }));
  assert.equal(order?.first, 'foe');
  assert.equal(order?.trickRoom, true);
});

test('equal speed is a tie', () => {
  assert.equal(speedOrder(battle(slow(), slow()))?.first, 'tie');
});

test('Lagging Tail and Stall move last whatever the speed', () => {
  const tail = speedOrder(battle(fast({ item: 'Lagging Tail' }), slow()));
  assert.equal(tail?.first, 'foe');
  assert.match(tail!.notes.join(), /Lagging Tail/);
  assert.equal(speedOrder(battle(fast(), slow({ ability: 'Stall' })))?.first, 'player');
  assert.equal(speedOrder(battle(fast({ item: 'Lagging Tail', ability: 'Klutz' }), slow()))?.first, 'player');
});

test('chance effects keep the order but add a note', () => {
  const claw = speedOrder(battle(fast(), slow({ item: 'Quick Claw' })));
  assert.equal(claw?.first, 'player');
  assert.match(claw!.notes.join(), /Quick Claw.*20%/);
  assert.match(speedOrder(battle(fast(), slow({ ability: 'Quick Draw' })))!.notes.join(), /30%/);
  assert.match(speedOrder(battle(fast(), slow({ item: 'Custap Berry', hp: 20 })))!.notes.join(), /Custap/);
  assert.equal(speedOrder(battle(fast(), slow({ item: 'Custap Berry', hp: 80 })))!.notes.length, 0);
});

test('no order without both Pokémon', () => {
  assert.equal(speedOrder(battle(fast(), slow(), { emptyFoe: true })), null);
});

test('move priority', () => {
  const b = battle(makeMon('Zigzagoon', 'rnb', { moves: ['Quick Attack', 'Tackle'] }), makeMon('Sableye', 'rnb', { ability: 'Prankster', moves: ['Will-O-Wisp', 'Counter'] }));
  assert.equal(movePriority(b, 'player', 'Quick Attack'), 1);
  assert.equal(movePriority(b, 'player', 'Tackle'), 0);
  assert.equal(movePriority(b, 'foe', 'Will-O-Wisp'), 1);
  assert.equal(movePriority(b, 'foe', 'Counter'), -5);
  assert.equal(movePriority(b, 'player', 'Not A Move'), 0);
});

test('planner speed verdict respects Trick Room', () => {
  assert.equal(matchup(battle(fast(), slow())).speed, 'fast');
  assert.equal(matchup(battle(fast(), slow(), { trickRoom: true })).speed, 'slow');
});
