// Winona's split, double battles row by row (rnb-coverage).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeMon, type Battle, type Mon } from '../src/engine';
import { resolveTurn, type TurnAction, type TurnInput } from '../src/turns';
import { trainerRoster } from '../src/trainers';
import { startOfBattle } from '../src/rnbFields';
import { withDefaultLeads } from '../src/doubles';

const foesOf = (name: string, order: number[]) => {
  const r = trainerRoster(name) as unknown as { species: string; level: number; ability: string; item?: string; nature: string; moves: string[] }[];
  return order.map((i) => r[i]).map((m) => makeMon(m.species, 'rnb', { level: m.level, ability: m.ability, item: m.item ?? '', nature: m.nature, moves: m.moves, pp: [10, 10, 10, 10] }));
};
const own = (species: string, level: number, extra: Partial<Mon> = {}) => makeMon(species, 'rnb', { level, moves: ['Splash'], pp: [10], ...extra });
const start = (team: Mon[], foes: Mon[], id: string) => startOfBattle(withDefaultLeads({
  mode: 'rnb', turn: 1, team, foes, box: [], active: 0, opponent: 0, weather: '', terrain: '', doubles: true, trickRoom: false, gravity: false, playerSide: {}, foeSide: {},
} as unknown as Battle), id);
const act = (move: string, target?: ['player' | 'foe', 0 | 1]): TurnAction => ({ move, outcome: 'max', critical: false, manualDamage: 0, note: '', ...(target ? { target: { side: target[0], slot: target[1] } } : {}) } as TurnAction);
const skip = (): TurnAction => ({ move: '', outcome: 'skip', critical: false, manualDamage: 0, note: '' } as TurnAction);
const turn = (b: Battle, p: TurnAction, p2: TurnAction, f: TurnAction, f2: TurnAction) => {
  const r = resolveTurn(b, { player: p, player2: p2, foe: f, foe2: f2, first: 'auto', remaining: {} } as TurnInput);
  assert.equal(r.error, undefined, r.error);
  return r;
};
const texts = (r: { events: { text: string }[] }) => r.events.map((e) => e.text).join('\n');

const team = () => [own('Snorlax', 60, { moves: ['Body Slam'] }), own('Machamp', 60, { moves: ['Close Combat'] })];

test('Takashi & Dayton: Explosion hits all three Pokémon around Shiftry; Shiftry faints once the move is over', () => {
  const b = start(team(), foesOf('Ninja Boy Takashi & Dayton', [0, 1]), 'winona:route119:ninjaboytakashipsychicdayton:double').battle;
  const r = turn(b, skip(), skip(), act('Explosion'), skip());
  const t = texts(r);
  assert.match(t, /Explosion · max roll: \d+ HP \(\d+\.\d%\) to Snorlax/);
  assert.match(t, /Explosion · max roll: \d+ HP \(\d+\.\d%\) to Machamp/);
  assert.match(t, /Explosion · max roll: \d+ HP \(\d+\.\d%\) to Wailord/);
  assert.match(t, /Wailord[^\n]*\nShiftry faints from using Explosion/);
  assert.equal(r.battle.foes[0].hp, 0);
  assert.equal(r.battle.foes[0].pp![0], 9);
});

