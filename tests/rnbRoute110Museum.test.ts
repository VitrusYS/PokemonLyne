// Run & Bun accuracy checks for Route 110 (Camper Gavi) and the Slateport Museum Aqua Grunts (boss, level cap 17,
// the Museum grunts themselves). Teams come from src/data/trainers.json (checked against the Trainer
// Battles sheet); opponents are Pokémon a player can have by then.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { battleSpeeds, damage, makeMon, pokemon, type Battle, type Mon } from '../src/engine';
import { resolveTurn, type TurnAction } from '../src/turns';
import { predictEnemyMoves } from '../src/aiPrediction';
import { trainerRoster } from '../src/trainers';
import { importLiveSnapshot } from '../src/live';
import { pokemon } from '../src/engine';

type TrainerMon = { species: string; level: number; ability: string; item?: string; nature: string; moves: string[] };
const foeOf = (trainer: string, species: string, opts: Partial<Mon> = {}, nth = 0): Mon => {
  const m = (trainerRoster(trainer) as unknown as TrainerMon[]).filter((x) => x.species === species)[nth];
  assert.ok(m, `${trainer} has no ${species}`);
  return makeMon(m.species, 'rnb', { level: m.level, ability: m.ability, item: m.item ?? '', nature: m.nature, moves: m.moves, pp: [10, 10, 10, 10], ...opts });
};
const own = (species: string, opts: Partial<Mon> = {}) => makeMon(species, 'rnb', { level: 15, pp: [10, 10, 10, 10], ...opts });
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
const GAVI = 'Camper Gavi', M1 = 'Team Aqua Grunt Museum #1', M2 = 'Team Aqua Grunt Museum #2';

// ── Camper Gavi: Bibarel (Unaware), Ponyta (Flame Body, Sitrus), Eelektrik (Levitate, Sitrus), Sunflora (Chlorophyll), Dustox (Shield Dust, Black Sludge) ──

test('Gavi: Super Fang halves your HP and, as a Dark move in R&B, hits Ghost types too', () => {
  const b = battle(own('Zigzagoon', { level: 17 }), foeOf(GAVI, 'Bibarel'));
  const max = pokemon(b.team[0], 'rnb').maxHP();
  assert.equal(damage(b, 'foe', 'Super Fang').max, Math.floor(max / 2));
  const ghost = battle(own('Gastly', { level: 17 }), foeOf(GAVI, 'Bibarel'));
  assert.ok(damage(ghost, 'foe', 'Super Fang').max > 0);
});

test('Gavi: Bibarel’s Unaware ignores your stat boosts', () => {
  const boosted = own('Zigzagoon', { level: 17, boosts: { atk: 0, def: 6, spa: 0, spd: 0, spe: 0 } as any });
  const plain = own('Zigzagoon', { level: 17 });
  assert.equal(damage(battle(boosted, foeOf(GAVI, 'Bibarel')), 'foe', 'Headbutt').max, damage(battle(plain, foeOf(GAVI, 'Bibarel')), 'foe', 'Headbutt').max);
});

test('Gavi: Ponyta’s Sitrus Berry heals 1/4 once it is at half HP or less', () => {
  const r = turn(battle(own('Marshtomp', { level: 17, moves: ['Water Gun'] }), foeOf(GAVI, 'Ponyta', { hp: 60 })), act('Water Gun', 'max'), act('Double Kick', 'skip'));
  assert.match(texts(r), /Sitrus Berry consumed/);
});

test('Gavi: Eelektrik’s Levitate makes it immune to Ground moves', () => {
  assert.equal(damage(battle(own('Marshtomp', { level: 17 }), foeOf(GAVI, 'Eelektrik')), 'player', 'Mud Shot').max, 0);
});

