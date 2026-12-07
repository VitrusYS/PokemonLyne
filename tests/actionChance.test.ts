import test from 'node:test';
import assert from 'node:assert/strict';
import { actionCue } from '../src/actionChance';

const mon = (extra: object) => ({ species: 'Geodude', ability: 'Sturdy', moves: ['Tackle', 'Rock Throw'], status: '', ...extra }) as any;

test('a sleeping Pokémon that stays asleep this turn cannot move unless it knows Sleep Talk or Snore', () => {
  assert.deepEqual(actionCue(mon({ status: 'slp', sleepTurnsRemaining: 3 })), { acts: 0, text: "Asleep this turn · can't move" });
  const talker = actionCue(mon({ status: 'slp', sleepTurnsRemaining: 2, moves: ['Sleep Talk', 'Rest'] }));
  assert.equal(talker?.acts, 1);
  assert.deepEqual(talker?.usable, ['Sleep Talk']);
});

test('no cue when it wakes this turn or the counter is unknown; Early Bird halves the wait', () => {
  assert.equal(actionCue(mon({ status: 'slp', sleepTurnsRemaining: 1 })), undefined);
  assert.equal(actionCue(mon({ status: 'slp' })), undefined);
  assert.equal(actionCue(mon({ status: 'slp', sleepTurnsRemaining: 2, ability: 'Early Bird' })), undefined);
});

test('frozen: 20% to thaw, or a thawing move; paralysis: 25% full paralysis; others nothing', () => {
  assert.equal(actionCue(mon({ status: 'frz' }))?.acts, 0.2);
  assert.deepEqual(actionCue(mon({ status: 'frz', moves: ['Scald'] }))?.usable, ['Scald']);
  assert.equal(actionCue(mon({ status: 'par' }))?.acts, 0.75);
  assert.equal(actionCue(mon({ status: 'brn' })), undefined);
  assert.equal(actionCue(mon({})), undefined);
});
