// Run & Bun accuracy checks for the late game (Juan's split, Victory Road, the League; singles): abilities and moves
// first met there, in planned turns.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeMon, type Battle, type Mon } from '../src/engine';
import { resolveTurn, type TurnAction } from '../src/turns';
import { startOfBattle } from '../src/rnbFields';

const own = (species: string, opts: Partial<Mon> = {}) => makeMon(species, 'rnb', { level: 95, pp: [10, 10, 10, 10], ...opts });
const battle = (player: Mon, foe: Mon): Battle =>
  ({ mode: 'rnb', turn: 1, team: [player, own('Zigzagoon')], foes: [foe, own('Wurmple')], box: [], active: 0, opponent: 0, weather: '', terrain: '', doubles: false, trickRoom: false, gravity: false, playerSide: {}, foeSide: {} }) as Battle;
const act = (move: string, outcome: TurnAction['outcome'] = 'max'): TurnAction => ({ move, outcome, critical: false, manualDamage: 0, note: '' });
const turn = (b: Battle, player: TurnAction, foe: TurnAction, first: 'player' | 'foe' | 'auto' = 'auto') => {
  const r = resolveTurn(b, { player, foe, first: first as 'player', remaining: {} });
  assert.ok(!r.error, r.error);
  return r;
};
const texts = (r: ReturnType<typeof resolveTurn>) => r.events.map((e) => e.text).join('\n');
const snorlax = () => own('Snorlax', { moves: ['Tackle', 'Flamethrower', 'Growl'] });

test('Triage: healing moves (Draining Kiss) get +3 priority', () => {
  assert.match(texts(turn(battle(snorlax(), own('Comfey', { ability: 'Triage', moves: ['Draining Kiss'] })), act('Tackle'), act('Draining Kiss'))), /Draining Kiss priority \+3/);
});

test('No Retreat: +1 to every stat and no switching out', () => {
  const r = turn(battle(snorlax(), own('Falinks', { moves: ['No Retreat'] })), act('Growl', 'skip'), act('No Retreat'));
  const { atk, def, spa, spd, spe } = r.battle.foes[0].boosts;
  assert.deepEqual([atk, def, spa, spd, spe], [1, 1, 1, 1, 1]);
  assert.equal(r.battle.foes[0].noRetreat, true);
});

test('King’s Shield blocks a contact move and lowers the attacker’s Attack by 1 (Gen 8)', () => {
  const r = turn(battle(snorlax(), own('Aegislash-Blade', { ability: 'Stance Change', moves: ["King's Shield"] })), act('Tackle'), act("King's Shield"), 'foe');
  assert.equal(r.battle.team[0].boosts.atk, -1);
});

test('Primordial Sea: Kyogre’s heavy rain at the start; Fire moves do nothing in it', () => {
  const b = startOfBattle(battle(snorlax(), own('Kyogre', { ability: 'Primordial Sea', moves: ['Origin Pulse'] }))).battle;
  assert.equal(b.weather, 'Heavy Rain');
  assert.equal(turn(b, act('Flamethrower'), act('Origin Pulse'), 'player').battle.foes[0].hp, 100);
});

test('Jaw Lock traps both; Oblivion Wing heals 3/4 of the damage', () => {
  assert.match(texts(turn(battle(snorlax(), own('Drednaw', { moves: ['Jaw Lock'] })), act('Growl', 'skip'), act('Jaw Lock'))), /Neither Drednaw nor Snorlax can switch out/);
  const r = turn(battle(snorlax(), own('Yveltal', { moves: ['Oblivion Wing'], hp: 50 })), act('Growl', 'skip'), act('Oblivion Wing'));
  assert.match(texts(r), /Oblivion Wing drain: \+86 HP/);
});
