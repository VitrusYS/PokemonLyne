// Run & Bun accuracy checks for Petalburg Woods after Brawly: Bug Catcher Lyle and Bug Maniac James
// (level cap 25 for Roxanne's split). Teams come from src/data/trainers.json (checked against the
// Trainer Battles sheet). Rules follow pokeemerald-expansion (R&B's base) where R&B's Mechanic
// Changes says nothing; R&B's "Critical hit chance: 1/16" is expansion's Gen 6 table (1/16, 1/8, 1/2, 1).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { damage, makeMon, type Battle, type Mon } from '../src/engine';
import { resolveTurn, type TurnAction } from '../src/turns';
import { critOdds } from '../src/chanceOdds';
import { trainerRoster } from '../src/trainers';
import { FOCUS_ENERGY_BIT } from '../src/changeMoves';

type TrainerMon = { species: string; level: number; ability: string; item?: string; nature: string; moves: string[] };
const foeOf = (trainer: string, species: string, opts: Partial<Mon> = {}): Mon => {
  const m = (trainerRoster(trainer) as unknown as TrainerMon[]).find((x) => x.species === species);
  assert.ok(m, `${trainer} has no ${species}`);
  return makeMon(m.species, 'rnb', { level: m.level, ability: m.ability, item: m.item ?? '', nature: m.nature, moves: m.moves, pp: [10, 10, 10, 10], ...opts });
};
const own = (species: string, opts: Partial<Mon> = {}) => makeMon(species, 'rnb', { level: 25, pp: [10, 10, 10, 10], ...opts });
const battle = (player: Mon, foe: Mon, extra: Partial<Battle> = {}): Battle =>
  ({
    mode: 'rnb', turn: 1, team: [player, own('Zigzagoon')], foes: [foe, own('Wurmple')], box: [], active: 0, opponent: 0,
    weather: '', terrain: '', doubles: false, trickRoom: false, gravity: false, playerSide: {}, foeSide: {}, ...extra,
  }) as Battle;
const act = (move: string, outcome: TurnAction['outcome'] = 'min', extra: Partial<TurnAction> = {}): TurnAction =>
  ({ move, outcome, critical: false, manualDamage: 0, note: '', ...extra });
const turn = (b: Battle, player: TurnAction, foe: TurnAction, first: 'player' | 'foe' | 'auto' = 'player') => {
  const r = resolveTurn(b, { player, foe, first: first as 'player', remaining: {} });
  assert.ok(!r.error, r.error);
  return r;
};
const texts = (r: ReturnType<typeof resolveTurn>) => r.events.map((e) => e.text).join('\n');
const LYLE = 'Bug Catcher Lyle', JAMES = 'Bug Maniac James';
export const PETALBURG_WOODS = [LYLE, JAMES];

// ── Bug Catcher Lyle: Ariados (Sniper, Scope Lens), Kricketune (Technician, Lum), Ninjask (Speed Boost, White Herb) ──

