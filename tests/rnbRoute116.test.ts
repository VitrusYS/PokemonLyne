// Run & Bun accuracy checks for Route 116 (Joey, Janice, Dawson, Jose, Sarah, Karen, Clark, Devan; level cap
// 25 for Roxanne's split). The School Kid Jerry & Youngster Johnson double battle is covered by the doubles note
// (planned turns are singles only). Teams come from src/data/trainers.json (checked against the Trainer Battles
// sheet). Rules follow pokeemerald-expansion (R&B's base) where R&B's Mechanic Changes says nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { damage, makeMon, type Battle, type Mon } from '../src/engine';
import { resolveTurn, type TurnAction } from '../src/turns';
import { critOdds } from '../src/chanceOdds';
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
const JOEY = 'Youngster Joey', JANICE = 'Lass Janice', DAWSON = 'Rich Boy Dawson', JOSE = 'Bug Catcher Jose';
const SARAH = 'Lady Sarah', KAREN = 'School Kid Karen', CLARK = 'Hiker Clark', DEVAN = 'Hiker Devan';
export const ROUTE_116 = [JOEY, JANICE, DAWSON, JOSE, SARAH, KAREN, CLARK, DEVAN];
const marshtomp = (opts: Partial<Mon> = {}) => own('Marshtomp', { moves: ['Growl', 'Tackle', 'Swords Dance', 'Thunder Shock'], ...opts });

// ── Youngster Joey: Raticate (Guts, Muscle Band), Linoone-Galar (Quick Feet), Pidgeotto ──

test('Joey: Galarian Linoone’s Quick Feet speeds it up 1.5× when paralyzed and ignores the paralysis drop', () => {
  const r = turn(battle(own('Jolteon', { moves: ['Tackle'] }), foeOf(JOEY, 'Linoone-Galar', { status: 'par' })), act('Tackle', 'max'), act('Slash', 'max'), 'auto');
  assert.match(texts(r), /^Linoone-Galar moves first/m);
  // Slash is a high-crit move: 1 in 8.
  assert.equal(critOdds(battle(marshtomp(), foeOf(JOEY, 'Linoone-Galar')), 'foe', 'Slash')?.chance, 1 / 8);
});

test('Joey: Raticate’s Guts only works with a status; Muscle Band powers physical moves', () => {
  const healthy = damage(battle(marshtomp(), foeOf(JOEY, 'Raticate')), 'foe', 'Hyper Fang').max;
  const burned = damage(battle(marshtomp(), foeOf(JOEY, 'Raticate', { status: 'brn' })), 'foe', 'Hyper Fang').max;
  assert.ok(burned > healthy * 1.4, `${healthy} → ${burned}`);
  assert.ok(healthy > damage(battle(marshtomp(), foeOf(JOEY, 'Raticate', { item: '' })), 'foe', 'Hyper Fang').max);
});

// ── Lass Janice: Oricorio (Dancer), Brionne (Liquid Voice, Metronome), Whimsicott (Prankster, Kebia) ──

test('Janice: Oricorio’s Dancer copies your Swords Dance right after it; Revelation Dance is Fire (its first type)', () => {
  const r = turn(battle(marshtomp(), foeOf(JANICE, 'Oricorio')), act('Swords Dance', 'max'), act('Pluck', 'skip'));
  assert.match(texts(r), /Oricorio's Dancer copies Swords Dance · Oricorio's Attack \+2/);
  assert.equal(r.battle.foes[0].boosts.atk, 2);
  assert.equal(r.battle.team[0].boosts.atk, 2);
  assert.equal(damage(battle(marshtomp(), foeOf(JANICE, 'Oricorio')), 'foe', 'Revelation Dance').type, 'Fire');
  // Quiver Dance is a dance in expansion 1.3.0 but not 1.6.0: noted, not simulated.
  const quiver = turn(battle(own('Venomoth', { moves: ['Quiver Dance'] }), foeOf(JANICE, 'Oricorio')), act('Quiver Dance', 'max'), act('Pluck', 'skip'));
  assert.match(texts(quiver), /Dancer may copy Quiver Dance · unconfirmed for Run & Bun/);
  assert.equal(quiver.battle.foes[0].boosts.spa ?? 0, 0);
});

