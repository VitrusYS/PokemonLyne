import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeMon, pokemon, type Battle, type Mon } from '../src/engine';
import { statusAction } from '../src/statusActions';
import { switchEntry } from '../src/battleEffects';
import { repeatEffectOptions } from '../src/aiPrediction';
import { damage } from '../src/engine';
import { resolveTurn, type TurnAction } from '../src/turns';

const battle = (player: Mon, foe: Mon): Battle =>
  ({
    mode: 'rnb', turn: 1, team: [player, mon('Zigzagoon')], foes: [foe, mon('Poochyena')], box: [], active: 0, opponent: 0,
    weather: '', terrain: '', doubles: false, trickRoom: false, gravity: false,
    playerSide: {}, foeSide: {},
  }) as Battle;
const mon = (species: string, opts: Partial<Mon> = {}) =>
  makeMon(species, 'rnb', { level: 50, pp: [10, 10, 10, 10], ...opts });
const types = (b: Battle, m: Mon) => pokemon(m, b.mode).types;
const act = (move: string, outcome: TurnAction['outcome'] = 'max'): TurnAction => ({ move, outcome, critical: false, manualDamage: 0, note: '' });

test('Soak, Reflect Type and Conversion change types until a switch', () => {
  const b = battle(mon('Wingull'), mon('Geodude'));
  assert.deepEqual(statusAction(b, 'player', 'Soak'), ['Geodude becomes Water type']);
  assert.deepEqual(types(b, b.foes[0]), ['Water']);
  assert.deepEqual(statusAction(b, 'player', 'Soak'), ['Soak failed: Geodude is already pure Water']);
  assert.deepEqual(statusAction(b, 'player', 'Reflect Type'), ['Wingull becomes Water type']);
  const back = switchEntry(switchEntry(b, 'foe', 1).battle, 'foe', 0).battle;
  assert.deepEqual(types(back, back.foes[0]), ['Rock', 'Ground']);

  const c = battle(mon('Porygon', { moves: ['Thunderbolt', 'Conversion'] }), mon('Zigzagoon'));
  assert.deepEqual(statusAction(c, 'player', 'Conversion'), ['Porygon becomes Electric type']);
});

test('Worry Seed, Simple Beam, Gastro Acid, Entrainment, Role Play and Skill Swap; the ability comes back on switch-in', () => {
  const b = battle(mon('Sunkern'), mon('Snorlax', { ability: 'Thick Fat', status: 'slp', sleepTurnsRemaining: 2 }));
  assert.deepEqual(statusAction(b, 'player', 'Worry Seed'), ["Snorlax's ability becomes Insomnia · it wakes up"]);
  assert.equal(b.foes[0].status, '');
  assert.deepEqual(statusAction(b, 'player', 'Worry Seed'), ['Worry Seed failed: Insomnia']);
  const back = switchEntry(switchEntry(b, 'foe', 1).battle, 'foe', 0).battle;
  assert.equal(back.foes[0].ability, 'Thick Fat');
  assert.equal(back.foes[0].originalAbility, undefined);

  const truant = battle(mon('Sunkern'), mon('Slakoth', { ability: 'Truant' }));
  assert.deepEqual(statusAction(truant, 'player', 'Worry Seed'), ['Worry Seed failed: Truant']);
  assert.deepEqual(statusAction(truant, 'player', 'Simple Beam'), ["Slakoth's ability becomes Simple"]);

  const acid = battle(mon('Gulpin'), mon('Shedinja', { ability: 'Wonder Guard' }));
  assert.equal(damage(acid, 'player', 'Water Gun').max, 0);
  assert.deepEqual(statusAction(acid, 'player', 'Gastro Acid'), ["Shedinja's ability stops working"]);
  assert.equal(acid.foes[0].ability, 'No Ability');
  assert.ok(damage(acid, 'player', 'Water Gun').max > 0, 'Wonder Guard no longer blocks Water Gun');

  const swap = battle(mon('Kirlia', { ability: 'Synchronize' }), mon('Machop', { ability: 'Guts' }));
  assert.deepEqual(statusAction(swap, 'player', 'Skill Swap'), ['Kirlia gets Guts · Machop gets Synchronize']);
  assert.deepEqual(statusAction(swap, 'player', 'Role Play'), ['Kirlia copies Synchronize']);
  assert.deepEqual(statusAction(swap, 'player', 'Role Play'), ['Role Play failed']);
  assert.equal(switchEntry(switchEntry(swap, 'player', 1).battle, 'player', 0).battle.team[0].ability, 'Synchronize');
  const entrain = battle(mon('Kirlia', { ability: 'Synchronize' }), mon('Machop', { ability: 'Guts' }));
  assert.deepEqual(statusAction(entrain, 'player', 'Entrainment'), ["Machop's ability becomes Synchronize"]);
});

