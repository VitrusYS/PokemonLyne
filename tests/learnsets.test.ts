import test from 'node:test';
import assert from 'node:assert/strict';
import { abilitiesFor, evolutionLine, hasLearnset, learnableMoves } from '../src/learnsets';

test('learnable moves include earlier evolutions and stop at the level', () => {
  assert.deepEqual(evolutionLine('Sceptile'), ['Sceptile', 'Grovyle', 'Treecko']);
  const at16 = learnableMoves('Grovyle', 16);
  assert.ok(at16.includes('Pound') || at16.length > 3);
  const venusaur = learnableMoves('Venusaur', 1);
  assert.ok(venusaur.includes('Solar Beam') && venusaur.includes('Tackle'), 'level 1 moves of all stages');
  assert.ok(!learnableMoves('Bulbasaur', 13).includes('Take Down'), 'Take Down comes at 17');
  assert.ok(learnableMoves('Ivysaur', 17).includes('Take Down'));
});

test('regional forms, abilities and unknown species', () => {
  assert.ok(learnableMoves('Raichu-Alola', 21).includes('Psybeam'));
  assert.deepEqual(abilitiesFor('Azumarill'), ['Thick Fat', 'Huge Power']);
  assert.equal(hasLearnset('Missingno'), false);
  assert.deepEqual(learnableMoves('Missingno', 50), []);
});
