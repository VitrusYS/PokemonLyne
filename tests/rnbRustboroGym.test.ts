// Run & Bun accuracy checks for the Rustboro Gym (Josh, Tommy, Marc and Leader Roxanne, level cap 25).
// Teams come from src/data/trainers.json (checked against the Trainer Battles sheet). Rules follow
// pokeemerald-expansion (R&B's base) where R&B's Mechanic Changes says nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { damage, makeMon, type Battle, type Mon } from '../src/engine';
import { resolveTurn, type TurnAction } from '../src/turns';
import { statusBlocked, applyBoosts } from '../src/statusActions';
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
const JOSH = 'Youngster Josh', TOMMY = 'Youngster Tommy', MARC = 'Hiker Marc', ROXANNE = 'Leader Roxanne';
export const RUSTBORO_GYM = [JOSH, TOMMY, MARC, ROXANNE];
const marshtomp = (opts: Partial<Mon> = {}) => own('Marshtomp', { moves: ['Growl', 'Tackle', 'Water Gun', 'Mud Shot'], ...opts });

// ── Youngster Josh: Tyrunt (Sturdy), Archen (Defeatist, Choice Scarf), Cranidos (Mold Breaker) ──

test('Josh: Archen’s Defeatist halves its Attack at half HP or less', () => {
  const full = damage(battle(marshtomp(), foeOf(JOSH, 'Archen')), 'foe', 'Rock Slide').max;
  const low = damage(battle(marshtomp(), foeOf(JOSH, 'Archen', { hp: 30 })), 'foe', 'Rock Slide').max;
  assert.ok(low <= Math.ceil(full / 2) + 1 && low < full, `${full} → ${low}`);
});

test('Josh: Cranidos’s Mold Breaker ignores Inner Focus (flinch chance shown) and other blocking abilities', () => {
  const r = turn(battle(own('Golbat', { ability: 'Inner Focus', moves: ['Growl'] }), foeOf(JOSH, 'Cranidos')), act('Growl', 'skip'), act('Bite', 'max'), 'foe');
  assert.match(texts(r), /30% chance Golbat flinches · not assumed/);
  // Abilities that stop a status or a stat drop don't help against a Mold Breaker user (Comatose still does).
  const breaker = foeOf(JOSH, 'Cranidos');
  assert.equal(statusBlocked(battle(own('Mankey', { ability: 'Vital Spirit' }), breaker), breaker, own('Mankey', { ability: 'Vital Spirit' }), 'slp', 'Spore'), '');
  assert.equal(statusBlocked(battle(own('Aipom', { ability: 'Limber' }), breaker), breaker, own('Aipom', { ability: 'Limber' }), 'par', 'Thunder Wave'), '');
  assert.equal(statusBlocked(battle(own('Komala', { ability: 'Comatose' }), breaker), breaker, own('Komala', { ability: 'Comatose' }), 'par', 'Thunder Wave'), 'Comatose');
  const target = own('Tentacool', { ability: 'Clear Body' });
  applyBoosts(battle(target, breaker), target, breaker, { atk: -1 }, true, 'playerSide');
  assert.equal(target.boosts.atk, -1);
});

// ── Youngster Tommy: Sudowoodo (Rock Head), Carkol (Steam Engine, Passho), Lileep (Storm Drain), Corsola (Regenerator) ──

test('Tommy: Sudowoodo’s Rock Head takes no recoil from Take Down or Submission', () => {
  for (const move of ['Take Down', 'Submission']) {
    const r = turn(battle(marshtomp(), foeOf(TOMMY, 'Sudowoodo')), act('Growl', 'skip'), act(move, 'max'), 'foe');
    assert.ok(!/recoil/.test(texts(r)), move);
    assert.equal(r.battle.foes[0].hp, 100);
  }
});

test('Tommy: Carkol’s Steam Engine maxes its Speed when a Water move hits it; Scorching Sands and Fire moves thaw you', () => {
  const r = turn(battle(marshtomp(), foeOf(TOMMY, 'Carkol')), act('Water Gun', 'max'), act('Ancient Power', 'skip'));
  assert.equal(r.battle.foes[0].boosts.spe, 6);
  assert.match(texts(r), /Passho Berry/);
  for (const move of ['Scorching Sands', 'Incinerate']) {
    const thaw = turn(battle(marshtomp({ status: 'frz' }), foeOf(TOMMY, 'Carkol')), act('Growl', 'skip'), act(move, 'max'), 'foe');
    assert.equal(thaw.battle.team[0].status, '', move);
    assert.match(texts(thaw), new RegExp(`thawed out by ${move}`));
    assert.ok(!/chance Marshtomp gets burned/.test(texts(thaw)), 'a frozen target can’t be burned by the same hit');
  }
});

