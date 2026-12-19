import test from 'node:test';
import assert from 'node:assert/strict';
import { sleepText, wakeTurns } from '../src/sleep';

test('wake turn follows the sleep counter, two per action with Early Bird', () => {
  assert.equal(wakeTurns({ status: 'slp', sleepTurnsRemaining: 1, ability: 'Overgrow' }), 1);
  assert.equal(wakeTurns({ status: 'slp', sleepTurnsRemaining: 3, ability: 'Overgrow' }), 3);
  assert.equal(wakeTurns({ status: 'slp', sleepTurnsRemaining: 3, ability: 'Early Bird' }), 2);
  assert.equal(wakeTurns({ status: 'slp', sleepTurnsRemaining: 2, ability: 'Early Bird' }), 1);
  assert.equal(wakeTurns({ status: 'par', sleepTurnsRemaining: 2, ability: 'Overgrow' }), undefined);
  assert.equal(wakeTurns({ status: 'slp', ability: 'Overgrow' }), undefined);
});

test('sleep badge text', () => {
  assert.equal(sleepText({ status: 'slp', sleepTurnsRemaining: 1, ability: '' }), 'Asleep · wakes next turn');
  assert.equal(sleepText({ status: 'slp', sleepTurnsRemaining: 2, ability: '' }), 'Asleep · wakes in 2 turns');
  assert.equal(sleepText({ status: 'slp', sleepTurnsElapsed: 1, ability: '' }), 'Asleep · turn 2');
  assert.equal(sleepText({ status: 'slp', ability: '' }), 'Asleep');
});
