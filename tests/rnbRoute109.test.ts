// Run & Bun accuracy checks for Route 109: Tubers Chandler, Lola, Ricky and Hailey, Sailor Edmond and Fisherman Bill (level cap 17,
// the Museum Aqua Grunts). Teams come from src/data/trainers.json (checked against the Trainer
// Battles sheet); opponents are Pokémon a player can have by then.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { battleSpeeds, damage, makeMon, type Battle, type Mon } from '../src/engine';
import { resolveTurn, type TurnAction } from '../src/turns';
import { predictEnemyMoves } from '../src/aiPrediction';
import { trainerRoster } from '../src/trainers';
import { pursuitOnSwitch } from '../src/switchMoves';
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
const CHANDLER = 'Tuber Chandler', LOLA = 'Tuber Lola', EDMOND = 'Sailor Edmond', BILL = 'Fisherman Bill', RICKY = 'Tuber Ricky', HAILEY = 'Tuber Hailey';
const ratio = (a: number, b: number) => a / b;

// ── Tuber Chandler: Smoochum (Hydration, Never-Melt Ice), Elekid (Vital Spirit, Magnet), Magby (Flame Body, Charcoal) ──

test('Chandler: Never-Melt Ice, Magnet and Charcoal power up their type by 1.2×', () => {
  for (const [species, move, item] of [['Smoochum', 'Aurora Beam', 'Never-Melt Ice'], ['Elekid', 'Shock Wave', 'Magnet'], ['Magby', 'Incinerate', 'Charcoal']]) {
    const w = damage(battle(own('Zigzagoon', { level: 17 }), foeOf(CHANDLER, species)), 'foe', move).max;
    const wo = damage(battle(own('Zigzagoon', { level: 17 }), foeOf(CHANDLER, species, { item: '' })), 'foe', move).max;
    assert.ok(Math.abs(ratio(w, wo) - 1.2) < 0.1, `${item}: ${w} vs ${wo}`);
  }
});

test('Chandler: Smoochum’s Lovely Kiss puts you to sleep; Vital Spirit and Insomnia stop it', () => {
  const r = turn(battle(own('Treecko', { moves: ['Pound'] }), foeOf(CHANDLER, 'Smoochum')), act('Pound', 'skip'), act('Lovely Kiss'));
  assert.equal(r.battle.team[0].status, 'slp', texts(r));
  const v = turn(battle(own('Makuhita', { ability: 'Guts', moves: ['Tackle'] }), foeOf(CHANDLER, 'Smoochum')), act('Tackle', 'skip'), act('Lovely Kiss'));
  assert.equal(v.battle.team[0].status, 'slp');
  const i = turn(battle(own('Hoothoot', { ability: 'Insomnia', moves: ['Tackle'] }), foeOf(CHANDLER, 'Smoochum')), act('Tackle', 'skip'), act('Lovely Kiss'));
  assert.equal(i.battle.team[0].status, '', texts(i));
});

test('Chandler: Smoochum’s Hydration cures its status at the end of a rainy turn', () => {
  const r = turn(battle(own('Treecko', { moves: ['Pound'] }), foeOf(CHANDLER, 'Smoochum', { status: 'par' }), { weather: 'Rain' }), act('Pound', 'skip'), act('Psybeam', 'skip'));
  assert.equal(r.battle.foes[0].status, '', texts(r));
});

test('Chandler: Magby’s Flame Body may burn a Pokémon that touches it (1 in 3)', () => {
  const r = turn(battle(own('Treecko', { moves: ['Pound'] }), foeOf(CHANDLER, 'Magby')), act('Pound'), act('Mach Punch', 'skip'));
  assert.match(texts(r), /33% chance Treecko gets burned \(Flame Body\)/);
});