test('Weather Institute grunts: Snow Warning hail lets Aurora Veil work; Liepard’s Prankster Fake Tears fails on your Dark type', () => {
  const s = start([own('Umbreon', 60), own('Machamp', 60)], foesOf('Aqua Grunt Weather Inst #4 & Grunt 5', [0, 1]), 'winona:weatherinstitute:teamaquagruntweatherinst4teamaquagruntweatherinst5:double');
  assert.equal(s.battle.weather, 'Hail');
  const r = turn(s.battle, skip(), skip(), act('Aurora Veil'), act('Fake Tears', ['player', 0]));
  assert.equal(r.battle.foeSide.isAuroraVeil, true);
  assert.match(texts(r), /Fake Tears · it doesn't affect Umbreon/);
  assert.equal(r.battle.team[0].boosts.spd, 0);
});

test('Garrison & Jani: Beheeyem’s Power Herb fires Meteor Beam at once (+1 Sp. Atk)', () => {
  const b = start(team(), foesOf('Ruin Maniac Garrison & Jani', [0, 1]), 'winona:abandonedship:ruinmaniacgarrisontuberjani:double').battle;
  const r = turn(b, skip(), skip(), act('Meteor Beam', ['player', 0]), skip());
  assert.match(texts(r), /Power Herb is used up: Meteor Beam strikes at once/);
  assert.equal(r.battle.foes[0].boosts.spa, 1);
  assert.ok(r.battle.team[0].hp < 100);
});

test('Yasu & Fabian: Castform turns Rainy in the Route 119 storm; Weather Ball is a Water move there', () => {
  const s = start(team(), foesOf('Ninja Boy Yasu & Fabian', [1, 0]), 'winona:route119:ninjaboyyasuguitaristfabian:double');
  assert.equal(s.battle.foes[0].species, 'Castform-Rainy');
  const r = turn(s.battle, skip(), skip(), act('Weather Ball', ['player', 0]), skip());
  assert.ok(r.battle.team[0].hp < 100);
});

test('Flint & Edwardo: Ribombee’s Pollen Puff heals its partner instead of hurting it', () => {
  const b = start(team(), foesOf('Camper Flint & Edwardo', [0, 1]), 'winona:fortreegym:camperflintbirdkeeperedwardo:double').battle;
  b.foes[1].hp = 50;
  const r = turn(b, skip(), skip(), act('Pollen Puff', ['foe', 1]), skip());
  assert.equal(r.battle.foes[1].hp, 100);
});

test('Perry & Chester: Flygon’s Earthquake hits both of yours and doesn’t affect its Levitate partner; Electroweb lowers both Speeds', () => {
  const b = start([own('Snorlax', 60), own('Machamp', 60)], foesOf('Bird Keeper Perry & Chester', [1, 0]), 'winona:route118:birdkeeperperrybirdkeeperchester:double').battle;
  const r = turn(b, skip(), skip(), act('Earthquake'), act('Electroweb'));
  assert.match(texts(r), /Earthquake · it doesn't affect Vikavolt/);
  assert.equal(r.battle.foes[1].hp, 100);
  assert.deepEqual([r.battle.team[0].boosts.spe, r.battle.team[1].boosts.spe], [-1, -1]);
});

test('Rose & Deandre / Rival on the bridge: Lightning Rod draws your Electric move to it (+1 Sp. Atk); Acupressure’s stat is never assumed', () => {
  const b = start([own('Snorlax', 60, { moves: ['Thunderbolt'] }), own('Machamp', 60)], foesOf('Swimmer♀ Rose & Deandre', [0, 1]), 'winona:route118:swimmerroseswimmerdeandre:double').battle;
  const r = turn(b, act('Thunderbolt', ['foe', 1]), skip(), act('Acupressure', ['foe', 1]), skip());
  assert.match(texts(r), /Seaking's Lightning Rod draws Thunderbolt to it/);
  assert.match(texts(r), /Acupressure · it raises .* at random · not assumed/);
  assert.equal(r.battle.foes[1].hp, 100);
  const s = start([own('Snorlax', 60, { moves: ['Thunderbolt'] }), own('Machamp', 60)], foesOf('Trainer Rival Bridge Sceptile', [0, 1]), 'winona:route119:trainerrivalbridgesceptile:double');
  assert.deepEqual([s.battle.weather, s.battle.terrain], ['Rain', 'Electric']);
  const m = turn(s.battle, act('Thunderbolt', ['foe', 1]), skip(), skip(), skip());
  assert.equal(m.battle.foes[0].boosts.spa, 1);
});

test('Rival on the bridge (Swampert): Gyarados’s Intimidate hits both leads; Mega Swampert’s Swift Swim in rain; Earthquake skips Flying Gyarados', () => {
  const s = start([own('Snorlax', 66), own('Machamp', 66)], foesOf('Trainer Rival Bridge Swampert', [0, 1]), 'winona:route119:trainerrivalbridgeswampert:double');
  assert.deepEqual([s.battle.team[0].boosts.atk, s.battle.team[1].boosts.atk], [-1, -1]);
  const r = turn(s.battle, skip(), skip(), act('Earthquake'), skip());
  assert.match(texts(r), /Order: Swampert-Mega \(\d+\)/);
  assert.match(texts(r), /Earthquake doesn't affect Gyarados/);
});

test('Mel & Paul: Nidoking’s Thrash picks a random opponent (noted) and locks it in; Dragonair’s Heal Bell cures its partner', () => {
  const b = start([own('Snorlax', 40), own('Machamp', 40), own('Pikachu', 40)], foesOf('Young Couple Mel And Paul', [0, 2, 1]), 'winona:route109:youngcouplemelandpaul:double').battle;
  const r = turn(b, skip(), skip(), act('Thrash', ['player', 0]), skip());
  assert.match(texts(r), /Thrash hits a random opponent \(50% each\)/);
  assert.ok(r.battle.foes[0].rampage);
  b.foes[0].status = 'par';
  const bell = turn(b, skip(), skip(), skip(), act('Heal Bell'));
  assert.equal(bell.battle.foes[0].status, '');
});
