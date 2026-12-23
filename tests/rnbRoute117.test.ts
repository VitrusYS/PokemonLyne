// Run & Bun accuracy checks for Wattson's split, part 1: Rusturf Tunnel (Hiker Mike) and Route 117 (Lydia, Corgi,
// Luna, Dylan, Maria, Isaac, Chelle at the Daycare, level cap 32). Teams come from src/data/trainers.json.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { battleSpeeds, damage, makeMon, type Battle, type Mon } from '../src/engine';
import { resolveTurn, type TurnAction } from '../src/turns';
import { trainerRoster } from '../src/trainers';

type TrainerMon = { species: string; level: number; ability: string; item?: string; nature: string; moves: string[] };
const foeOf = (trainer: string, species: string, opts: Partial<Mon> = {}): Mon => {
  const m = (trainerRoster(trainer) as unknown as TrainerMon[]).find((x) => x.species === species);
  assert.ok(m, `${trainer} has no ${species}`);
  return makeMon(m.species, 'rnb', { level: m.level, ability: m.ability, item: m.item ?? '', nature: m.nature, moves: m.moves, pp: [10, 10, 10, 10], ...opts });
};
const own = (species: string, opts: Partial<Mon> = {}) => makeMon(species, 'rnb', { level: 30, pp: [10, 10, 10, 10], ...opts });
const battle = (player: Mon, foe: Mon, extra: Partial<Battle> = {}): Battle =>
  ({
    mode: 'rnb', turn: 1, team: [player, own('Zigzagoon')], foes: [foe, own('Wurmple')], box: [], active: 0, opponent: 0,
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
const MIKE = 'Hiker Mike', LYDIA = 'Breeder Lydia', CORGI = 'Breeder Corgi', LUNA = 'Battle Girl Luna', DYLAN = 'Triathlete Dylan',
  MARIA = 'Triathlete Maria', ISAAC = 'Breeder Isaac', CHELLE = 'Trainer Chelle Daycare';
export const ROUTE_117 = [MIKE, LYDIA, CORGI, LUNA, DYLAN, MARIA, ISAAC, CHELLE];
const marshtomp = (opts: Partial<Mon> = {}) => own('Marshtomp', { moves: ['Water Gun', 'Growl', 'Mud Shot', 'Tackle'], ...opts });

test('Mike: Sand Force (×1.3 Rock/Ground/Steel) and Sand Rush (×2 Speed) only in sand; Sand Spit sets it for good', () => {
  const probopass = foeOf(MIKE, 'Probopass');
  assert.ok(damage(battle(marshtomp(), probopass, { weather: 'Sand' }), 'foe', 'Power Gem').max > damage(battle(marshtomp(), probopass), 'foe', 'Power Gem').max);
  const [, plain] = battleSpeeds(battle(marshtomp(), foeOf(MIKE, 'Stoutland')));
  const [, sand] = battleSpeeds(battle(marshtomp(), foeOf(MIKE, 'Stoutland'), { weather: 'Sand' }));
  assert.equal(sand, plain * 2);
  const r = turn(battle(marshtomp(), foeOf(MIKE, 'Sandaconda')), act('Water Gun'), act('Glare'));
  assert.equal(r.battle.weather, 'Sand');
  assert.match(texts(r), /Sand Spit: Sand for good/);
});

test('Mike: Glare paralyzes a Ghost type but not an Electric type; Pixie Plate powers up Fairy moves', () => {
  assert.equal(turn(battle(own('Gengar', { moves: ['Growl'] }), foeOf(MIKE, 'Sandaconda')), act('Growl', 'skip'), act('Glare')).battle.team[0].status, 'par');
  assert.match(texts(turn(battle(own('Pikachu', { moves: ['Growl'] }), foeOf(MIKE, 'Sandaconda')), act('Growl', 'skip'), act('Glare'))), /Electric types can't be paralyzed/);
  const plate = damage(battle(marshtomp(), foeOf(MIKE, 'Clefable')), 'foe', 'Draining Kiss').max;
  const none = damage(battle(marshtomp(), foeOf(MIKE, 'Clefable', { item: '' })), 'foe', 'Draining Kiss').max;
  assert.ok(plate > none);
});

test('Lydia: Shadow Tag keeps you in; Prankster Will-O-Wisp fails on a Dark type; Foul Play uses your Attack', () => {
  const r = resolveTurn(battle(marshtomp(), foeOf(LYDIA, 'Gothitelle')), { player: act('', 'switch', { switchIndex: 1 }), foe: act('Calm Mind'), first: 'auto', remaining: {} });
  assert.match(r.error ?? '', /Shadow Tag/);
  assert.match(texts(turn(battle(own('Umbreon', { moves: ['Growl'] }), foeOf(LYDIA, 'Sableye')), act('Growl'), act('Will-O-Wisp'))), /Dark types ignore Prankster moves/);
  const sableye = foeOf(LYDIA, 'Sableye');
  // Your Attack boosts count for it (your Attack stat, Sableye's Attack doesn't matter).
  const boosted = own('Snorlax', { moves: ['Growl'], boosts: { atk: 2, def: 0, spa: 0, spd: 0, spe: 0 } as Mon['boosts'] });
  assert.ok(damage(battle(boosted, sableye), 'foe', 'Foul Play').max > 1.8 * damage(battle(own('Snorlax', { moves: ['Growl'] }), sableye), 'foe', 'Foul Play').max);
});

test('Lydia: Shift Gear +1 Attack +2 Speed; Toxtricity’s Technician powers up Payback (50)', () => {
  const r = turn(battle(marshtomp(), foeOf(LYDIA, 'Toxtricity')), act('Growl', 'skip'), act('Shift Gear'));
  assert.equal(r.battle.foes[0].boosts.atk, 1);
  assert.equal(r.battle.foes[0].boosts.spe, 2);
  assert.ok(damage(battle(marshtomp(), foeOf(LYDIA, 'Toxtricity')), 'foe', 'Payback').max > damage(battle(marshtomp(), foeOf(LYDIA, 'Toxtricity', { ability: 'Punk Rock' })), 'foe', 'Payback').max);
});

test('Corgi: Lucario’s Steadfast +1 Speed when it flinches; Magnet Rise makes Ground moves miss', () => {
  const r = turn(battle(own('Machamp', { level: 40, moves: ['Fake Out'] }), foeOf(CORGI, 'Lucario')), act('Fake Out'), act('Aura Sphere'), 'player');
  assert.equal(r.battle.foes[0].boosts.spe, 1);
  const rise = turn(battle(marshtomp(), foeOf(CORGI, 'Lucario')), act('Mud Shot'), act('Magnet Rise'), 'foe');
  assert.equal(rise.battle.foes[0].hp, 100);
});

test('Luna: Motor Drive takes Electric moves (+1 Speed); Pain Split averages HP; Curse (not a Ghost) +1 Atk +1 Def −1 Spe', () => {
  const r = turn(battle(own('Pikachu', { moves: ['Thunderbolt'] }), foeOf(LUNA, 'Electivire')), act('Thunderbolt'), act('Cross Chop'), 'player');
  assert.equal(r.battle.foes[0].hp, 100);
  assert.equal(r.battle.foes[0].boosts.spe, 1);
  assert.match(texts(turn(battle(marshtomp(), foeOf(LUNA, 'Grapploct', { hp: 30 })), act('Growl', 'skip'), act('Pain Split'))), /Pain Split: Grapploct 26 → 58 HP · Marshtomp 91 → 58 HP/);
  const curse = turn(battle(marshtomp(), foeOf(LUNA, 'Quagsire')), act('Growl', 'skip'), act('Curse')).battle.foes[0].boosts;
  assert.deepEqual([curse.atk, curse.def, curse.spe], [1, 1, -1]);
});

test('Dylan: Sticky Hold keeps Accelgor’s Wise Glasses from Knock Off; Water Shuriken hits 2–5 times', () => {
  const r = turn(battle(own('Sableye', { moves: ['Knock Off'] }), foeOf(DYLAN, 'Accelgor')), act('Knock Off'), act('Bug Buzz'), 'player');
  assert.equal(r.battle.foes[0].item, 'Wise Glasses');
  assert.match(texts(turn(battle(marshtomp(), foeOf(DYLAN, 'Accelgor')), act('Growl', 'skip'), act('Water Shuriken'))), /Water Shuriken hits 2–5 times/);
});

test('Maria: Skill Link makes Tail Slap hit 5 times and Triple Axel all 3', () => {
  assert.match(texts(turn(battle(marshtomp(), foeOf(MARIA, 'Cinccino')), act('Growl', 'skip'), act('Tail Slap'))), /5 hits/);
  assert.match(texts(turn(battle(marshtomp(), foeOf(MARIA, 'Cinccino')), act('Growl', 'skip'), act('Triple Axel'))), /3 hits/);
});

test('Isaac: Gear Grind hits twice; Autotomize +2 Speed', () => {
  assert.match(texts(turn(battle(marshtomp(), foeOf(ISAAC, 'Klinklang')), act('Growl', 'skip'), act('Gear Grind'))), /2 hits/);
  assert.equal(turn(battle(marshtomp(), foeOf(ISAAC, 'Klinklang')), act('Growl', 'skip'), act('Autotomize')).battle.foes[0].boosts.spe, 2);
});

test('Chelle: Frost Breath always crits; Last Resort fails until Fake Out was used; Pressure costs 2 PP', () => {
  assert.match(texts(turn(battle(marshtomp(), foeOf(CHELLE, 'Lapras')), act('Growl', 'skip'), act('Frost Breath'))), /always lands a critical hit/);
  assert.match(texts(turn(battle(marshtomp(), foeOf(CHELLE, 'Delcatty')), act('Growl', 'skip'), act('Last Resort'))), /hasn't used Fake Out yet/);
  const fake = turn(battle(marshtomp(), foeOf(CHELLE, 'Delcatty')), act('Growl', 'skip'), act('Fake Out'));
  assert.ok(turn(fake.battle, act('Growl', 'skip'), act('Last Resort')).battle.team[0].hp < fake.battle.team[0].hp);
  const pressure = turn(battle(marshtomp(), foeOf(CHELLE, 'Vespiquen')), act('Tackle'), act('Attack Order'), 'player');
  assert.equal(pressure.battle.team[0].pp![3], 8);
});

test('Chelle: Galarian Slowbro with Quick Draw and a Quick Claw moves first 44% of the time with a damaging move (30% + 70% × 20%)', () => {
  const r = turn(battle(own('Jolteon', { moves: ['Tackle'] }), foeOf(CHELLE, 'Slowbro-Galar')), act('Tackle'), act('Poison Jab'));
  assert.match(texts(r), /44% chance Slowbro-Galar moves first instead \(Quick Draw or Quick Claw\)/);
  const status = turn(battle(own('Jolteon', { moves: ['Tackle'] }), foeOf(CHELLE, 'Slowbro-Galar')), act('Tackle'), act('Slack Off'));
  assert.match(texts(status), /20% chance Slowbro-Galar moves first instead \(Quick Claw\)/);
});
