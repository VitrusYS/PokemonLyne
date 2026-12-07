import test from 'node:test';
import assert from 'node:assert/strict';
import { damage, makeMon, type Battle, type Mon } from '../src/engine';
import { looksLikeCrit, normalCeiling, type CritInput, type PreState } from '../src/critEstimate';
import { recordBattle } from '../src/runEvents';
import { emptyRun } from '../src/workspace';

const mon = (species: string, id: string, extra: Partial<Mon> = {}) =>
  ({ ...makeMon(species, 'rnb', { level: 30 }), id, hp: 100, ...extra }) as Mon;
const position = (own: Mon, foe: Mon, turn = 2, extra: Partial<Battle> = {}): Battle =>
  ({
    mode: 'rnb', team: [own], foes: [foe], active: 0, opponent: 0, turn, weather: '', terrain: '', doubles: false,
    trickRoom: false, gravity: false, playerSide: {}, foeSide: {},
    liveInfo: { session: 's1', sequence: turn, phase: 'active', battleType: 'trainer', unknown: [], warnings: [] },
    ...extra,
  }) as any;
const pre = (m: Mon): PreState => ({ pct: m.hp, boosts: { ...m.boosts }, item: m.item, status: m.status, confused: false });
const input = (b: Battle, move: string, lost: number, side: 'player' | 'foe' = 'player'): CritInput => ({
  battle: b, side, move, lost, before: { player: pre(b.team[0]), foe: pre(b.foes[0]), weather: b.weather, terrain: b.terrain },
});

test('a hit above the highest normal roll counts as a crit, one inside the range does not', () => {
  const b = position(mon('Swampert', 'p1', { item: '' }), mon('Torchic', 'e1', { item: '' }));
  const normal = damage(b, 'player', 'Tackle'), crit = damage(b, 'player', 'Tackle', true);
  assert.ok(crit.min > normal.max + 1);
  assert.equal(looksLikeCrit(input(b, 'Tackle', normal.max)), false);
  assert.equal(looksLikeCrit(input(b, 'Tackle', crit.min)), true);
});

test('multi-hit, history-dependent and status moves are never judged', () => {
  const b = position(mon('Swampert', 'p1', { item: '' }), mon('Torchic', 'e1', { item: '' }));
  assert.equal(normalCeiling(input(b, 'Bullet Seed', 999)), undefined);
  assert.equal(normalCeiling(input(b, 'Revenge', 999)), undefined);
  assert.equal(normalCeiling(input(b, 'Growl', 999)), undefined);
});

test('the target hurting itself (recoil, Substitute, confusion, Life Orb) skips the check', () => {
  const own = mon('Swampert', 'p1', { item: '' });
  const recoil = position(own, mon('Torchic', 'e1', { item: '', previousMove: 'Double-Edge' }));
  assert.equal(looksLikeCrit(input(recoil, 'Tackle', 999)), false);
  const sub = position(own, mon('Torchic', 'e1', { item: '', previousMove: 'Substitute' }));
  assert.equal(looksLikeCrit(input(sub, 'Tackle', 999)), false);
  const plain = position(own, mon('Torchic', 'e1', { item: '' }));
  const confused = input(plain, 'Tackle', 999);
  confused.before.foe.confused = true;
  assert.equal(looksLikeCrit(confused), false);
  const orb = input(plain, 'Tackle', 999);
  orb.before.foe.item = 'Life Orb';
  assert.equal(looksLikeCrit(orb), false);
});

test('end-of-turn damage on the target is allowed for before calling it a crit', () => {
  const own = mon('Swampert', 'p1', { item: '' });
  const clean = position(own, mon('Torchic', 'e1', { item: '' }));
  const burned = position(own, mon('Torchic', 'e1', { item: '', status: 'brn' }));
  assert.ok(normalCeiling(input(burned, 'Tackle', 1))! > normalCeiling(input(clean, 'Tackle', 1))!);
  // Burned during this turn: the burn tick still counts, though the Pokémon was healthy before.
  const fresh = input(burned, 'Tackle', 1);
  fresh.before.foe.status = '';
  assert.equal(normalCeiling(fresh), normalCeiling(input(burned, 'Tackle', 1)));
});

test('stats from before the turn are used: an attacker that dropped its own stats is not a crit', () => {
  // Close Combat lowers the user's defences, Overheat its Sp. Atk: the hit used the old stats.
  const attacker = mon('Blaziken', 'p1', { item: '', boosts: { hp: 0, atk: 0, def: 0, spa: -2, spd: 0, spe: 0 } });
  const b = position(attacker, mon('Swampert', 'e1', { item: '' }));
  const before = input(b, 'Overheat', 1);
  before.before.player.boosts = { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 };
  const full = damage({ ...b, team: [{ ...attacker, boosts: before.before.player.boosts }] }, 'player', 'Overheat');
  assert.equal(looksLikeCrit({ ...before, lost: full.max }), false);
});

test('recordBattle credits estimated crits to the Pokémon in front, landed and taken', () => {
  const stats = { hp: 100, atk: 100, def: 100, spa: 100, spd: 100, spe: 100 };
  const own = mon('Swampert', 'p1', { item: '', battleStats: stats });
  const foe = mon('Torchic', 'e1', { item: '', battleStats: stats });
  let calls = 0;
  const ctx = { isCrit: (i: CritInput) => (calls++, i.side === 'player' && i.move === 'Tackle') };
  let run = recordBattle(emptyRun(), position(own, foe, 1), ctx, 1);
  run = recordBattle(run, position({ ...own, hp: 80, previousMove: 'Tackle' }, { ...foe, hp: 40, previousMove: 'Ember' }, 2), ctx, 2);
  assert.equal(calls, 2);
  assert.equal(run.monStats?.p1.critsLanded, 1);
  assert.equal(run.monStats?.p1.critsTaken, undefined);
  // Two turns at once (a feed gap): no crit judgement.
  run = recordBattle(run, position({ ...own, hp: 60, previousMove: 'Tackle' }, { ...foe, hp: 10, previousMove: 'Ember' }, 4), ctx, 3);
  assert.equal(calls, 2);
});
