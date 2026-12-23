// The lines the planner and Live show for the AI's switches.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeMon, type Battle, type Mon } from '../src/engine';
import { aiNextText, aiSwitchText } from '../src/calculator.jsx';

const battle = (own: Mon, foes: Mon[]): Battle => ({
  mode: 'rnb', turn: 1, team: [own], foes, box: [], active: 0, opponent: 0,
  weather: '', terrain: '', doubles: false, trickRoom: false, gravity: false, playerSide: {}, foeSide: {},
} as unknown as Battle);

test('after their Pokémon faints, Live names the switch-in AI pick', () => {
  const b = battle(makeMon('Golem', 'rnb', { level: 40, moves: ['Rock Slide'] }), [
    makeMon('Jolteon', 'rnb', { level: 40, moves: ['Thunderbolt'], hp: 0 }), makeMon('Starmie', 'rnb', { level: 40, moves: ['Surf'] }), makeMon('Torkoal', 'rnb', { level: 40, moves: ['Flamethrower'] })]);
  assert.equal(aiNextText(b), 'Next: the switch-in AI sends in Starmie.');
  b.foes[0].hp = 100;
  assert.equal(aiNextText(b), '');
});

test('a Choice-locked AI with only useless moves shows its hard switch', () => {
  const b = battle(makeMon('Golem', 'rnb', { level: 40, moves: ['Rock Slide'] }), [
    makeMon('Jolteon', 'rnb', { level: 40, moves: ['Thunderbolt', 'Shadow Ball'], item: 'Choice Specs', choiceMove: 'Thunderbolt' }), makeMon('Starmie', 'rnb', { level: 40, moves: ['Surf'] })]);
  assert.equal(aiSwitchText(b), 'Only moves that do nothing are left: it switches out 50% of the time · sends in Starmie.');
});
