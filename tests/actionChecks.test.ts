import test from 'node:test';
import assert from 'node:assert/strict';
import { makeMon, type Battle } from '../src/engine';
import { resolveTurn, type TurnAction } from '../src/turns';
import { switchEntry } from '../src/battleEffects';

const move = (name: string, outcome = 'max'): TurnAction =>
  ({ move: name, outcome, critical: false, manualDamage: 0, note: '' }) as TurnAction;
const battle = (player: any, foe: any, bench: any[] = []): Battle =>
  ({
    mode: 'rnb', turn: 1, team: [player, ...bench], foes: [foe], active: 0, opponent: 0,
    weather: '', terrain: '', doubles: false, trickRoom: false, gravity: false, playerSide: {}, foeSide: {},
  }) as Battle;
const turn = (b: Battle, player: string, foe: string) =>
  resolveTurn(b, { player: move(player), foe: move(foe), first: 'player', remaining: {} });
const log = (r: { events: { text: string }[]; error?: string }) =>
  (r.error ?? '') + '\n' + r.events.map((e) => e.text).join('\n');
const MUST_RECHARGE = 0x400000;

test('Hyper Beam that hits makes its user recharge on the next turn', () => {
  const b = battle(
    makeMon('Snorlax', 'rnb', { level: 40, moves: ['Hyper Beam', 'Body Slam'] }),
    makeMon('Steelix', 'rnb', { level: 40, moves: ['Iron Tail'] }),
  );
  const first = turn(b, 'Hyper Beam', 'Iron Tail');
  assert.equal(first.error, undefined, first.error);
  assert.ok(first.battle.team[0].volatileStatus! & MUST_RECHARGE, log(first));
  const steelixHp = first.battle.foes[0].hp;
  const second = turn(first.battle, 'Body Slam', 'Iron Tail');
  assert.equal(second.error, undefined, second.error);
  assert.equal(second.battle.foes[0].hp, steelixHp, 'the recharging Snorlax deals no damage');
  assert.ok(second.events.some((e) => /recharge/i.test(e.text)), log(second));
  assert.equal(second.battle.team[0].volatileStatus! & MUST_RECHARGE, 0, 'the recharge is used up');
  const third = turn(second.battle, 'Body Slam', 'Iron Tail');
  assert.ok(third.battle.foes[0].hp < steelixHp, 'it acts again after recharging');
});

test('a missed Hyper Beam needs no recharge', () => {
  const b = battle(
    makeMon('Snorlax', 'rnb', { level: 40, moves: ['Hyper Beam'] }),
    makeMon('Steelix', 'rnb', { level: 40, moves: ['Iron Tail'] }),
  );
  const r = resolveTurn(b, { player: move('Hyper Beam', 'miss'), foe: move('Iron Tail'), first: 'auto', remaining: {} });
  assert.equal(r.battle.team[0].volatileStatus ?? 0, 0);
});

test('switching out clears the recharge', () => {
  const beamer = makeMon('Snorlax', 'rnb', { level: 40, moves: ['Hyper Beam'] });
  beamer.volatileStatus = MUST_RECHARGE;
  const b = battle(beamer, makeMon('Steelix', 'rnb', { level: 40, moves: ['Iron Tail'] }), [
    makeMon('Pachirisu', 'rnb', { level: 40, moves: ['Spark'] }),
  ]);
  const out = switchEntry(b, 'player', 1).battle;
  const back = switchEntry(out, 'player', 0).battle;
  assert.equal(back.team[0].volatileStatus ?? 0, 0);
});

test('Truant acts and loafs on alternate turns', () => {
  const slaking = makeMon('Slaking', 'rnb', { level: 40, moves: ['Body Slam'], ability: 'Truant' });
  const b = battle(slaking, makeMon('Steelix', 'rnb', { level: 60, moves: ['Harden'] }));
  const t1 = turn(b, 'Body Slam', 'Harden');
  assert.equal(t1.error, undefined, t1.error);
  const hp1 = t1.battle.foes[0].hp;
  assert.ok(hp1 < 100, 'acts on its first turn out');
  const t2 = turn(t1.battle, 'Body Slam', 'Harden');
  assert.equal(t2.error, undefined, t2.error);
  assert.equal(t2.battle.foes[0].hp, hp1, 'loafs on the second turn');
  assert.ok(t2.events.some((e) => /loaf/i.test(e.text)), log(t2));
  const t3 = turn(t2.battle, 'Body Slam', 'Harden');
  assert.ok(t3.battle.foes[0].hp < hp1, log(t3));
  assert.ok(t3.battle.foes[0].hp < hp1, 'acts again on the third turn');
});