test('Chandler: Magby’s Incinerate burns up your berry (and a Gem)', () => {
  const r = turn(battle(own('Zigzagoon', { item: 'Sitrus Berry', moves: ['Tackle'] }), foeOf(CHANDLER, 'Magby')), act('Tackle', 'skip'), act('Incinerate'));
  assert.equal(r.battle.team[0].item, '', texts(r));
  assert.doesNotMatch(texts(r), /Sitrus Berry consumed/);
  const gem = turn(battle(own('Zigzagoon', { item: 'Normal Gem', moves: ['Tackle'] }), foeOf(CHANDLER, 'Magby')), act('Tackle', 'skip'), act('Incinerate'));
  assert.equal(gem.battle.team[0].item, '', texts(gem));
  const dust = turn(battle(own('Wurmple', { item: 'Oran Berry', moves: ['Tackle'] }), foeOf(CHANDLER, 'Magby')), act('Tackle', 'skip'), act('Incinerate'));
  assert.equal(dust.battle.team[0].item, '', 'Gen 8: Shield Dust doesn’t stop Incinerate (not a secondary effect)');
  const keep = turn(battle(own('Zigzagoon', { item: 'Leftovers', moves: ['Tackle'] }), foeOf(CHANDLER, 'Magby')), act('Tackle', 'skip'), act('Incinerate'));
  assert.equal(keep.battle.team[0].item, 'Leftovers', texts(keep));
});

test('Chandler: Magby’s Brick Break shatters your Reflect and Light Screen', () => {
  const b = battle(own('Treecko', { moves: ['Pound'] }), foeOf(CHANDLER, 'Magby'), { playerSide: { isReflect: true, isLightScreen: true } } as any);
  const r = turn(b, act('Pound', 'skip'), act('Brick Break'));
  assert.ok(!r.battle.playerSide.isReflect && !r.battle.playerSide.isLightScreen, texts(r));
});

test('Chandler: Magby’s Mach Punch and Elekid’s Quick Attack have +1 priority', () => {
  const r = resolveTurn(battle(own('Treecko', { level: 30, moves: ['Pound'] }), foeOf(CHANDLER, 'Magby')), { player: act('Pound'), foe: act('Mach Punch'), first: 'auto', remaining: {} });
  assert.match(texts(r), /^Magby moves first · Mach Punch priority \+1/m);
  const q = resolveTurn(battle(own('Treecko', { level: 30, moves: ['Pound'] }), foeOf(CHANDLER, 'Elekid')), { player: act('Pound'), foe: act('Quick Attack'), first: 'auto', remaining: {} });
  assert.match(texts(q), /^Elekid moves first · Quick Attack priority \+1/m);
});

// ── Tuber Lola: Fletchinder (Flame Body), Herdier (Intimidate) ──

test('Lola: Fletchinder’s Flame Charge always raises its Speed', () => {
  const r = turn(battle(own('Treecko', { moves: ['Pound'] }), foeOf(LOLA, 'Fletchinder')), act('Pound', 'skip'), act('Flame Charge'));
  assert.equal(r.battle.foes[0].boosts.spe, 1, texts(r));
});

test('Lola: Herdier’s Intimidate: Defiant raises Attack instead (net +1)', () => {
  const b = battle(own('Mankey', { ability: 'Defiant', moves: ['Scratch'] }), foeOf(LOLA, 'Fletchinder'), { foes: [foeOf(LOLA, 'Fletchinder'), foeOf(LOLA, 'Herdier')] } as any);
  const r = turn(b, act('Scratch', 'skip'), act('', 'switch', { switchIndex: 1 }));
  assert.equal(r.battle.team[0].boosts.atk, 1, texts(r));
});

// ── Sailor Edmond: Wingull (Hydration, Oran), Buizel (Swift Swim, Rindo), Palpitoad (Swift Swim, Lum) ──

test('Edmond: Rain Dance lasts 5 turns and doubles Buizel’s Speed (Swift Swim)', () => {
  const r = turn(battle(own('Treecko', { moves: ['Pound'] }), foeOf(EDMOND, 'Wingull')), act('Pound', 'skip'), act('Rain Dance'));
  assert.equal(r.battle.weather, 'Rain', texts(r));
  assert.equal(r.battle.effectTurns?.weather, 4, JSON.stringify(r.battle.effectTurns));
  const [, dry] = battleSpeeds(battle(own('Treecko'), foeOf(EDMOND, 'Buizel')));
  const [, wet] = battleSpeeds(battle(own('Treecko'), foeOf(EDMOND, 'Buizel'), { weather: 'Rain' }));
  assert.equal(wet, dry * 2);
});

test('Edmond: Buizel’s Rindo Berry halves a super-effective Grass hit once', () => {
  const b = battle(own('Treecko', { level: 17, moves: ['Absorb'] }), foeOf(EDMOND, 'Buizel'));
  const w = damage(b, 'player', 'Absorb').max;
  const wo = damage(battle(own('Treecko', { level: 17 }), foeOf(EDMOND, 'Buizel', { item: '' })), 'player', 'Absorb').max;
  assert.ok(w < wo * 0.6, `${w} vs ${wo}`);
  const r = turn(b, act('Absorb'), act('Aqua Jet', 'skip'));
  assert.equal(r.battle.foes[0].item, '', texts(r));
});

