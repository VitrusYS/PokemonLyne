// Run & Bun accuracy checks for Route 104 North after Brawly: Rich Boy Winston, Fisherman Ivan, Twins Gina
// and Mia (double battle) and Lass Haley (level cap 25 for Roxanne's split). Teams come from
// src/data/trainers.json (checked against the Trainer Battles sheet). Rules follow pokeemerald-expansion
// (R&B's base) where R&B's Mechanic Changes says nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { damage, makeMon, pokemon, type Battle, type Mon } from '../src/engine';
import { resolveTurn, type TurnAction } from '../src/turns';
import { trainerRoster } from '../src/trainers';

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
const WINSTON = 'Rich Boy Winston', IVAN = 'Fisherman Ivan', GINA_MIA = 'Twins Gina And Mia', HALEY = 'Lass Haley';
export const ROUTE_104_NORTH = [WINSTON, IVAN, HALEY];
const marshtomp = (opts: Partial<Mon> = {}) => own('Marshtomp', { moves: ['Growl', 'Tackle', 'Surf', 'Whirlpool'], ...opts });

// ── Rich Boy Winston: Furfrou (Fur Coat, Leftovers), Mightyena (Intimidate, Leftovers) ──

test('Winston: Furfrou’s Fur Coat halves physical damage only', () => {
  const b = battle(marshtomp(), foeOf(WINSTON, 'Furfrou'));
  const plain = battle(marshtomp(), foeOf(WINSTON, 'Furfrou', { ability: 'Run Away' }));
  const fur = damage(b, 'player', 'Tackle').max, none = damage(plain, 'player', 'Tackle').max;
  assert.ok(fur <= Math.ceil(none / 2) + 1 && fur < none, `${none} → ${fur}`);
  assert.equal(damage(b, 'player', 'Surf').max, damage(plain, 'player', 'Surf').max);
});

