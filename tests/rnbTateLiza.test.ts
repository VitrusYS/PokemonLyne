// Run & Bun accuracy checks for Tate & Liza's split (singles): Routes 120–121, Lilycove, Mt. Pyre, the Magma and Aqua
// Hideouts, Route 124 and Leaders Tate and Liza (level cap 86). Teams come from src/data/trainers.json.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { battleSpeeds, damage, makeMon, type Battle, type Mon } from '../src/engine';
import { resolveTurn, type TurnAction } from '../src/turns';
import { startOfBattle } from '../src/rnbFields';
import { trainerRoster } from '../src/trainers';

type TrainerMon = { species: string; level: number; ability: string; item?: string; nature: string; moves: string[] };
const foeOf = (trainer: string, species: string, opts: Partial<Mon> = {}): Mon => {
  const m = (trainerRoster(trainer) as unknown as TrainerMon[]).find((x) => x.species === species);
  assert.ok(m, `${trainer} has no ${species}`);
  return makeMon(m.species, 'rnb', { level: m.level, ability: m.ability, item: m.item ?? '', nature: m.nature, moves: m.moves, pp: [10, 10, 10, 10], ...opts });
};
const own = (species: string, opts: Partial<Mon> = {}) => makeMon(species, 'rnb', { level: 80, pp: [10, 10, 10, 10], ...opts });
const battle = (player: Mon, foe: Mon, extra: Partial<Battle> = {}, bench: Mon[] = [own('Wurmple')]): Battle =>
  ({
    mode: 'rnb', turn: 1, team: [player, own('Zigzagoon')], foes: [foe, ...bench], box: [], active: 0, opponent: 0,
    weather: '', terrain: '', doubles: false, trickRoom: false, gravity: false, playerSide: {}, foeSide: {}, ...extra,
  }) as Battle;
const act = (move: string, outcome: TurnAction['outcome'] = 'max', extra: Partial<TurnAction> = {}): TurnAction =>
  ({ move, outcome, critical: false, manualDamage: 0, note: '', ...extra });
const turn = (b: Battle, player: TurnAction, foe: TurnAction, first: 'player' | 'foe' | 'auto' = 'auto') => {
  const r = resolveTurn(b, { player, foe, first: first as 'player', remaining: {} });
  assert.ok(!r.error, r.error);
  return r;
};
const texts = (r: ReturnType<typeof resolveTurn>) => r.events.map((e) => e.text).join('\n');
const snorlax = (opts: Partial<Mon> = {}) => own('Snorlax', { moves: ['Protect', 'Tackle', 'Growl'], ...opts });

test('Liza: Hyperspace Fury goes through Protect and lowers Hoopa’s Defense; Nature’s Madness halves your HP', () => {
  const r = turn(battle(snorlax(), foeOf('Leader Liza', 'Hoopa-Unbound')), act('Protect'), act('Hyperspace Fury'), 'player');
  assert.ok(r.battle.team[0].hp < 100);
  assert.equal(r.battle.foes[0].boosts.def, -1);
  assert.match(texts(turn(battle(snorlax(), foeOf('Leader Liza', 'Tapu Lele')), act('Growl', 'skip'), act("Nature's Madness"))), /\(50\.0%\)/);
});

test('Tate: Hyperspace Hole goes through Protect', () => {
  assert.ok(turn(battle(snorlax(), foeOf('Leader Tate', 'Hoopa')), act('Protect'), act('Hyperspace Hole'), 'player').battle.team[0].hp < 100);
});

test('Aqua Hideout #8: Obstruct blocks your contact move and lowers your Defense by 2', () => {
  const r = turn(battle(snorlax(), foeOf('Team Aqua Grunt Aqua Hideout #8', 'Obstagoon')), act('Tackle'), act('Obstruct'), 'foe');
  assert.equal(r.battle.team[0].boosts.def, -2);
  assert.equal(r.battle.foes[0].hp, 100);
});

test('Magma Hideout #11: Misty Explosion is 1.5× in Misty Terrain', () => {
  const weezing = foeOf('Team Magma Grunt Magma Hideout #11', 'Weezing-Galar');
  assert.ok(damage(battle(snorlax(), weezing, { terrain: 'Misty' }), 'foe', 'Misty Explosion').max > 1.4 * damage(battle(snorlax(), weezing), 'foe', 'Misty Explosion').max);
});

test('Keigo: Glalie’s Moody is shown as a chance at the end of the turn, never assumed', () => {
  const r = turn(battle(snorlax(), foeOf('Ninja Boy Keigo', 'Glalie')), act('Tackle'), act('Protect'), 'foe');
  assert.match(texts(r), /Moody: one random stat \+2 and a different one −1 .*1 in 7 each.* · not assumed/);
  assert.deepEqual(Object.values(r.battle.foes[0].boosts).filter(Boolean), []);
});

test('Archie (Mt. Pyre): Unseen Fist’s contact moves go through Protect; Surging Strikes always crits, 3 hits', () => {
  const r = turn(battle(snorlax(), foeOf('Aqua Leader Archie Mt Pyre', 'Urshifu-Rapid-Strike')), act('Protect'), act('Surging Strikes'), 'player');
  assert.ok(r.battle.team[0].hp < 100);
  assert.match(texts(r), /always lands a critical hit/);
  assert.match(texts(r), /3 hits/);
});