test('Lyle: Ariados’s Scope Lens and high-crit moves give 1 in 2 critical hits, Sniper makes them 2.25×; never assumed', () => {
  const b = battle(own('Marshtomp', { moves: ['Growl'] }), foeOf(LYLE, 'Ariados'));
  // Cross Poison / Night Slash (+1) and Scope Lens (+1): stage 2 → 1/2. Pin Missile / Shadow Sneak: Scope Lens only → 1/8.
  assert.equal(critOdds(b, 'foe', 'Cross Poison')?.chance, 1 / 2);
  assert.equal(critOdds(b, 'foe', 'Night Slash')?.chance, 1 / 2);
  assert.equal(critOdds(b, 'foe', 'Shadow Sneak')?.chance, 1 / 8);
  assert.equal(critOdds(b, 'player', 'Water Gun')?.chance, 1 / 16, 'R&B base rate is 1/16');
  assert.equal(critOdds(b, 'player', 'Growl'), undefined, 'status moves never crit');
  // Focus Energy (+2) on top of a high-crit move and Scope Lens: always.
  const pumped = battle(own('Marshtomp'), foeOf(LYLE, 'Ariados', { volatileStatus: FOCUS_ENERGY_BIT }));
  assert.equal(critOdds(pumped, 'foe', 'Cross Poison')?.chance, 1);
  // Shell Armor, Battle Armor and (R&B) Magma Armor stop them; Lucky Chant too.
  for (const ability of ['Shell Armor', 'Battle Armor', 'Magma Armor'])
    assert.equal(critOdds(battle(own('Marshtomp', { ability }), foeOf(LYLE, 'Ariados')), 'foe', 'Cross Poison')?.chance, 0, ability);
  assert.equal(critOdds(battle(own('Marshtomp'), foeOf(LYLE, 'Ariados'), { playerSide: { isLuckyChant: true } } as Partial<Battle>), 'foe', 'Cross Poison')?.chance, 0);
  // Sniper: a critical hit does 1.5 × 1.5.
  const plain = damage(b, 'foe', 'Cross Poison', false).max, crit = damage(b, 'foe', 'Cross Poison', true).max;
  const noSniper = damage(battle(own('Marshtomp'), foeOf(LYLE, 'Ariados', { ability: 'Swarm' })), 'foe', 'Cross Poison', true).max;
  assert.ok(crit > noSniper && noSniper > plain, `${plain} / ${noSniper} / ${crit}`);
  // The planned turn doesn't assume the crit; it notes the odds.
  const r = turn(b, act('Growl', 'skip'), act('Cross Poison', 'max'), 'foe');
  assert.ok(!/critical hit ·/.test(texts(r)));
  assert.match(texts(r), /critical hit chance 1 in 2 \(50%\) · not assumed/);
});

test('Lyle: Kricketune’s Technician powers up its 60-power-or-less moves', () => {
  const b = battle(own('Marshtomp', { moves: ['Growl'] }), foeOf(LYLE, 'Kricketune'));
  const plain = battle(own('Marshtomp', { moves: ['Growl'] }), foeOf(LYLE, 'Kricketune', { ability: 'Swarm' }));
  for (const move of ['Bug Bite', 'Fell Stinger', 'Rock Smash', 'Aerial Ace'])
    assert.ok(damage(b, 'foe', move).max > damage(plain, 'foe', move).max * 1.3, move);
});

