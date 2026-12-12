import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeMon, pokemon, type Battle, type Mon } from '../src/engine';
import { statusAction } from '../src/statusActions';
import { resolveEndTurn } from '../src/endTurn';
import { switchEntry } from '../src/battleEffects';
import { repeatEffectOptions } from '../src/aiPrediction';
import { advanceTurn, resolveTurn, type TurnAction } from '../src/turns';

const battle = (player: Mon, foe: Mon): Battle =>
  ({
    mode: 'rnb', turn: 1, team: [player, mon('Zigzagoon')], foes: [foe, mon('Poochyena')], box: [], active: 0, opponent: 0,
    weather: '', terrain: '', doubles: false, trickRoom: false, gravity: false,
    playerSide: {}, foeSide: {},
  }) as Battle;
const mon = (species: string, opts: Partial<Mon> = {}) =>
  makeMon(species, 'rnb', { level: 50, pp: [10, 10, 10, 10], ...opts });
const hp = (b: Battle, m: Mon) => pokemon(m, b.mode).originalCurHP as number;
const max = (b: Battle, m: Mon) => pokemon(m, b.mode).maxHP() as number;
const act = (move: string, outcome: TurnAction['outcome'] = 'max'): TurnAction => ({ move, outcome, critical: false, manualDamage: 0, note: '' });

test('Recover-type moves heal half; weather changes Moonlight, Synthesis and Shore Up', () => {
  const b = battle(mon('Clefairy', { hp: 20, moves: ['Moonlight'] }), mon('Zigzagoon'));
  const m = b.team[0], full = max(b, m), before = hp(b, m);
  assert.deepEqual(statusAction(b, 'player', 'Moonlight'), [`Moonlight: +${Math.floor(full / 2)} HP (${before + Math.floor(full / 2)} / ${full})`]);

  const sun = battle(mon('Bulbasaur', { hp: 10 }), mon('Zigzagoon'));
  sun.weather = 'Sun';
  const sunMax = max(sun, sun.team[0]), sunBefore = hp(sun, sun.team[0]);
  statusAction(sun, 'player', 'Synthesis');
  assert.equal(hp(sun, sun.team[0]), sunBefore + Math.floor((sunMax * 2) / 3));

  const rain = battle(mon('Bulbasaur', { hp: 10 }), mon('Zigzagoon'));
  rain.weather = 'Rain';
  const rainBefore = hp(rain, rain.team[0]);
  statusAction(rain, 'player', 'Morning Sun');
  assert.equal(hp(rain, rain.team[0]), rainBefore + Math.floor(max(rain, rain.team[0]) / 4));

  // Cloud Nine hides the weather: back to half.
  const cloud = battle(mon('Bulbasaur', { hp: 10 }), mon('Golduck', { ability: 'Cloud Nine' }));
  cloud.weather = 'Rain';
  const cloudBefore = hp(cloud, cloud.team[0]);
  statusAction(cloud, 'player', 'Synthesis');
  assert.equal(hp(cloud, cloud.team[0]), cloudBefore + Math.floor(max(cloud, cloud.team[0]) / 2));

  const full_ = battle(mon('Clefairy'), mon('Zigzagoon'));
  assert.deepEqual(statusAction(full_, 'player', 'Recover'), ['Recover failed: HP is already full']);
  const blocked = battle(mon('Clefairy', { hp: 50, healBlockTurnsRemaining: 3 }), mon('Zigzagoon'));
  assert.deepEqual(statusAction(blocked, 'player', 'Heal Order'), ['Heal Order failed: Heal Block']);
});

test('Roost heals and takes away the Flying type until the turn ends', () => {
  const b = battle(mon('Pidgeotto', { hp: 40, moves: ['Roost', 'Tackle'] }), mon('Zigzagoon', { moves: ['Tackle'] }));
  const events = statusAction(b, 'player', 'Roost')!;
  assert.match(events[0], /^Roost: \+\d+ HP/);
  assert.deepEqual(pokemon(b.team[0], b.mode).types, ['Normal']);
  const next = advanceTurn(b);
  assert.deepEqual(pokemon(next.team[0], next.mode).types, ['Normal', 'Flying']);
  assert.equal(next.team[0].roost, undefined);
});

