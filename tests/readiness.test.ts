import test from 'node:test';
import assert from 'node:assert/strict';
import { makeMon } from '../src/engine';
import { readiness, nextPlannedMove } from '../src/readiness';

const mon = (species: string, o: any = {}) => ({ ...makeMon(species, 'rnb'), id: species.toLowerCase(), ...o });

test('ready when the lead matches and everyone planned is in the team with the planned set-up', () => {
  const plan = [mon('Grovyle', { item: 'Oran Berry', moves: ['Pound', 'Absorb', '', ''] }), mon('Marill')];
  const game = [mon('Grovyle', { item: 'Oran Berry', moves: ['Absorb', 'Pound', '', ''] }), mon('Taillow'), mon('Marill')];
  assert.deepEqual(readiness(plan, game), []);
});

test('lists what differs: lead, missing Pokémon, item, moves, level, ability, planned status', () => {
  const plan = [mon('Grovyle', { item: 'Oran Berry', level: 18, moves: ['Pound', 'Absorb', '', ''], ability: 'Overgrow' }), mon('Marill', { status: 'par' }), mon('Shroomish')];
  const game = [mon('Marill'), mon('Grovyle', { item: '', level: 17, moves: ['Pound', 'Leer', '', ''], ability: 'Unburden' })];
  const kinds = readiness(plan, game).map((d) => d.kind + ':' + d.species);
  assert.deepEqual(kinds, ['lead:Grovyle', 'item:Grovyle', 'moves:Grovyle', 'level:Grovyle', 'ability:Grovyle', 'status:Marill', 'missing:Shroomish']);
  const moves = readiness(plan, game).find((d) => d.kind === 'moves')!;
  assert.equal(moves.text, 'Grovyle: teach Absorb, forget Leer');
});

test('Pokémon are matched by id first, then by species', () => {
  const plan = [mon('Zigzagoon', { id: 'a' }), mon('Zigzagoon', { id: 'b', item: 'Leftovers' })];
  const game = [mon('Zigzagoon', { id: 'b', item: 'Leftovers' }), mon('Zigzagoon', { id: 'a' })];
  assert.deepEqual(readiness(plan, game).map((d) => d.kind), ['lead']);
});

test('the next planned move for the current turn follows the main line first', () => {
  const start = { team: [mon('Grovyle')], foes: [mon('Poochyena')], active: 0, opponent: 0, turn: 1 } as any;
  const after = (turn: number) => ({ ...start, turn });
  const lyne = {
    start: { battle: start },
    nodes: [
      { id: 'x', parent: 'start', battle: after(2), plan: { player: 'Absorb', foe: 'Bite' } },
      { id: 'y', parent: 'start', battle: after(2), plan: { player: 'Pound', foe: 'Bite' }, tag: 'main' },
      { id: 'z', parent: 'y', battle: after(3), plan: { player: 'Pound', foe: 'Sand Attack' } },
    ],
  } as any;
  assert.equal(nextPlannedMove(lyne, { ...start, turn: 1 })?.plan.player, 'Pound');
  assert.equal(nextPlannedMove(lyne, { ...start, turn: 2 })?.plan.foe, 'Sand Attack');
  assert.equal(nextPlannedMove(lyne, { ...start, turn: 5 }), undefined);
  assert.equal(nextPlannedMove(lyne, { ...start, foes: [mon('Lillipup')], turn: 1 }), undefined);
});
