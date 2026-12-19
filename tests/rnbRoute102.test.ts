// Run & Bun accuracy checks for the first trainers in game order: Route 102 (Youngster Calvin,
// Bug Catcher Rick, Youngster Allen, Lass Tiana). Each test uses the trainer's real team from
// src/data/trainers.json against Pokémon a player can have by then. Behaviour follows
// pokeemerald-expansion, the engine Run & Bun is built on (see the R&B coverage checklist).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import trainers from '../src/data/trainers.json' with { type: 'json' };
import { battleSpeeds, damage, makeMon, type Battle, type Mon } from '../src/engine';
import { resolveTurn, type TurnAction } from '../src/turns';
import { speedOrder } from '../src/speedOrder';

type TrainerMon = { species: string; level: number; ability: string; item?: string; nature: string; moves: string[] };
const roster = trainers as unknown as Record<string, TrainerMon[]>;
/** The trainer's Pokémon as the game sends it out. */
const foeOf = (trainer: string, species: string, opts: Partial<Mon> = {}): Mon => {
  const m = roster[trainer].find((x) => x.species === species);
  assert.ok(m, `${trainer} has no ${species}`);
  return makeMon(m.species, 'rnb', { level: m.level, ability: m.ability, item: m.item ?? '', nature: m.nature, moves: m.moves, pp: [10, 10, 10, 10], ...opts });
};
const own = (species: string, opts: Partial<Mon> = {}) => makeMon(species, 'rnb', { level: 8, pp: [10, 10, 10, 10], ...opts });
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

// ── Youngster Calvin: Poochyena (Rattled), Lillipup (Vital Spirit), Rookidee (Keen Eye) ──

test('Calvin: Rookidee has Keen Eye (Trainer Battles sheet), not Unnerve', () => {
  assert.equal(foeOf('Youngster Calvin', 'Rookidee').ability, 'Keen Eye');
});

test('Calvin: Rookidee’s Swagger raises Attack by 2; Own Tempo stops only the confusion', () => {
  const rookidee = foeOf('Youngster Calvin', 'Rookidee');
  const tempo = turn(battle(own('Spinda', { ability: 'Own Tempo', moves: ['Tackle'] }), rookidee), act('Tackle'), act('Swagger'), 'foe');
  assert.equal(tempo.battle.team[0].boosts.atk, 2);
  assert.match(texts(tempo), /Own Tempo/);
  assert.ok(!tempo.battle.team[0].confusionTurnsElapsed);
  const plain = turn(battle(own('Treecko', { moves: ['Pound'] }), rookidee), act('Pound'), act('Swagger'), 'foe');
  assert.equal(plain.battle.team[0].boosts.atk, 2);
  assert.match(texts(plain), /confused/);
});

test('Calvin: a held Lum Berry cures Rookidee’s Swagger confusion at once; Unnerve (Allen’s Litleo) would keep it', () => {
  const cured = turn(battle(own('Treecko', { item: 'Lum Berry', moves: ['Pound'] }), foeOf('Youngster Calvin', 'Rookidee')), act('Pound'), act('Swagger'), 'foe');
  assert.equal(cured.battle.team[0].item, '');
  assert.ok(!cured.battle.team[0].confusionTurnsElapsed, texts(cured));
  const unnerved = turn(battle(own('Treecko', { item: 'Lum Berry', moves: ['Pound'] }), foeOf('Youngster Calvin', 'Rookidee', { ability: 'Unnerve' })), act('Pound'), act('Swagger'), 'foe');
  assert.equal(unnerved.battle.team[0].item, 'Lum Berry');
  assert.equal(unnerved.battle.team[0].confusionTurnsElapsed, 1, texts(unnerved));
});

