// The AI's mid-battle hard switch (AI Document 1.07, "Switch AI").
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeMon, type Battle, type Mon } from '../src/engine';
import { hardSwitchOdds } from '../src/aiSwitch';
import { predictEnemyMoves } from '../src/aiPrediction';

const settings = { options: {}, excluded: [] as number[], acceptUnknown: false };
const mon = (species: string, level: number, moves: string[], extra: Record<string, unknown> = {}) =>
  makeMon(species, 'rnb', { level, moves, ...extra });
const battle = (own: Mon, foes: Mon[], field: Partial<Battle> = {}): Battle => ({
  mode: 'rnb', turn: 1, team: [own], foes, box: [], active: 0, opponent: 0,
  weather: '', terrain: '', doubles: false, trickRoom: false, gravity: false, playerSide: {}, foeSide: {}, ...field,
} as unknown as Battle);
// Jolteon locked into Thunderbolt against a Ground type: every move it can use does nothing.
const locked = () => mon('Jolteon', 40, ['Thunderbolt', 'Shadow Ball'], { item: 'Choice Specs', choiceMove: 'Thunderbolt' });

test('an immune damaging move scores as useless (−20)', () => {
  const r = predictEnemyMoves(battle(mon('Golem', 40, ['Rock Slide']), [mon('Jolteon', 40, ['Thunderbolt', 'Shadow Ball'])]), settings);
  assert.equal(r.moves.find((m) => m.name === 'Thunderbolt')!.probability, 0);
});

test('only useless moves left: 50% switch, to a Pokémon that passes the faster/OHKO check', () => {
  const b = battle(mon('Golem', 40, ['Rock Slide']), [locked(), mon('Starmie', 40, ['Surf']), mon('Snorlax', 40, ['Body Slam'])]);
  const s = hardSwitchOdds(b, settings)!;
  assert.ok(s);
  assert.equal(s.max, 0.5);
  assert.ok(s.to && s.to.chances.length > 0);
  // Starmie (Water) OHKOs Golem and is faster: the switch-in AI sends it.
  assert.equal(s.to!.sure, 1);
});

test('no hard switch below half HP, with a usable move, when trapped, or in doubles', () => {
  const low = battle(mon('Golem', 40, ['Rock Slide']), [mon('Jolteon', 40, ['Thunderbolt'], { item: 'Choice Specs', choiceMove: 'Thunderbolt', hp: 40 }), mon('Starmie', 40, ['Surf'])]);
  assert.equal(hardSwitchOdds(low, settings), null);
  const free = battle(mon('Golem', 40, ['Rock Slide']), [mon('Jolteon', 40, ['Thunderbolt', 'Shadow Ball']), mon('Starmie', 40, ['Surf'])]);
  assert.equal(hardSwitchOdds(free, settings), null);
  const trapped = battle(mon('Dugtrio', 40, ['Earthquake'], { ability: 'Arena Trap' }), [locked(), mon('Starmie', 40, ['Surf'])]);
  assert.equal(hardSwitchOdds(trapped, settings), null);
});

test('the "faster" bug: after one faster Pokémon in party order, later ones count as faster (only an OHKO stops them)', () => {
  // Torkoal is slower than Golem and 2HKO'd by Rock Slide (53–63%), but not OHKO'd.
  const alone = battle(mon('Golem', 40, ['Rock Slide']), [locked(), mon('Torkoal', 40, ['Flamethrower'])]);
  assert.equal(hardSwitchOdds(alone, settings), null);
  const after = battle(mon('Golem', 40, ['Rock Slide']), [locked(), mon('Starmie', 40, ['Surf']), mon('Torkoal', 40, ['Flamethrower'])]);
  assert.deepEqual(hardSwitchOdds(after, settings)!.eligible, [1, 2]);
  const before = battle(mon('Golem', 40, ['Rock Slide']), [locked(), mon('Torkoal', 40, ['Flamethrower']), mon('Starmie', 40, ['Surf'])]);
  assert.deepEqual(hardSwitchOdds(before, settings)!.eligible, [2]);
});
