import test from 'node:test';
import assert from 'node:assert/strict';
import { dismissLost, initialWatch, shownLabel, stepWatch } from '../src/connectionWatch';

const run = (steps: [string, number][], enabled = true) =>
  steps.reduce((w, [label, now]) => stepWatch(w, { label, now, enabled }), initialWatch());

test('never connected: no alert however long the feed is missing', () => {
  const w = run([['Connecting', 0], ['Bridge unavailable', 1000], ['waiting', 120000]]);
  assert.equal(w.phase, 'idle');
  assert.equal(w.chime, false);
});

test('a short gap stays quiet and keeps showing Connected', () => {
  const w = run([['Connected', 0], ['stale', 1000], ['stale', 4000]]);
  assert.equal(w.phase, 'gap');
  assert.equal(w.chime, false);
  assert.equal(shownLabel(w, 'stale', 4000), 'Connected');
  // the very first update without the game, before the watch has stepped, is held too
  assert.equal(shownLabel(run([['Connected', 0]]), 'stale', 1000), 'Connected');
  assert.equal(shownLabel(w, 'stale', 7000), 'stale');
  const back = stepWatch(w, { label: 'Connected', now: 5000, enabled: true });
  assert.equal(back.phase, 'live');
});

test('a gap past the grace time alerts once and chimes once', () => {
  let w = run([['Connected', 0], ['Bridge unavailable', 1000]]);
  w = stepWatch(w, { label: 'Bridge unavailable', now: 21000, enabled: true });
  assert.equal(w.phase, 'lost');
  assert.equal(w.chime, true);
  w = stepWatch(w, { label: 'Bridge unavailable', now: 22000, enabled: true });
  assert.equal(w.phase, 'lost');
  assert.equal(w.chime, false);
});

test('dismissing hides the alert until the game reconnects and drops again', () => {
  let w = run([['Connected', 0], ['stale', 1000], ['stale', 30000]]);
  w = dismissLost(w);
  assert.equal(w.phase, 'dismissed');
  w = stepWatch(w, { label: 'stale', now: 90000, enabled: true });
  assert.equal(w.phase, 'dismissed');
  w = stepWatch(w, { label: 'Connected', now: 100000, enabled: true });
  assert.equal(w.phase, 'live');
  w = stepWatch(w, { label: 'stale', now: 101000, enabled: true });
  w = stepWatch(w, { label: 'stale', now: 125000, enabled: true });
  assert.equal(w.phase, 'lost');
  assert.equal(w.chime, true);
});

test('pausing live tracking clears the watch', () => {
  let w = run([['Connected', 0], ['stale', 1000], ['stale', 30000]]);
  w = stepWatch(w, { label: 'Disconnected', now: 31000, enabled: false });
  assert.equal(w.phase, 'idle');
  assert.equal(w.chime, false);
});
