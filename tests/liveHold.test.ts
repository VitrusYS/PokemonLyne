import { test } from 'node:test';
import assert from 'node:assert/strict';
import { holdSettled, sameFight } from '../src/liveHold';
import { makeMon, type Battle } from '../src/engine';

function fight(opts: { session?: string; foes?: string[]; hp?: number; updating?: boolean; emptyFoe?: boolean } = {}): Battle {
  const team = [makeMon('Treecko', 'rnb', { id: 'own-1', hp: opts.hp ?? 100 })];
  const foes = (opts.foes ?? ['foe-1', 'foe-2']).map((id) => makeMon('Poochyena', 'rnb', { id }));
  return {
    mode: 'rnb', team, foes, box: [], active: 0, opponent: 0, weather: '', terrain: '', trickRoom: false, gravity: false,
    playerSide: {}, foeSide: {}, ...(opts.emptyFoe ? { emptyFoe: true } : {}),
    liveInfo: { session: opts.session ?? 's1', phase: 'active', readiness: opts.updating ? 'processing' : 'action', ...(opts.updating ? { updating: true } : {}) } as any,
  } as Battle;
}
const active = (battle: Battle) => ({ phase: 'active', battle });

test('a settled turn is shown and remembered', () => {
  const b = fight();
  const held = holdSettled(null, active(b));
  assert.equal(held.battle, b);
  assert.equal(held.settled, b);
  assert.equal(held.holding, false);
});

test('updates while the game animates keep showing the last settled turn of the same fight', () => {
  const before = fight({ hp: 100 });
  const animating = fight({ hp: 40, updating: true });
  const held = holdSettled(before, active(animating));
  assert.equal(held.holding, true);
  assert.equal(held.battle, before);
  assert.equal(held.settled, before);
  // The next settled update replaces it.
  const after = fight({ hp: 40 });
  const next = holdSettled(held.settled, active(after));
  assert.equal(next.holding, false);
  assert.equal(next.battle, after);
});

test('an in-progress update of another fight is shown as it is', () => {
  const previous = fight({ foes: ['foe-1'] });
  const other = fight({ foes: ['foe-9'], updating: true });
  const held = holdSettled(previous, active(other));
  assert.equal(held.holding, false);
  assert.equal(held.battle, other);
  assert.equal(held.settled, previous);
  assert.equal(holdSettled(fight({ session: 's0' }), active(fight({ updating: true }))).holding, false);
});

test('an update without the opposing Pokémon does not replace the settled turn', () => {
  const settled = fight();
  const held = holdSettled(settled, active(fight({ emptyFoe: true })));
  assert.equal(held.settled, settled);
  assert.equal(held.holding, false);
});

test('leaving the battle forgets the settled turn', () => {
  const held = holdSettled(fight(), { phase: 'outside', battle: fight() });
  assert.equal(held.settled, null);
  const next = holdSettled(held.settled, active(fight({ updating: true })));
  assert.equal(next.holding, false);
});

test('a feed update without a battle keeps the settled turn while still in the fight', () => {
  const settled = fight();
  assert.equal(holdSettled(settled, { phase: 'active' }).settled, settled);
  assert.equal(holdSettled(settled, undefined).settled, null);
});

test('sameFight compares session and the opposing party', () => {
  assert.equal(sameFight(fight(), fight({ hp: 10 })), true);
  assert.equal(sameFight(fight(), fight({ foes: ['foe-1'] })), false);
  assert.equal(sameFight(fight(), null), false);
});