test('Psych Up, Defog, Spite and Venom Drench', () => {
  const b = battle(mon('Natu'), mon('Zigzagoon'));
  b.foes[0].boosts.atk = 2;
  b.foes[0].evasion = 1;
  statusAction(b, 'player', 'Psych Up');
  assert.equal(b.team[0].boosts.atk, 2);
  assert.equal(b.team[0].evasion, 1);

  const fog = battle(mon('Pidgey'), mon('Zigzagoon'));
  fog.foeSide = { isReflect: true, spikes: 2 };
  fog.playerSide = { isSR: true, isReflect: true };
  fog.terrain = 'Electric';
  fog.effectTurns = { 'foeSide.isReflect': 3, terrain: 2 };
  const out = statusAction(fog, 'player', 'Defog')!;
  assert.ok(out.includes('Defog clears Reflect, Stealth Rock, Spikes, Electric Terrain'), JSON.stringify(out));
  assert.equal(fog.foes[0].evasion, -1);
  assert.equal(fog.playerSide.isReflect, true, 'the user keeps its own screens');
  assert.equal(fog.foeSide.spikes, 0);
  assert.equal(fog.playerSide.isSR, false);
  assert.equal(fog.terrain, '');

  const spite = battle(mon('Misdreavus'), mon('Zigzagoon', { moves: ['Tackle', 'Growl'], pp: [6, 10], previousMove: 'Tackle' }));
  assert.deepEqual(statusAction(spite, 'player', 'Spite'), ["Zigzagoon's Tackle: −4 PP (2 left)"]);
  assert.deepEqual(statusAction(battle(mon('Misdreavus'), mon('Zigzagoon')), 'player', 'Spite'), ['Spite failed: no last move']);

  const drench = battle(mon('Skrelp'), mon('Zigzagoon'));
  assert.deepEqual(statusAction(drench, 'player', 'Venom Drench'), ["Venom Drench failed: Zigzagoon isn't poisoned"]);
  drench.foes[0].status = 'psn';
  assert.equal(statusAction(drench, 'player', 'Venom Drench')!.length, 3);
  assert.equal(drench.foes[0].boosts.spe, -1);
});

test('Foresight lets Normal moves hit a Ghost; Focus Energy, Recycle, Bestow, Heal Pulse and Splash', () => {
  const b = battle(mon('Zigzagoon', { moves: ['Tackle', 'Foresight'] }), mon('Duskull', { moves: ['Astonish'] }));
  assert.equal(damage(b, 'player', 'Tackle').max, 0);
  statusAction(b, 'player', 'Foresight');
  assert.ok(damage(b, 'player', 'Tackle').max > 0);

  const pump = battle(mon('Zigzagoon'), mon('Machop'));
  assert.match(statusAction(pump, 'foe', 'Focus Energy')![0], /critical hits much more likely/);
  assert.deepEqual(statusAction(pump, 'foe', 'Focus Energy'), ['Focus Energy failed: already pumped']);
  assert.ok(repeatEffectOptions(pump)['knownFailure:Focus Energy']);

  const recycle = battle(mon('Munchlax', { item: '', previousItem: 'Sitrus Berry' }), mon('Zigzagoon'));
  assert.deepEqual(statusAction(recycle, 'player', 'Recycle'), ['Munchlax gets its Sitrus Berry back']);
  assert.deepEqual(statusAction(recycle, 'player', 'Bestow'), ['Zigzagoon receives Sitrus Berry']);
  assert.equal(recycle.team[0].item, '');

  const pulse = battle(mon('Wingull'), mon('Zigzagoon', { hp: 20 }));
  assert.match(statusAction(pulse, 'player', 'Heal Pulse')![0], /^Heal Pulse on Zigzagoon: \+\d+ HP/);

  const r = resolveTurn(battle(mon('Magikarp', { moves: ['Splash'] }), mon('Zigzagoon', { moves: ['Tackle'] })), {
    player: act('Splash'), foe: act('Tackle', 'miss'), first: 'player', remaining: {},
  });
  assert.ok(r.events.some((e) => e.text === 'Magikarp uses Splash · nothing happens.'), JSON.stringify(r.events));
});
