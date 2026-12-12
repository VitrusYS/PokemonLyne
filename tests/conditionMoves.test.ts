import { test } from 'node:test';
import assert from 'node:assert/strict';
import { damage, makeMon, type Battle, type Mon } from '../src/engine';
import { statusAction } from '../src/statusActions';
import { grounded, switchEntry } from '../src/battleEffects';
import { resolveEndTurn } from '../src/endTurn';
import { resolveTurn, type TurnAction } from '../src/turns';
import { automaticAIOptions, repeatEffectOptions } from '../src/aiPrediction';

const battle = (player: Mon, foe: Mon): Battle =>
  ({
    mode: 'rnb', turn: 1, team: [player, mon('Zigzagoon')], foes: [foe, mon('Poochyena')], box: [], active: 0, opponent: 0,
    weather: '', terrain: '', doubles: false, trickRoom: false, gravity: false,
    playerSide: {}, foeSide: {},
  }) as Battle;
const mon = (species: string, opts: Partial<Mon> = {}) =>
  makeMon(species, 'rnb', { level: 50, pp: [10, 10, 10, 10], ...opts });
const act = (move: string, outcome: TurnAction['outcome'] = 'max', critical = false): TurnAction => ({ move, outcome, critical, manualDamage: 0, note: '' });
const end = (b: Battle) => resolveEndTurn(b);

test('Magnet Rise lifts the user for 5 turns: Ground moves miss, Spikes and terrain skip it', () => {
  const b = battle(mon('Diglett', { moves: ['Earthquake'] }), mon('Magnemite'));
  assert.ok(damage(b, 'player', 'Earthquake').max > 0);
  assert.deepEqual(statusAction(b, 'foe', 'Magnet Rise'), ['Magnemite floats for 5 turns: Ground moves miss it']);
  assert.deepEqual(statusAction(b, 'foe', 'Magnet Rise'), ['Magnet Rise failed: Magnemite is already floating']);
  const eq = damage(b, 'player', 'Earthquake');
  assert.equal(eq.max, 0);
  assert.match(eq.note!, /Magnet Rise/);
  assert.equal(damage(b, 'player', 'Thousand Arrows').max > 0, true, 'Thousand Arrows still hits');
  assert.equal(grounded(b, b.foes[0]), false);
  assert.equal(automaticAIOptions(b).magnetRiseAiOpt, true);

  let next = b;
  for (let i = 0; i < 4; i++) next = end(next).battle;
  assert.equal(next.foes[0].magnetRiseTurnsRemaining, 1);
  const last = end(next);
  assert.ok(last.events.some((e) => e.text === 'Magnemite · Magnet Rise expired.'), JSON.stringify(last.events));
  assert.ok(damage(last.battle, 'player', 'Earthquake').max > 0);

  const gravity = battle(mon('Diglett'), mon('Magnemite'));
  gravity.gravity = true;
  assert.deepEqual(statusAction(gravity, 'foe', 'Magnet Rise'), ['Magnet Rise failed: Gravity']);
  const rooted = battle(mon('Diglett'), mon('Magnemite', { ingrained: true }));
  assert.deepEqual(statusAction(rooted, 'foe', 'Magnet Rise'), ['Magnet Rise failed: Magnemite is rooted']);
});

test('Gravity or an Iron Ball pulls a floating Pokémon down; switching out ends Magnet Rise', () => {
  const b = battle(mon('Diglett'), mon('Magnemite', { magnetRiseTurnsRemaining: 3 }));
  b.gravity = true;
  assert.ok(damage(b, 'player', 'Earthquake').max > 0);
  const ball = battle(mon('Diglett'), mon('Magnemite', { magnetRiseTurnsRemaining: 3, item: 'Iron Ball' }));
  assert.ok(damage(ball, 'player', 'Earthquake').max > 0);
  const back = switchEntry(switchEntry(battle(mon('Diglett'), mon('Magnemite', { magnetRiseTurnsRemaining: 3 })), 'foe', 1).battle, 'foe', 0).battle;
  assert.equal(back.foes[0].magnetRiseTurnsRemaining, undefined);
});

test('Telekinesis lifts the target for 3 turns and fails on the Diglett line', () => {
  const b = battle(mon('Abra'), mon('Geodude'));
  assert.deepEqual(statusAction(b, 'player', 'Telekinesis'), ['Geodude is lifted for 3 turns: Ground moves miss it, other moves always hit it']);
  assert.equal(damage(b, 'player', 'Mud-Slap').max, 0);
  assert.deepEqual(statusAction(battle(mon('Abra'), mon('Dugtrio')), 'player', 'Telekinesis'), ['Telekinesis failed']);
});

