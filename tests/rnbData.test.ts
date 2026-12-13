// Run & Bun data checks against the official Trainer Battles sheet (see tools/rnb-compare-trainers.ts,
// which compares every trainer; these tests pin the differences that were fixed).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import progression from '../src/data/progression.json' with { type: 'json' };
import { trainerRoster } from '../src/trainers';

const byName = (name: string) => (progression as any).trainers.find((t: any) => t.name === name);
const roster = (name: string) => byName(name).calculatorNames.map((n: string) => trainerRoster(n)).find(Boolean) ?? trainerRoster(name) ?? [];

test('Route 113: Parasol Lady Madeline and Camper Lawrence are separate fights with three Pokémon each', () => {
  assert.deepEqual(roster('Parasol Lady Madeline').map((m: any) => m.species), ['Raichu', 'Marowak-Alola', 'Rhyperior']);
  assert.deepEqual(roster('Camper Lawrence').map((m: any) => m.species), ['Staraptor', 'Lumineon', 'Gyarados']);
});

test('every trainer in game order has a team', () => {
  const empty = (progression as any).trainers.filter((t: any) => !roster(t.name).length).map((t: any) => t.name);
  assert.deepEqual(empty, []);
});