test('Janice: Brionne’s Echoed Voice grows each turn in a row (40, 80, 120…) and its Metronome item adds 20% per repeat', () => {
  let b = battle(marshtomp({ hp: 100 }), foeOf(JANICE, 'Brionne', { item: '' }));
  const plain: number[] = [];
  for (let i = 0; i < 3; i++) {
    const before = b.team[0].hp;
    const r = turn(b, act('Growl', 'skip'), act('Echoed Voice', 'min'), 'foe');
    plain.push(before - r.battle.team[0].hp);
    if (i) assert.match(texts(r), new RegExp(`Echoed Voice grows: ${(i + 1) * 40} power`));
    b = { ...r.battle, team: r.battle.team.map((m, j) => (j ? m : { ...m, hp: 100 })) };
  }
  assert.ok(plain[1] > plain[0] * 1.8 && plain[2] > plain[1] * 1.3, plain.join(' / '));
  // Liquid Voice makes it Water; the Metronome item: the third use in a row is 1.4×.
  assert.equal(damage(battle(marshtomp(), foeOf(JANICE, 'Brionne')), 'foe', 'Echoed Voice').type, 'Water');
  const metronome = foeOf(JANICE, 'Brionne', { previousMove: 'Echoed Voice', sameMoveTurns: 2 });
  const none = foeOf(JANICE, 'Brionne', { item: '', previousMove: 'Echoed Voice', sameMoveTurns: 2 });
  const boosted = damage(battle(own('Aron'), metronome), 'foe', 'Echoed Voice').max, base = damage(battle(own('Aron'), none), 'foe', 'Echoed Voice').max;
  assert.ok(boosted >= Math.floor(base * 1.4) - 1 && boosted <= Math.ceil(base * 1.4) + 1, `${base} → ${boosted}`);
  // A different move in between starts the count again.
  const other = turn(battle(marshtomp(), foeOf(JANICE, 'Brionne', { previousMove: 'Echoed Voice', sameMoveTurns: 3, moves: ['Echoed Voice', 'Water Gun'] })), act('Growl', 'skip'), act('Water Gun', 'min'), 'foe');
  assert.equal(other.battle.foes[0].sameMoveTurns, 1);
});

test('Janice: Whimsicott’s Prankster Grass Whistle goes first but fails on Dark types', () => {
  const fast = turn(battle(own('Jolteon', { moves: ['Tackle'] }), foeOf(JANICE, 'Whimsicott')), act('Tackle', 'max'), act('Grass Whistle', 'max'), 'auto');
  assert.match(texts(fast), /^Whimsicott moves first · Grass Whistle priority \+1/m);
  const dark = turn(battle(own('Poochyena', { moves: ['Tackle'] }), foeOf(JANICE, 'Whimsicott')), act('Tackle', 'skip'), act('Grass Whistle', 'max'), 'foe');
  assert.match(texts(dark), /Dark types ignore Prankster moves/);
});

// ── Rich Boy Dawson: Komala (Comatose, Chople), Gyarados (Intimidate, Dragon Rage) ──

test('Dawson: Komala’s Comatose blocks status; Wood Hammer recoils 1/3; Gyarados’s Dragon Rage always deals 40', () => {
  const wave = turn(battle(marshtomp({ moves: ['Thunder Wave'] }), foeOf(DAWSON, 'Komala')), act('Thunder Wave', 'max'), act('Body Slam', 'skip'));
  assert.match(texts(wave), /Status failed: Comatose/);
  const hammer = turn(battle(marshtomp(), foeOf(DAWSON, 'Komala')), act('Growl', 'skip'), act('Wood Hammer', 'min'), 'foe');
  assert.match(texts(hammer), /Wood Hammer recoil/);
  assert.equal(damage(battle(marshtomp(), foeOf(DAWSON, 'Gyarados')), 'foe', 'Dragon Rage').max, 40);
  // Wake-Up Slap counts Comatose as sleep (expansion EFFECT_WAKE_UP_SLAP).
  assert.ok(damage(battle(own('Makuhita'), foeOf(DAWSON, 'Komala')), 'player', 'Wake-Up Slap').max > damage(battle(own('Makuhita'), foeOf(DAWSON, 'Komala', { ability: 'Run Away' })), 'player', 'Wake-Up Slap').max * 1.8);
});

// ── Bug Catcher Jose: Pinsir (Hyper Cutter), Durant (Swarm), Vivillon (Shield Dust) ──

