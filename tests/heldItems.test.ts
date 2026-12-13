import { test } from 'node:test';
import assert from 'node:assert/strict';
import { damage, makeMon, type Battle, type Mon } from '../src/engine';
import { resolveTurn, type TurnAction } from '../src/turns';

const battle = (player: Mon, foe: Mon): Battle =>
  ({
    mode: 'rnb', turn: 1, team: [player, mon('Zigzagoon')], foes: [foe, mon('Poochyena')], box: [], active: 0, opponent: 0,
    weather: '', terrain: '', doubles: false, trickRoom: false, gravity: false,
    playerSide: {}, foeSide: {},
  }) as Battle;
const mon = (species: string, opts: Partial<Mon> = {}) =>
  makeMon(species, 'rnb', { level: 50, pp: [10, 10, 10, 10], ...opts });
const act = (move: string, outcome: TurnAction['outcome'] = 'min'): TurnAction => ({ move, outcome, critical: false, manualDamage: 0, note: '' });
const turn = (b: Battle, player: TurnAction, foe: TurnAction) => {
  const r = resolveTurn(b, { player, foe, first: 'player', remaining: {} });
  assert.ok(!('error' in r) || !r.error, JSON.stringify(r));
  return r;
};
const texts = (r: ReturnType<typeof resolveTurn>) => r.events.map((e) => e.text).join('\n');

test('a Gem powers up one move of its type and is used up', () => {
  const b = battle(mon('Pidgey', { item: 'Flying Gem', moves: ['Wing Attack', 'Tackle'] }), mon('Snorlax', { moves: ['Splash'] }));
  const boosted = damage(b, 'player', 'Wing Attack').min;
  const tackle = turn(b, act('Tackle'), act('Splash'));
  assert.equal(tackle.battle.team[0].item, 'Flying Gem');
  const r = turn(b, act('Wing Attack'), act('Splash'));
  assert.equal(r.battle.team[0].item, '');
  assert.equal(r.battle.team[0].previousItem, 'Flying Gem');
  assert.match(texts(r), /Flying Gem/);
  assert.ok(damage(r.battle, 'player', 'Wing Attack').min < boosted);
  const missed = turn(b, act('Wing Attack', 'miss'), act('Splash'));
  assert.equal(missed.battle.team[0].item, 'Flying Gem');
});

test('a resist berry weakens one super-effective hit and is eaten', () => {
  const b = battle(mon('Pidgey', { moves: ['Wing Attack', 'Tackle'] }), mon('Treecko', { item: 'Coba Berry', moves: ['Splash'] }));
  const r = turn(b, act('Wing Attack'), act('Splash'));
  assert.equal(r.battle.foes[0].item, '');
  assert.match(texts(r), /Coba Berry/);
  const neutral = battle(mon('Pidgey', { moves: ['Tackle'] }), mon('Treecko', { item: 'Rindo Berry', moves: ['Splash'] }));
  assert.equal(turn(neutral, act('Tackle'), act('Splash')).battle.foes[0].item, 'Rindo Berry');
  const chilan = battle(mon('Pidgey', { moves: ['Tackle'] }), mon('Treecko', { item: 'Chilan Berry', moves: ['Splash'] }));
  assert.equal(turn(chilan, act('Tackle'), act('Splash')).battle.foes[0].item, '');
});

test('Weakness Policy raises Attack and Sp. Atk by 2 after a super-effective hit', () => {
  const b = battle(mon('Pidgey', { moves: ['Wing Attack'] }), mon('Breloom', { item: 'Weakness Policy', moves: ['Splash'] }));
  const r = turn(b, act('Wing Attack', 'min'), act('Splash'));
  const foe = r.battle.foes[0];
  assert.ok(foe.hp > 0);
  assert.deepEqual([foe.boosts.atk, foe.boosts.spa, foe.item], [2, 2, '']);
});

test('an Air Balloon pops when its holder is hit', () => {
  const b = battle(mon('Pidgey', { moves: ['Tackle'] }), mon('Snorlax', { item: 'Air Balloon', moves: ['Splash'] }));
  const r = turn(b, act('Tackle'), act('Splash'));
  assert.equal(r.battle.foes[0].item, '');
  assert.match(texts(r), /Air Balloon/);
});

test('pinch berries: Iapapa heals half (Run & Bun) at a quarter HP; Salac raises Speed', () => {
  const b = battle(mon('Machop', { moves: ['Karate Chop'] }), mon('Zigzagoon', { item: 'Iapapa Berry', hp: 90, moves: ['Splash'] }));
  const r = turn(b, act('Karate Chop', 'min'), act('Splash'));
  const foe = r.battle.foes[0];
  assert.equal(foe.item, '', texts(r));
  assert.match(texts(r), /Iapapa Berry: \+56 HP \(6 → 62 \/ 113\)/);
  assert.ok(foe.hp > 25, texts(r));
  const salac = battle(mon('Pidgey', { moves: ['Tackle'] }), mon('Snorlax', { item: 'Salac Berry', hp: 26, moves: ['Splash'] }));
  const s = turn(salac, act('Tackle', 'min'), act('Splash'));
  assert.equal(s.battle.foes[0].boosts.spe, 1, texts(s));
  const high = battle(mon('Pidgey', { moves: ['Tackle'] }), mon('Snorlax', { item: 'Salac Berry', hp: 90, moves: ['Splash'] }));
  assert.equal(turn(high, act('Tackle', 'min'), act('Splash')).battle.foes[0].item, 'Salac Berry');
});

test('White Herb restores stats its holder lowered itself', () => {
  const b = battle(mon('Machop', { item: 'White Herb', moves: ['Close Combat'] }), mon('Snorlax', { moves: ['Splash'] }));
  const r = turn(b, act('Close Combat'), act('Splash'));
  const own = r.battle.team[0];
  assert.deepEqual([own.boosts.def, own.boosts.spd, own.item], [0, 0, ''], texts(r));
  assert.match(texts(r), /White Herb/);
});