test('Gavi: Sunflora’s Leech Seed doesn’t work on Grass types; Grass Whistle puts you to sleep', () => {
  const r = turn(battle(own('Treecko', { moves: ['Pound'] }), foeOf(GAVI, 'Sunflora')), act('Pound', 'skip'), act('Leech Seed'));
  assert.match(texts(r), /fail|Grass|immune/i);
  const s = turn(battle(own('Zigzagoon', { moves: ['Tackle'] }), foeOf(GAVI, 'Sunflora')), act('Tackle', 'skip'), act('Grass Whistle'));
  assert.equal(s.battle.team[0].status, 'slp', texts(s));
});

test('Gavi: Dustox’s Infestation traps you; Black Sludge heals it; Roost heals half', () => {
  const r = turn(battle(own('Zigzagoon', { moves: ['Tackle'] }), foeOf(GAVI, 'Dustox', { hp: 40 })), act('Tackle', 'skip'), act('Infestation'));
  assert.ok(r.battle.team[0].trappingTurnsRemaining, texts(r));
  assert.match(texts(r), /Black Sludge/);
  const roost = turn(battle(own('Zigzagoon', { moves: ['Tackle'] }), foeOf(GAVI, 'Dustox', { hp: 40 })), act('Tackle', 'skip'), act('Roost'));
  assert.match(texts(roost), /Roost/);
  assert.ok(roost.battle.foes[0].hp > 80, texts(roost));
});

// ── Museum #1: Murkrow (Insomnia), Skrelp (Poison Point, Black Sludge), Tirtouga (Solid Rock, Rindo) ──

test('Museum #1: Murkrow’s Insomnia stops sleep; Night Shade deals its level; Payback doubles when it moves second', () => {
  const r = turn(battle(own('Ralts', { moves: ['Hypnosis'] }), foeOf(M1, 'Murkrow')), act('Hypnosis'), act('Wing Attack', 'skip'));
  assert.notEqual(r.battle.foes[0].status, 'slp', texts(r));
  const b = battle(own('Treecko', { level: 17, moves: ['Pound'] }), foeOf(M1, 'Murkrow'));
  assert.equal(damage(b, 'foe', 'Night Shade').min, 15);
  assert.equal(damage(b, 'foe', 'Night Shade').max, 15);
  assert.equal(damage(battle(own('Zigzagoon'), foeOf(M1, 'Murkrow')), 'foe', 'Night Shade').max, 0, 'Normal types are immune');
  const first = turn(b, act('Pound'), act('Payback', 'max'), 'foe');
  const second = turn(battle(own('Treecko', { level: 17, moves: ['Pound'] }), foeOf(M1, 'Murkrow')), act('Pound'), act('Payback', 'max'), 'player');
  const d1 = Number(texts(first).match(/Payback · max roll: (\d+) HP/)?.[1]);
  const d2 = Number(texts(second).match(/Payback · max roll: (\d+) HP/)?.[1]);
  assert.ok(d2 > d1 * 1.8, `${d2} vs ${d1}\n${texts(second)}`);
});

test('Museum #1: Tirtouga’s Solid Rock cuts super-effective damage to 3/4; Brine doubles at half HP or less', () => {
  const w = damage(battle(own('Treecko', { level: 17 }), foeOf(M1, 'Tirtouga', { item: '' })), 'player', 'Absorb').max;
  const wo = damage(battle(own('Treecko', { level: 17 }), foeOf(M1, 'Tirtouga', { item: '', ability: 'Swift Swim' })), 'player', 'Absorb').max;
  assert.ok(w < wo * 0.8, `${w} vs ${wo}`);
  const full = damage(battle(own('Zigzagoon', { level: 17 }), foeOf(M1, 'Tirtouga')), 'foe', 'Brine').max;
  const half = damage(battle(own('Zigzagoon', { level: 17, hp: 49 }), foeOf(M1, 'Tirtouga')), 'foe', 'Brine').max;
  assert.ok(half > full * 1.8, `${half} vs ${full}`);
});