test('a confused Pokémon counts down its confusion and snaps out', () => {
  const p = makeMon('Pachirisu', 'rnb', { level: 30, moves: ['Spark'] });
  p.confusionTurnsRemaining = 2;
  const b = battle(p, makeMon('Lapras', 'rnb', { level: 30, moves: ['Body Press'] }));
  const t1 = turn(b, 'Spark', 'Body Press');
  assert.equal(t1.error, undefined, t1.error);
  assert.equal(t1.battle.team[0].confusionTurnsRemaining, 1);
  assert.ok(t1.events.some((e) => /confused/i.test(e.text) && /33%/.test(e.text)), log(t1));
  assert.ok(t1.battle.foes[0].hp < 100, 'it is assumed to act through confusion');
  const t2 = turn(t1.battle, 'Spark', 'Body Press');
  assert.equal(t2.battle.team[0].confusionTurnsRemaining, 0);
  assert.ok(t2.events.some((e) => /snaps out/i.test(e.text)), log(t2));
});

test('game confusion bits count down too', () => {
  const p = makeMon('Pachirisu', 'rnb', { level: 30, moves: ['Spark'] });
  p.volatileStatus = 3 | 0x1000; // 3 confusion turns plus an unrelated bit
  const b = battle(p, makeMon('Lapras', 'rnb', { level: 30, moves: ['Body Press'] }));
  const r = turn(b, 'Spark', 'Body Press');
  assert.equal(r.battle.team[0].volatileStatus, 2 | 0x1000);
});

test('an infatuated Pokémon gets a note, and the infatuation ends when the other side switches', () => {
  const p = makeMon('Pachirisu', 'rnb', { level: 30, moves: ['Spark'] });
  p.volatileStatus = 0x10000;
  const b = battle(p, makeMon('Lapras', 'rnb', { level: 30, moves: ['Body Press'] }));
  const r = turn(b, 'Spark', 'Body Press');
  assert.ok(r.events.some((e) => /infatuated/i.test(e.text) && /50%/.test(e.text)), log(r));
  const withBench = { ...b, foes: [b.foes[0], makeMon('Zigzagoon', 'rnb', { level: 30, moves: ['Tackle'] })] } as Battle;
  const switched = switchEntry(withBench, 'foe', 1).battle;
  assert.equal(switched.team[0].volatileStatus! & 0xf0000, 0);
});

test('explicit action checks: Truant loafs, infatuation can block or act', () => {
  const slaking = makeMon('Slaking', 'rnb', { level: 40, moves: ['Body Slam'], ability: 'Truant' });
  slaking.firstTurn = false;
  slaking.previousMove = 'Body Slam';
  const b = battle(slaking, makeMon('Steelix', 'rnb', { level: 60, moves: ['Iron Tail'] }));
  const loaf = resolveTurn(b, {
    player: { ...move('Body Slam'), activation: {} }, foe: move('Iron Tail'), first: 'auto', remaining: {},
  });
  assert.equal(loaf.error, undefined, loaf.error);
  assert.equal(loaf.battle.foes[0].hp, 100);

  const p = makeMon('Pachirisu', 'rnb', { level: 30, moves: ['Spark'] });
  p.volatileStatus = 0x10000;
  const c = battle(p, makeMon('Lapras', 'rnb', { level: 30, moves: ['Body Press'] }));
  const blocked = resolveTurn(c, {
    player: { ...move('Spark'), activation: { infatuation: 'blocked' } }, foe: move('Body Press'), first: 'auto', remaining: {},
  });
  assert.equal(blocked.error, undefined, blocked.error);
  assert.equal(blocked.battle.foes[0].hp, 100);
  const acts = resolveTurn(c, {
    player: { ...move('Spark'), activation: { infatuation: 'act' } }, foe: move('Body Press'), first: 'auto', remaining: {},
  });
  assert.equal(acts.error, undefined, acts.error);
  assert.ok(acts.battle.foes[0].hp < 100);
});
