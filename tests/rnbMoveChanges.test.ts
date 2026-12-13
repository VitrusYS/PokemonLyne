// Run & Bun's Move Changes sheet and the Mechanic Changes rules not covered by rnbMechanics.test.ts,
// checked in the turn simulation and the enemy AI odds. Each test uses a trainer Pokémon that
// really has the move, ability or item, named after the trainer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import trainers from '../src/data/trainers.json' with { type: 'json' };
import { makeMon, type Battle, type Mon } from '../src/engine';
import { resolveTurn, type TurnAction } from '../src/turns';
import { priorityFor } from '../src/turnOrder';
import { repeatEffectOptions } from '../src/aiPrediction';
import { faintMoveAction } from '../src/faintMoves';
import { attract } from '../src/statusActions';
import { moveEffects, secondaryEffects } from '../src/moveEffects';
import pp from '../src/data/move-pp.json' with { type: 'json' };

type TrainerMon = { species: string; level: number; ability: string; item?: string; nature: string; moves: string[] };
const roster = trainers as unknown as Record<string, TrainerMon[]>;
const foeOf = (trainer: string, species: string, opts: Partial<Mon> = {}): Mon => {
  const m = roster[trainer].find((x) => x.species === species);
  assert.ok(m, `${trainer} has no ${species}`);
  return makeMon(m.species, 'rnb', { level: m.level, ability: m.ability, item: m.item ?? '', nature: m.nature, moves: m.moves, pp: [10, 10, 10, 10], ...opts });
};
const own = (species: string, opts: Partial<Mon> = {}) => makeMon(species, 'rnb', { level: 12, pp: [10, 10, 10, 10], ...opts });
const battle = (player: Mon, foe: Mon, extra: Partial<Battle> = {}, foes: Mon[] = []): Battle =>
  ({
    mode: 'rnb', turn: 1, team: [player, own('Zigzagoon')], foes: [foe, ...foes], box: [], active: 0, opponent: 0,
    weather: '', terrain: '', doubles: false, trickRoom: false, gravity: false, playerSide: {}, foeSide: {}, ...extra,
  }) as Battle;
const act = (move: string, outcome: TurnAction['outcome'] = 'min', extra: Partial<TurnAction> = {}): TurnAction =>
  ({ move, outcome, critical: false, manualDamage: 0, note: '', ...extra });
const turn = (b: Battle, player: TurnAction, foe: TurnAction, first: 'player' | 'foe' = 'player') => {
  const r = resolveTurn(b, { player, foe, first, remaining: {} });
  assert.ok(!r.error, r.error);
  return r;
};
const texts = (r: ReturnType<typeof resolveTurn>) => r.events.map((e) => e.text).join('\n');

// ── Move Changes sheet ──

test('Move Changes: secondary-effect chances (Rock Smash 100%, Charge Beam 100%, Octazooka 30% …)', () => {
  const chance = (move: string) => secondaryEffects(moveEffects(move))[0]?.chance;
  assert.deepEqual(
    ['Rock Smash', 'Charge Beam', 'Smog', 'Octazooka', 'Night Daze', 'Leaf Tornado', 'Mirror Shot', 'Mud Bomb'].map(chance),
    [100, 100, 100, 30, 30, 30, 20, 20],
  );
  assert.equal((pp as Record<string, number>).confide, 10);
});

test('Mikey: Clobbopus’s Rock Smash always lowers Defense by 1', () => {
  const r = turn(battle(own('Treecko', { moves: ['Pound'] }), foeOf('Triathlete Mikey', 'Clobbopus')), act('Pound'), act('Rock Smash'), 'foe');
  assert.equal(r.battle.team[0].boosts.def, -1, texts(r));
});

test('Edward: Chimecho’s Charge Beam always raises its Sp. Atk by 1', () => {
  const r = turn(battle(own('Treecko', { level: 33, moves: ['Pound'] }), foeOf('Psychic Edward', 'Chimecho')), act('Pound'), act('Charge Beam'), 'foe');
  assert.equal(r.battle.foes[0].boosts.spa, 1, texts(r));
});

test('Destiny Bond works several turns in a row (Move Changes), and the AI odds don’t count it as failing', () => {
  const user = makeMon('Gardevoir', 'rnb', { level: 36, moves: ['Destiny Bond'], previousMove: 'Destiny Bond' });
  const b = battle(own('Treecko', { moves: ['Pound'] }), user);
  assert.doesNotMatch(faintMoveAction(b, 'foe', 'Destiny Bond')!.join(' '), /failed/);
  assert.ok(!repeatEffectOptions(b)['knownFailure:Destiny Bond']);
});

// ── Mechanic Changes.txt ──

test('Flannery: Talonflame’s Gale Wings gives Flying moves priority at any HP', () => {
  const talonflame = foeOf('Leader Flannery', 'Talonflame', { hp: 40 });
  const b = battle(own('Treecko', { moves: ['Pound'] }), talonflame);
  assert.equal(priorityFor(b, talonflame, 'Brave Bird'), 1);
  assert.equal(priorityFor(b, talonflame, 'Flare Blitz'), 0);
});

test('Cindy: Attract works whatever the genders (R&B infatuation isn’t limited by gender)', () => {
  const minccino = foeOf('Lady Cindy', 'Minccino', { gender: 'F' });
  const b = battle(own('Treecko', { gender: 'F', moves: ['Pound'] }), minccino);
  assert.ok(!repeatEffectOptions(b)['knownFailure:Attract'], 'the AI odds don’t treat it as failing');
  assert.match(attract(b, minccino, b.team[0]), /infatuated/);
  const genderless = battle(own('Beldum', { moves: ['Tackle'] }), foeOf('Lady Cindy', 'Minccino', { gender: 'F' }));
  assert.match(attract(genderless, genderless.foes[0], genderless.team[0]), /infatuated/);
});