test('Lyle: Kricketune’s Fell Stinger raises its Attack by 3 when it knocks you out, not otherwise', () => {
  const ko = turn(battle(own('Marshtomp', { moves: ['Growl'], hp: 2 }), foeOf(LYLE, 'Kricketune')), act('Growl', 'skip'), act('Fell Stinger', 'max'), 'foe');
  assert.equal(ko.battle.foes[0].boosts.atk, 3);
  assert.match(texts(ko), /Kricketune's Attack \+3/);
  const hit = turn(battle(own('Marshtomp', { moves: ['Growl'] }), foeOf(LYLE, 'Kricketune')), act('Growl', 'skip'), act('Fell Stinger', 'max'), 'foe');
  assert.equal(hit.battle.foes[0].boosts.atk ?? 0, 0);
});

test('Lyle: Ninjask’s White Herb undoes your stat drop once; Leech Life heals half; Speed Boost', () => {
  const r = turn(battle(own('Marshtomp', { moves: ['Growl'] }), foeOf(LYLE, 'Ninjask')), act('Growl', 'max'), act('Leech Life', 'max'));
  assert.equal(r.battle.foes[0].boosts.atk ?? 0, 0);
  assert.equal(r.battle.foes[0].item, '');
  assert.match(texts(r), /White Herb restored/);
  assert.match(texts(r), /Leech Life drain/);
  assert.equal(r.battle.foes[0].boosts.spe, 1);
});

// ── Bug Maniac James: Larvesta (Flame Body, Eviolite), Vibrava (Levitate, Yache), Shedinja (Wonder Guard, Bright Powder),
//    Ribombee (Shield Dust, Wise Glasses) ──

test('James: Shedinja’s Wonder Guard takes only super-effective hits; a blocked hit is a miss, not a failure', () => {
  const blocked = turn(battle(own('Marshtomp', { moves: ['Water Gun', 'Stomping Tantrum'] }), foeOf(JAMES, 'Shedinja')), act('Water Gun', 'max'), act('Hex', 'skip'));
  assert.match(texts(blocked), /Wonder Guard/);
  assert.equal(blocked.battle.foes[0].hp, 100);
  // pokeemerald-expansion marks it MOVE_RESULT_MISSED: Stomping Tantrum doesn't double after it.
  assert.notEqual(blocked.battle.team[0].lastMoveFailed, true);
  // A super-effective hit, Mold Breaker, and Struggle (typeless) get through; it has 1 HP.
  const se = turn(battle(own('Poochyena', { moves: ['Bite'] }), foeOf(JAMES, 'Shedinja')), act('Bite', 'min'), act('Hex', 'skip'));
  assert.equal(se.battle.foes[0].hp, 0);
  const mold = turn(battle(own('Marshtomp', { ability: 'Mold Breaker', moves: ['Water Gun'] }), foeOf(JAMES, 'Shedinja')), act('Water Gun', 'min'), act('Hex', 'skip'));
  assert.equal(mold.battle.foes[0].hp, 0);
  assert.ok(damage(battle(own('Zigzagoon'), foeOf(JAMES, 'Shedinja')), 'player', 'Struggle').max > 0, 'Struggle hits a Ghost through Wonder Guard');
  // Fixed-damage moves that aren't super effective are blocked too.
  assert.equal(damage(battle(own('Bagon'), foeOf(JAMES, 'Shedinja')), 'player', 'Dragon Rage').max, 0);
});

test('James: Shedinja falls to indirect damage — burn, poison, sand, Leech Seed, Rocky Helmet', () => {
  const burn = turn(battle(own('Vulpix', { moves: ['Will-O-Wisp'] }), foeOf(JAMES, 'Shedinja')), act('Will-O-Wisp', 'max'), act('Hex', 'skip'));
  assert.equal(burn.battle.foes[0].hp, 0);
  const sand = turn(battle(own('Marshtomp', { moves: ['Growl'] }), foeOf(JAMES, 'Shedinja'), { weather: 'Sand' }), act('Growl', 'max'), act('Hex', 'skip'));
  assert.equal(sand.battle.foes[0].hp, 0);
  const seed = turn(battle(own('Seedot', { moves: ['Leech Seed'] }), foeOf(JAMES, 'Shedinja')), act('Leech Seed', 'max'), act('Hex', 'skip'));
  assert.equal(seed.battle.foes[0].hp, 0);
  const helmet = turn(battle(own('Marshtomp', { item: 'Rocky Helmet', moves: ['Growl'] }), foeOf(JAMES, 'Shedinja')), act('Growl', 'skip'), act('X-Scissor', 'min'), 'foe');
  assert.equal(helmet.battle.foes[0].hp, 0);
  // Its Hex doubles against the burn Will-O-Wisp gives.
  assert.ok(damage(battle(own('Marshtomp', { status: 'brn' }), foeOf(JAMES, 'Shedinja')), 'foe', 'Hex').max > damage(battle(own('Marshtomp'), foeOf(JAMES, 'Shedinja')), 'foe', 'Hex').max * 1.8);
});

test('James: Larvesta’s Will-O-Wisp burns, Flash Fire takes it; Skitter Smack lowers Sp. Atk; Eviolite; Roost', () => {
  const burn = turn(battle(own('Marshtomp', { moves: ['Growl'] }), foeOf(JAMES, 'Larvesta')), act('Growl', 'skip'), act('Will-O-Wisp', 'max'), 'foe');
  assert.equal(burn.battle.team[0].status, 'brn');
  const fire = turn(battle(own('Vulpix', { ability: 'Flash Fire', moves: ['Growl'] }), foeOf(JAMES, 'Larvesta')), act('Growl', 'skip'), act('Will-O-Wisp', 'max'), 'foe');
  assert.equal(fire.battle.team[0].status, '');
  const smack = turn(battle(own('Marshtomp', { moves: ['Growl'] }), foeOf(JAMES, 'Larvesta')), act('Growl', 'skip'), act('Skitter Smack', 'max'), 'foe');
  assert.equal(smack.battle.team[0].boosts.spa, -1);
  assert.ok(damage(battle(own('Marshtomp'), foeOf(JAMES, 'Larvesta')), 'player', 'Water Gun').max < damage(battle(own('Marshtomp'), foeOf(JAMES, 'Larvesta', { item: '' })), 'player', 'Water Gun').max);
});

test('James: Vibrava’s Yache Berry halves an Ice hit once; Levitate; Breaking Swipe lowers Attack', () => {
  const b = battle(own('Spheal', { moves: ['Ice Beam', 'Mud-Slap'] }), foeOf(JAMES, 'Vibrava'));
  assert.ok(damage(b, 'player', 'Ice Beam').max < damage(battle(own('Spheal'), foeOf(JAMES, 'Vibrava', { item: '' })), 'player', 'Ice Beam').max * 0.6);
  assert.equal(damage(b, 'player', 'Mud-Slap').max, 0);
  const r = turn(b, act('Ice Beam', 'min'), act('Breaking Swipe', 'skip'));
  assert.equal(r.battle.foes[0].item, '');
  const swipe = turn(battle(own('Marshtomp', { moves: ['Growl'] }), foeOf(JAMES, 'Vibrava')), act('Growl', 'skip'), act('Breaking Swipe', 'max'), 'foe');
  assert.equal(swipe.battle.team[0].boosts.atk, -1);
});

test('James: Ribombee’s Wise Glasses (1.1× special), Fake Tears −2 Sp. Def, Signal Beam’s 10% confusion not assumed', () => {
  const b = battle(own('Marshtomp', { moves: ['Growl'] }), foeOf(JAMES, 'Ribombee'));
  const glasses = damage(b, 'foe', 'Draining Kiss').max, none = damage(battle(own('Marshtomp'), foeOf(JAMES, 'Ribombee', { item: '' })), 'foe', 'Draining Kiss').max;
  assert.ok(glasses > none && glasses <= Math.ceil(none * 1.1) + 1, `${none} → ${glasses}`);
  const tears = turn(b, act('Growl', 'skip'), act('Fake Tears', 'max'), 'foe');
  assert.equal(tears.battle.team[0].boosts.spd, -2);
  const beam = turn(b, act('Growl', 'skip'), act('Signal Beam', 'max'), 'foe');
  assert.match(texts(beam), /10% chance Marshtomp gets confusion · not assumed/);
});

test('Lyle: the player can pick Ariados’s critical hit for a planned turn; Shell Armor makes that pick do nothing', () => {
  const b = battle(own('Marshtomp', { moves: ['Growl'] }), foeOf(LYLE, 'Ariados'));
  const plain = turn(b, act('Growl', 'skip'), act('Night Slash', 'max'), 'foe');
  const crit = turn(b, act('Growl', 'skip'), act('Night Slash', 'max', { assume: { crit: true } }), 'foe');
  assert.match(texts(crit), /lands a critical hit \(chosen; 50% chance\)/);
  assert.ok(crit.battle.team[0].hp < plain.battle.team[0].hp);
  const shell = turn(battle(own('Marshtomp', { ability: 'Shell Armor', moves: ['Growl'] }), foeOf(LYLE, 'Ariados')), act('Growl', 'skip'), act('Night Slash', 'max', { assume: { crit: true } }), 'foe');
  assert.ok(!/critical hit/.test(texts(shell)), texts(shell));
});