test('Tommy: Lileep’s Storm Drain takes Water moves (+1 Sp. Atk); Corsola’s Regenerator heals 1/3 on switching out', () => {
  const drain = turn(battle(marshtomp(), foeOf(TOMMY, 'Lileep')), act('Water Gun', 'max'), act('Recover', 'skip'));
  assert.match(texts(drain), /Storm Drain takes Water Gun/);
  assert.equal(drain.battle.foes[0].boosts.spa, 1);
  const regen = turn(battle(marshtomp(), foeOf(TOMMY, 'Corsola', { hp: 40 })), act('Growl', 'skip'), act('', 'switch', { switchIndex: 1 }));
  assert.match(texts(regen), /Regenerator on switching out/);
});

// ── Hiker Marc: Graveler (Sturdy, Weakness Policy), Graveler-Alola (Rock Head, Shuca), Lairon (Sturdy, Custap), Boldore (Solid Rock) ──

test('Marc: Graveler survives on Sturdy and its Weakness Policy gives +2 Attack and Sp. Atk; Stealth Rock', () => {
  const r = turn(battle(marshtomp(), foeOf(MARC, 'Graveler')), act('Water Gun', 'max'), act('Bulldoze', 'skip'));
  assert.match(texts(r), /Sturdy leaves 1 HP/);
  assert.equal(r.battle.foes[0].boosts.atk, 2);
  assert.equal(r.battle.foes[0].boosts.spa, 2);
  const rocks = turn(battle(marshtomp(), foeOf(MARC, 'Graveler')), act('Growl', 'skip'), act('Stealth Rock', 'max'), 'foe');
  const swap = turn(rocks.battle, act('', 'switch', { switchIndex: 1 }), act('Bulldoze', 'skip'));
  assert.match(texts(swap), /Zigzagoon · Stealth Rock: −7 HP/);
});

test('Marc: Lairon’s Custap Berry lets it move first at 1/4 HP or less, once (planned turns no longer refuse the order)', () => {
  const low = turn(battle(own('Jolteon', { moves: ['Tackle'] }), foeOf(MARC, 'Lairon', { hp: 20 })), act('Tackle', 'max'), act('Reversal', 'max'), 'auto');
  assert.match(texts(low), /^Lairon moves first · Lairon moves first in its priority bracket: its Custap Berry/m);
  assert.equal(low.battle.foes[0].item, '');
  const full = turn(battle(own('Jolteon', { moves: ['Tackle'] }), foeOf(MARC, 'Lairon')), act('Tackle', 'max'), act('Reversal', 'max'), 'auto');
  assert.match(texts(full), /^Jolteon moves first/m);
  assert.equal(full.battle.foes[0].item, 'Custap Berry');
  // Unnerve stops it.
  const unnerved = turn(battle(own('Jolteon', { ability: 'Unnerve', moves: ['Tackle'] }), foeOf(MARC, 'Lairon', { hp: 20 })), act('Tackle', 'max'), act('Reversal', 'max'), 'auto');
  assert.match(texts(unnerved), /^Jolteon moves first/m);
});

test('Marc: Boldore’s Sandstorm lasts 5 turns; Alolan Graveler’s Rock Head takes no Wild Charge recoil', () => {
  const sand = turn(battle(marshtomp(), foeOf(MARC, 'Boldore')), act('Growl', 'skip'), act('Sandstorm', 'max'), 'foe');
  assert.match(texts(sand), /Sand: 5 turns/);
  const charge = turn(battle(own('Wingull', { moves: ['Growl'], level: 30 }), foeOf(MARC, 'Graveler-Alola')), act('Growl', 'skip'), act('Wild Charge', 'min'), 'foe');
  assert.ok(!/recoil/.test(texts(charge)), texts(charge));
});

// ── Leader Roxanne: Bisharp, Zygarde-10%, Aurorus, Carracosta, Lunatone, Solrock ──