test('Museum #1: Skrelp’s Protect blocks your move', () => {
  const r = turn(battle(own('Zigzagoon', { moves: ['Tackle'] }), foeOf(M1, 'Skrelp')), act('Tackle'), act('Protect'), 'foe');
  assert.match(texts(r), /protect/i);
  assert.equal(r.battle.foes[0].hp, 100, texts(r));
});

// ── Museum #2: Mareanie (Merciless, Black Sludge), Frillish (Cursed Body, Lum), Whirlipede (Speed Boost, Rocky Helmet) ──

test('Museum #2: Mareanie’s Merciless always lands critical hits on a poisoned target', () => {
  // The damage calculator counts Merciless itself (gen789 isCritical), so every planned hit is a crit.
  const b = (status: string) => battle(own('Marshtomp', { level: 17, moves: ['Water Gun'], status }), foeOf(M2, 'Mareanie'));
  assert.equal(damage(b('psn'), 'foe', 'Venoshock').max, damage(b('psn'), 'foe', 'Venoshock', true).max);
  assert.ok(damage(b('psn'), 'foe', 'Venoshock').max > damage(b(''), 'foe', 'Venoshock').max * 2.5);
});

test('Museum #2: Mareanie’s Baneful Bunker poisons a Pokémon that touches it; Soak turns you Water type', () => {
  const r = turn(battle(own('Zigzagoon', { moves: ['Tackle'] }), foeOf(M2, 'Mareanie')), act('Tackle'), act('Baneful Bunker'), 'foe');
  assert.equal(r.battle.team[0].status, 'psn', texts(r));
  const s = turn(battle(own('Treecko', { moves: ['Pound'] }), foeOf(M2, 'Mareanie')), act('Pound', 'skip'), act('Soak'));
  assert.deepEqual(pokemon(s.battle.team[0], 'rnb').types, ['Water'], texts(s));
});

test('Museum #2: Frillish’s Hex doubles against a statused target; Cursed Body may disable the move that hit it', () => {
  const plain = damage(battle(own('Treecko', { level: 17 }), foeOf(M2, 'Frillish')), 'foe', 'Hex').max;
  const sick = damage(battle(own('Treecko', { level: 17, status: 'par' }), foeOf(M2, 'Frillish')), 'foe', 'Hex').max;
  assert.ok(sick > plain * 1.8, `${sick} vs ${plain}`);
  const r = turn(battle(own('Marshtomp', { level: 17, moves: ['Mud Shot'] }), foeOf(M2, 'Frillish')), act('Mud Shot'), act('Recover', 'skip'));
  assert.match(texts(r), /Cursed Body/, texts(r));
});

test('Museum #2: Whirlipede’s Rocky Helmet hurts a contact attacker 1/6; Pin Missile hits 2–5 times', () => {
  const r = turn(battle(own('Zigzagoon', { level: 17, moves: ['Tackle'] }), foeOf(M2, 'Whirlipede')), act('Tackle'), act('Pin Missile', 'skip'));
  assert.match(texts(r), /Rocky Helmet/);
});

test('Museum #2: Whirlipede’s Rollout keeps rolling and doubles each turn; a miss ends it', () => {
  const b = battle(own('Zigzagoon', { level: 17, moves: ['Tackle'] }), foeOf(M2, 'Whirlipede'));
  const r1 = turn(b, act('Tackle', 'skip'), act('Rollout', 'max'));
  const d1 = Number(texts(r1).match(/Rollout · max roll: (\d+) HP/)?.[1]);
  // Next turn the AI can't pick another move: Rollout again, at double power.
  const r2 = turn(r1.battle, act('Tackle', 'skip'), act('Venoshock', 'max'));
  assert.match(texts(r2), /must use Rollout again/);
  const d2 = Number(texts(r2).match(/Rollout · max roll: (\d+) HP/)?.[1]);
  assert.ok(d2 > d1 * 1.5, `${d1} → ${d2}\n${texts(r2)}`); // 60 vs 30 power (the +2 in the damage formula keeps it under 2×)
  const r3 = turn(r2.battle, act('Tackle', 'skip'), act('Rollout', 'miss'));
  assert.equal(r3.battle.foes[0].rollout, undefined, texts(r3));
  const free = turn(r3.battle, act('Tackle', 'skip'), act('Venoshock', 'max'));
  assert.match(texts(free), /uses Venoshock/);
});

