import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exportTeam, parseTeam } from '../src/teamText';

const TEXT = `Sprout (Treecko) @ Oran Berry
Ability: Overgrow
Level: 12
EVs: 4 HP / 252 Spe
IVs: 30 Atk
Jolly Nature
- Pound
- Absorb

Poochyena
Level: 7
- Bite`;

test('parseTeam reads Showdown sets', () => {
  const [treecko, pooch] = parseTeam(TEXT, 'rnb');
  assert.equal(treecko.species, 'Treecko');
  assert.equal(treecko.nickname, 'Sprout');
  assert.equal(treecko.item, 'Oran Berry');
  assert.equal(treecko.level, 12);
  assert.equal(treecko.nature, 'Jolly');
  assert.equal(treecko.evs.spe, 252);
  assert.equal(treecko.ivs.atk, 30);
  assert.deepEqual(treecko.moves.filter(Boolean), ['Pound', 'Absorb']);
  assert.equal(pooch.level, 7);
});

test('exported team text reads back the same', () => {
  const team = parseTeam(TEXT, 'rnb');
  const again = parseTeam(exportTeam(team), 'rnb');
  const key = (m: any) => [m.species, m.nickname, m.item, m.level, m.nature, m.ability, JSON.stringify(m.evs), JSON.stringify(m.ivs), m.moves.filter(Boolean).join()].join('|');
  assert.deepEqual(again.map(key), team.map(key));
});

test('parseTeam names an unknown Pokémon', () => {
  assert.throws(() => parseTeam('Agumon\n- Tackle', 'rnb'), /Agumon/);
});
