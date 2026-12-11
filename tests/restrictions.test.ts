import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeMon, moveRestriction, type Battle, type Mon } from '../src/engine';
import { statusAction } from '../src/statusActions';
import { resolveEndTurn } from '../src/endTurn';
import { advanceTurn, resolveTurn, type TurnAction } from '../src/turns';

const battle = (player: Mon, foe: Mon): Battle =>
  ({
    mode: 'rnb', turn: 1, team: [player], foes: [foe], box: [], active: 0, opponent: 0,
    weather: '', terrain: '', doubles: false, trickRoom: false, gravity: false,
    playerSide: {}, foeSide: {},
  }) as Battle;
const mon = (species: string, opts: Partial<Mon> = {}) =>
  makeMon(species, 'rnb', { level: 50, pp: [10, 10, 10, 10], ...opts });
const act = (move: string) => ({ move, outcome: 'min', critical: false, manualDamage: 0, note: '' }) as TurnAction;

test('Taunt lasts 3 actions: timer 3 before the target moves, 4 after', () => {
  const b = battle(mon('Sableye'), mon('Zigzagoon'));
  assert.deepEqual(statusAction(b, 'player', 'Taunt'), ['Zigzagoon: taunted for 3 turns']);
  assert.equal(b.foes[0].tauntTurnsRemaining, 3);
  assert.deepEqual(statusAction(b, 'player', 'Taunt'), ['Taunt failed: already taunted']);

  const late = battle(mon('Sableye'), mon('Zigzagoon'));
  statusAction(late, 'player', 'Taunt', false, true);
  assert.equal(late.foes[0].tauntTurnsRemaining, 4);

  assert.deepEqual(statusAction(battle(mon('Sableye'), mon('Slowpoke', { ability: 'Oblivious' })), 'player', 'Taunt'), [
    'Taunt failed: Oblivious',
  ]);
  const herb = battle(mon('Sableye'), mon('Zigzagoon', { item: 'Mental Herb' }));
  assert.deepEqual(statusAction(herb, 'player', 'Taunt'), ['Zigzagoon: taunted for 3 turns · Mental Herb cures it']);
  assert.equal(herb.foes[0].tauntTurnsRemaining, undefined);
});

test('Encore and Disable need a last move with PP', () => {
  const none = battle(mon('Wynaut'), mon('Zigzagoon'));
  assert.deepEqual(statusAction(none, 'player', 'Encore'), ['Encore failed: no last move to target']);
  assert.deepEqual(statusAction(none, 'player', 'Disable'), ['Disable failed: no last move to target']);

  const b = battle(mon('Wynaut'), mon('Zigzagoon', { moves: ['Tackle', 'Growl', '', ''], previousMove: 'Growl' }));
  assert.deepEqual(statusAction(b, 'player', 'Encore'), ['Zigzagoon: must use Growl']);
  assert.equal(b.foes[0].encoreTurnsRemaining, 3);
  assert.equal(b.foes[0].encoreMove, 'Growl');
  assert.deepEqual(statusAction(b, 'player', 'Encore'), ['Encore failed: already encored']);
  assert.deepEqual(statusAction(b, 'player', 'Disable'), ['Zigzagoon: Growl disabled']);
  assert.equal(b.foes[0].disableTurnsRemaining, 4);
  assert.deepEqual(statusAction(b, 'player', 'Disable'), ['Disable failed: a move is already disabled']);

  const empty = battle(mon('Wynaut'), mon('Zigzagoon', { moves: ['Tackle', '', '', ''], previousMove: 'Tackle', pp: [0, 0, 0, 0] }));
  assert.deepEqual(statusAction(empty, 'player', 'Encore'), ['Encore failed: Tackle has no PP left']);
  const encoreOnly = battle(mon('Wynaut'), mon('Wynaut', { moves: ['Encore', '', '', ''], previousMove: 'Encore' }));
  assert.deepEqual(statusAction(encoreOnly, 'player', 'Encore'), ["Encore failed: Encore can't be encored"]);
});

test('a Taunt before the target moves stops its status move this turn; the timer runs out after 3 turns', () => {
  const b = battle(mon('Sableye', { moves: ['Taunt', 'Scratch', '', ''] }), mon('Zigzagoon', { moves: ['Growl', 'Tackle', '', ''] }));
  const r = resolveTurn(b, { player: act('Taunt'), foe: act('Growl'), first: 'player', remaining: {} });
  assert.ok(!r.error, r.error);
  assert.ok(r.events.some((e) => e.text === 'Zigzagoon cannot use Growl: taunted; no PP spent.'), JSON.stringify(r.events));
  assert.equal(r.battle.foes[0].boosts.atk, 0);
  assert.equal(r.battle.foes[0].tauntTurnsRemaining, 2);
  let next = r.battle;
  for (let i = 0; i < 2; i++) {
    const t = resolveTurn(advanceTurn(next), { player: act('Scratch'), foe: act('Tackle'), first: 'player', remaining: {} });
    assert.ok(!t.error, t.error);
    next = t.battle;
  }
  assert.ok(!next.foes[0].tauntTurnsRemaining);
});

test('an Encore before the target moves switches its move to the encored one', () => {
  const b = battle(
    mon('Wynaut', { moves: ['Encore', '', '', ''] }),
    mon('Zigzagoon', { moves: ['Growl', 'Tackle', '', ''], previousMove: 'Growl' }),
  );
  const r = resolveTurn(b, { player: act('Encore'), foe: act('Tackle'), first: 'player', remaining: {} });
  assert.ok(!r.error, r.error);
  assert.ok(r.events.some((e) => e.text === 'Zigzagoon is encored: it uses Growl instead of Tackle.'));
  assert.equal(r.battle.team[0].boosts.atk, -1);
});

