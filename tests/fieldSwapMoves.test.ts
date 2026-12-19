import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeMon, type Battle, type Mon } from '../src/engine';
import { statusAction } from '../src/statusActions';
import { switchEntry } from '../src/battleEffects';
import { resolveTurn, type TurnAction } from '../src/turns';

const battle = (player: Mon, foe: Mon): Battle =>
  ({
    mode: 'rnb', turn: 1, team: [player, mon('Zigzagoon')], foes: [foe, mon('Poochyena')], box: [], active: 0, opponent: 0,
    weather: '', terrain: '', doubles: false, trickRoom: false, gravity: false,
    playerSide: {}, foeSide: {},
  }) as Battle;
const mon = (species: string, opts: Partial<Mon> = {}) =>
  makeMon(species, 'rnb', { level: 50, pp: [10, 10, 10, 10], ...opts });
const act = (move: string, outcome: TurnAction['outcome'] = 'max'): TurnAction => ({ move, outcome, critical: false, manualDamage: 0, note: '' });

test('Trick Room toggles, lasts 5 turns and changes who moves first next turn', () => {
  const b = battle(mon('Slowpoke', { moves: ['Trick Room', 'Tackle'] }), mon('Zigzagoon', { moves: ['Tackle'] }));
  const r = resolveTurn(b, { player: act('Trick Room'), foe: act('Tackle', 'miss'), first: 'foe', remaining: {} });
  assert.equal(r.battle.trickRoom, true);
  assert.equal(r.battle.effectTurns?.trickRoom, 4);
  assert.ok(r.events.some((e) => e.text.includes('Trick Room: 5 turns')), JSON.stringify(r.events));
  const r2 = resolveTurn(r.battle, { player: act('Tackle', 'min'), foe: act('Tackle', 'min'), first: 'auto', remaining: {} });
  assert.match(r2.events[0].text, /^Slowpoke moves first · Trick Room/);
  assert.deepEqual(statusAction(r2.battle, 'player', 'Trick Room'), ['Trick Room ends · the order returns to normal']);
  assert.equal(r2.battle.trickRoom, false);
  assert.equal(r2.battle.effectTurns?.trickRoom, undefined);
});

test('Magic Room, Wonder Room and Gravity set their field flags and count down', () => {
  const b = battle(mon('Mew'), mon('Zigzagoon'));
  statusAction(b, 'player', 'Magic Room');
  statusAction(b, 'player', 'Wonder Room');
  assert.deepEqual(statusAction(b, 'player', 'Gravity'), ['Gravity: 5 turns · every Pokémon is grounded and moves are more accurate']);
  assert.deepEqual(statusAction(b, 'player', 'Gravity'), ['Gravity failed: it is already in effect']);
  assert.equal(b.magicRoom && b.wonderRoom && b.gravity, true);
  const r = resolveTurn(b, { player: act('Tackle', 'miss'), foe: act('Tackle', 'miss'), first: 'player', remaining: {} });
  assert.deepEqual([r.battle.effectTurns?.magicRoom, r.battle.effectTurns?.wonderRoom], [4, 4]);
});

test('terrain moves set the terrain; Terrain Extender makes it 8 turns; the timer names the new terrain', () => {
  const b = battle(mon('Mew', { moves: ['Grassy Terrain', 'Tackle'] }), mon('Zigzagoon', { moves: ['Tackle'] }));
  const r = resolveTurn(b, { player: act('Grassy Terrain'), foe: act('Tackle', 'miss'), first: 'player', remaining: {} });
  assert.equal(r.battle.terrain, 'Grassy');
  assert.ok(r.events.some((e) => e.text === 'Grassy Terrain: 5 → 4 turns.'), JSON.stringify(r.events));
  assert.deepEqual(statusAction(r.battle, 'player', 'Grassy Terrain'), ['Grassy Terrain failed: it is already in effect']);
  const ext = battle(mon('Mew', { item: 'Terrain Extender' }), mon('Zigzagoon'));
  assert.deepEqual(statusAction(ext, 'player', 'Psychic Terrain'), ['Psychic Terrain: 8 turns']);
});

