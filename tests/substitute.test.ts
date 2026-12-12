import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeMon, pokemon, type Battle, type Mon } from '../src/engine';
import { statusAction } from '../src/statusActions';
import { switchEntry } from '../src/battleEffects';
import { resolveTurn, type TurnAction } from '../src/turns';
import { SUBSTITUTE_BIT } from '../src/volatileEffects';

const battle = (player: Mon, foe: Mon): Battle =>
  ({
    mode: 'rnb', turn: 1, team: [player, mon('Zigzagoon')], foes: [foe, mon('Poochyena')], box: [], active: 0, opponent: 0,
    weather: '', terrain: '', doubles: false, trickRoom: false, gravity: false,
    playerSide: {}, foeSide: {},
  }) as Battle;
const mon = (species: string, opts: Partial<Mon> = {}) =>
  makeMon(species, 'rnb', { level: 50, pp: [10, 10, 10, 10], ...opts });
const act = (move: string, outcome: TurnAction['outcome'] = 'max'): TurnAction => ({ move, outcome, critical: false, manualDamage: 0, note: '' });
const hpOf = (b: Battle, m: Mon) => pokemon(m, b.mode).originalCurHP as number;
const maxOf = (b: Battle, m: Mon) => pokemon(m, b.mode).maxHP() as number;

test('Substitute costs a quarter of max HP and fails without enough HP or when one is up', () => {
  const b = battle(mon('Gengar'), mon('Zigzagoon'));
  const max = maxOf(b, b.team[0]);
  const out = statusAction(b, 'player', 'Substitute')!;
  assert.match(out[0], /puts up a substitute/);
  assert.equal(b.team[0].substituteHp, Math.floor(max / 4));
  assert.equal(hpOf(b, b.team[0]), max - Math.floor(max / 4));
  assert.equal(b.playerSide.isSubstitute, true);
  assert.ok((b.team[0].volatileStatus ?? 0) & SUBSTITUTE_BIT);
  assert.deepEqual(statusAction(b, 'player', 'Substitute'), ['Substitute failed: Gengar already has one']);
  const low = battle(mon('Gengar', { hp: 20 }), mon('Zigzagoon'));
  assert.deepEqual(statusAction(low, 'player', 'Substitute'), ['Substitute failed: not enough HP']);
  const gone = switchEntry(switchEntry(b, 'player', 1).battle, 'player', 0).battle;
  assert.equal(gone.team[0].substituteHp, undefined);
  assert.equal(gone.playerSide.isSubstitute, false);
});

test('a hit goes into the substitute; it breaks when its HP runs out and the extra damage is lost', () => {
  const b = battle(mon('Magikarp', { level: 10, moves: ['Tackle'] }), mon('Zigzagoon', { moves: ['Substitute', 'Tackle'] }));
  const r = resolveTurn(b, { player: act('Tackle', 'min'), foe: act('Substitute'), first: 'foe', remaining: {} });
  const foe = r.battle.foes[0];
  assert.equal(r.battle.foeSide.isSubstitute, true, JSON.stringify(r.events));
  assert.ok(foe.substituteHp! < Math.floor(maxOf(r.battle, foe) / 4), 'the Tackle chipped it');
  assert.ok(r.events.some((e) => /the substitute takes \d+ HP \(\d+ HP left\)/.test(e.text)), JSON.stringify(r.events));

  const big = battle(mon('Snorlax', { level: 100, moves: ['Body Slam'] }), mon('Zigzagoon', { moves: ['Tackle'] }));
  statusAction(big, 'foe', 'Substitute');
  const hpBefore = hpOf(big, big.foes[0]);
  const r2 = resolveTurn(big, { player: act('Body Slam'), foe: act('Tackle', 'miss'), first: 'player', remaining: {} });
  assert.ok(r2.events.some((e) => /the substitute takes \d+ HP and breaks/.test(e.text)), JSON.stringify(r2.events));
  assert.equal(hpOf(r2.battle, r2.battle.foes[0]), hpBefore, 'no damage gets through');
  assert.equal(r2.battle.foeSide.isSubstitute, false);
  assert.equal(r2.battle.foes[0].status, '', 'Body Slam’s paralysis chance is not even noted against the substitute');
  assert.ok(!r2.events.some((e) => /paralyzed/.test(e.text)), JSON.stringify(r2.events));
});

test('sound moves and Infiltrator go through a substitute; drain still heals from the damage to it', () => {
  const b = battle(mon('Exploud', { moves: ['Hyper Voice'] }), mon('Zigzagoon', { moves: ['Tackle'] }));
  statusAction(b, 'foe', 'Substitute');
  const before = hpOf(b, b.foes[0]);
  const r = resolveTurn(b, { player: act('Hyper Voice', 'min'), foe: act('Tackle', 'miss'), first: 'player', remaining: {} });
  assert.ok(hpOf(r.battle, r.battle.foes[0]) < before);
  assert.equal(r.battle.foeSide.isSubstitute, true);

  const sneak = battle(mon('Zubat', { ability: 'Infiltrator', moves: ['Wing Attack'] }), mon('Zigzagoon', { moves: ['Tackle'] }));
  statusAction(sneak, 'foe', 'Substitute');
  const full = hpOf(sneak, sneak.foes[0]);
  const r1 = resolveTurn(sneak, { player: act('Wing Attack', 'min'), foe: act('Tackle', 'miss'), first: 'player', remaining: {} });
  assert.ok(hpOf(r1.battle, r1.battle.foes[0]) < full);

  const drain = battle(mon('Roselia', { hp: 50, moves: ['Giga Drain'] }), mon('Zigzagoon', { moves: ['Tackle'] }));
  statusAction(drain, 'foe', 'Substitute');
  const own = hpOf(drain, drain.team[0]);
  const r2 = resolveTurn(drain, { player: act('Giga Drain', 'min'), foe: act('Tackle', 'miss'), first: 'player', remaining: {} });
  assert.ok(hpOf(r2.battle, r2.battle.team[0]) > own, JSON.stringify(r2.events));
});

test('a multi-hit move breaks the substitute and the later hits reach the Pokémon', () => {
  const b = battle(mon('Cloyster', { level: 100, moves: ['Icicle Spear'], hits: { 'Icicle Spear': 5 } }), mon('Zigzagoon', { moves: ['Tackle'] }));
  statusAction(b, 'foe', 'Substitute');
  const before = hpOf(b, b.foes[0]);
  const r = resolveTurn(b, { player: act('Icicle Spear', 'min'), foe: act('Tackle', 'miss'), first: 'player', remaining: {} });
  assert.equal(r.battle.foeSide.isSubstitute, false, JSON.stringify(r.events));
  assert.ok(hpOf(r.battle, r.battle.foes[0]) < before, JSON.stringify(r.events));
});

test('a live substitute with unknown HP breaks only when a hit reaches the most it could have', () => {
  const b = battle(mon('Zigzagoon', { moves: ['Tackle'] }), mon('Snorlax', { moves: ['Tackle'] }));
  b.foeSide.isSubstitute = true;
  const r = resolveTurn(b, { player: act('Tackle', 'min'), foe: act('Tackle', 'miss'), first: 'player', remaining: {} });
  assert.ok(r.events.some((e) => /it may break \(its HP isn't known\)/.test(e.text)), JSON.stringify(r.events));
  assert.equal(r.battle.foeSide.isSubstitute, true);
});