test('Embargo stops the target from using its item for 5 turns', () => {
  const b = battle(mon('Murkrow'), mon('Zigzagoon', { item: 'Leftovers', hp: 50 }));
  assert.deepEqual(statusAction(b, 'player', 'Embargo'), ["Zigzagoon can't use its held item for 5 turns"]);
  assert.equal(b.foes[0].itemSuppressed, true);
  assert.deepEqual(statusAction(b, 'player', 'Embargo'), ['Embargo failed: Zigzagoon is already under Embargo']);
  const r = end(b);
  assert.ok(!r.events.some((e) => e.text.includes('Leftovers')), 'no Leftovers under Embargo');
  let next = r.battle;
  for (let i = 0; i < 4; i++) next = end(next).battle;
  assert.ok(!next.foes[0].embargoTurnsRemaining);
  assert.equal(next.foes[0].itemSuppressed, undefined);
  assert.ok(end(next).events.some((e) => e.text.includes('Leftovers')), 'Leftovers works again');
});

test('Tar Shot lowers Speed once and doubles Fire damage until a switch', () => {
  const b = battle(mon('Charmander', { moves: ['Ember'] }), mon('Zigzagoon'));
  const before = damage(b, 'player', 'Ember');
  assert.deepEqual(statusAction(b, 'player', 'Tar Shot'), ["Zigzagoon's Speed -1 (now -1)", 'Zigzagoon is covered in tar: Fire moves hit it twice as hard']);
  assert.deepEqual(statusAction(b, 'player', 'Tar Shot'), ["Zigzagoon's Speed -1 (now -2)"]);
  const after = damage(b, 'player', 'Ember');
  assert.ok(after.max >= before.max * 2 - 1 && after.max <= before.max * 2, `${before.max} → ${after.max}`);
  assert.equal(after.rolls.length, before.rolls.length);
  assert.match(after.note!, /Tar Shot doubles Fire damage/);
  assert.equal(after.ko, '');
  assert.equal(damage(b, 'player', 'Scratch').note, undefined);
  const back = switchEntry(switchEntry(b, 'foe', 1).battle, 'foe', 0).battle;
  assert.equal(damage(back, 'player', 'Ember').max, before.max);
});

test("Forest's Curse and Trick-or-Treat add a third type that changes damage", () => {
  const b = battle(mon('Trevenant'), mon('Pidgey'));
  const ember = damage(b, 'foe', 'Ember').max;
  assert.deepEqual(statusAction(b, 'player', "Forest's Curse"), ['Pidgey gains the Grass type']);
  assert.deepEqual(b.foes[0].currentTypes, ['Normal', 'Flying', 'Grass']);
  assert.deepEqual(statusAction(b, 'player', "Forest's Curse"), ["Forest's Curse failed: Pidgey is already Grass type"]);
  const swap = battle(mon('Charmander'), mon('Pidgey'));
  const fire = damage(swap, 'player', 'Ember').max;
  statusAction(swap, 'player', "Forest's Curse");
  assert.ok(damage(swap, 'player', 'Ember').max >= fire * 2 - 1, 'Grass takes double Fire damage');
  assert.ok(ember > 0);

  const ghost = battle(mon('Zigzagoon'), mon('Pidgey'));
  statusAction(ghost, 'foe', 'Trick-or-Treat');
  assert.deepEqual(ghost.team[0].currentTypes, ['Normal', 'Ghost']);
  assert.equal(damage(ghost, 'foe', 'Tackle').max, 0, 'Normal moves miss the added Ghost type');
  const three = battle(mon('Pidgey'), mon('Zigzagoon'));
  statusAction(three, 'foe', 'Trick-or-Treat');
  assert.deepEqual(three.team[0].currentTypes, ['Normal', 'Flying', 'Ghost']);
  assert.equal(damage(three, 'foe', 'Tackle').max, 0);
  three.foes[0].ability = 'Scrappy';
  assert.ok(damage(three, 'foe', 'Tackle').max > 0, 'Scrappy hits the added Ghost type');
  // A new added type replaces the old one.
  statusAction(three, 'foe', "Forest's Curse");
  assert.deepEqual(three.team[0].currentTypes, ['Normal', 'Flying', 'Grass']);
});