test('a Disable before the target moves stops that move', () => {
  const b = battle(
    mon('Wynaut', { moves: ['Disable', '', '', ''] }),
    mon('Zigzagoon', { moves: ['Tackle', 'Growl', '', ''], previousMove: 'Tackle' }),
  );
  const r = resolveTurn(b, { player: act('Disable'), foe: act('Tackle'), first: 'player', remaining: {} });
  assert.ok(!r.error, r.error);
  assert.ok(r.events.some((e) => e.text === 'Zigzagoon cannot use Tackle: it is disabled; no PP spent.'));
  assert.equal(r.battle.team[0].hp, 100);
});

test('Torment blocks repeating the last move until the target switches out', () => {
  const b = battle(mon('Sableye'), mon('Zigzagoon', { moves: ['Tackle', 'Growl', '', ''], previousMove: 'Tackle' }));
  assert.deepEqual(statusAction(b, 'player', 'Torment'), ["Zigzagoon: tormented, can't use a move twice in a row"]);
  assert.equal(b.foes[0].tormented, true);
  assert.deepEqual(statusAction(b, 'player', 'Torment'), ['Torment failed: already tormented']);
  const fresh = battle(mon('Sableye'), mon('Zigzagoon'));
  assert.deepEqual(statusAction(fresh, 'player', 'Torment'), ["Zigzagoon: tormented, can't use a move twice in a row"]);
  const herb = battle(mon('Sableye'), mon('Zigzagoon', { item: 'Mental Herb' }));
  assert.deepEqual(statusAction(herb, 'player', 'Torment'), ["Zigzagoon: tormented, can't use a move twice in a row · Mental Herb cures it"]);
  assert.equal(herb.foes[0].tormented, undefined);
});

test('a Torment before the target moves stops a repeat of its last move this turn; other moves still work', () => {
  const start = () =>
    battle(mon('Sableye', { moves: ['Torment', 'Scratch', '', ''] }), mon('Zigzagoon', { moves: ['Growl', 'Tackle', '', ''], previousMove: 'Growl' }));
  const r = resolveTurn(start(), { player: act('Torment'), foe: act('Growl'), first: 'player', remaining: {} });
  assert.ok(!r.error, r.error);
  assert.ok(r.events.some((e) => e.text === 'Zigzagoon cannot use Growl: tormented, it used it last turn; no PP spent.'), JSON.stringify(r.events));
  assert.equal(r.battle.foes[0].boosts.atk, 0);

  const other = resolveTurn(start(), { player: act('Torment'), foe: act('Tackle'), first: 'player', remaining: {} });
  assert.ok(!other.error, other.error);
  assert.equal(other.battle.foes[0].previousMove, 'Tackle');
  assert.equal(other.battle.foes[0].tormented, true);
  // Next turn Tackle is the repeat and is refused when chosen.
  const next = resolveTurn(other.battle, { player: act('Scratch'), foe: act('Tackle'), first: 'player', remaining: {} });
  assert.match(next.error ?? '', /cannot use Tackle: Tormented/);
});

test('Heal Block: no healing moves, berries or Leftovers for 5 turns', () => {
  const b = battle(mon('Sableye'), mon('Zigzagoon', { moves: ['Recover', 'Giga Drain', 'Tackle', ''], item: 'Leftovers', hp: 40 }));
  assert.deepEqual(statusAction(b, 'player', 'Heal Block'), ["Zigzagoon: can't heal for 5 turns"]);
  assert.equal(b.foes[0].healBlockTurnsRemaining, 5);
  assert.deepEqual(statusAction(b, 'player', 'Heal Block'), ['Heal Block failed: already blocked']);
  assert.equal(moveRestriction(b.foes[0], 'rnb', 'Recover'), 'Heal Blocked');
  assert.equal(moveRestriction(b.foes[0], 'rnb', 'Giga Drain'), 'Heal Blocked');
  assert.equal(moveRestriction(b.foes[0], 'rnb', 'Tackle'), undefined);

  const end = resolveEndTurn(b);
  assert.equal(end.battle.foes[0].hp, 40);
  assert.ok(end.events.some((e) => e.text === 'Zigzagoon · Leftovers at end of turn: no healing under Heal Block.'), JSON.stringify(end.events));
  assert.equal(end.battle.foes[0].healBlockTurnsRemaining, 4);
  let after = end.battle;
  for (let i = 0; i < 4; i++) after = resolveEndTurn(after).battle;
  assert.equal(after.foes[0].healBlockTurnsRemaining, 0);

  const herb = battle(mon('Sableye'), mon('Zigzagoon', { item: 'Mental Herb' }));
  assert.deepEqual(statusAction(herb, 'player', 'Heal Block'), ["Zigzagoon: can't heal for 5 turns · Mental Herb cures it"]);
});

test('a Heal Block before the target moves stops its healing move this turn', () => {
  const b = battle(mon('Sableye', { moves: ['Heal Block', 'Scratch', '', ''] }), mon('Zigzagoon', { moves: ['Recover', 'Tackle', '', ''], hp: 50 }));
  const r = resolveTurn(b, { player: act('Heal Block'), foe: act('Recover'), first: 'player', remaining: {} });
  assert.ok(!r.error, r.error);
  assert.ok(r.events.some((e) => e.text === 'Zigzagoon cannot use Recover: Heal Block; no PP spent.'), JSON.stringify(r.events));
  assert.equal(r.battle.foes[0].hp, 50);
});
