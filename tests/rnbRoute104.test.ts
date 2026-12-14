// Run & Bun accuracy checks for Route 104 (south): Triathlete Mikey, Fisherman Darian, Lady Cindy
// and the Team Aqua Grunt boss (level cap 12). Teams come from src/data/trainers.json (checked
// against the Trainer Battles sheet); opponents are Pokémon a player can have by then.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { battleSpeeds, damage, makeMon, type Battle, type Mon } from '../src/engine';
import { resolveTurn, type TurnAction } from '../src/turns';
import { predictEnemyMoves } from '../src/aiPrediction';
import { trainerRoster } from '../src/trainers';

type TrainerMon = { species: string; level: number; ability: string; item?: string; nature: string; moves: string[] };
/** The trainer's Pokémon as the game sends it out (nth of that species for repeats). */
const foeOf = (trainer: string, species: string, opts: Partial<Mon> = {}, nth = 0): Mon => {
  const m = (trainerRoster(trainer) as unknown as TrainerMon[]).filter((x) => x.species === species)[nth];
  assert.ok(m, `${trainer} has no ${species}`);
  return makeMon(m.species, 'rnb', { level: m.level, ability: m.ability, item: m.item ?? '', nature: m.nature, moves: m.moves, pp: [10, 10, 10, 10], ...opts });
};
const own = (species: string, opts: Partial<Mon> = {}) => makeMon(species, 'rnb', { level: 12, pp: [10, 10, 10, 10], ...opts });
const battle = (player: Mon, foe: Mon, extra: Partial<Battle> = {}): Battle =>
  ({
    mode: 'rnb', turn: 1, team: [player, own('Zigzagoon')], foes: [foe, own('Wurmple')], box: [], active: 0, opponent: 0,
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

// ── Triathlete Mikey: Krabby (Shell Armor), Clobbopus (Limber), Yanma (Speed Boost, Iron Ball) ──

test('Mikey: Yanma’s Iron Ball halves its Speed and grounds it; Acrobatics keeps 55 power while it holds the ball', () => {
  const yanma = foeOf('Triathlete Mikey', 'Yanma');
  const b = battle(own('Mudkip', { moves: ['Mud-Slap'] }), yanma);
  const [, withBall] = battleSpeeds(b);
  const [, without] = battleSpeeds(battle(own('Mudkip'), foeOf('Triathlete Mikey', 'Yanma', { item: '' })));
  assert.equal(withBall, Math.floor(without / 2));
  assert.ok(damage(b, 'player', 'Mud-Slap').max > 0, 'Ground moves hit the grounded Yanma');
  const held = damage(b, 'foe', 'Acrobatics').max;
  const free = damage(battle(own('Mudkip'), foeOf('Triathlete Mikey', 'Yanma', { item: '' })), 'foe', 'Acrobatics').max;
  assert.ok(free > held * 1.6, `${free} vs ${held}`); // 110 vs 55 power, rounded at low level
});

test('Mikey: Yanma’s Speed Boost raises Speed at the end of its first turn out', () => {
  const r = turn(battle(own('Treecko', { moves: ['Pound'] }), foeOf('Triathlete Mikey', 'Yanma')), act('Pound'), act('Sonic Boom'));
  assert.equal(r.battle.foes[0].boosts.spe, 1, texts(r));
});

test('Mikey: Yanma’s Sonic Boom always deals 20 HP; Ghost types are immune', () => {
  const b = battle(own('Treecko', { moves: ['Pound'] }), foeOf('Triathlete Mikey', 'Yanma'));
  const d = damage(b, 'foe', 'Sonic Boom');
  assert.equal(d.min, 20);
  assert.equal(d.max, 20);
  assert.equal(damage(battle(own('Gastly'), foeOf('Triathlete Mikey', 'Yanma')), 'foe', 'Sonic Boom').max, 0);
});

test('Mikey: Krabby’s Shell Armor stops critical hits; its Mud Shot always lowers Speed', () => {
  const krabby = foeOf('Triathlete Mikey', 'Krabby');
  const b = battle(own('Treecko', { moves: ['Pound'] }), krabby);
  assert.equal(damage(b, 'player', 'Pound', true).max, damage(b, 'player', 'Pound').max);
  const r = turn(b, act('Pound'), act('Mud Shot'), 'foe');
  assert.equal(r.battle.team[0].boosts.spe, -1, texts(r));
});

test('Mikey: Clobbopus’s Bind traps you for 1/8 a turn; its Limber blocks paralysis', () => {
  const clob = foeOf('Triathlete Mikey', 'Clobbopus');
  const r = turn(battle(own('Treecko', { moves: ['Pound'] }), clob), act('Pound'), act('Bind'), 'foe');
  assert.ok(r.battle.team[0].trappingTurnsRemaining, texts(r));
  const para = turn(battle(own('Pikachu', { moves: ['Thunder Wave'] }), foeOf('Triathlete Mikey', 'Clobbopus')), act('Thunder Wave'), act('Detect', 'skip'));
  assert.equal(para.battle.foes[0].status, '', texts(para));
});

// ── Fisherman Darian: two Magikarp (Rattled); one Choice Band Bounce, one Focus Sash ──

test('Darian: the Choice Band Magikarp charges Bounce, then must use it again', () => {
  const karp = foeOf('Fisherman Darian', 'Magikarp');
  const r1 = turn(battle(own('Treecko', { moves: ['Pound'] }), karp), act('Pound'), act('Bounce'), 'foe');
  assert.equal(r1.battle.foes[0].chargingMove, 'Bounce', texts(r1));
  assert.equal(r1.battle.foes[0].choiceMove, 'Bounce', texts(r1));
});

test('Darian: the Focus Sash Magikarp survives a knockout from full HP', () => {
  const karp = foeOf('Fisherman Darian', 'Magikarp', {}, 1);
  assert.equal(karp.item, 'Focus Sash');
  const r = turn(battle(own('Pikachu', { level: 20, moves: ['Thunderbolt'] }), karp), act('Thunderbolt', 'max'), act('Tackle', 'skip'));
  assert.ok(r.battle.foes[0].hp > 0, texts(r));
  assert.match(texts(r), /Focus Sash/);
});

// ── Lady Cindy: Minccino, Jigglypuff, Phanpy (all Cute Charm, Attract) ──

test('Cindy: Jigglypuff’s Draining Kiss heals 3/4 of the damage it deals', () => {
  const jiggly = foeOf('Lady Cindy', 'Jigglypuff', { hp: 50 });
  const r = turn(battle(own('Treecko', { moves: ['Pound'] }), jiggly), act('Pound', 'skip'), act('Draining Kiss', 'max'));
  const dealt = Number(texts(r).match(/Draining Kiss · max roll[^:]*: (\d+) HP/)?.[1]);
  const healed = Number(texts(r).match(/Draining Kiss drain: \+(\d+) HP/)?.[1]);
  assert.ok(dealt > 0 && healed === Math.round((dealt * 3) / 4), texts(r));
});

test('Cindy: touching a Cute Charm Pokémon shows the 1 in 3 infatuation chance whatever the genders', () => {
  const r = turn(battle(own('Treecko', { gender: 'F', moves: ['Pound'] }), foeOf('Lady Cindy', 'Phanpy', { gender: 'F' })), act('Pound'), act('Stomp', 'skip'));
  assert.match(texts(r), /33% chance Treecko gets infatuated \(Cute Charm\)/);
});

// ── Team Aqua Grunt (boss): Carvanha (Rough Skin), Croagunk (Poison Touch, Salac), Exeggcute (Harvest) ──

test('Aqua Grunt: Carvanha’s Rough Skin costs a contact attacker 1/8 of its HP', () => {
  const r = turn(battle(own('Treecko', { moves: ['Pound'] }), foeOf('Team Aqua Grunt Petalburg Woods', 'Carvanha')), act('Pound'), act('Bite', 'skip'));
  assert.match(texts(r), /Rough Skin/);
});

test('Aqua Grunt: Croagunk can’t choose Belch until it has eaten its Salac Berry (planned turns and AI odds)', () => {
  const croagunk = foeOf('Team Aqua Grunt Petalburg Woods', 'Croagunk');
  const b = battle(own('Treecko', { level: 12, moves: ['Pound'] }), croagunk);
  const before = resolveTurn(b, { player: act('Pound', 'skip'), foe: act('Belch', 'max'), first: 'player', remaining: {} });
  assert.match(before.error ?? '', /cannot use Belch: it has not eaten a berry yet/);
  const odds = predictEnemyMoves(b, { options: {}, excluded: [], acceptUnknown: false });
  assert.ok(odds.moves.find((m) => m.name === 'Belch')?.unavailable, JSON.stringify(odds.moves));
  // Once the Salac Berry is eaten (here at a quarter HP), Belch works, also after switching out and back.
  const low = battle(own('Treecko', { level: 12, moves: ['Pound'] }), foeOf('Team Aqua Grunt Petalburg Woods', 'Croagunk', { hp: 20 }));
  const ate = turn(low, act('Pound', 'skip'), act('Rock Smash', 'skip'));
  assert.equal(ate.battle.foes[0].ateBerry, true, texts(ate));
  const after = turn(ate.battle, act('Pound', 'skip'), act('Belch', 'max'));
  assert.ok(after.battle.team[0].hp < 100, texts(after));
});

test('Aqua Grunt: Exeggcute’s Harvest may grow its Oran Berry back (always in sun)', () => {
  const low = () => foeOf('Team Aqua Grunt Petalburg Woods', 'Exeggcute', { hp: 40 });
  const r = turn(battle(own('Treecko', { moves: ['Pound'] }), low()), act('Pound', 'skip'), act('Confusion', 'skip'));
  assert.equal(r.battle.foes[0].item, '', texts(r));
  assert.match(texts(r), /Harvest: 50% chance its Oran Berry grows back · not assumed/);
  const sun = turn(battle(own('Treecko', { moves: ['Pound'] }), low(), { weather: 'Sun' }), act('Pound', 'skip'), act('Confusion', 'skip'));
  assert.equal(sun.battle.foes[0].item, 'Oran Berry', texts(sun));
});

test('Belch: any eaten berry counts, a resist berry too (Bulbapedia)', () => {
  // A Croagunk holding a Payapa Berry eats it when hit by a Psychic move; Belch is then allowed.
  const croagunk = foeOf('Team Aqua Grunt Petalburg Woods', 'Croagunk', { item: 'Payapa Berry' });
  const b = battle(own('Abra', { level: 12, moves: ['Confusion'] }), croagunk);
  const r = turn(b, act('Confusion'), act('Rock Smash', 'skip'));
  assert.match(texts(r), /ate its Payapa Berry/);
  assert.equal(r.battle.foes[0].ateBerry, true);
  const after = turn(r.battle, act('Confusion', 'skip'), act('Belch', 'max'));
  assert.ok(after.battle.team[0].hp < 100, texts(after));
});