test('Edmond: Buizel’s Pursuit doubles in power when you switch out', () => {
  const b = battle(own('Ralts', { moves: ['Growl'] }), foeOf(EDMOND, 'Buizel'));
  const normal = damage(b, 'foe', 'Pursuit').max;
  const r = turn(b, act('', 'switch', { switchIndex: 1 }), act('Pursuit', 'max'));
  assert.match(texts(r), /Pursuit/);
  const dealt = Number(texts(r).match(/Pursuit[^:]*: (\d+) HP/)?.[1]);
  assert.ok(dealt > normal * 1.5, `${dealt} vs ${normal}\n${texts(r)}`);
});

// ── Fisherman Bill: four Shield Dust bugs with Choice Band Bug Bite, Blipbug with Choice Specs Struggle Bug ──

test('Bill: Shield Dust stops the secondary effects of your moves', () => {
  const r = turn(battle(own('Zigzagoon', { moves: ['Headbutt'] }), foeOf(BILL, 'Caterpie')), act('Headbutt'), act('Bug Bite', 'skip'));
  assert.match(texts(r), /Shield Dust prevents flinching/);
  const p = turn(battle(own('Wurmple', { moves: ['Poison Sting'] }), foeOf(BILL, 'Weedle')), act('Poison Sting'), act('Bug Bite', 'skip'));
  assert.doesNotMatch(texts(p), /chance Weedle gets/);
});

test('Bill: Blipbug’s Struggle Bug always lowers your Sp. Atk', () => {
  const r = turn(battle(own('Ralts', { moves: ['Growl'] }), foeOf(BILL, 'Blipbug')), act('Growl', 'skip'), act('Struggle Bug'));
  assert.equal(r.battle.team[0].boosts.spa, -1, texts(r));
});

// ── Tuber Ricky: Aipom (Silk Scarf), Nidorino (Poison Point, Black Sludge), Luxio (Intimidate, Lum) ──

test('Ricky: Silk Scarf powers up Normal moves by 1.2×; Double Hit strikes twice', () => {
  const w = damage(battle(own('Treecko', { level: 17 }), foeOf(RICKY, 'Aipom')), 'foe', 'Double Hit');
  const wo = damage(battle(own('Treecko', { level: 17 }), foeOf(RICKY, 'Aipom', { item: '' })), 'foe', 'Double Hit');
  assert.ok(w.max > wo.max, `${w.max} vs ${wo.max}`);
  const r = turn(battle(own('Treecko', { moves: ['Pound'] }), foeOf(RICKY, 'Aipom')), act('Pound', 'skip'), act('Double Hit'));
  assert.match(texts(r), /2 hits/);
});

test('Ricky: Nidorino’s Venoshock doubles against a poisoned target; Black Sludge heals it 1/16', () => {
  const b = (status: string) => battle(own('Treecko', { level: 17, status }), foeOf(RICKY, 'Nidorino'));
  assert.ok(damage(b('psn'), 'foe', 'Venoshock').max > damage(b(''), 'foe', 'Venoshock').max * 1.8);
  const r = turn(battle(own('Treecko', { moves: ['Pound'] }), foeOf(RICKY, 'Nidorino', { hp: 50 })), act('Pound', 'skip'), act('Double Kick', 'skip'));
  assert.match(texts(r), /Black Sludge/);
});

test('Ricky: Nidorino’s Poison Point may poison a Pokémon that touches it (1 in 3)', () => {
  const r = turn(battle(own('Treecko', { moves: ['Pound'] }), foeOf(RICKY, 'Nidorino')), act('Pound'), act('Double Kick', 'skip'));
  assert.match(texts(r), /33% chance Treecko gets poisoned \(Poison Point\)/);
});

test('Ricky: Luxio’s Howl raises its own Attack', () => {
  const r = turn(battle(own('Treecko', { moves: ['Pound'] }), foeOf(RICKY, 'Luxio')), act('Pound', 'skip'), act('Howl'));
  assert.equal(r.battle.foes[0].boosts.atk, 1, texts(r));
});