test('stage swaps, splits, Speed Swap, Power Trick and Topsy-Turvy; changed stats end on switch-in', () => {
  const b = battle(mon('Mew'), mon('Snorlax'));
  b.team[0].boosts.atk = 2;
  b.foes[0].boosts.spa = -1;
  statusAction(b, 'player', 'Power Swap');
  assert.deepEqual([b.team[0].boosts.atk, b.team[0].boosts.spa, b.foes[0].boosts.atk, b.foes[0].boosts.spa], [0, -1, 2, 0]);
  assert.deepEqual(statusAction(b, 'player', 'Topsy-Turvy'), ["Snorlax's stat changes are reversed"]);
  assert.equal(b.foes[0].boosts.atk, -2);
  b.foes[0].boosts.atk = 0;
  assert.deepEqual(statusAction(b, 'player', 'Topsy-Turvy'), ['Topsy-Turvy failed: Snorlax has no stat changes']);

  const split = battle(mon('Shuckle'), mon('Snorlax'));
  const before = [split.team[0], split.foes[0]].map((m) => ({ ...(m.battleStats ?? {}) }));
  assert.deepEqual(before, [{}, {}]);
  statusAction(split, 'player', 'Power Split');
  assert.equal(split.team[0].battleStats!.atk, split.foes[0].battleStats!.atk);
  assert.equal(split.team[0].battleStats!.spa, split.foes[0].battleStats!.spa);
  statusAction(split, 'player', 'Speed Swap');
  assert.ok(split.team[0].battleStats!.spe > split.foes[0].battleStats!.spe, 'Shuckle takes Snorlax’s higher Speed');
  const back = switchEntry(switchEntry(split, 'player', 1).battle, 'player', 0).battle;
  assert.equal(back.team[0].battleStats, undefined);

  const trick = battle(mon('Shuckle'), mon('Zigzagoon'));
  statusAction(trick, 'player', 'Power Trick');
  assert.ok(trick.team[0].battleStats!.atk > trick.team[0].battleStats!.def);
});

test('Belly Drum costs half the max HP and maxes Attack; it fails at half HP or less', () => {
  const b = battle(mon('Azumarill'), mon('Zigzagoon'));
  const out = statusAction(b, 'player', 'Belly Drum')!;
  assert.match(out[0], /cuts its HP by \d+ .* Attack \+6/);
  assert.equal(b.team[0].boosts.atk, 6);
  assert.ok(Math.abs(b.team[0].hp - 50) < 1.5);
  assert.match(statusAction(b, 'player', 'Belly Drum')![0], /^Belly Drum failed/);
});

test('Trick and Switcheroo swap items, end a choice lock and respect Sticky Hold', () => {
  const b = battle(mon('Kadabra', { item: 'Choice Scarf', choiceMove: 'Psychic' }), mon('Snorlax', { item: 'Leftovers' }));
  assert.deepEqual(statusAction(b, 'player', 'Trick'), ['Kadabra gets Leftovers · Snorlax gets Choice Scarf']);
  assert.equal(b.team[0].choiceMove, undefined);
  const sticky = battle(mon('Kadabra', { item: 'Choice Scarf' }), mon('Gulpin', { ability: 'Sticky Hold', item: 'Black Sludge' }));
  assert.deepEqual(statusAction(sticky, 'player', 'Switcheroo'), ['Switcheroo failed: Sticky Hold']);
  const none = battle(mon('Kadabra'), mon('Zigzagoon'));
  assert.deepEqual(statusAction(none, 'player', 'Trick'), ['Trick failed: neither holds an item']);
  const mega = battle(mon('Kadabra', { item: 'Choice Scarf' }), mon('Blaziken', { item: 'Blazikenite' }));
  assert.deepEqual(statusAction(mega, 'player', 'Trick'), ["Trick failed: that item can't be swapped"]);
});

