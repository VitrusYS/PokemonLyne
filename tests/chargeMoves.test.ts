import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeMon, type Battle, type Mon } from '../src/engine';
import { switchEntry } from '../src/battleEffects';
import { resolveTurn, type TurnAction } from '../src/turns';
import { predictEnemyMoves } from '../src/aiPrediction';

const battle = (player: Mon, foe: Mon): Battle =>
  ({
    mode: 'rnb', turn: 1, team: [player, mon('Zigzagoon')], foes: [foe, mon('Poochyena')], box: [], active: 0, opponent: 0,
    weather: '', terrain: '', doubles: false, trickRoom: false, gravity: false,
    playerSide: {}, foeSide: {},
  }) as Battle;
const mon = (species: string, opts: Partial<Mon> = {}) =>
  makeMon(species, 'rnb', { level: 50, pp: [10, 10, 10, 10], ...opts });
const act = (move: string, outcome: TurnAction['outcome'] = 'min'): TurnAction => ({ move, outcome, critical: false, manualDamage: 0, note: '' });
const turn = (b: Battle, player: TurnAction, foe: TurnAction, first: 'player' | 'foe' = 'player') => {
  const r = resolveTurn(b, { player, foe, first, remaining: {} });
  assert.equal(r.error, undefined, r.error);
  return r;
};
const texts = (r: ReturnType<typeof resolveTurn>) => r.events.map((e) => e.text).join('\n');

test('Solar Beam charges for a turn, then strikes without spending PP again', () => {
  const b = battle(mon('Treecko', { moves: ['Solar Beam', 'Pound'] }), mon('Snorlax', { moves: ['Splash'] }));
  const t1 = turn(b, act('Solar Beam'), act('Splash'));
  assert.equal(t1.battle.foes[0].hp, 100);
  assert.equal(t1.battle.team[0].chargingMove, 'Solar Beam');
  assert.equal(t1.battle.team[0].pp![0], 9);
  assert.match(texts(t1), /absorbs light; it strikes next turn/);
  // Picking another move doesn't matter: the charged move is released.
  const t2 = turn(t1.battle, act('Pound'), act('Splash'));
  assert.match(texts(t2), /must finish Solar Beam/);
  assert.ok(t2.battle.foes[0].hp < 100);
  assert.equal(t2.battle.team[0].pp![0], 9);
  assert.equal(t2.battle.team[0].chargingMove, undefined);
});

test('sunlight or a Power Herb skip the charge', () => {
  const sunny = battle(mon('Treecko', { moves: ['Solar Beam'] }), mon('Snorlax', { moves: ['Splash'] }));
  sunny.weather = 'Sun';
  const s = turn(sunny, act('Solar Beam'), act('Splash'));
  assert.ok(s.battle.foes[0].hp < 100, texts(s));
  assert.equal(s.battle.team[0].chargingMove, undefined);
  const herb = battle(mon('Pidgeot', { item: 'Power Herb', moves: ['Fly'] }), mon('Snorlax', { moves: ['Splash'] }));
  const h = turn(herb, act('Fly'), act('Splash'));
  assert.ok(h.battle.foes[0].hp < 100);
  assert.deepEqual([h.battle.team[0].item, h.battle.team[0].chargingMove], ['', undefined]);
});

test('a Pokémon up in the sky dodges most moves; Gust hits it twice as hard', () => {
  const b = battle(mon('Pidgeot', { moves: ['Fly', 'Splash'] }), mon('Pidgey', { moves: ['Tackle', 'Gust', 'Thunder Wave'] }));
  const t1 = turn(b, act('Fly'), act('Tackle'));
  assert.match(texts(t1), /misses: Pidgeot is up in the sky/);
  assert.equal(t1.battle.team[0].hp, 100);
  const status = turn(b, act('Fly'), act('Thunder Wave'));
  assert.equal(status.battle.team[0].status, '');
  // Gust before and during Fly: twice the damage.
  const ground = turn(b, act('Splash'), act('Gust'), 'foe');
  const air = turn(b, act('Fly'), act('Gust'));
  const lost = (r: ReturnType<typeof resolveTurn>) => 100 - r.battle.team[0].hp;
  assert.ok(lost(air) > lost(ground) * 1.8, `${lost(air)} vs ${lost(ground)}`);
  assert.match(texts(air), /2× power/);
});

test('Dig: Earthquake reaches it; Skull Bash raises Defense on the charging turn', () => {
  const b = battle(mon('Sandshrew', { moves: ['Dig'] }), mon('Snorlax', { moves: ['Earthquake'] }));
  const r = turn(b, act('Dig'), act('Earthquake'));
  assert.ok(r.battle.team[0].hp < 100);
  const bash = turn(battle(mon('Squirtle', { moves: ['Skull Bash'] }), mon('Snorlax', { moves: ['Splash'] })), act('Skull Bash'), act('Splash'));
  assert.equal(bash.battle.team[0].boosts.def, 1);
});

test('a charge that can not be released is lost; switching in clears it', () => {
  const b = battle(mon('Treecko', { moves: ['Solar Beam'], chargingMove: 'Solar Beam', status: 'slp', sleepTurnsRemaining: 3 }), mon('Snorlax', { moves: ['Splash'] }));
  const r = turn(b, act('Solar Beam'), act('Splash'));
  assert.equal(r.battle.team[0].chargingMove, undefined);
  assert.match(texts(r), /lost its Solar Beam charge/);
  const out = switchEntry(battle(mon('Treecko', { chargingMove: 'Solar Beam' }), mon('Snorlax')), 'player', 1).battle;
  assert.equal(switchEntry(out, 'player', 0).battle.team[0].chargingMove, undefined);
});

test('a Live position mid-charge (multi-turn bit and the move as last move) releases the move', () => {
  const b = battle(mon('Pidgeot', { moves: ['Fly', 'Gust'], volatileStatus: 0x1000, previousMove: 'Fly' }), mon('Snorlax', { moves: ['Tackle'] }));
  const r = turn(b, act('Gust'), act('Tackle'), 'foe');
  assert.match(texts(r), /misses: Pidgeot is up in the sky/);
  assert.ok(r.battle.foes[0].hp < 100);
  assert.equal((r.battle.team[0].volatileStatus ?? 0) & 0x1000, 0);
});

test('enemy AI odds: a charging enemy releases its move', () => {
  const b = battle(mon('Pidgeot', { moves: ['Tackle'] }), mon('Pidgeot', { moves: ['Fly', 'Gust', '', ''], chargingMove: 'Fly' }));
  const result = predictEnemyMoves(b, { options: {}, excluded: [], acceptUnknown: false });
  assert.equal(result.moves.find((m) => m.slot === 0)!.probability, 1);
});