test('Rest heals fully and sleeps exactly two turns; it fails at full HP and with Insomnia', () => {
  const b = battle(mon('Snorlax', { hp: 30, status: 'par', moves: ['Rest', 'Tackle'] }), mon('Zigzagoon', { moves: ['Tackle'] }));
  const [text] = statusAction(b, 'player', 'Rest')!;
  assert.match(text, /^Rest: \+\d+ HP .* asleep for 2 turns$/);
  const m = b.team[0];
  assert.equal(hp(b, m), max(b, m));
  assert.equal(m.status, 'slp');
  assert.equal(m.sleepTurnsRemaining, 3);

  // Two turns asleep, then it wakes and moves on the third.
  let pos = b;
  const asleep: boolean[] = [];
  for (let i = 0; i < 3; i++) {
    const r = resolveTurn(pos, { player: act('Tackle'), foe: act('Tackle', 'miss'), first: 'player', remaining: {} });
    assert.equal(r.error, undefined, r.error);
    asleep.push(r.events.some((e) => e.text.includes("asleep and can't move")));
    pos = r.battle;
  }
  assert.deepEqual(asleep, [true, true, false]);

  assert.deepEqual(statusAction(battle(mon('Snorlax'), mon('Zigzagoon')), 'player', 'Rest'), ['Rest failed: HP is already full']);
  assert.deepEqual(statusAction(battle(mon('Hoothoot', { hp: 50, ability: 'Insomnia' }), mon('Zigzagoon')), 'player', 'Rest'), ['Rest failed: Insomnia']);
  const berry = battle(mon('Snorlax', { hp: 30, item: 'Chesto Berry' }), mon('Zigzagoon'));
  assert.match(statusAction(berry, 'player', 'Rest')![0], /Chesto Berry cures it/);
  assert.equal(berry.team[0].status, '');
});

test('Wish heals whoever is in at the end of the next turn', () => {
  const b = battle(mon('Togepi', { moves: ['Wish'] }), mon('Zigzagoon'));
  const wisher = max(b, b.team[0]);
  assert.deepEqual(statusAction(b, 'player', 'Wish'), [`Wish: whoever is in at the end of next turn gets ${Math.floor(wisher / 2)} HP`]);
  assert.deepEqual(statusAction(b, 'player', 'Wish'), ['Wish failed: a Wish is already coming']);
  assert.ok(repeatEffectOptions({ ...b, playerSide: {}, foeSide: { ...b.playerSide } } as Battle)['knownFailure:Wish']);
  const ringed = battle(mon('Zigzagoon'), mon('Lotad', { aquaRing: true }));
  assert.ok(repeatEffectOptions(ringed)['knownFailure:Aqua Ring']);

  const first = resolveEndTurn(b);
  assert.equal(first.battle.playerSide.wishTurns, 1);
  // The partner comes in hurt and gets the Wish.
  const swapped = switchEntry(first.battle, 'player', 1).battle;
  swapped.team[1].hp = 10;
  const before = hp(swapped, swapped.team[1]);
  const second = resolveEndTurn(swapped);
  const after = hp(second.battle, second.battle.team[1]);
  assert.equal(after, Math.min(max(swapped, swapped.team[1]), before + Math.floor(wisher / 2)));
  assert.equal(second.battle.playerSide.wishTurns, undefined);
});

test('Aqua Ring and Ingrain heal 1/16 each turn (Big Root more); Ingrain keeps the user in', () => {
  const b = battle(mon('Lotad', { hp: 50, item: 'Big Root', moves: ['Ingrain', 'Tackle'] }), mon('Zigzagoon'));
  statusAction(b, 'player', 'Ingrain');
  statusAction(b, 'player', 'Aqua Ring');
  assert.deepEqual(statusAction(b, 'player', 'Ingrain'), ['Ingrain failed: already rooted']);
  const m = b.team[0], full = max(b, m), before = hp(b, m);
  const end = resolveEndTurn(b);
  const tick = Math.floor(Math.floor(full / 16) * 1.3);
  assert.equal(hp(end.battle, end.battle.team[0]), before + 2 * tick);
  assert.ok(end.events.some((e) => e.text.includes('Ingrain')) && end.events.some((e) => e.text.includes('Aqua Ring')));

  const r = resolveTurn(b, { player: { ...act(''), outcome: 'switch', switchIndex: 1 }, foe: act('Tackle', 'miss'), first: 'auto', remaining: {} });
  assert.equal(r.error, 'Ingrain keeps this Pokémon from switching out.');

  const sw = switchEntry(switchEntry(b, 'player', 1).battle, 'player', 0).battle;
  assert.equal(sw.team[0].ingrained, undefined);
  assert.equal(sw.team[0].aquaRing, undefined);
});

