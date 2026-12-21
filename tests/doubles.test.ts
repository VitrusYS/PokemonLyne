// Double battles, step 1: four slots, leads, and damage / Speed of every pairing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { damage, makeMon, type Battle, type Mon } from '../src/engine';
import { activeSlots, doublesBoard, pairView, setSlot, withDefaultLeads } from '../src/doubles';
import { planFor } from '../src/planner/planFor.js';
import { trainers } from '../src/catalog.js';

const mon = (species: string, level: number, moves: string[], extra: Partial<Mon> = {}) =>
  makeMon(species, 'rnb', { level, moves, pp: moves.map(() => 10), ...extra });
const battle = (team: Mon[], foes: Mon[], extra: Partial<Battle> = {}): Battle => withDefaultLeads({
  mode: 'rnb', turn: 1, team, foes, box: [], active: 0, opponent: 0, weather: '', terrain: '', doubles: true,
  trickRoom: false, gravity: false, playerSide: {}, foeSide: {}, ...extra,
} as unknown as Battle);

test('the first two Pokémon able to battle lead; fainted ones are skipped', () => {
  const b = battle([mon('Pikachu', 20, ['Tackle']), { ...mon('Eevee', 20, ['Tackle']), hp: 0 }, mon('Torchic', 20, ['Ember'])],
    [mon('Zigzagoon', 20, ['Tackle']), mon('Wurmple', 20, ['Tackle'])]);
  assert.deepEqual(activeSlots(b).map((s) => [s.side, s.slot, s.mon.species]),
    [['player', 0, 'Pikachu'], ['player', 1, 'Torchic'], ['foe', 0, 'Zigzagoon'], ['foe', 1, 'Wurmple']]);
});

test('putting the Pokémon from the other slot in swaps the two', () => {
  const b = battle([mon('Pikachu', 20, ['Tackle']), mon('Eevee', 20, ['Tackle']), mon('Torchic', 20, ['Ember'])], [mon('Zigzagoon', 20, ['Tackle'])]);
  const swapped = setSlot(b, 'player', 0, 1);
  assert.deepEqual([swapped.active, swapped.active2], [1, 0]);
  const third = setSlot(b, 'player', 1, 2);
  assert.deepEqual([third.active, third.active2], [0, 2]);
});

test('the board: every Pokémon against both opponents, spread moves at 0.75×, fastest first', () => {
  const b = battle([mon('Garchomp', 50, ['Earthquake', 'Dragon Claw']), mon('Pikachu', 20, ['Thunderbolt'])],
    [mon('Snorlax', 50, ['Body Slam']), mon('Blissey', 50, ['Seismic Toss'])]);
  const rows = doublesBoard(b);
  assert.equal(rows.length, 4);
  assert.deepEqual(rows.map((r) => r.attacker.mon.species).slice(0, 1), ['Garchomp']);
  const chomp = rows.find((r) => r.attacker.mon.species === 'Garchomp')!;
  assert.deepEqual(chomp.cells.map((c) => c.target.mon.species), ['Snorlax', 'Blissey']);
  // Earthquake is a spread move: 0.75× in doubles, compared with the same matchup as a single battle.
  const single = damage({ ...pairView(b, 0, 0), doubles: false }, 'player', 'Earthquake');
  const spread = damage(pairView(b, 0, 0), 'player', 'Earthquake');
  assert.ok(spread.max < single.max && spread.max >= Math.floor(single.max * 0.7), `${spread.max} vs ${single.max}`);
  assert.ok(chomp.cells[0].best && chomp.cells[0].ko);
  for (let i = 1; i < rows.length; i++) assert.ok(rows[i - 1].speed >= rows[i].speed);
});

test('a planned double battle starts with two leads on each side', () => {
  const gina = trainers.find((t: { name: string; doubles?: boolean }) => /Gina/.test(t.name) && t.doubles);
  assert.ok(gina, 'Twins Gina & Mia are a double battle');
  const b = planFor(gina, [mon('Mudkip', 12, ['Water Gun']), mon('Wingull', 12, ['Wing Attack'])]);
  assert.equal(b.doubles, true);
  assert.equal(activeSlots(b).length, 4);
});