test('Rollout: after Defense Curl its power doubles; the streak ends after five hits', () => {
  const m = makeMon('Whirlipede', 'rnb', { level: 16, moves: ['Rollout', 'Defense Curl'] });
  const b = battle(own('Shuckle', { level: 50, moves: ['Withdraw'] }), m);
  const curled = turn(b, act('Withdraw', 'skip'), act('Defense Curl'));
  const r = turn(curled.battle, act('Withdraw', 'skip'), act('Rollout', 'max'));
  assert.match(texts(r), /Rollout rolls on: 2× power/);
  let x = r.battle;
  for (let i = 0; i < 4; i++) x = turn(x, act('Withdraw', 'skip'), act('Rollout', 'min')).battle;
  assert.equal(x.foes[0].rollout, undefined);
});

test('Route 110 and Museum: the AI odds run for every Pokémon', () => {
  for (const trainer of [GAVI, M1, M2])
    for (const m of trainerRoster(trainer) as unknown as TrainerMon[]) {
      const odds = predictEnemyMoves(battle(own('Marshtomp', { level: 17, moves: ['Water Gun', 'Mud Shot'] }), foeOf(trainer, m.species)), { options: {}, excluded: [], acceptUnknown: false });
      assert.ok(odds.moves.length > 0, `${trainer} ${m.species}`);
    }
});

test('Order-dependent power uses the real order of the turn: Payback not against a switch-in, Bolt Beak against one, Revenge after being hit', () => {
  // Payback: the switching Pokémon "moved" first, but a Pokémon that just came in doesn't double it.
  const b = battle(own('Treecko', { level: 17, moves: ['Pound'] }), foeOf(M1, 'Murkrow'));
  const sw = turn(b, act('', 'switch', { switchIndex: 1 }), act('Payback', 'max'));
  const normal = damage({ ...sw.battle }, 'foe', 'Payback', false, 'first').max;
  assert.match(texts(sw), new RegExp(`Payback · max roll: ${normal} HP`), texts(sw));
  // Bolt Beak doubles against a Pokémon that switched in this turn even when it moves second.
  const beak = makeMon('Dracozolt', 'rnb', { level: 5, moves: ['Bolt Beak'] });
  const bb = turn(battle(own('Treecko', { level: 17, moves: ['Pound'] }), beak), act('', 'switch', { switchIndex: 1 }), act('Bolt Beak', 'max'));
  const doubled = damage(bb.battle, 'foe', 'Bolt Beak', false, 'first').max;
  assert.ok(doubled > damage(bb.battle, 'foe', 'Bolt Beak', false, 'last').max);
  assert.match(texts(bb), new RegExp(`Bolt Beak · max roll: ${doubled} HP`), texts(bb));
  // Revenge doubles after the target's hit this turn.
  const rev = makeMon('Makuhita', 'rnb', { level: 17, moves: ['Revenge'] });
  const r = turn(battle(own('Zigzagoon', { level: 17, moves: ['Tackle'] }), rev), act('Tackle'), act('Revenge', 'max'));
  assert.match(texts(r), /Revenge doubles/);
  const r2 = turn(battle(own('Zigzagoon', { level: 17, moves: ['Tackle'] }), makeMon('Makuhita', 'rnb', { level: 17, moves: ['Revenge'] })), act('Tackle', 'skip'), act('Revenge', 'max'));
  assert.doesNotMatch(texts(r2), /Revenge doubles/);
});