test('Jose: Pinsir’s Storm Throw is always a critical hit (Shell Armor still stops it); Hyper Cutter keeps its Attack', () => {
  const r = turn(battle(marshtomp(), foeOf(JOSE, 'Pinsir')), act('Growl', 'skip'), act('Storm Throw', 'max'), 'foe');
  assert.match(texts(r), /Storm Throw is a critical hit/);
  assert.match(texts(r), /Storm Throw · critical hit/);
  assert.equal(critOdds(battle(marshtomp({ ability: 'Shell Armor' }), foeOf(JOSE, 'Pinsir')), 'foe', 'Storm Throw')?.chance, 0);
  const growl = turn(battle(marshtomp(), foeOf(JOSE, 'Pinsir')), act('Growl', 'max'), act('Bulk Up', 'skip'));
  assert.match(texts(growl), /Attack isn't lowered \(Hyper Cutter\)/);
});

test('Jose: Durant’s First Impression works only on its first turn out (+2 priority); Vivillon’s Quiver Dance', () => {
  const first = turn(battle(own('Jolteon', { moves: ['Growl'] }), foeOf(JOSE, 'Durant')), act('Growl', 'skip'), act('First Impression', 'max'), 'auto');
  assert.ok(first.battle.team[0].hp < 100);
  const second = turn(first.battle, act('Growl', 'skip'), act('First Impression', 'max'), 'auto');
  assert.match(texts(second), /it only works on the first turn out/);
  const quiver = turn(battle(marshtomp(), foeOf(JOSE, 'Vivillon')), act('Growl', 'skip'), act('Quiver Dance', 'max'), 'foe');
  assert.deepEqual([quiver.battle.foes[0].boosts.spa, quiver.battle.foes[0].boosts.spd, quiver.battle.foes[0].boosts.spe], [1, 1, 1]);
});

// ── Lady Sarah: Granbull (Intimidate, Sitrus), Perrserker (Steely Spirit, Electric Gem) ──

test('Sarah: Perrserker’s Steely Spirit powers its Steel moves 1.5×; its Electric Gem is used up by Thunder', () => {
  const spirit = damage(battle(marshtomp(), foeOf(SARAH, 'Perrserker')), 'foe', 'Bullet Punch').max;
  const without = damage(battle(marshtomp(), foeOf(SARAH, 'Perrserker', { ability: 'Battle Armor' })), 'foe', 'Bullet Punch').max;
  assert.ok(spirit >= Math.floor(without * 1.5) - 1 && spirit <= Math.ceil(without * 1.5) + 1, `${without} → ${spirit}`);
  const thunder = turn(battle(own('Lotad', { moves: ['Growl'] }), foeOf(SARAH, 'Perrserker')), act('Growl', 'skip'), act('Thunder', 'max'), 'foe');
  assert.equal(thunder.battle.foes[0].item, '');
  const claws = turn(battle(marshtomp(), foeOf(SARAH, 'Perrserker')), act('Growl', 'skip'), act('Hone Claws', 'max'), 'foe');
  assert.equal(claws.battle.foes[0].boosts.atk, 1);
});

// ── School Kid Karen: Tangela (Regenerator), Cramorant (Gulp Missile, Sitrus), Raichu (Lightning Rod) ──

test('Karen: Cramorant’s Surf catches an Arrokuda; hitting it costs you 1/4 HP and 1 Defense (a Pikachu at half HP paralyzes)', () => {
  const surf = turn(battle(marshtomp(), foeOf(KAREN, 'Cramorant')), act('Growl', 'skip'), act('Surf', 'max'), 'foe');
  assert.equal(surf.battle.foes[0].gulp, 'Gulping');
  const hit = turn(surf.battle, act('Tackle', 'min'), act('Drill Peck', 'skip'));
  assert.match(texts(hit), /Cramorant's Gulp Missile: −19 HP/);
  assert.equal(hit.battle.team[0].boosts.def, -1);
  assert.equal(hit.battle.foes[0].gulp, undefined);
  const low = turn(battle(marshtomp(), foeOf(KAREN, 'Cramorant', { hp: 40, item: '' })), act('Growl', 'skip'), act('Surf', 'max'), 'foe');
  assert.equal(low.battle.foes[0].gulp, 'Gorging');
  const para = turn(low.battle, act('Tackle', 'min'), act('Drill Peck', 'skip'));
  assert.equal(para.battle.team[0].status, 'par');
});

test('Karen: Tangela’s Regenerator heals 1/3 when it switches out; Raichu’s Lightning Rod takes Electric moves; Extreme Speed +2', () => {
  const swap = turn(battle(marshtomp(), foeOf(KAREN, 'Tangela', { hp: 40 })), act('Growl', 'skip'), act('', 'switch', { switchIndex: 1 }));
  assert.match(texts(swap), /Regenerator on switching out: \+25 HP/);
  const rod = turn(battle(marshtomp(), foeOf(KAREN, 'Raichu')), act('Thunder Shock', 'max'), act('Surf', 'skip'));
  assert.match(texts(rod), /Lightning Rod takes Thunder Shock/);
  assert.equal(rod.battle.foes[0].boosts.spa, 1);
  const speed = turn(battle(own('Jolteon', { moves: ['Tackle'] }), foeOf(KAREN, 'Raichu')), act('Tackle', 'max'), act('Extreme Speed', 'max'), 'auto');
  assert.match(texts(speed), /^Raichu moves first · Extreme Speed priority \+2/m);
});

// ── Hiker Clark: Dugtrio (Arena Trap, Soft Sand), Dugtrio-Alola (Tangling Hair, Focus Sash) ──

test('Clark: Dugtrio’s Arena Trap keeps grounded Pokémon in (not Flying, Ghost or Shed Shell holders)', () => {
  const r = resolveTurn(battle(marshtomp(), foeOf(CLARK, 'Dugtrio')), { player: act('', 'switch', { switchIndex: 1 }), foe: act('Slash', 'max'), first: 'player', remaining: {} });
  assert.match(r.error ?? '', /Arena Trap keeps this Pokémon from switching out/);
  for (const free of [own('Taillow'), own('Gastly'), marshtomp({ item: 'Shed Shell' })]) {
    const ok = resolveTurn(battle(free, foeOf(CLARK, 'Dugtrio')), { player: act('', 'switch', { switchIndex: 1 }), foe: act('Slash', 'max'), first: 'player', remaining: {} });
    assert.ok(!ok.error, `${free.species}: ${ok.error}`);
  }
  assert.ok(damage(battle(marshtomp(), foeOf(CLARK, 'Dugtrio')), 'foe', 'Earthquake').max > damage(battle(marshtomp(), foeOf(CLARK, 'Dugtrio', { item: '' })), 'foe', 'Earthquake').max);
});

test('Clark: Alolan Dugtrio’s Tangling Hair lowers your Speed on each contact hit; Focus Sash', () => {
  const r = turn(battle(marshtomp(), foeOf(CLARK, 'Dugtrio-Alola')), act('Tackle', 'max'), act('Iron Head', 'skip'));
  assert.match(texts(r), /Marshtomp's Speed -1 \(now -1\) \(Tangling Hair\)/);
  assert.equal(r.battle.team[0].boosts.spe, -1);
  const surf = turn(battle(marshtomp({ moves: ['Water Gun'] }), foeOf(CLARK, 'Dugtrio-Alola')), act('Water Gun', 'max'), act('Iron Head', 'skip'));
  assert.equal(surf.battle.team[0].boosts.spe ?? 0, 0, 'no contact, no drop');
});

// ── Hiker Devan: Primeape (Defiant), Drednaw (Strong Jaw), Gligar (Hyper Cutter, Flying Gem) ──

test('Devan: Primeape’s Focus Energy makes its high-crit Cross Chop a sure critical hit, dealt as one', () => {
  const pumped = turn(battle(marshtomp(), foeOf(DEVAN, 'Primeape')), act('Growl', 'skip'), act('Focus Energy', 'max'), 'foe');
  const normal = turn(battle(marshtomp(), foeOf(DEVAN, 'Primeape')), act('Growl', 'skip'), act('Cross Chop', 'min'), 'foe');
  const chop = turn(pumped.battle, act('Growl', 'skip'), act('Cross Chop', 'min'), 'foe');
  assert.match(texts(chop), /Cross Chop is a critical hit \(Focus Energy, Cross Chop is a high-crit move\)/);
  assert.ok(100 - chop.battle.team[0].hp > (100 - normal.battle.team[0].hp) * 1.4);
  // Defiant answers your Growl with +2.
  const growl = turn(battle(marshtomp(), foeOf(DEVAN, 'Primeape')), act('Growl', 'max'), act('Cross Chop', 'skip'));
  assert.equal(growl.battle.foes[0].boosts.atk, 1);
});

test('Devan: Drednaw’s Strong Jaw powers Crunch 1.5×; Razor Shell’s 50% Defense drop is noted; Gligar’s Flying Gem Acrobatics', () => {
  const jaw = damage(battle(marshtomp(), foeOf(DEVAN, 'Drednaw')), 'foe', 'Crunch').max;
  const plain = damage(battle(marshtomp(), foeOf(DEVAN, 'Drednaw', { ability: 'Shell Armor' })), 'foe', 'Crunch').max;
  assert.ok(jaw >= Math.floor(plain * 1.5) - 1 && jaw <= Math.ceil(plain * 1.5) + 1, `${plain} → ${jaw}`);
  const shell = turn(battle(marshtomp(), foeOf(DEVAN, 'Drednaw')), act('Growl', 'skip'), act('Razor Shell', 'max'), 'foe');
  assert.match(texts(shell), /50% chance Marshtomp's DEF -1 · not assumed/);
  // The Gem is used up before the hit, so Acrobatics already counts as item-less (110 power) and gets the Gem boost.
  const gem = damage(battle(marshtomp(), foeOf(DEVAN, 'Gligar')), 'foe', 'Acrobatics').max;
  const bare = damage(battle(marshtomp(), foeOf(DEVAN, 'Gligar', { item: '' })), 'foe', 'Acrobatics').max;
  assert.ok(gem > bare, `${bare} → ${gem}`);
  const r = turn(battle(marshtomp(), foeOf(DEVAN, 'Gligar')), act('Growl', 'skip'), act('Acrobatics', 'max'), 'foe');
  assert.equal(r.battle.foes[0].item, '');
});
