import { test } from 'node:test';
import assert from 'node:assert/strict';
import { damage, makeMon, type Battle, type Mon } from '../src/engine';
import { statusAction } from '../src/statusActions';
import { resolveTurn, type TurnAction } from '../src/turns';

const mon = (species: string, opts: Partial<Mon> = {}) =>
  makeMon(species, 'rnb', { level: 50, pp: [10, 10, 10, 10], ...opts });
const battle = (player: Mon, foe: Mon): Battle =>
  ({
    mode: 'rnb', turn: 1, team: [player, mon('Zigzagoon')], foes: [foe, mon('Poochyena')], box: [], active: 0, opponent: 0,
    weather: '', terrain: '', doubles: false, trickRoom: false, gravity: false,
    playerSide: {}, foeSide: {},
  }) as Battle;
const act = (move: string, outcome: TurnAction['outcome'] = 'max'): TurnAction => ({ move, outcome, critical: false, manualDamage: 0, note: '' });

test('Magic Coat moves first and bounces the foe\'s status move back this turn only', () => {
  const b = battle(mon('Natu', { moves: ['Magic Coat', 'Peck'] }), mon('Zigzagoon', { moves: ['Thunder Wave', 'Tackle'] }));
  const r = resolveTurn(b, { player: act('Magic Coat'), foe: act('Thunder Wave'), first: 'auto', remaining: {} });
  const texts = r.events.map((e) => e.text).join(' | ');
  assert.equal(r.battle.foes[0].status, 'par', texts);
  assert.equal(r.battle.team[0].status, '', texts);
  assert.match(texts, /Bounced back by Magic Coat/);
  assert.ok(texts.indexOf('Magic Coat') < texts.indexOf('Thunder Wave'), texts);
  assert.equal((r.battle.playerSide as any).isMagicCoat, undefined);
  // Next turn the coat is gone.
  const r2 = resolveTurn(r.battle, { player: act('Peck', 'miss'), foe: act('Thunder Wave'), first: 'auto', remaining: {} });
  assert.equal(r2.battle.team[0].status, 'par');
});

test('Magic Coat reflects hazards and stat drops; non-reflectable moves pass', () => {
  const b = battle(mon('Natu'), mon('Zigzagoon'));
  statusAction(b, 'player', 'Magic Coat');
  assert.deepEqual(statusAction(b, 'foe', 'Stealth Rock'), ['Bounced back by Magic Coat', 'Stealth Rock set']);
  assert.equal((b.foeSide as any).isSR, true);
  assert.deepEqual(statusAction(b, 'foe', 'Growl'), ['Bounced back by Magic Coat', "Zigzagoon's Attack -1 (now -1)"]);
  assert.deepEqual(statusAction(b, 'foe', 'Swords Dance'), ["Zigzagoon's Attack +2 (now +1)"]);
});

test('Mud Sport and Water Sport weaken Electric and Fire moves for 5 turns', () => {
  const b = battle(mon('Pikachu', { moves: ['Thunderbolt', 'Mud Sport'] }), mon('Snorlax', { moves: ['Flamethrower', 'Water Sport'] }));
  const bolt = damage(b, 'player', 'Thunderbolt').max;
  const flame = damage(b, 'foe', 'Flamethrower').max;
  assert.deepEqual(statusAction(b, 'player', 'Mud Sport'), ['Mud Sport: 5 turns · Electric moves have about 1/3 power']);
  assert.deepEqual(statusAction(b, 'player', 'Mud Sport'), ['Mud Sport failed: it is already in effect']);
  const weak = damage(b, 'player', 'Thunderbolt');
  assert.ok(weak.max < bolt * 0.45 && weak.max > bolt * 0.25, `${weak.max} vs ${bolt}`);
  assert.match(weak.note ?? '', /Mud Sport/);
  assert.equal(damage(b, 'foe', 'Flamethrower').max, flame);
  statusAction(b, 'foe', 'Water Sport');
  assert.ok(damage(b, 'foe', 'Flamethrower').max < flame * 0.45);
  // Computed-power moves are scaled after the calculation.
  const ball = battle(mon('Pikachu'), mon('Snorlax'));
  const full = damage(ball, 'player', 'Electro Ball').max;
  ball.mudSport = true;
  assert.ok(damage(ball, 'player', 'Electro Ball').max < full * 0.45);
  // The timer counts down and ends the effect.
  let t = b;
  for (let i = 0; i < 5; i++) t = resolveTurn(t, { player: act('Thunderbolt', 'miss'), foe: act('Flamethrower', 'miss'), first: 'player', remaining: {} }).battle;
  assert.equal(t.mudSport, false);
  assert.equal(t.waterSport, false);
});

test('Acupressure raises the chosen stat by 2; without a choice nothing is assumed; at +6 it fails', () => {
  const b = battle(mon('Shuckle', { moves: ['Acupressure'] }), mon('Zigzagoon', { moves: ['Tackle'] }));
  const r = resolveTurn(b, { player: { ...act('Acupressure'), raisedStat: 'spe' }, foe: act('Tackle', 'miss'), first: 'player', remaining: {} });
  assert.equal(r.battle.team[0].boosts.spe, 2);
  assert.ok(r.events.some((e) => e.text.includes('raises Speed (1 in 7)')), JSON.stringify(r.events));
  const open = resolveTurn(b, { player: act('Acupressure'), foe: act('Tackle', 'miss'), first: 'player', remaining: {} });
  assert.equal(open.battle.team[0].boosts.spe, 0);
  assert.ok(open.events.some((e) => /at random · not assumed/.test(e.text)), JSON.stringify(open.events));
  const maxed = battle(mon('Shuckle', { moves: ['Acupressure'] }), mon('Zigzagoon'));
  Object.assign(maxed.team[0].boosts, { atk: 6, def: 6, spa: 6, spd: 6, spe: 6, accuracy: 6, evasion: 6 });
  const f = resolveTurn(maxed, { player: act('Acupressure'), foe: act('Tackle', 'miss'), first: 'player', remaining: {} });
  assert.ok(f.events.some((e) => e.text.includes('every stat is already at +6')), JSON.stringify(f.events));
});
