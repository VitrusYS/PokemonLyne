import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeMon, moveRestriction, type Battle, type Mon } from '../src/engine';
import { switchEntry } from '../src/battleEffects';
import { resolveTurn, type TurnAction } from '../src/turns';

const battle = (player: Mon, foe: Mon): Battle =>
  ({
    mode: 'rnb', turn: 1, team: [player, mon('Zigzagoon')], foes: [foe], box: [], active: 0, opponent: 0,
    weather: '', terrain: '', doubles: false, trickRoom: false, gravity: false,
    playerSide: {}, foeSide: {},
  }) as Battle;
const mon = (species: string, opts: Partial<Mon> = {}) =>
  makeMon(species, 'rnb', { level: 50, pp: [10, 10, 10, 10], ...opts });
const act = (move: string, outcome: TurnAction['outcome'] = 'min'): TurnAction => ({ move, outcome, critical: false, manualDamage: 0, note: '' });
const turn = (b: Battle, player: TurnAction, foe: TurnAction) => resolveTurn(b, { player, foe, first: 'player', remaining: {} });

test('a Choice item locks its holder into the first move it uses', () => {
  const b = battle(mon('Machop', { item: 'Choice Band', moves: ['Karate Chop', 'Rock Smash'] }), mon('Snorlax', { moves: ['Splash'] }));
  const r = turn(b, act('Karate Chop'), act('Splash'));
  assert.equal(r.battle.team[0].choiceMove, 'Karate Chop');
  assert.equal(moveRestriction(r.battle.team[0], 'rnb', 'Rock Smash'), 'Choice lock');
  assert.equal(moveRestriction(r.battle.team[0], 'rnb', 'Karate Chop'), undefined);
  const r2 = resolveTurn(r.battle, { player: act('Rock Smash'), foe: act('Splash'), first: 'player', remaining: {} });
  assert.ok('error' in r2 || r2.warnings?.length || r2.events.some((e) => /Choice/.test(e.text)), JSON.stringify(r2));
});

test('a missed move still locks; a Pokémon that could not move is not locked', () => {
  const missed = turn(battle(mon('Machop', { item: 'Choice Scarf', moves: ['Karate Chop'] }), mon('Snorlax', { moves: ['Splash'] })), act('Karate Chop', 'miss'), act('Splash'));
  assert.equal(missed.battle.team[0].choiceMove, 'Karate Chop');
  const asleep = battle(mon('Machop', { item: 'Choice Scarf', moves: ['Karate Chop'], status: 'slp', sleepTurnsRemaining: 3 }), mon('Snorlax', { moves: ['Splash'] }));
  assert.equal(turn(asleep, act('Karate Chop'), act('Splash')).battle.team[0].choiceMove, undefined);
});

test('Gorilla Tactics locks like a Choice item; Klutz and Embargo free the holder', () => {
  const gorilla = turn(battle(mon('Machop', { ability: 'Gorilla Tactics', moves: ['Karate Chop', 'Rock Smash'] }), mon('Snorlax', { moves: ['Splash'] })), act('Karate Chop'), act('Splash'));
  assert.equal(gorilla.battle.team[0].choiceMove, 'Karate Chop');
  assert.equal(moveRestriction(gorilla.battle.team[0], 'rnb', 'Rock Smash'), 'Choice lock');
  const klutz = turn(battle(mon('Lopunny', { ability: 'Klutz', item: 'Choice Band', moves: ['Pound', 'Quick Attack'] }), mon('Snorlax', { moves: ['Splash'] })), act('Pound'), act('Splash'));
  assert.equal(klutz.battle.team[0].choiceMove, undefined);
  const embargoed = mon('Machop', { item: 'Choice Band', choiceMove: 'Karate Chop', embargoTurnsRemaining: 3 });
  assert.equal(moveRestriction(embargoed, 'rnb', 'Rock Smash'), undefined);
});

test('the lock ends when the holder switches out', () => {
  const b = battle(mon('Machop', { item: 'Choice Band', moves: ['Karate Chop'], choiceMove: 'Karate Chop' }), mon('Snorlax'));
  const out = switchEntry(b, 'player', 1).battle;
  const back = switchEntry(out, 'player', 0).battle;
  assert.equal(back.team[0].choiceMove, undefined);
});

test('an Assault Vest holder cannot use status moves, so the AI odds leave them out', () => {
  const vest = mon('Snorlax', { item: 'Assault Vest', moves: ['Body Slam', 'Yawn'] });
  assert.equal(moveRestriction(vest, 'rnb', 'Yawn'), 'Assault Vest');
  assert.equal(moveRestriction(vest, 'rnb', 'Body Slam'), undefined);
  assert.equal(moveRestriction({ ...vest, ability: 'Klutz' }, 'rnb', 'Yawn'), undefined);
});
