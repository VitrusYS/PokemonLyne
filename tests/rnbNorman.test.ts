// Run & Bun accuracy checks for Norman's split: Route 110 (Jaclyn … Edwin, the Cycling Road rival), Route 103 (Miguel,
// Daisy, Andrew) and the Petalburg Gym (Mary … Jody, Leader Norman; level cap 42). Teams come from src/data/trainers.json.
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
const own = (species: string, opts: Partial<Mon> = {}) => makeMon(species, 'rnb', { level: 40, pp: [10, 10, 10, 10], ...opts });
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
const ANDREW = 'Fisherman Andrew', DAISY = 'Aroma Lady Daisy', GEORGE = 'Cool Trainer George', ALEXIA = 'Cool Trainer Alexia',
  BERKE = 'Cool Trainer Berke', JODY = 'Cool Trainer Jody', NORMAN = 'Leader Norman';
export const NORMAN_SPLIT = [
  'Psychic Jaclyn', 'Triathlete Abigail', 'Triathlete Anthony', 'Triathlete Alyssa', 'Triathlete Benjamin', 'Triathlete Jacob', 'Triathlete Jasmine',
  'Trainer Rival Cycling Road Sceptile', 'Trainer Rival Cycling Road Blaziken', 'Trainer Rival Cycling Road Swampert', 'Guitarist Brian', 'Collector Edwin',
  'Pokéfan Miguel', DAISY, ANDREW, 'Cool Trainer Mary', 'Cool Trainer Randall', GEORGE, ALEXIA, 'Cool Trainer Parker', BERKE, JODY, NORMAN,
];
const snorlax = (opts: Partial<Mon> = {}) => own('Snorlax', { moves: ['Tackle', 'Growl'], ...opts });

test('Jody: Sheer Force skips the Life Orb recoil only on a move it boosts (Rock Slide), not on Earthquake', () => {
  const slide = turn(battle(snorlax(), foeOf(JODY, 'Rampardos')), act('Growl', 'skip'), act('Rock Slide'));
  assert.doesNotMatch(texts(slide), /Life Orb/);
  assert.equal(slide.battle.foes[0].hp, 100);
  const quake = turn(battle(snorlax(), foeOf(JODY, 'Rampardos', { moves: ['Earthquake'] })), act('Growl', 'skip'), act('Earthquake'));
  assert.match(texts(quake), /Life Orb: −/);
});

test('Jody: Slaking’s Truant loafs every other turn; Thick Club doubles Marowak’s Attack', () => {
  const r1 = turn(battle(snorlax(), foeOf(JODY, 'Slaking', { item: '', moves: ['Tackle'] })), act('Growl', 'skip'), act('Tackle'));
  assert.match(texts(turn(r1.battle, act('Growl', 'skip'), act('Tackle'))), /loafing around/);
  assert.ok(damage(battle(snorlax(), foeOf(JODY, 'Marowak')), 'foe', 'Bonemerang').max > 1.8 * damage(battle(snorlax(), foeOf(JODY, 'Marowak', { item: '' })), 'foe', 'Bonemerang').max);
});

test('Daisy: Contrary turns Leaf Storm into +2 Sp. Atk and Superpower into +1 Atk / +1 Def', () => {
  assert.equal(turn(battle(snorlax(), foeOf(DAISY, 'Lurantis')), act('Growl', 'skip'), act('Leaf Storm')).battle.foes[0].boosts.spa, 2);
  const sp = turn(battle(snorlax(), foeOf(DAISY, 'Lurantis')), act('Growl', 'skip'), act('Superpower')).battle.foes[0].boosts;
  assert.deepEqual([sp.atk, sp.def], [1, 1]);
});

test('Andrew: Throat Chop stops your sound move; Switcheroo hands you its Lagging Tail; Steelworker powers Steel moves', () => {
  const r = turn(battle(own('Exploud', { moves: ['Hyper Voice'] }), foeOf(ANDREW, 'Barraskewda')), act('Hyper Voice'), act('Throat Chop'), 'foe');
  assert.match(texts(r), /Throat Chop stops its sound moves/);
  assert.equal(turn(battle(snorlax(), foeOf(ANDREW, 'Dhelmise')), act('Growl', 'skip'), act('Switcheroo')).battle.team[0].item, 'Lagging Tail');
  assert.ok(damage(battle(snorlax(), foeOf(ANDREW, 'Dhelmise')), 'foe', 'Iron Head').max > damage(battle(snorlax(), foeOf(ANDREW, 'Dhelmise', { ability: 'Pressure' })), 'foe', 'Iron Head').max);
});

test('George: Rillaboom’s Grassy Surge at the start gives Grassy Glide +1 priority and heals both at the end of the turn', () => {
  const b = startOfBattle(battle(snorlax(), foeOf(GEORGE, 'Rillaboom'))).battle;
  assert.equal(b.terrain, 'Grassy');
  const r = turn(b, act('Tackle'), act('Grassy Glide'));
  assert.match(texts(r), /Rillaboom moves first · Grassy Glide priority \+1/);
  assert.match(texts(r), /Snorlax · Grassy Terrain: \+/);
});

test('Alexia: Stamina +1 Def per hit; Iron Barbs hurts a contact attacker 1/8', () => {
  assert.equal(turn(battle(snorlax(), foeOf(ALEXIA, 'Mudsdale')), act('Tackle'), act('Iron Defense')).battle.foes[0].boosts.def, 3);
  assert.match(texts(turn(battle(snorlax(), foeOf(ALEXIA, 'Ferrothorn')), act('Tackle'), act('Leech Seed'))), /Iron Barbs: −23 HP/);
});

test('Berke: Light of Ruin costs half the damage dealt; Bouffalant’s Custap Berry at 1/4 HP moves it first', () => {
  assert.match(texts(turn(battle(snorlax(), foeOf(BERKE, 'Floette-Eternal')), act('Growl', 'skip'), act('Light of Ruin'))), /dealt|recoil: −47 HP/);
  assert.match(texts(turn(battle(own('Jolteon', { moves: ['Thunderbolt'] }), foeOf(BERKE, 'Bouffalant', { hp: 20 })), act('Thunderbolt'), act('Head Charge'))), /its Custap Berry/);
});

test('Norman: Cinccino’s King’s Rock with Skill Link: 41% flinch over 5 hits (moving first); Relic Song turns Meloetta into Pirouette Forme', () => {
  assert.match(texts(turn(battle(snorlax(), foeOf(NORMAN, 'Cinccino')), act('Tackle'), act('Tail Slap'), 'foe')), /41% chance Snorlax flinches \(King's Rock, 5 hits\)/);
  const r = turn(battle(snorlax(), foeOf(NORMAN, 'Meloetta')), act('Growl', 'skip'), act('Relic Song'));
  assert.equal(r.battle.foes[0].species, 'Meloetta-Pirouette');
  assert.match(texts(r), /Meloetta changes to its Pirouette Forme/);
  assert.match(texts(r), /20% chance Snorlax falls asleep/);
});
