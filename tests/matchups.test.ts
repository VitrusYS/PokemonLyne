import test from 'node:test';
import assert from 'node:assert/strict';
import { makeMon } from '../src/engine';
import { answersFor, pairing, rankMatchups } from '../src/matchups';

const mon = (species: string, level: number, moves: string[], extra = {}) => makeMon(species, 'rnb', { level, moves, ...extra });

test('a strong, fast attacker beats a weak foe; the reverse loses', () => {
  const strong = mon('Grovyle', 30, ['Leaf Blade', 'Quick Attack']);
  const weak = mon('Poochyena', 5, ['Tackle']);
  const p = pairing(strong, weak);
  assert.equal(p.result, 'win');
  assert.equal(p.speed, 'faster');
  assert.equal(p.offense?.move, 'Leaf Blade');
  assert.equal(p.offense?.hits, 1);
  assert.equal(pairing(weak, strong).result, 'lose');
});

test('a Pokémon without damaging moves cannot win', () => {
  const p = pairing(mon('Wurmple', 5, ['String Shot']), mon('Zigzagoon', 5, ['Tackle']));
  assert.notEqual(p.result, 'win');
  assert.equal(p.offense, undefined);
});

test('ranking puts the best answers first, skips dead Pokémon and names answers per foe', () => {
  const foes = [mon('Geodude', 12, ['Rock Throw']), mon('Nosepass', 15, ['Rock Throw'])];
  const ranked = rankMatchups(
    [
      mon('Charmander', 12, ['Ember', 'Scratch']),
      mon('Mudkip', 14, ['Water Gun', 'Tackle']),
      { ...mon('Lotad', 14, ['Absorb']), dead: true },
    ],
    foes,
  );
  assert.deepEqual(ranked.map((r) => r.mon.species), ['Mudkip', 'Charmander']);
  assert.equal(ranked[0].wins, 1, 'Mudkip beats Geodude; Nosepass is bulky enough to win');
  assert.equal(ranked[1].losses, 2);
  assert.equal(answersFor(ranked, 0)[0].species, 'Mudkip');
});

test('ties on wins are broken by the bigger margin', () => {
  const foes = [mon('Poochyena', 5, ['Tackle'])];
  const ranked = rankMatchups([mon('Wurmple', 9, ['Tackle']), mon('Machop', 20, ['Karate Chop'])], foes);
  assert.equal(ranked[0].mon.species, 'Machop');
  assert.ok(ranked[0].margin > ranked[1].margin);
});
