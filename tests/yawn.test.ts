import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeMon, type Battle, type Mon } from '../src/engine';
import { statusAction } from '../src/statusActions';
import { resolveEndTurn } from '../src/endTurn';
import { switchEntry } from '../src/battleEffects';
import { repeatEffectOptions } from '../src/aiPrediction';
import { advanceTurn, resolveTurn, type TurnAction } from '../src/turns';

const battle = (player: Mon, foe: Mon): Battle =>
  ({
    mode: 'rnb', turn: 1, team: [player, mon('Zigzagoon')], foes: [foe], box: [], active: 0, opponent: 0,
    weather: '', terrain: '', doubles: false, trickRoom: false, gravity: false,
    playerSide: {}, foeSide: {},
  }) as Battle;
const mon = (species: string, opts: Partial<Mon> = {}) =>
  makeMon(species, 'rnb', { level: 50, pp: [10, 10, 10, 10], ...opts });

test('Yawn makes the target drowsy; it falls asleep at the end of the next turn', () => {
  const b = battle(mon('Slowpoke'), mon('Zigzagoon'));
  assert.deepEqual(statusAction(b, 'player', 'Yawn'), ['Zigzagoon: drowsy, falls asleep at the end of next turn']);
  assert.equal(b.foes[0].yawnTurnsRemaining, 2);
  assert.deepEqual(statusAction(b, 'player', 'Yawn'), ['Yawn failed: already drowsy']);

  const first = resolveEndTurn(b);
  assert.equal(first.battle.foes[0].status, '');
  assert.equal(first.battle.foes[0].yawnTurnsRemaining, 1);
  const second = resolveEndTurn(first.battle);
  assert.equal(second.battle.foes[0].status, 'slp');
  assert.equal(second.battle.foes[0].yawnTurnsRemaining, undefined);
  assert.equal(second.battle.foes[0].sleepTurnsElapsed, 0);
  assert.ok(second.events.some((e) => /^Zigzagoon: .*sleep.* · Yawn\.$/i.test(e.text)), JSON.stringify(second.events));
});

test('Yawn fails on Pokémon that cannot fall asleep', () => {
  const statused = battle(mon('Slowpoke'), mon('Zigzagoon', { status: 'par' }));
  assert.deepEqual(statusAction(statused, 'player', 'Yawn'), ['Yawn failed: it already has a status']);
  const insomnia = battle(mon('Slowpoke'), mon('Hoothoot', { ability: 'Insomnia' }));
  assert.deepEqual(statusAction(insomnia, 'player', 'Yawn'), ['Yawn failed: Insomnia']);
  const guarded = battle(mon('Slowpoke'), mon('Zigzagoon'));
  guarded.foeSide = { isSafeguard: true } as Battle['foeSide'];
  assert.deepEqual(statusAction(guarded, 'player', 'Yawn'), ['Yawn failed: Safeguard']);
});

test('a status before the drowsy turn ends means no sleep; switching out clears it', () => {
  const b = battle(mon('Slowpoke'), mon('Zigzagoon'));
  statusAction(b, 'player', 'Yawn');
  b.foes[0].yawnTurnsRemaining = 1;
  b.foes[0].status = 'brn';
  const end = resolveEndTurn(b);
  assert.equal(end.battle.foes[0].status, 'brn');
  assert.ok(end.events.some((e) => e.text.includes("Yawn: doesn't fall asleep (it already has a status)")), JSON.stringify(end.events));

  const sw = battle(mon('Zigzagoon'), mon('Slowpoke'));
  statusAction(sw, 'foe', 'Yawn');
  assert.equal(sw.team[0].yawnTurnsRemaining, 2);
  // Volatile effects are cleared when the Pokémon comes back in.
  const out = switchEntry(switchEntry(sw, 'player', 1).battle, 'player', 0).battle;
  assert.equal(out.team[0].yawnTurnsRemaining, undefined);
});

test('the enemy AI counts Yawn as failing on a drowsy or statused target', () => {
  const b = battle(mon('Zigzagoon'), mon('Slowpoke', { moves: ['Yawn', 'Water Gun', '', ''] }));
  b.team[0].yawnTurnsRemaining = 1;
  assert.equal(repeatEffectOptions(b)['knownFailure:Yawn'], true);
});

test('a planned Yawn turn: the target sleeps at the end of the following turn', () => {
  const b = battle(mon('Slowpoke', { moves: ['Yawn', 'Water Gun', '', ''] }), mon('Zigzagoon', { moves: ['Tackle', 'Growl', '', ''] }));
  const act = (move: string) => ({ move, outcome: 'min', critical: false, manualDamage: 0, note: '' }) as TurnAction;
  const one = resolveTurn(b, { player: act('Yawn'), foe: act('Growl'), first: 'player', remaining: {} });
  assert.ok(!one.error, one.error);
  assert.equal(one.battle.foes[0].status, '');
  assert.equal(one.battle.foes[0].yawnTurnsRemaining, 1);
  const two = resolveTurn(advanceTurn(one.battle), { player: act('Water Gun'), foe: act('Tackle'), first: 'player', remaining: {} });
  assert.ok(!two.error, two.error);
  assert.equal(two.battle.foes[0].status, 'slp');
});

test('nobody falls asleep during an Uproar', () => {
  const b = battle(mon('Slowpoke'), mon('Zigzagoon', { volatileStatus: 0x20 }));
  assert.deepEqual(statusAction(b, 'player', 'Yawn'), ['Yawn failed: an Uproar is going on']);
  assert.deepEqual(statusAction(b, 'player', 'Hypnosis'), ['Status failed: an Uproar is going on']);
});

test('the enemy AI counts sleep moves as failing during an Uproar', () => {
  const b = battle(mon('Zigzagoon', { volatileStatus: 0x10 }), mon('Slowpoke', { moves: ['Yawn', 'Hypnosis', '', ''] }));
  const flags = repeatEffectOptions(b);
  assert.equal(flags['knownFailure:Hypnosis'], true);
  assert.equal(flags['knownFailure:Yawn'], true);
});
