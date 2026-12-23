import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeMon, type Battle, type Mon } from '../src/engine';
import { resolveHits, splitHits } from '../src/multiHit';
import { resolveTurn, type TurnAction } from '../src/turns';

test('the total is split evenly over the hits, the remainder on the first hits', () => {
  assert.deepEqual(splitHits(10, 3), [4, 3, 3]);
  assert.deepEqual(splitHits(9, 3), [3, 3, 3]);
  assert.deepEqual(splitHits(7, 1), [7]);
});

test('the move stops once the target faints', () => {
  const r = resolveHits({ hp: 20, maxHP: 100, perHit: [10, 10, 10, 10] });
  assert.deepEqual(r, { hp: 0, landed: 2, dealt: 20, firstDealt: 10, endured: undefined, berry: undefined });
});

test('Focus Sash or Sturdy holds on the first hit only', () => {
  const broken = resolveHits({ hp: 50, maxHP: 50, perHit: [60, 60], endure: 'Focus Sash' });
  assert.equal(broken.hp, 0);
  assert.equal(broken.endured, 'Focus Sash');
  assert.equal(broken.landed, 2);
  const alone = resolveHits({ hp: 50, maxHP: 50, perHit: [60], endure: 'Sturdy' });
  assert.equal(alone.hp, 1);
  // When the first hit doesn't knock it out, the sash does nothing.
  const small = resolveHits({ hp: 50, maxHP: 50, perHit: [30, 30], endure: 'Focus Sash' });
  assert.equal(small.hp, 0);
  assert.equal(small.endured, undefined);
  // Not at full HP: no effect.
  assert.equal(resolveHits({ hp: 49, maxHP: 50, perHit: [60, 60], endure: 'Sturdy' }).endured, undefined);
});

test('a Sitrus Berry is eaten after the hit that drops to half, then the next hits land', () => {
  const r = resolveHits({ hp: 100, maxHP: 100, perHit: [30, 30, 30], berryHeal: 25 });
  // 100 → 70 → 40 (+25 = 65) → 35
  assert.equal(r.hp, 35);
  assert.deepEqual(r.berry, { afterHit: 2, gain: 25 });
  assert.equal(r.dealt, 90);
  assert.equal(r.landed, 3);
});

test('False Swipe style minimum HP holds through every hit', () => {
  assert.equal(resolveHits({ hp: 10, maxHP: 50, perHit: [20, 20], minimumHP: 1 }).hp, 1);
});

const battle = (player: Mon, foe: Mon): Battle =>
  ({
    mode: 'rnb', turn: 1, team: [player], foes: [foe], box: [], active: 0, opponent: 0,
    weather: '', terrain: '', doubles: false, trickRoom: false, gravity: false,
    playerSide: {}, foeSide: {},
  }) as Battle;
const act = (move: string, outcome: TurnAction['outcome'] = 'max') =>
  ({ move, outcome, critical: false, manualDamage: 0, note: '' }) as TurnAction;

test('a multi-hit contact move takes Rough Skin and Rocky Helmet damage on every hit', () => {
  const player = makeMon('Zigzagoon', 'rnb', { level: 50, moves: ['Double Kick', '', '', ''], pp: [10, 0, 0, 0] });
  const foe = makeMon('Carvanha', 'rnb', { level: 50, ability: 'Rough Skin', item: 'Rocky Helmet', moves: ['Growl', '', '', ''], pp: [10, 0, 0, 0] });
  const r = resolveTurn(battle(player, foe), { player: act('Double Kick', 'min'), foe: act('Growl'), first: 'player', remaining: {} });
  assert.ok(!r.error, r.error);
  const hurt = r.events.filter((e) => /Rough Skin|Rocky Helmet/.test(e.text)).map((e) => e.text.split(':')[0]);
  assert.deepEqual(hurt, [
    'Zigzagoon · Rough Skin (hit 1)',
    'Zigzagoon · Rocky Helmet (hit 1)',
    'Zigzagoon · Rough Skin (hit 2)',
    'Zigzagoon · Rocky Helmet (hit 2)',
  ]);
  assert.ok(!r.warnings.some((w) => w.includes('per-hit')));
});

test('a multi-hit move breaks Focus Sash: it holds on the first hit, the second knocks it out', () => {
  const player = makeMon('Cloyster', 'rnb', { level: 80, moves: ['Icicle Spear', '', '', ''], pp: [10, 0, 0, 0], hits: { 'Icicle Spear': 5 } });
  const foe = makeMon('Charmander', 'rnb', { level: 5, item: 'Focus Sash', moves: ['Growl', '', '', ''], pp: [10, 0, 0, 0] });
  const r = resolveTurn(battle(player, foe), { player: act('Icicle Spear'), foe: act('Growl'), first: 'player', remaining: {} });
  assert.ok(!r.error, r.error);
  assert.equal(r.battle.foes[0].hp, 0);
  assert.equal(r.battle.foes[0].item, '');
  const texts = r.events.map((e) => e.text);
  assert.ok(texts.some((t) => t.includes('2 of 5 hits')), texts.join('\n'));
  assert.ok(texts.includes('Charmander · Focus Sash holds on through the first hit, not the next one.'), texts.join('\n'));
});

test('a Static note on a multi-hit move says it can happen on each hit', () => {
  const player = makeMon('Zigzagoon', 'rnb', { level: 50, moves: ['Double Kick', '', '', ''], pp: [10, 0, 0, 0] });
  const foe = makeMon('Pikachu', 'rnb', { level: 50, ability: 'Static', moves: ['Growl', '', '', ''], pp: [10, 0, 0, 0] });
  const r = resolveTurn(battle(player, foe), { player: act('Double Kick', 'min'), foe: act('Growl'), first: 'player', remaining: {} });
  assert.ok(r.events.some((e) => e.text === '33% chance Zigzagoon gets paralyzed (Static), on each of 2 hits · not assumed.'));
});

test('the attacker fainting to contact damage cuts the remaining hits', () => {
  const r = resolveHits({ hp: 100, maxHP: 100, perHit: [10, 10, 10, 10, 10], recoil: { hp: 20, perHit: 12 } });
  assert.equal(r.landed, 2);
  assert.equal(r.hp, 80);
  assert.equal(r.attackerFainted, true);
  // Fainting on the last hit doesn't count as cut short.
  assert.equal(resolveHits({ hp: 100, maxHP: 100, perHit: [10, 10], recoil: { hp: 20, perHit: 12 } }).attackerFainted, undefined);
});

test('a weak attacker stops hitting once Rough Skin and Rocky Helmet knock it out', () => {
  const player = makeMon('Zigzagoon', 'rnb', { level: 30, hp: 15, moves: ['Fury Swipes', '', '', ''], pp: [10, 0, 0, 0], hits: { 'Fury Swipes': 5 } });
  const foe = makeMon('Garchomp', 'rnb', { level: 100, ability: 'Rough Skin', item: 'Rocky Helmet', moves: ['Growl', '', '', ''], pp: [10, 0, 0, 0] });
  const r = resolveTurn(battle(player, foe), { player: act('Fury Swipes', 'min'), foe: act('Growl'), first: 'player', remaining: {} });
  assert.ok(!r.error, r.error);
  const texts = r.events.map((e) => e.text);
  assert.equal(r.battle.team[0].hp, 0);
  assert.ok(texts.some((t) => /\d of 5 hits before it faints to contact damage/.test(t)), texts.join('\n'));
});
