import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeMon, type Battle, type Mon } from '../src/engine';
import { statusAction } from '../src/statusActions';
import { activationChoices, applyActivation } from '../src/activation';
import { actionCue, isConfused, snapOutChance } from '../src/actionChance';
import { resolveTurn, type TurnAction } from '../src/turns';
import { switchEntry } from '../src/battleEffects';

const battle = (player: Mon, foe: Mon, extra: Partial<Battle> = {}): Battle =>
  ({
    mode: 'rnb', turn: 1, team: [player], foes: [foe], box: [], active: 0, opponent: 0,
    weather: '', terrain: '', doubles: false, trickRoom: false, gravity: false, playerSide: {}, foeSide: {},
    ...extra,
  }) as Battle;
const mon = (species: string, opts: any = {}) => makeMon(species, 'rnb', { level: 30, ...opts });
const act = (move: string, outcome = 'max'): TurnAction =>
  ({ move, outcome, critical: false, manualDamage: 0, note: '' }) as TurnAction;

test('Confuse Ray confuses with an unread counter; repeats, Own Tempo, Safeguard and Misty Terrain fail', () => {
  const b = battle(mon('Zubat'), mon('Poochyena'));
  assert.deepEqual(statusAction(b, 'player', 'Confuse Ray'), ['Poochyena: confused']);
  assert.equal(b.foes[0].confusionTurnsElapsed, 0);
  assert.ok(isConfused(b.foes[0]));
  assert.deepEqual(statusAction(b, 'player', 'Confuse Ray'), ['Confusion failed: already confused']);
  const tempo = battle(mon('Zubat'), mon('Spinda', { ability: 'Own Tempo' }));
  assert.deepEqual(statusAction(tempo, 'player', 'Confuse Ray'), ['Confusion failed: Own Tempo']);
  const guarded = battle(mon('Zubat'), mon('Poochyena'), { foeSide: { isSafeguard: true } } as any);
  assert.deepEqual(statusAction(guarded, 'player', 'Supersonic'), ['Confusion failed: Safeguard']);
  const misty = battle(mon('Zubat'), mon('Poochyena'), { terrain: 'Misty' });
  assert.deepEqual(statusAction(misty, 'player', 'Sweet Kiss'), ['Confusion failed: Misty Terrain']);
  const sound = battle(mon('Zubat'), mon('Whismur', { ability: 'Soundproof' }));
  assert.deepEqual(statusAction(sound, 'player', 'Supersonic'), ['Confusion failed: Soundproof']);
});

test('Swagger raises Attack even when the target is already confused', () => {
  const b = battle(mon('Zubat'), mon('Poochyena'));
  assert.deepEqual(statusAction(b, 'player', 'Swagger'), ["Poochyena's Attack +2 (now +2)", 'Poochyena: confused']);
  assert.deepEqual(statusAction(b, 'player', 'Swagger'), ["Poochyena's Attack +2 (now +4)", 'Confusion failed: already confused']);
});

test('a Persim or Lum Berry cures the confusion at once', () => {
  const b = battle(mon('Zubat'), mon('Poochyena', { item: 'Persim Berry' }));
  assert.deepEqual(statusAction(b, 'player', 'Confuse Ray'), ['Poochyena: confused · Persim Berry cures it']);
  assert.equal(isConfused(b.foes[0]), false);
  assert.equal(b.foes[0].item, '');
});

test('the snap-out chance follows the 2–5 counter', () => {
  assert.deepEqual([0, 1, 2, 3, 4].map(snapOutChance), [0, 1 / 4, 1 / 3, 1 / 2, 1]);
});

test('an unread confusion counter: always confused first, branches on snapping out after, known after four', () => {
  const b = battle(mon('Poochyena', { moves: ['Tackle'] }), mon('Zubat'));
  b.team[0].confusionTurnsElapsed = 0;
  const first = activationChoices(b, 'player', 'Tackle').choices;
  assert.ok(!first.some((c) => c.activation.confusion === 'snapOut'));
  assert.ok(Math.abs(first.reduce((n, c) => n + c.probability, 0) - 1) < 1e-9);
  assert.equal(applyActivation(b, 'player', 'Tackle', { confusion: 'snapOut' }).error, "Confusion can't end on its first turn.");

  b.team[0].confusionTurnsElapsed = 1;
  const second = activationChoices(b, 'player', 'Tackle').choices;
  const snap = second.filter((c) => c.activation.confusion === 'snapOut').reduce((n, c) => n + c.probability, 0);
  assert.ok(Math.abs(snap - 1 / 4) < 1e-9);
  assert.ok(Math.abs(second.reduce((n, c) => n + c.probability, 0) - 1) < 1e-9);
  const out = applyActivation(b, 'player', 'Tackle', { confusion: 'snapOut' });
  assert.deepEqual(out.events, ['Snaps out of confusion']);
  assert.equal(isConfused(b.team[0]), false);

  const c = battle(mon('Poochyena', { moves: ['Tackle'] }), mon('Zubat'));
  c.team[0].confusionTurnsElapsed = 3;
  assert.deepEqual(applyActivation(c, 'player', 'Tackle', { confusion: 'act' }).events, ['Acts through confusion']);
  assert.equal(c.team[0].confusionTurnsRemaining, 1, 'the fifth action always snaps out');
  assert.equal(c.team[0].confusionTurnsElapsed, undefined);
});

test('paralysis still applies after snapping out', () => {
  const b = battle(mon('Poochyena', { moves: ['Tackle'], status: 'par' }), mon('Zubat'));
  b.team[0].confusionTurnsElapsed = 2;
  const choices = activationChoices(b, 'player', 'Tackle').choices;
  assert.ok(choices.some((c) => c.activation.confusion === 'snapOut' && c.activation.paralysis === 'blocked'));
  assert.ok(Math.abs(choices.reduce((n, c) => n + c.probability, 0) - 1) < 1e-9);
});

test('a planned Dynamic Punch confuses; switching out clears it; the cue and badge read it', () => {
  const b = battle(mon('Machop', { level: 40, moves: ['Dynamic Punch'] }), mon('Snorlax', { level: 40, moves: ['Tackle'] }));
  const r = resolveTurn(b, { player: act('Dynamic Punch'), foe: act('Tackle', 'skip'), first: 'player', remaining: {} });
  assert.equal(r.error, undefined, r.error);
  assert.equal(r.battle.foes[0].confusionTurnsElapsed, 0, r.events.map((e) => e.text).join('\n'));
  assert.equal(actionCue(r.battle.foes[0])?.text, 'Confused · 33% it hits itself');
  const next = resolveTurn(r.battle, { player: act('Dynamic Punch', 'miss'), foe: act('Tackle', 'miss'), first: 'player', remaining: {} });
  assert.equal(next.error, undefined, next.error);
  const later = { ...next.battle.foes[0] };
  assert.ok(next.events.some((e) => /confused · 33% chance/.test(e.text)), next.events.map((e) => e.text).join('\n'));
  assert.match(actionCue(later)?.text ?? '', /25% it snaps out/);
  const p = battle(mon('Zubat'), mon('Poochyena'), {});
  p.team.push(mon('Zigzagoon'));
  p.team[0].confusionTurnsElapsed = 1;
  const back = switchEntry(switchEntry(p, 'player', 1).battle, 'player', 0).battle;
  assert.equal(isConfused(back.team[0]), false);
});