test('Octolock traps the target and lowers Defense and Sp. Def at the end of each turn', () => {
  const b = battle(mon('Octillery'), mon('Zigzagoon', { moves: ['Tackle'] }));
  assert.deepEqual(statusAction(b, 'player', 'Octolock'), ["Zigzagoon can't switch out while Octillery stays in · Defense and Sp. Def −1 each turn"]);
  assert.deepEqual(statusAction(b, 'player', 'Octolock'), ['Octolock failed: Zigzagoon is already locked']);
  const r = end(b);
  assert.deepEqual([r.battle.foes[0].boosts.def, r.battle.foes[0].boosts.spd], [-1, -1]);
  assert.ok(r.events.some((e) => e.text === "Zigzagoon's Defense -1 (now -1) · Octolock."), JSON.stringify(r.events));
  const trapped = resolveTurn(r.battle, { player: act('Tackle', 'miss'), foe: { ...act('', 'switch'), switchIndex: 1 }, first: 'auto', remaining: {} });
  assert.match(trapped.error ?? '', /can't escape/);
  const freed = switchEntry(r.battle, 'player', 1).battle;
  assert.equal(freed.foes[0].octolocked, undefined);
  assert.equal(end(freed).battle.foes[0].boosts.def, -1, 'no more drops once the user left');
  const clear = battle(mon('Octillery'), mon('Beldum', { ability: 'Clear Body' }));
  statusAction(clear, 'player', 'Octolock');
  assert.ok(end(clear).events.some((e) => e.text.includes("isn't lowered (Clear Body)")));
  assert.deepEqual(statusAction(battle(mon('Octillery'), mon('Gastly')), 'player', 'Octolock'), ["Octolock failed: Ghost types can't be trapped"]);
});

test('Lucky Chant stops critical hits against its side for 5 turns', () => {
  const b = battle(mon('Clefairy', { moves: ['Lucky Chant'] }), mon('Zigzagoon', { moves: ['Tackle'] }));
  const crit = damage(b, 'foe', 'Tackle', true).max;
  const r = resolveTurn(b, { player: act('Lucky Chant'), foe: act('Tackle', 'max', true), first: 'player', remaining: {} });
  assert.equal(r.battle.playerSide.isLuckyChant, true);
  assert.equal(r.battle.effectTurns?.['playerSide.isLuckyChant'], 4);
  assert.ok(r.events.some((e) => e.text === "Zigzagoon's Tackle can't be a critical hit: Lucky Chant."), JSON.stringify(r.events));
  assert.ok(damage(r.battle, 'foe', 'Tackle', true).max < crit);
  assert.deepEqual(statusAction(r.battle, 'player', 'Lucky Chant'), ['Lucky Chant failed: it is already in effect']);
});

test('Stuff Cheeks eats the berry, then raises Defense by 2; it fails without a berry', () => {
  const b = battle(mon('Skwovet', { item: 'Sitrus Berry', hp: 50, ability: 'Cheek Pouch' }), mon('Zigzagoon'));
  const out = statusAction(b, 'player', 'Stuff Cheeks')!;
  assert.match(out[0], /^Skwovet eats its Sitrus Berry · Sitrus Berry: \+\d+ HP .* · Cheek Pouch: \+\d+ HP/);
  assert.equal(out[1], "Skwovet's Defense +2 (now +2)");
  assert.equal(b.team[0].item, '');
  assert.equal(b.team[0].previousItem, 'Sitrus Berry');
  assert.deepEqual(statusAction(b, 'player', 'Stuff Cheeks'), ['Stuff Cheeks failed: Skwovet has no berry']);
  const unnerved = battle(mon('Skwovet', { item: 'Oran Berry' }), mon('Meowth', { ability: 'Unnerve' }));
  assert.deepEqual(statusAction(unnerved, 'player', 'Stuff Cheeks'), ['Stuff Cheeks failed: Unnerve']);
  const ganlon = battle(mon('Skwovet', { item: 'Ganlon Berry', ability: 'Ripen' }), mon('Zigzagoon'));
  assert.deepEqual(statusAction(ganlon, 'player', 'Stuff Cheeks'), [
    "Skwovet eats its Ganlon Berry · Ganlon Berry: Skwovet's Defense +2 (now +2)",
    "Skwovet's Defense +2 (now +4)",
  ]);
});

test('Teatime makes both Pokémon eat their berries: cures, flavor confusion and stat berries', () => {
  const b = battle(
    mon('Zigzagoon', { item: 'Lum Berry', status: 'par' }),
    mon('Poochyena', { item: 'Figy Berry', nature: 'Modest', hp: 40 }),
  );
  const out = statusAction(b, 'player', 'Teatime')!;
  assert.equal(out[0], 'Zigzagoon eats its Lum Berry · Lum Berry cures it');
  assert.match(out[1], /^Poochyena eats its Figy Berry · Figy Berry: \+\d+ HP .* · it dislikes the flavor · Poochyena: confused$/);
  assert.equal(b.team[0].status, '');
  assert.equal(b.foes[0].confusionTurnsElapsed, 0);
  assert.deepEqual(statusAction(b, 'player', 'Teatime'), ['Teatime failed: nobody holds a berry']);
});

test('the AI counts Embargo, Telekinesis, Octolock, Lucky Chant and a berry-less Stuff Cheeks as failing', () => {
  const b = battle(mon('Zigzagoon', { embargoTurnsRemaining: 2, telekinesisTurnsRemaining: 2, octolocked: true }), mon('Skwovet', { moves: ['Stuff Cheeks'] }));
  b.foeSide.isLuckyChant = true;
  const options = repeatEffectOptions(b);
  for (const move of ['Embargo', 'Telekinesis', 'Octolock', 'Lucky Chant', 'Stuff Cheeks']) assert.ok(options['knownFailure:' + move], move);
  b.foes[0].item = 'Oran Berry';
  assert.equal(repeatEffectOptions(b)['knownFailure:Stuff Cheeks'], undefined);
});
