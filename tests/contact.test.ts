import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeMon, type Battle, type Mon } from '../src/engine';
import { contactChances } from '../src/statusActions';
import { resolveTurn, type TurnAction } from '../src/turns';

const battle = (player: Mon, foe: Mon): Battle =>
  ({
    mode: 'rnb', turn: 1, team: [player], foes: [foe], box: [], active: 0, opponent: 0,
    weather: '', terrain: '', doubles: false, trickRoom: false, gravity: false,
    playerSide: {}, foeSide: {},
  }) as Battle;
const mon = (species: string, opts: Partial<Mon> = {}) =>
  makeMon(species, 'rnb', { level: 50, pp: [10, 10, 10, 10], ...opts });
const act = (move: string) => ({ move, outcome: 'min', critical: false, manualDamage: 0, note: '' }) as TurnAction;

test('Static, Flame Body and Poison Point give a 1 in 3 (33%) note unless the attacker is immune', () => {
  const zig = mon('Zigzagoon');
  const b = battle(zig, mon('Pikachu', { ability: 'Static' }));
  assert.deepEqual(contactChances(b, zig, b.foes[0], true), ['33% chance Zigzagoon gets paralyzed (Static) · not assumed.']);
  const electric = mon('Pikachu');
  assert.deepEqual(contactChances(battle(electric, mon('Pikachu', { ability: 'Static' })), electric, mon('Pikachu', { ability: 'Static' }), true), []);
  const burned = mon('Zigzagoon', { status: 'brn' });
  assert.deepEqual(contactChances(battle(burned, mon('Slugma', { ability: 'Flame Body' })), burned, mon('Slugma', { ability: 'Flame Body' }), true), []);
  const steel = mon('Aron');
  assert.deepEqual(contactChances(battle(steel, mon('Nidoran-F', { ability: 'Poison Point' })), steel, mon('Nidoran-F', { ability: 'Poison Point' }), true), []);
});

test('Effect Spore lists three chances; Grass types and Overcoat are immune', () => {
  const zig = mon('Zigzagoon');
  const spore = mon('Shroomish', { ability: 'Effect Spore' });
  assert.deepEqual(contactChances(battle(zig, spore), zig, spore, true), [
    '11% chance Zigzagoon gets poisoned (Effect Spore) · not assumed.',
    '11% chance Zigzagoon gets paralyzed (Effect Spore) · not assumed.',
    '11% chance Zigzagoon falls asleep (Effect Spore) · not assumed.',
  ]);
  const grass = mon('Treecko');
  assert.deepEqual(contactChances(battle(grass, spore), grass, spore, true), []);
  const coat = mon('Pineco', { ability: 'Overcoat' });
  assert.deepEqual(contactChances(battle(coat, spore), coat, spore, true), []);
});

test('Cute Charm infatuates whatever the genders (Run & Bun: infatuation is not limited by gender)', () => {
  const male = mon('Zigzagoon', { gender: 'M' });
  const note = ['33% chance Zigzagoon gets infatuated (Cute Charm) · not assumed.'];
  assert.deepEqual(contactChances(battle(male, mon('Skitty', { ability: 'Cute Charm', gender: 'F' })), male, mon('Skitty', { ability: 'Cute Charm', gender: 'F' }), true), note);
  const same = mon('Skitty', { ability: 'Cute Charm', gender: 'M' });
  assert.deepEqual(contactChances(battle(male, same), male, same, true), note);
  const genderless = mon('Magnemite');
  const female = mon('Skitty', { ability: 'Cute Charm', gender: 'F' });
  assert.deepEqual(contactChances(battle(genderless, female), genderless, female, true), ['33% chance Magnemite gets infatuated (Cute Charm) · not assumed.']);
  const oblivious = mon('Slowpoke', { ability: 'Oblivious' });
  assert.deepEqual(contactChances(battle(oblivious, female), oblivious, female, true), []);
});

test('Poison Touch poisons the defender only while it stands', () => {
  const toucher = mon('Croagunk', { ability: 'Poison Touch' });
  const target = mon('Zigzagoon');
  assert.deepEqual(contactChances(battle(toucher, target), toucher, target, true), ['33% chance Zigzagoon gets poisoned (Poison Touch) · not assumed.']);
  assert.deepEqual(contactChances(battle(toucher, target), toucher, target, false), []);
});

test('a contact move into Static shows the note in the turn; Protective Pads and special moves do not', () => {
  const run = (player: Mon, move: string) => {
    const b = battle(player, mon('Pikachu', { ability: 'Static', moves: ['Growl', '', '', ''] }));
    const r = resolveTurn(b, { player: act(move), foe: act('Growl'), first: 'player', remaining: {} });
    assert.ok(!r.error, r.error);
    return r.events.filter((e) => e.text.includes('Static')).map((e) => e.text);
  };
  assert.deepEqual(run(mon('Zigzagoon', { moves: ['Tackle', '', '', ''] }), 'Tackle'), ['33% chance Zigzagoon gets paralyzed (Static) · not assumed.']);
  assert.deepEqual(run(mon('Zigzagoon', { moves: ['Tackle', '', '', ''], item: 'Protective Pads' }), 'Tackle'), []);
  assert.deepEqual(run(mon('Zigzagoon', { moves: ['Water Gun', '', '', ''] }), 'Water Gun'), []);
});
