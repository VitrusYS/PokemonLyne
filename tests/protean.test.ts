// Protean / Libero take the type of the move as it is used (expansion 1.6.0 Cmd_attackcanceler: GET_MOVE_TYPE, the
// dynamic type), so Weather Ball in rain makes the user Water type, Revelation Dance its own first type.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeMon, type Battle, type Mon } from '../src/engine';
import { resolveTurn, type TurnAction } from '../src/turns';

const mon = (species: string, level: number, moves: string[], extra: Partial<Mon> = {}) =>
  makeMon(species, 'rnb', { level, moves, pp: moves.map(() => 10), ...extra });
const act = (move: string): TurnAction => ({ move, outcome: 'max', critical: false, manualDamage: 0, note: '' } as TurnAction);
const run = (move: string, field: Partial<Battle> = {}, ability = 'Protean') => {
  const b = {
    mode: 'rnb', turn: 1, team: [mon('Greninja', 50, [move], { ability })], foes: [mon('Snorlax', 50, ['Splash'])], box: [], active: 0, opponent: 0,
    weather: '', terrain: '', doubles: false, trickRoom: false, gravity: false, playerSide: {}, foeSide: {}, ...field,
  } as unknown as Battle;
  const r = resolveTurn(b, { player: act(move), foe: act('Splash'), first: 'auto', remaining: {} });
  assert.equal(r.error, undefined, r.error);
  return r.battle.team[0].currentTypes;
};

test('Protean uses the type the move has when used: Weather Ball, Terrain Pulse, Revelation Dance', () => {
  assert.deepEqual(run('Weather Ball', { weather: 'Rain' }), ['Water']);
  assert.deepEqual(run('Weather Ball', { weather: 'Sun' }), ['Fire']);
  assert.deepEqual(run('Weather Ball'), ['Normal']);
  assert.deepEqual(run('Terrain Pulse', { terrain: 'Electric' }), ['Electric']);
  assert.deepEqual(run('Revelation Dance'), ['Water']);
  assert.deepEqual(run('Tackle', {}, 'Libero'), ['Normal']);
  assert.deepEqual(run('Spikes'), ['Ground']);
});
