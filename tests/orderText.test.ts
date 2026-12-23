// The order line names the Pokémon that moves first, then its own Speed / priority before the other's.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeMon, type Battle } from '../src/engine';
import { resolveTurn, type TurnAction } from '../src/turns';

const act = (move: string): TurnAction => ({ move, outcome: 'max', critical: false, manualDamage: 0, note: '' } as TurnAction);
const battle = (player: string, foe: string, moves: [string, string]): Battle => ({
  mode: 'rnb', turn: 1, team: [makeMon(player, 'rnb', { level: 50, moves: [moves[0]], pp: [10] })], foes: [makeMon(foe, 'rnb', { level: 50, moves: [moves[1]], pp: [10] })],
  box: [], active: 0, opponent: 0, weather: '', terrain: '', doubles: false, trickRoom: false, gravity: false, playerSide: {}, foeSide: {},
} as unknown as Battle);
const first = (b: Battle, p: string, f: string) => resolveTurn(b, { player: act(p), foe: act(f), first: 'auto', remaining: {} }).events[0].text;

test('the faster foe: its Speed comes first in the order line', () => {
  assert.equal(first(battle('Snorlax', 'Toxapex', ['Splash', 'Splash']), 'Splash', 'Splash'), 'Toxapex moves first · speed 55 vs 50.');
  assert.equal(first(battle('Toxapex', 'Snorlax', ['Splash', 'Splash']), 'Splash', 'Splash'), 'Toxapex moves first · speed 55 vs 50.');
  assert.equal(first(battle('Snorlax', 'Toxapex', ['Splash', 'Quick Attack']), 'Splash', 'Quick Attack'), 'Toxapex moves first · Quick Attack priority +1 (1 vs 0).');
});