test('Strength Sap heals by the target Attack and lowers it; Liquid Ooze hurts instead', () => {
  const b = battle(mon('Oddish', { hp: 20 }), mon('Machop'));
  const foe = b.foes[0];
  const attack = pokemon(foe, b.mode).stats.atk as number;
  const before = hp(b, b.team[0]);
  const events = statusAction(b, 'player', 'Strength Sap')!;
  assert.equal(foe.boosts.atk, -1);
  assert.equal(hp(b, b.team[0]), Math.min(max(b, b.team[0]), before + attack));
  assert.ok(events.some((e) => e.startsWith('Strength Sap: +')), JSON.stringify(events));

  const ooze = battle(mon('Oddish', { hp: 80 }), mon('Tentacool', { ability: 'Liquid Ooze' }));
  const oozeBefore = hp(ooze, ooze.team[0]);
  assert.ok(statusAction(ooze, 'player', 'Strength Sap')!.some((e) => e.startsWith('Liquid Ooze:')));
  assert.ok(hp(ooze, ooze.team[0]) < oozeBefore);

  const floor = battle(mon('Oddish', { hp: 20 }), mon('Machop', { boosts: { hp: 0, atk: -6, def: 0, spa: 0, spd: 0, spe: 0 } }));
  assert.deepEqual(statusAction(floor, 'player', 'Strength Sap'), ["Strength Sap failed: Machop's Attack can't go lower"]);
});

test('Pain Split averages HP; Refresh, Heal Bell, Psycho Shift and Haze', () => {
  const b = battle(mon('Misdreavus', { hp: 10 }), mon('Zigzagoon'));
  const a = hp(b, b.team[0]), t = hp(b, b.foes[0]);
  statusAction(b, 'player', 'Pain Split');
  const avg = Math.floor((a + t) / 2);
  assert.equal(hp(b, b.team[0]), Math.min(avg, max(b, b.team[0])));
  assert.equal(hp(b, b.foes[0]), avg);

  const refresh = battle(mon('Swablu', { status: 'brn' }), mon('Zigzagoon'));
  assert.deepEqual(statusAction(refresh, 'player', 'Refresh'), ['Swablu is no longer burned']);
  assert.deepEqual(statusAction(refresh, 'player', 'Refresh'), ['Refresh failed: nothing to cure']);
  const asleep = battle(mon('Swablu', { status: 'slp' }), mon('Zigzagoon'));
  assert.deepEqual(statusAction(asleep, 'player', 'Refresh'), ['Refresh failed: nothing to cure']);

  const bell = battle(mon('Chimecho', { status: 'par' }), mon('Zigzagoon'));
  bell.team[1].status = 'slp';
  assert.deepEqual(statusAction(bell, 'player', 'Heal Bell'), ['Heal Bell: Chimecho is no longer paralyzed · Zigzagoon is no longer asleep']);

  const shift = battle(mon('Abra', { status: 'tox' }), mon('Zigzagoon'));
  const shifted = statusAction(shift, 'player', 'Psycho Shift')!;
  assert.equal(shift.foes[0].status, 'tox');
  assert.equal(shift.team[0].status, '');
  assert.match(shifted[0], /Zigzagoon: badly poisoned · Abra is no longer badly poisoned/);
  const immune = battle(mon('Abra', { status: 'psn' }), mon('Magnemite'));
  assert.match(statusAction(immune, 'player', 'Psycho Shift')![0], /^Psycho Shift failed: /);

  const haze = battle(mon('Koffing'), mon('Zigzagoon'));
  haze.foes[0].boosts.atk = 4;
  haze.team[0].evasion = 2;
  assert.deepEqual(statusAction(haze, 'player', 'Haze'), ['Haze: all stat changes are gone']);
  assert.equal(haze.foes[0].boosts.atk, 0);
  assert.equal(haze.team[0].evasion, 0);
});