test('Allen: Litleo’s Unnerve stops your Oran Berry, not Berry Juice', () => {
  const litleo = foeOf('Youngster Allen', 'Litleo');
  assert.equal(litleo.ability, 'Unnerve');
  const weak = (item: string) => own('Treecko', { level: 5, item, moves: ['Pound'] });
  const oran = turn(battle(weak('Oran Berry'), litleo), act('Pound'), act('Headbutt', 'max'), 'foe');
  assert.ok(oran.battle.team[0].hp <= 50, texts(oran));
  assert.equal(oran.battle.team[0].item, 'Oran Berry');
  const juice = turn(battle(weak('Berry Juice'), litleo), act('Pound'), act('Headbutt', 'max'), 'foe');
  assert.equal(juice.battle.team[0].item, '', texts(juice));
  assert.match(texts(juice), /Berry Juice consumed: \+\d+ HP/);
});

test('Calvin: Lillipup’s Vital Spirit keeps it awake', () => {
  const r = turn(battle(own('Shroomish', { moves: ['Spore'] }), foeOf('Youngster Calvin', 'Lillipup')), act('Spore'), act('Tackle'));
  assert.equal(r.battle.foes[0].status, '');
  assert.match(texts(r), /Vital Spirit/);
});

test('Rattled: +1 Speed after each hit of a Bug, Dark or Ghost move, none after other types', () => {
  const poochyena = foeOf('Youngster Calvin', 'Poochyena', { level: 12 });
  const bite = turn(battle(own('Poochyena', { moves: ['Bite'] }), poochyena), act('Bite'), act('Quick Attack'));
  assert.equal(bite.battle.foes[0].boosts.spe, 1, texts(bite));
  assert.match(texts(bite), /Rattled/);
  const tackle = turn(battle(own('Poochyena', { moves: ['Tackle'] }), poochyena), act('Tackle'), act('Quick Attack'));
  assert.equal(tackle.battle.foes[0].boosts.spe, 0);
  // Every hit of a multi-hit Bug move counts (expansion runs the move-end abilities per hit).
  const pins = turn(battle(own('Pineco', { level: 8, moves: ['Pin Missile'], hits: { 'Pin Missile': 3 } }), poochyena), act('Pin Missile'), act('Quick Attack'));
  assert.equal(pins.battle.foes[0].boosts.spe, 3, texts(pins));
});

// ── Bug Catcher Rick: Grubbin (Bug Bite), Pineco (Sturdy), Sizzlipede (Flash Fire, Wrap) ──