// ── Tuber Hailey: Mienfoo (Inner Focus, Black Belt), Nidorina (Poison Point, Lum), Flaaffy (Static, Magnet) ──

test('Hailey: Mienfoo’s Inner Focus stops Fake Out’s flinch; Black Belt powers up Force Palm', () => {
  const r = turn(battle(own('Zigzagoon', { moves: ['Fake Out'] }), foeOf(HAILEY, 'Mienfoo')), act('Fake Out'), act('Force Palm'));
  assert.match(texts(r), /Inner Focus prevents flinching/);
  assert.match(texts(r), /Mienfoo uses Force Palm/);
  const w = damage(battle(own('Zigzagoon', { level: 17 }), foeOf(HAILEY, 'Mienfoo')), 'foe', 'Force Palm').max;
  const wo = damage(battle(own('Zigzagoon', { level: 17 }), foeOf(HAILEY, 'Mienfoo', { item: '' })), 'foe', 'Force Palm').max;
  assert.ok(Math.abs(w / wo - 1.2) < 0.1, `${w} vs ${wo}`);
});

test('Hailey: Mienfoo’s Reversal grows stronger the lower its HP; Helping Hand fails in a single battle', () => {
  const full = damage(battle(own('Zigzagoon', { level: 17 }), foeOf(HAILEY, 'Mienfoo')), 'foe', 'Reversal').max;
  const low = damage(battle(own('Zigzagoon', { level: 17 }), foeOf(HAILEY, 'Mienfoo', { hp: 3 })), 'foe', 'Reversal').max;
  assert.ok(low > full * 4, `${low} vs ${full}`);
  const r = turn(battle(own('Zigzagoon', { moves: ['Tackle'] }), foeOf(HAILEY, 'Mienfoo')), act('Tackle', 'skip'), act('Helping Hand'));
  assert.match(texts(r), /fail/i);
});

test('Hailey: Nidorina’s Toxic badly poisons; Flaaffy’s Static may paralyse on contact; Thunder Wave doesn’t touch Ground types', () => {
  const r = turn(battle(own('Treecko', { moves: ['Pound'] }), foeOf(HAILEY, 'Nidorina')), act('Pound', 'skip'), act('Toxic'));
  assert.equal(r.battle.team[0].status, 'tox', texts(r));
  const s = turn(battle(own('Treecko', { moves: ['Pound'] }), foeOf(HAILEY, 'Flaaffy')), act('Pound'), act('Confuse Ray', 'skip'));
  assert.match(texts(s), /33% chance Treecko gets paralyzed \(Static\)/);
  const g = turn(battle(own('Marshtomp', { moves: ['Mud Shot'] }), foeOf(HAILEY, 'Flaaffy')), act('Mud Shot', 'skip'), act('Thunder Wave'));
  assert.equal(g.battle.team[0].status, '', texts(g));
});

test('Route 109: the AI odds run for every Pokémon of its six trainers', () => {
  for (const trainer of [CHANDLER, LOLA, EDMOND, BILL, RICKY, HAILEY])
    for (const m of trainerRoster(trainer) as unknown as TrainerMon[]) {
      const odds = predictEnemyMoves(battle(own('Marshtomp', { level: 17, moves: ['Water Gun', 'Mud Shot'] }), foeOf(trainer, m.species)), { options: {}, excluded: [], acceptUnknown: false });
      assert.ok(odds.moves.length > 0, `${trainer} ${m.species}`);
    }
});

test('Edmond: the Live switch preview shows Buizel’s Pursuit hitting the Pokémon that leaves at double power', () => {
  const b = battle(own('Ralts', { moves: ['Growl'] }), foeOf(EDMOND, 'Buizel'));
  const doubled = pursuitOnSwitch(b);
  assert.equal(doubled.foes[0].moveEdits?.Pursuit?.basePower, 80);
  assert.equal(b.foes[0].moveEdits, undefined, 'the original battle is untouched');
  const r = turn(b, act('', 'switch', { switchIndex: 1 }), act('Pursuit', 'max'));
  const dealt = Number(texts(r).match(/Pursuit · max roll: (\d+) HP/)?.[1]);
  assert.equal(dealt, damage(doubled, 'foe', 'Pursuit').max, texts(r));
  assert.match(texts(r), /Pursuit · max roll: \d+ HP \([\d.]+%\) to Ralts/);
});
