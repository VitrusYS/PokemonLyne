// Enemy AI odds in double battles.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeMon, type Battle, type Mon } from '../src/engine';
import { withDefaultLeads } from '../src/doubles';
import { combineTargets, predictDoublesEnemyMoves } from '../src/aiDoubles';

const mon = (species: string, level: number, moves: string[], extra: Partial<Mon> = {}) =>
  makeMon(species, 'rnb', { level, moves, pp: moves.map(() => 10), ...extra });
const battle = (team: Mon[], foes: Mon[], extra: Partial<Battle> = {}): Battle => withDefaultLeads({
  mode: 'rnb', turn: 1, team, foes, box: [], active: 0, opponent: 0, weather: '', terrain: '', doubles: true,
  trickRoom: false, gravity: false, playerSide: {}, foeSide: {}, ...extra,
} as unknown as Battle);
const settings = { options: {}, excluded: [], acceptUnknown: true };
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

test('combining targets: the highest score over all moves and targets wins; ties split', () => {
  // Target A: move 0 scores 6, move 1 scores 8. Target B: move 0 scores 8 half the time, 5 otherwise.
  const out = combineTargets([[{ scores: [6, 8], p: 1 }], [{ scores: [8, 5], p: 0.5 }, { scores: [5, 5], p: 0.5 }]], 2);
  assert.deepEqual(out.map((r) => r.map((x) => Math.round(x * 100) / 100)), [[0, 0.25], [0.75, 0]]);
});

test('each enemy’s odds add up to 1, and a kill goes to the target it kills', () => {
  const b = battle([mon('Pikachu', 20, ['Thunderbolt']), mon('Snorlax', 60, ['Body Slam'])],
    [mon('Garchomp', 60, ['Dragon Claw', 'Swords Dance']), mon('Magikarp', 10, ['Splash'])]);
  const p = predictDoublesEnemyMoves(b, settings);
  const chomp = p.enemies.find((e) => e.species === 'Garchomp')!;
  assert.ok(Math.abs(sum(chomp.moves.map((m) => m.probability)) - 1) < 1e-6);
  const claw = chomp.moves.find((m) => m.name === 'Dragon Claw')!;
  assert.ok(claw.targets && claw.targets[0]! > 0.9, JSON.stringify(claw));
});

test('Earthquake next to a grounded Fire-type partner: −10, so the AI avoids it', () => {
  const ownSide = [mon('Pikachu', 40, ['Growl']), mon('Raichu', 40, ['Growl'])];
  const hot = battle(ownSide, [mon('Garchomp', 40, ['Earthquake', 'Dragon Claw']), mon('Camerupt', 40, ['Splash'])]);
  const flying = battle(ownSide, [mon('Garchomp', 40, ['Earthquake', 'Dragon Claw']), mon('Pidgeot', 40, ['Splash'])]);
  const eq = (b: Battle) => predictDoublesEnemyMoves(b, settings).enemies[0].moves.find((m) => m.name === 'Earthquake')!.probability;
  assert.ok(eq(hot) < 0.05, String(eq(hot)));
  assert.ok(eq(flying) > eq(hot));
});

test('Helping Hand: +6 in doubles, but not next to a partner using a status move', () => {
  const b = battle([mon('Pikachu', 40, ['Growl']), mon('Raichu', 40, ['Growl'])],
    [mon('Snorlax', 40, ['Swords Dance']), mon('Clefable', 40, ['Helping Hand', 'Splash'])]);
  const p = predictDoublesEnemyMoves(b, settings);
  const hh = p.enemies[1].moves.find((m) => m.name === 'Helping Hand')!;
  assert.ok(hh.probability < 0.05, `partner only has a status move: ${hh.probability}`);
});

test('Protect has no first-turn −1 in doubles', () => {
  const b = battle([mon('Pikachu', 30, ['Growl']), mon('Raichu', 30, ['Growl'])],
    [mon('Gyarados', 40, ['Protect', 'Splash'], { firstTurn: true }), mon('Magikarp', 10, ['Splash'])]);
  const p = predictDoublesEnemyMoves(b, { ...settings, options: { firstTurnOutAiOpt: true } });
  const protect = p.enemies[0].moves.find((m) => m.name === 'Protect')!;
  assert.ok(protect.probability > 0.4, String(protect.probability));
});

test('AI Document: moves aimed at its own partner — Ice Shard onto a Weakness Policy partner, Fling Salac, Role Play', () => {
  const ownSide = [mon('Pikachu', 40, ['Growl']), mon('Raichu', 40, ['Growl'])];
  // Ice Shard is super effective on the Weakness Policy Garchomp next to it: +12 at the partner.
  const wp = battle(ownSide, [mon('Weavile', 40, ['Ice Shard', 'Night Slash']), mon('Garchomp', 40, ['Dragon Claw'], { item: 'Weakness Policy' })]);
  const shard = predictDoublesEnemyMoves(wp, settings).enemies[0].moves.find((m) => m.name === 'Ice Shard')!;
  assert.ok((shard.ally ?? 0) > 0.95, JSON.stringify(shard));
  const noWp = battle(ownSide, [mon('Weavile', 40, ['Ice Shard', 'Night Slash']), mon('Garchomp', 40, ['Dragon Claw'])]);
  assert.equal(predictDoublesEnemyMoves(noWp, settings).enemies[0].moves.find((m) => m.name === 'Ice Shard')!.ally, undefined);
  // Fling with a Salac Berry: +9 at the partner (+12 with a Weakness Policy partner it hits super effectively).
  const fling = battle(ownSide, [mon('Gengar', 40, ['Fling', 'Shadow Ball'], { item: 'Salac Berry' }), mon('Snorlax', 40, ['Body Slam'])]);
  const f = predictDoublesEnemyMoves(fling, settings).enemies[0].moves.find((m) => m.name === 'Fling')!;
  assert.ok((f.ally ?? 0) > 0.5, JSON.stringify(f));
  // Role Play: +9 onto a Huge Power partner, −20 otherwise.
  const huge = battle(ownSide, [mon('Passimian', 40, ['Role Play', 'Splash']), mon('Azumarill', 40, ['Aqua Tail'], { ability: 'Huge Power' })]);
  const rp = predictDoublesEnemyMoves(huge, settings).enemies[0].moves.find((m) => m.name === 'Role Play')!;
  assert.ok((rp.ally ?? 0) > 0.95, JSON.stringify(rp));
  const plain = battle(ownSide, [mon('Passimian', 40, ['Role Play', 'Splash']), mon('Azumarill', 40, ['Aqua Tail'], { ability: 'Thick Fat' })]);
  assert.ok(predictDoublesEnemyMoves(plain, settings).enemies[0].moves.find((m) => m.name === 'Role Play')!.probability < 0.05);
});