test('Rick: Grubbin’s Bug Bite takes your berry and eats it itself', () => {
  const grubbin = foeOf('Bug Catcher Rick', 'Grubbin', { hp: 50 });
  const r = turn(battle(own('Treecko', { level: 10, item: 'Oran Berry', moves: ['Pound'] }), grubbin), act('Pound'), act('Bug Bite'), 'foe');
  assert.equal(r.battle.team[0].item, '');
  assert.ok(!r.battle.team[0].previousItem, 'a stolen berry can’t be Recycled');
  assert.match(texts(r), /Grubbin takes Treecko's Oran Berry and eats it · Oran Berry: \+10 HP/);
  assert.equal(r.battle.foes[0].item, 'Oran Berry', 'Grubbin keeps its own berry');
  const lum = turn(battle(own('Treecko', { level: 10, item: 'Lum Berry', moves: ['Pound'] }), foeOf('Bug Catcher Rick', 'Grubbin', { status: 'par' })), act('Pound'), act('Bug Bite'), 'foe');
  assert.equal(lum.battle.foes[0].status, '', texts(lum));
  const sticky = turn(battle(own('Gulpin', { level: 10, ability: 'Sticky Hold', item: 'Oran Berry', moves: ['Pound'] }), grubbin), act('Pound'), act('Bug Bite'), 'foe');
  assert.equal(sticky.battle.team[0].item, 'Oran Berry');
});

test('Rick: Pineco’s Sturdy survives a knockout from full HP', () => {
  const r = turn(battle(own('Combusken', { level: 30, moves: ['Flame Wheel'] }), foeOf('Bug Catcher Rick', 'Pineco')), act('Flame Wheel', 'max'), act('Iron Defense'));
  assert.equal(r.battle.foes[0].boosts.def, 2);
  assert.match(texts(r), /Sturdy leaves 1 HP/);
});

test('Rick: Sizzlipede’s Flash Fire takes Fire moves and powers up its own Ember', () => {
  const sizzlipede = foeOf('Bug Catcher Rick', 'Sizzlipede', { level: 20 });
  const target = own('Treecko', { level: 20, moves: ['Ember', 'Will-O-Wisp'] });
  const before = damage(battle(target, sizzlipede), 'foe', 'Ember').max;
  const r = turn(battle(target, sizzlipede), act('Ember'), act('Bug Bite'));
  assert.equal(r.battle.foes[0].hp, 100);
  assert.equal(r.battle.foes[0].abilityOn, true);
  assert.match(texts(r), /Flash Fire takes Ember/);
  assert.ok(damage(r.battle, 'foe', 'Ember').max > before);
  const wisp = turn(battle(target, sizzlipede), act('Will-O-Wisp'), act('Bug Bite'));
  assert.equal(wisp.battle.foes[0].status, '');
  assert.equal(wisp.battle.foes[0].abilityOn, true);
});

test('Rick: Sizzlipede’s Wrap traps for 1/8 HP a turn and ends when Sizzlipede leaves', () => {
  let b = battle(own('Treecko', { moves: ['Pound'] }), foeOf('Bug Catcher Rick', 'Sizzlipede'));
  const r = turn(b, act('Pound'), act('Wrap'));
  const treecko = r.battle.team[0];
  assert.equal(treecko.trappingMove, 'Wrap');
  assert.match(texts(r), /Treecko · Wrap: −3 HP/);
  // Planned as 5 turns on your Pokémon: four end-of-turn hits, then it breaks free.
  let ticks = 1;
  b = { ...r.battle, team: [{ ...r.battle.team[0], hp: 100 }, r.battle.team[1]] };
  for (let i = 0; i < 4; i++) {
    const next = turn(b, act('Pound', 'miss'), act('Ember', 'miss'));
    if (/Wrap: −/.test(texts(next))) ticks++;
    b = { ...next.battle, team: [{ ...next.battle.team[0], hp: 100 }, next.battle.team[1]] };
  }
  assert.equal(ticks, 4);
  assert.ok(!b.team[0].trappingTurnsRemaining);
  // A switch by the Pokémon holding the binding frees the target.
  const swap = turn(r.battle, act('Pound', 'miss'), act('', 'switch', { switchIndex: 1 }));
  assert.ok(!swap.battle.team[0].trappingTurnsRemaining, texts(swap));
  assert.match(texts(swap), /freed from Wrap/);
});

// ── Youngster Allen: Skiddo (Sap Sipper, Lum Berry), Litleo (Unnerve), Psyduck (Swift Swim, Psywave) ──

test('Allen: Skiddo’s Sap Sipper takes Grass moves (damaging and status) for +1 Attack', () => {
  const skiddo = foeOf('Youngster Allen', 'Skiddo');
  const hit = turn(battle(own('Treecko', { moves: ['Absorb'] }), skiddo), act('Absorb'), act('Tackle'));
  assert.equal(hit.battle.foes[0].hp, 100);
  assert.equal(hit.battle.foes[0].boosts.atk, 1);
  const seed = turn(battle(own('Seedot', { moves: ['Leech Seed'] }), skiddo), act('Leech Seed'), act('Tackle'));
  assert.equal(seed.battle.foes[0].boosts.atk, 1, texts(seed));
  assert.ok(!seed.battle.foeSide.isSeeded);
  // Mold Breaker hits through it.
  const breaker = turn(battle(own('Pinsir', { ability: 'Mold Breaker', moves: ['Bullet Seed'] }), skiddo), act('Bullet Seed'), act('Tackle'));
  assert.ok(breaker.battle.foes[0].hp < 100);
  assert.equal(breaker.battle.foes[0].boosts.atk, 0);
});

test('Allen: Psyduck’s Psywave deals 50–150% of its level, not exactly its level', () => {
  const psyduck = foeOf('Youngster Allen', 'Psyduck');
  const d = damage(battle(own('Treecko'), psyduck), 'foe', 'Psywave');
  assert.deepEqual([d.min, d.max], [3, 10]);
  assert.equal(d.rolls.length, 101);
  assert.equal(damage(battle(own('Poochyena'), psyduck), 'foe', 'Psywave').max, 0, 'Dark types are immune');
});

test('Allen: Psyduck’s Swift Swim doubles its Speed in rain', () => {
  const psyduck = foeOf('Youngster Allen', 'Psyduck');
  const dry = battleSpeeds(battle(own('Treecko'), psyduck))[1];
  assert.equal(battleSpeeds(battle(own('Treecko'), psyduck, { weather: 'Rain' }))[1], dry * 2);
});

// ── Lass Tiana: Swirlix (Unburden, Berry Juice), Spinda (Own Tempo, Fake Out, Metronome) ──

test('Tiana: Swirlix’s Unburden doubles its Speed once its Berry Juice is used', () => {
  const swirlix = foeOf('Lass Tiana', 'Swirlix', { hp: 60 });
  const b = battle(own('Treecko', { level: 15, moves: ['Pound'] }), swirlix);
  const speed = battleSpeeds(b)[1];
  const r = turn(b, act('Pound', 'max'), act('Fairy Wind'));
  assert.match(texts(r), /Berry Juice consumed: \+20 HP/);
  assert.match(texts(r), /Unburden/);
  assert.equal(battleSpeeds(r.battle)[1], speed * 2);
  // It ends when Swirlix switches out.
  const out = turn(r.battle, act('Pound'), act('', 'switch', { switchIndex: 1 }));
  const back = turn(out.battle, act('Pound', 'miss'), act('', 'switch', { switchIndex: 0 }));
  assert.equal(battleSpeeds(back.battle)[1], speed);
});

test('Tiana: Live can’t see Unburden, so the speed line says it may be doubled', () => {
  const swirlix = foeOf('Lass Tiana', 'Swirlix', { item: '' });
  const live = { session: 's', sequence: 1, phase: 'active', unknown: [], warnings: [] };
  assert.match(speedOrder(battle(own('Treecko'), swirlix, { liveInfo: live }))!.notes.join(' '), /Unburden/);
  assert.doesNotMatch(speedOrder(battle(own('Treecko'), swirlix))!.notes.join(' '), /Unburden/);
});

test('Tiana: Spinda’s Fake Out flinches on its first turn only; Metronome is never guessed', () => {
  const spinda = foeOf('Lass Tiana', 'Spinda');
  const first = turn(battle(own('Treecko', { moves: ['Pound'] }), spinda), act('Pound'), act('Fake Out'), 'foe');
  assert.match(texts(first), /Treecko flinched/);
  const second = turn(first.battle, act('Pound'), act('Fake Out'), 'foe');
  assert.match(texts(second), /only works on the first turn/);
  const metronome = turn(battle(own('Treecko', { moves: ['Pound'] }), spinda), act('Pound'), act('Metronome'));
  assert.match(texts(metronome), /random move · not assumed/);
});

test('Calvin: Intimidate lowers Poochyena’s Attack and its Rattled raises Speed (Gen 8 Intimidate)', () => {
  const b = battle(own('Zigzagoon', { moves: ['Tackle'] }), foeOf('Youngster Calvin', 'Poochyena'));
  b.team.push(own('Mightyena', { ability: 'Intimidate', moves: ['Bite'] }));
  const r = turn(b, act('', 'switch', { switchIndex: 2 }), act('Sand Attack'), 'player');
  assert.deepEqual([r.battle.foes[0].boosts.atk, r.battle.foes[0].boosts.spe], [-1, 1], texts(r));
  assert.match(texts(r), /Rattled: Poochyena's Speed \+1/);
});