test('No Retreat raises every stat once and stops switching; Minimize and Charge describe their extra effect', () => {
  const b = battle(mon('Falinks', { moves: ['No Retreat', 'Tackle'] }), mon('Zigzagoon', { moves: ['Tackle'] }));
  const out = statusAction(b, 'player', 'No Retreat')!;
  assert.equal(out.length, 6);
  assert.equal(b.team[0].boosts.spe, 1);
  assert.match(statusAction(b, 'player', 'No Retreat')![0], /^No Retreat failed/);
  const r = resolveTurn(b, { player: { ...act('', 'switch'), switchIndex: 1 }, foe: act('Tackle', 'miss'), first: 'auto', remaining: {} });
  assert.equal(r.error, 'No Retreat keeps this Pokémon from switching out.');

  const small = battle(mon('Chansey'), mon('Zigzagoon'));
  const min = statusAction(small, 'player', 'Minimize')!;
  assert.equal(small.team[0].evasion, 2);
  assert.match(min[1], /double damage/);
  assert.deepEqual(statusAction(small, 'player', 'Defense Curl'), ["Chansey's Defense +1 (now +1)"]);
  assert.match(statusAction(small, 'player', 'Charge')![1], /next Electric move has double power/);
  assert.deepEqual(statusAction(small, 'player', 'Laser Focus'), ["Chansey's moves this turn and next turn are critical hits"]);
});

test('the AI counts Gravity, a repeated terrain, Belly Drum at +6 and a second No Retreat as failing', async () => {
  const { repeatEffectOptions } = await import('../src/aiPrediction');
  const b = battle(mon('Zigzagoon'), mon('Falinks', { noRetreat: true, moves: ['Belly Drum', 'No Retreat'] }));
  b.gravity = true;
  b.terrain = 'Misty';
  b.foes[0].boosts.atk = 6;
  const options = repeatEffectOptions(b);
  for (const move of ['Gravity', 'Misty Terrain', 'Belly Drum', 'No Retreat']) assert.ok(options['knownFailure:' + move], move);
});

test('Stockpile up to 3, Swallow heals by the count and gives back the stages; Nightmare needs a sleeping target', async () => {
  const { residualDamage } = await import('../src/battleEffects');
  const b = battle(mon('Swalot', { hp: 40 }), mon('Zigzagoon'));
  for (let i = 0; i < 3; i++) statusAction(b, 'player', 'Stockpile');
  assert.equal(statusAction(b, 'player', 'Stockpile')![0], 'Stockpile failed: it already has 3');
  assert.deepEqual([b.team[0].boosts.def, b.team[0].boosts.spd, b.team[0].stockpile?.count], [3, 3, 3]);
  const out = statusAction(b, 'player', 'Swallow')!;
  assert.match(out[0], /^Swallow: \+\d+ HP/);
  assert.ok(Math.abs(b.team[0].hp - 100) < 0.01);
  assert.deepEqual([b.team[0].boosts.def, b.team[0].boosts.spd, b.team[0].stockpile], [0, 0, undefined]);
  assert.deepEqual(statusAction(b, 'player', 'Swallow'), ['Swallow failed: nothing stockpiled']);

  const n = battle(mon('Gengar'), mon('Snorlax'));
  assert.deepEqual(statusAction(n, 'player', 'Nightmare'), ["Nightmare failed: Snorlax isn't asleep"]);
  n.foes[0].status = 'slp';
  n.foes[0].sleepTurnsRemaining = 3;
  assert.match(statusAction(n, 'player', 'Nightmare')![0], /has a nightmare/);
  assert.ok(residualDamage(n, 'foe').sources.some((s: { name: string }) => s.name === 'Nightmare'));
});