test('Winston: Mightyena’s Crunch (20% Defense drop) and Fire Fang (10% burn, 10% flinch) are notes, not assumed', () => {
  const crunch = turn(battle(marshtomp(), foeOf(WINSTON, 'Mightyena')), act('Growl', 'skip'), act('Crunch', 'max'), 'foe');
  assert.match(texts(crunch), /20% chance Marshtomp's DEF -1 · not assumed/);
  assert.equal(crunch.battle.team[0].boosts.def ?? 0, 0);
  const fang = turn(battle(marshtomp(), foeOf(WINSTON, 'Mightyena')), act('Growl', 'skip'), act('Fire Fang', 'max'), 'foe');
  assert.match(texts(fang), /10% chance Marshtomp flinches · not assumed/);
  assert.match(texts(fang), /10% chance Marshtomp gets burned · not assumed/);
});

// ── Fisherman Ivan: Qwilfish (Intimidate, Black Sludge), Seadra (Sniper, Lum), Sealeo (Ice Body, Lum) ──

test('Ivan: Qwilfish’s Dive hides it a turn; Surf and Whirlpool hit it underwater for double, Tackle misses', () => {
  const dived = turn(battle(marshtomp(), foeOf(IVAN, 'Qwilfish')), act('Growl', 'skip'), act('Dive', 'max'), 'foe');
  assert.match(texts(dived), /dives underwater/);
  const surf = turn(dived.battle, act('Surf', 'max'), act('Dive', 'max'));
  assert.match(texts(surf), /Surf hits Qwilfish out of reach with 2× power/);
  const tackle = turn(dived.battle, act('Tackle', 'max'), act('Dive', 'max'));
  assert.match(texts(tackle), /it misses: Qwilfish is underwater/);
});

test('Ivan: Seadra’s Focus Energy (+2 crit stages) makes its moves 1 in 2 critical hits, noted but not assumed', () => {
  const pumped = turn(battle(marshtomp(), foeOf(IVAN, 'Seadra')), act('Growl', 'skip'), act('Focus Energy', 'max'), 'foe');
  const brine = turn(pumped.battle, act('Growl', 'skip'), act('Brine', 'max'), 'foe');
  assert.match(texts(brine), /critical hit chance 1 in 2 \(50%\) · not assumed \(Focus Energy\)/);
});

test('Ivan: Sealeo’s Hail hurts you 1/16 for 5 turns and Ice Body heals it 1/16 instead', () => {
  const r = turn(battle(marshtomp(), foeOf(IVAN, 'Sealeo', { hp: 50 })), act('Growl', 'skip'), act('Hail', 'max'), 'foe');
  assert.equal(r.battle.weather, 'Hail');
  assert.match(texts(r), /Hail: 5 turns/);
  assert.match(texts(r), /Marshtomp · Hail: −4 HP/);
  assert.match(texts(r), /Sealeo · Ice Body: \+4 HP/);
});

test('Ivan: Sealeo’s Whirlpool binding is never assumed to be the short one; the player can pick its early end', () => {
  let b = turn(battle(marshtomp(), foeOf(IVAN, 'Sealeo')), act('Growl', 'skip'), act('Whirlpool', 'max'), 'foe').battle;
  assert.equal(b.team[0].trappingTurnsRemaining, 4, 'set to 5, one end of turn already passed');
  assert.equal(b.team[0].trappingUnsure, true);
  for (let i = 0; i < 2; i++) b = turn(b, act('Growl', 'skip'), act('Protect', 'skip')).battle;
  assert.equal(b.team[0].trappingTurnsRemaining, 2);
  // Its 4th end of turn: the 4-turn binding would end now (1 in 2) — noted, still damaging.
  const keep = turn(b, act('Growl', 'skip'), act('Protect', 'skip'));
  assert.match(texts(keep), /Whirlpool may end now \(50%, if it was the 4-turn one\) · not assumed/);
  assert.ok(keep.battle.team[0].hp < b.team[0].hp);
  assert.equal(keep.battle.team[0].trappingTurnsRemaining, 1);
  const freed = turn(b, act('Growl', 'skip', { assume: { freed: true } }), act('Protect', 'skip'));
  assert.match(texts(freed), /was the 4-turn one \(chosen; 50% chance\)/);
  assert.equal(freed.battle.team[0].hp, b.team[0].hp);
  assert.ok(!freed.battle.team[0].trappingTurnsRemaining);
  // Your Whirlpool on the foe is planned the same way (it was planned as 4 before).
  const own = turn(battle(marshtomp(), foeOf(IVAN, 'Qwilfish')), act('Whirlpool', 'max'), act('Protect', 'skip'));
  assert.equal(own.battle.foes[0].trappingTurnsRemaining, 4);
});

// ── Twins Gina and Mia (double battle): Dedenne, Clefairy, Abra, Togedemaru ──

test('Gina & Mia: a double battle — the calculator spreads Dazzling Gleam (0.75×); a planned turn with one target left hits for full damage', () => {
  const single = battle(marshtomp(), foeOf(GINA_MIA, 'Dedenne'));
  const double = battle(marshtomp(), foeOf(GINA_MIA, 'Dedenne'), { doubles: true });
  const one = damage(single, 'foe', 'Dazzling Gleam').max, spread = damage(double, 'foe', 'Dazzling Gleam').max;
  assert.ok(spread < one && spread >= Math.floor(one * 0.75) - 1, `${one} → ${spread}`);
  // Friend Guard and Helping Hand are side toggles in the calculator.
  const guarded = damage({ ...double, playerSide: { isFriendGuard: true } } as Battle, 'foe', 'Dazzling Gleam').max;
  assert.ok(guarded < spread);
  const helped = damage({ ...double, foeSide: { isHelpingHand: true } } as Battle, 'foe', 'Dazzling Gleam').max;
  assert.ok(helped > spread);
  const r = resolveTurn(double, { player: act('Growl', 'skip'), foe: act('Dazzling Gleam', 'max'), first: 'foe', remaining: {} });
  assert.equal(r.error, undefined, r.error);
  assert.match(r.events.map((e) => e.text).join('\n'), new RegExp(`Dazzling Gleam · max roll: ${one} HP`));
});

// ── Lass Haley: Lumineon (Water Veil), Gloom (Stench), Staravia (Intimidate, Fighting Gem), Numel (Simple, Passho) ──

test('Haley: Lumineon’s Water Veil stops burns; Icy Wind always lowers Speed; Air Slash flinch 30% not assumed', () => {
  const wisp = turn(battle(own('Vulpix', { moves: ['Will-O-Wisp'] }), foeOf(HALEY, 'Lumineon')), act('Will-O-Wisp', 'max'), act('Surf', 'skip'));
  assert.match(texts(wisp), /Water Veil/);
  assert.equal(wisp.battle.foes[0].status, '');
  const wind = turn(battle(marshtomp(), foeOf(HALEY, 'Lumineon')), act('Growl', 'skip'), act('Icy Wind', 'max'), 'foe');
  assert.equal(wind.battle.team[0].boosts.spe, -1);
  const slash = turn(battle(marshtomp(), foeOf(HALEY, 'Lumineon')), act('Growl', 'skip'), act('Air Slash', 'max'), 'foe');
  assert.match(texts(slash), /30% chance Marshtomp flinches · not assumed/);
});

test('Haley: Gloom’s Stench gives its hits a 10% flinch chance (noted); Strength Sap heals your Attack stat and lowers it', () => {
  const sludge = turn(battle(marshtomp(), foeOf(HALEY, 'Gloom')), act('Growl', 'skip'), act('Sludge', 'max'), 'foe');
  assert.match(texts(sludge), /10% chance Marshtomp flinches \(Stench\) · not assumed/);
  // Moving second, a flinch can't matter: no note.
  const late = turn(battle(marshtomp(), foeOf(HALEY, 'Gloom')), act('Growl', 'max'), act('Sludge', 'max'), 'player');
  assert.ok(!/Stench/.test(texts(late)));
  const target = marshtomp();
  const attack = pokemon(target, 'rnb').stats.atk as number;
  const sap = turn(battle(target, foeOf(HALEY, 'Gloom', { hp: 5 })), act('Growl', 'skip'), act('Strength Sap', 'max'), 'foe');
  assert.match(texts(sap), new RegExp(`Strength Sap: \\+${attack} HP`));
  assert.equal(sap.battle.team[0].boosts.atk, -1);
  const floor = turn(battle(marshtomp({ boosts: { atk: -6, def: 0, spa: 0, spd: 0, spe: 0 } }), foeOf(HALEY, 'Gloom', { hp: 50 })), act('Growl', 'skip'), act('Strength Sap', 'max'), 'foe');
  assert.match(texts(floor), /Strength Sap failed/);
  const powder = turn(battle(own('Lotad', { moves: ['Growl'] }), foeOf(HALEY, 'Gloom')), act('Growl', 'skip'), act('Sleep Powder', 'max'), 'foe');
  assert.match(texts(powder), /immune to powder/);
});

test('Haley: Staravia’s Fighting Gem powers up Rock Smash once and is used up', () => {
  const b = battle(own('Aron', { moves: ['Growl'] }), foeOf(HALEY, 'Staravia'));
  assert.ok(damage(b, 'foe', 'Rock Smash').max > damage(battle(own('Aron'), foeOf(HALEY, 'Staravia', { item: '' })), 'foe', 'Rock Smash').max);
  const r = turn(b, act('Growl', 'skip'), act('Rock Smash', 'max'), 'foe');
  assert.equal(r.battle.foes[0].item, '');
  assert.match(texts(r), /Fighting Gem strengthened the move and is used up/);
});

test('Haley: Numel’s Simple doubles its own stat changes (Flame Charge +2 Speed, Growl −2, Ancient Power’s 10% note +2)', () => {
  const charge = turn(battle(marshtomp(), foeOf(HALEY, 'Numel')), act('Growl', 'skip'), act('Flame Charge', 'max'), 'foe');
  assert.equal(charge.battle.foes[0].boosts.spe, 2);
  const growl = turn(battle(marshtomp(), foeOf(HALEY, 'Numel')), act('Growl', 'max'), act('Earth Power', 'skip'));
  assert.equal(growl.battle.foes[0].boosts.atk, -2);
  const power = turn(battle(marshtomp(), foeOf(HALEY, 'Numel')), act('Growl', 'skip'), act('Ancient Power', 'max'), 'foe');
  assert.match(texts(power), /10% chance Numel's ATK \+2, DEF \+2, SPA \+2, SPD \+2, SPE \+2 · not assumed/);
  // Passho Berry halves the super-effective Water hit and is eaten.
  const surf = turn(battle(marshtomp(), foeOf(HALEY, 'Numel')), act('Surf', 'min'), act('Earth Power', 'skip'));
  assert.match(texts(surf), /Passho Berry/);
});