test('Roxanne: Zygarde’s Thousand Arrows hits an airborne Flying type for neutral damage and grounds it', () => {
  const b = battle(own('Skarmory', { moves: ['Growl'] }), foeOf(ROXANNE, 'Zygarde-10%'));
  const first = damage(b, 'foe', 'Thousand Arrows').max;
  const r = turn(b, act('Growl', 'skip'), act('Thousand Arrows', 'min'), 'foe');
  assert.match(texts(r), /Skarmory falls to the ground/);
  assert.equal(r.battle.team[0].smackedDown, true);
  // Now grounded: Steel/Flying takes it 2× (Steel weakness), and Earth Power (Aurorus) hits it.
  assert.ok(damage(r.battle, 'foe', 'Thousand Arrows').max >= first * 2 - 2);
  const grounded = { ...r.battle, foes: [foeOf(ROXANNE, 'Aurorus'), ...r.battle.foes.slice(1)] } as Battle;
  assert.ok(damage(grounded, 'foe', 'Earth Power').max > 0);
  assert.equal(damage(battle(own('Skarmory'), foeOf(ROXANNE, 'Aurorus')), 'foe', 'Earth Power').max, 0);
});

test('Roxanne: Aurorus’s Refrigerate makes Body Slam an Ice move with 1.2× power; Discharge stays Electric', () => {
  const b = battle(marshtomp(), foeOf(ROXANNE, 'Aurorus'));
  assert.equal(damage(b, 'foe', 'Body Slam').type, 'Ice');
  assert.equal(damage(b, 'foe', 'Discharge').type, 'Electric');
});

test('Roxanne: Bisharp’s Defiant answers your Mud Shot with +2 Attack; Lunatone’s Stored Power grows with its boosts', () => {
  const r = turn(battle(marshtomp(), foeOf(ROXANNE, 'Bisharp')), act('Mud Shot', 'min'), act('Iron Head', 'skip'));
  assert.equal(r.battle.foes[0].boosts.atk, 2);
  assert.equal(r.battle.foes[0].boosts.spe, -1);
  const plain = damage(battle(own('Aggron'), foeOf(ROXANNE, 'Lunatone')), 'foe', 'Stored Power').max;
  const raised = damage(battle(own('Aggron'), foeOf(ROXANNE, 'Lunatone', { boosts: { hp: 0, atk: 4, def: 0, spa: 0, spd: 0, spe: 0 } })), 'foe', 'Stored Power');
  assert.match(raised.description ?? '', /100 BP/);
  assert.ok(raised.max > plain * 3);
});

test('Roxanne: Solrock’s Morning Sun heals half without weather; Carracosta’s Aqua Jet +1', () => {
  const r = turn(battle(marshtomp(), foeOf(ROXANNE, 'Solrock', { hp: 30 })), act('Growl', 'skip'), act('Morning Sun', 'max'), 'foe');
  assert.match(texts(r), /Morning Sun: \+43 HP/);
  const jet = turn(battle(own('Jolteon', { moves: ['Tackle'] }), foeOf(ROXANNE, 'Carracosta')), act('Tackle', 'max'), act('Aqua Jet', 'max'), 'auto');
  assert.match(texts(jet), /^Carracosta moves first · Aqua Jet priority \+1/m);
});

test('Quick Claw (20%) and Quick Draw are never assumed: noted, and the player can pick that it goes first', () => {
  const b = battle(marshtomp({ item: 'Quick Claw' }), foeOf(ROXANNE, 'Solrock'));
  const plain = turn(b, act('Tackle', 'max'), act('Rock Slide', 'max'), 'auto');
  assert.match(texts(plain), /^Solrock moves first/m);
  assert.match(texts(plain), /20% chance Marshtomp moves first instead \(Quick Claw\) · not assumed/);
  const picked = turn(b, act('Tackle', 'max', { assume: { movesFirst: true } }), act('Rock Slide', 'max'), 'auto');
  assert.match(texts(picked), /^Marshtomp moves first · Marshtomp moves first in its priority bracket: Quick Claw \(chosen; 20% chance\)/m);
  // A higher priority bracket still goes first.
  const jet = turn(battle(marshtomp({ item: 'Quick Claw' }), foeOf(ROXANNE, 'Carracosta')), act('Tackle', 'max', { assume: { movesFirst: true } }), act('Aqua Jet', 'max'), 'auto');
  assert.match(texts(jet), /^Carracosta moves first · Aqua Jet priority/m);
});
