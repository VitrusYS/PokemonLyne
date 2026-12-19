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

test('confused: one in three it hits itself, with the damage when known; last confused turn says it snaps out', () => {
  const cue = actionCue(mon({ confusionTurnsRemaining: 3 }), { selfHit: [9, 11] });
  assert.equal(cue?.acts.toFixed(3), (2 / 3).toFixed(3));
  assert.equal(cue?.text, 'Confused · 33% it hits itself (9–11 HP)');
  assert.equal(actionCue(mon({ confusionTurnsRemaining: 2 }))?.text, 'Confused · 33% it hits itself');
  assert.deepEqual(actionCue(mon({ confusionTurnsRemaining: 1 })), { acts: 1, text: 'Snaps out of confusion this turn' });
  // Older feeds only send the raw bits (lowest three are the confusion counter).
  assert.equal(actionCue(mon({ volatileStatus: 4 }))?.acts.toFixed(3), (2 / 3).toFixed(3));
});

test('recharging after Hyper Beam and friends: cannot move', () => {
  assert.deepEqual(actionCue(mon({ volatileStatus: 0x400000, confusionTurnsRemaining: 3 })), { acts: 0, text: "Must recharge · can't move", noChoice: true });
});

test('infatuated: 50%; several effects multiply and are listed together', () => {
  assert.deepEqual(actionCue(mon({ volatileStatus: 0x10000 })), { acts: 0.5, text: "Infatuated · 50% it can't move" });
  const cue = actionCue(mon({ status: 'par', confusionTurnsRemaining: 2, volatileStatus: 2 }));
  assert.equal(cue?.acts.toFixed(3), (0.75 * (2 / 3)).toFixed(3));
  assert.equal(cue?.text, "Paralyzed · 25% it can't move; Confused · 33% it hits itself");
});

test('asleep the whole turn hides confusion and the rest', () => {
  assert.equal(actionCue(mon({ status: 'slp', sleepTurnsRemaining: 3, confusionTurnsRemaining: 3 }))?.text, "Asleep this turn · can't move");
});

test('locked into a move: rampage, Uproar, Bide and two-turn moves take no choice this turn', () => {
  const rampage = actionCue(mon({ volatileStatus: (2 << 10) | 0x1000, moves: ['Thrash', 'Tackle'], previousMove: 'Thrash' }));
  assert.deepEqual(rampage, { acts: 1, text: 'Rampaging · keeps using Thrash', usable: ['Thrash'], noChoice: true });
  assert.equal(actionCue(mon({ volatileStatus: 0x1000 | 0xc00 }))?.text, 'Rampaging · keeps using its move');
  assert.equal(actionCue(mon({ volatileStatus: (3 << 4) | 0x1000, moves: ['Uproar'] }))?.text, 'Uproar · keeps using Uproar');
  assert.equal(actionCue(mon({ volatileStatus: (1 << 8) | 0x1000 }))?.text, 'Bide · storing energy');
  assert.deepEqual(actionCue(mon({ volatileStatus: 0x1000, previousMove: 'Tackle' })), { acts: 1, text: 'Locked into its move this turn', noChoice: true });
  // Paralysis still applies on top.
  assert.equal(actionCue(mon({ volatileStatus: 0x1000, status: 'par' }))?.acts, 0.75);
});

test('Truant: a Pokémon that used a move last turn loafs this turn; unknown or first turn out says nothing', () => {
  const slaking = (extra: object) => mon({ species: 'Slaking', ability: 'Truant', moves: ['Body Slam', 'Earthquake'], ...extra });
  assert.deepEqual(actionCue(slaking({ previousMove: 'Body Slam', firstTurn: false })), {
    acts: 0,
    text: "Loafing around this turn · can't move",
    noChoice: true,
  });
  assert.equal(actionCue(slaking({ previousMove: '', firstTurn: true })), undefined);
  assert.equal(actionCue(slaking({ firstTurn: false })), undefined);
  // The game's first-turn flag wins over a stale last move.
  assert.equal(actionCue(slaking({ previousMove: 'Body Slam', firstTurn: true })), undefined);
  // Without Truant the last move means nothing.
  assert.equal(actionCue(mon({ previousMove: 'Tackle', firstTurn: false })), undefined);
});
