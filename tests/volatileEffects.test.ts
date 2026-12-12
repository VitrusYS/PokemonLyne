import test from 'node:test';
import assert from 'node:assert/strict';
import { volatileEffects } from '../src/volatileEffects';

const texts = (bits: number) => volatileEffects(bits).map((e) => e.text);

test('no bits, no badges; the confusion counter and trapping are left to their own badges', () => {
  assert.deepEqual(volatileEffects(0), []);
  assert.deepEqual(volatileEffects(undefined), []);
  assert.deepEqual(texts(0x7 | 0x2000), []);
});

test('Substitute and Focus Energy help the side that has them', () => {
  assert.deepEqual(volatileEffects(1 << 24), [{ text: 'Substitute', tone: 'good' }]);
  assert.deepEqual(volatileEffects(1 << 20), [{ text: 'Focus Energy', tone: 'good' }]);
});

test('lasting effects on the Pokémon from status2', () => {
  assert.deepEqual(texts(0xf0000), ['Infatuated']);
  assert.deepEqual(texts(0x400000), ['Must recharge']);
  assert.deepEqual(texts(1 << 25), ['Destiny Bond']);
  assert.deepEqual(texts(1 << 26), ["Can't escape"]);
  assert.deepEqual(texts(1 << 27), ['Nightmare']);
  assert.deepEqual(texts(1 << 28), ['Cursed']);
  assert.deepEqual(texts(1 << 29), ['Identified']);
  assert.deepEqual(texts(1 << 21), ['Transformed']);
  assert.deepEqual(texts(1 << 23), ['Rage']);
});

test('move locks show the turns left from their counters', () => {
  // Thrash / Outrage / Petal Dance: rampage counter in bits 10–11 (with the multi-turn flag).
  assert.deepEqual(texts((2 << 10) | 0x1000), ['Rampaging · 2']);
  assert.deepEqual(texts((3 << 4) | 0x1000), ['Uproar · 3']);
  assert.deepEqual(texts((1 << 8) | 0x1000), ['Bide · 1']);
  // Multi-turn flag alone: a two-turn move (Solar Beam, Fly, Dig…) or Rollout.
  assert.deepEqual(texts(0x1000), ['Locked into a move']);
});

test('several effects together, unsigned 32-bit input', () => {
  const bits = ((1 << 24) | (1 << 28) | 0x7) >>> 0;
  assert.deepEqual(texts(bits), ['Substitute', 'Cursed']);
  assert.deepEqual(texts(0x80000000), []);
});

test('the enemy AI stops choosing Substitute while its Substitute is up', async () => {
  const e = await import('../src/engine');
  const { predictEnemyMoves } = await import('../src/aiPrediction');
  const b: any = {
    mode: 'rnb',
    team: [e.makeMon('Marshtomp', 'rnb', { level: 20, moves: ['Mud Shot', 'Tackle', '', ''] })],
    foes: [e.makeMon('Gengar', 'rnb', { level: 20, moves: ['Shadow Ball', 'Substitute', 'Hypnosis', ''] })],
    box: [], active: 0, opponent: 0, weather: '', terrain: '', trickRoom: false, gravity: false, playerSide: {}, foeSide: {},
  };
  const odds = () => predictEnemyMoves(b, { options: {}, excluded: [], acceptUnknown: true }).moves.find((m) => m.name === 'Substitute')!.probability;
  assert.ok(odds() > 0);
  b.foeSide.isSubstitute = true;
  assert.equal(odds(), 0);
});
