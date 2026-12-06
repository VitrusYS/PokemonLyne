import test from 'node:test';
import assert from 'node:assert/strict';
import { makeMon, damage, type Battle } from '../src/engine';
import { CATCH_BALLS, catchProbability, ordinaryCatchChance } from '../src/catchProbability';
import { catchOptions, catchOverview } from '../src/catching';
import { moveEffects } from '../src/moveEffects';

const wildBattle = (player = 'Grovyle', foe = 'Zigzagoon'): Battle =>
  ({
    mode: 'rnb', turn: 1, active: 0, opponent: 0, weather: '', terrain: '', doubles: false, trickRoom: false, gravity: false,
    playerSide: {}, foeSide: {},
    team: [makeMon(player, 'rnb', { level: 20, moves: ['Tackle', '', '', ''] })],
    foes: [makeMon(foe, 'rnb', { level: 8, moves: ['Tackle', '', '', ''] })],
    liveInfo: { session: 'c', sequence: 1, phase: 'active', unknown: [], warnings: [], battleType: 'wild' },
  }) as any;

test('catch odds follow the ROM formula and the ball order', () => {
  assert.deepEqual(CATCH_BALLS.slice(0, 3), ['Poké Ball', 'Great Ball', 'Ultra Ball']);
  assert.equal(ordinaryCatchChance(255, 1, 100, 2, ''), 1);
  assert.ok(ordinaryCatchChance(255, 1, 100, 1, '')! < 1, 'rate 255 at 1 HP is just under the guaranteed threshold');
  assert.equal(ordinaryCatchChance(45, 0, 100, 1, ''), undefined);
  const b = wildBattle();
  b.foes[0].catchRate = 45;
  const poke = catchProbability(b, 'Poké Ball'), ultra = catchProbability(b, 'Ultra Ball');
  assert.ok(poke.min! > 0 && ultra.min! > poke.min!);
  assert.ok(catchProbability(b, 'Quick Ball').min! > ultra.min!, 'Quick Ball on turn 1');
  b.foes[0].status = 'slp';
  assert.ok(catchProbability(b, 'Poké Ball').min! > poke.min!);
  delete b.foes[0].catchRate;
  assert.equal(catchProbability(b, 'Ultra Ball').min, undefined);
  assert.equal(catchProbability(b, 'Master Ball').min, 1);
});

test('catch overview counts worst-case damage and keeps the battle untouched', () => {
  const b = wildBattle('Cloyster', 'Snorlax');
  b.team[0] = makeMon('Cloyster', 'rnb', { moves: ['Icicle Spear', 'Tackle'], pp: [20, 0], hits: { 'Icicle Spear': 2 } });
  const before = JSON.stringify(b);
  const r = catchOverview(b)!;
  const max = structuredClone(b);
  max.team[0].hits!['Icicle Spear'] = 5;
  assert.equal(r.team[0].moves[0].worst, Math.max(damage(max, 'player', 'Icicle Spear').max, damage(max, 'player', 'Icicle Spear', true).max));
  assert.equal(r.team[0].moves[1].label, 'Unavailable');
  assert.equal(JSON.stringify(b), before);
});

test('catch options keep safe weakening and status moves and drop lethal ones', () => {
  const b = wildBattle('Wailord', 'Magikarp');
  b.team[0] = makeMon('Wailord', 'rnb', { level: 50, moves: ['False Swipe', 'Tackle', 'Sleep Powder', 'Thunder Wave'] });
  b.foes[0] = makeMon('Magikarp', 'rnb', { level: 5, moves: ['Splash', '', '', ''] });
  const names = catchOptions(b).moves.map((m: any) => m.name);
  assert.ok(names.includes('False Swipe') && names.includes('Sleep Powder') && names.includes('Thunder Wave'));
  assert.ok(!names.includes('Tackle'));
  assert.equal(moveEffects('Spore').status, 'slp');
});
