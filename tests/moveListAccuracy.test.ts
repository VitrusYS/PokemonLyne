// Move lists (planner, Live, calculator) show the chance to hit below 100% and an unbroken Disguise taking the hit.
import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { makeMon } from '../src/engine';

(globalThis as unknown as { React: typeof React }).React = React;

test('matchMoves adds the hit chance; moves that never miss have none', async () => {
  const { matchMoves } = await import('../src/calculator.jsx');
  const b = { mode: 'rnb', turn: 1, team: [makeMon('Gengar', 'rnb', { level: 30, moves: ['Hypnosis', 'Focus Blast', 'Sludge Bomb'] })], foes: [makeMon('Snorlax', 'rnb', { level: 30, moves: ['Splash'] })], active: 0, opponent: 0, weather: '', terrain: '', playerSide: {}, foeSide: {} };
  const rows = matchMoves(b, 'player', false);
  assert.deepEqual(rows.map((r: { hitChance?: number }) => r.hitChance), [0.7, 0.8, undefined]);
});
