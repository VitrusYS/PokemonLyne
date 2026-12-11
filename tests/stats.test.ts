import test from 'node:test';
import assert from 'node:assert/strict';
import { computeStats, attemptsFor } from '../src/stats';
import { emptyRun, initialWorkspace, startAttempt, markWiped, currentAttempt, updateRun } from '../src/workspace';

test('stats combine attempts: resets, wipes, killers, death places, run enders, KO leaders and moves', () => {
  let ws = initialWorkspace(1);
  const pid = ws.activeProfileId;
  ws = updateRun(ws, currentAttempt(ws).id, (r) => ({
    ...r,
    wins: { a: 1, b: 2 },
    claims: { route101: { outcome: 'Caught' }, route102: { outcome: 'Failed' } },
    moveUses: { Absorb: 3, Pound: 1 },
    events: [
      { kind: 'ko', at: 1, monId: 'p1', species: 'Treecko', nickname: 'Leafy', foe: 'Poochyena' },
      { kind: 'death', at: 2, monId: 'p2', species: 'Wurmple', level: 5, killer: { species: 'Poochyena' }, areaKey: 'route102', trainerId: 'calvin' },
    ],
  }));
  ws = startAttempt(ws, pid, 2); // attempt 1 becomes "reset"
  ws = updateRun(ws, currentAttempt(ws).id, (r) => ({
    ...r,
    wins: { a: 3 },
    moveUses: { Absorb: 2 },
    events: [
      { kind: 'death', at: 3, monId: 'p9', species: 'Mudkip', level: 9, killer: { species: 'Poochyena' }, areaKey: 'route104', trainerId: 'roxanne' },
      { kind: 'fight', at: 4, startedAt: 3, trainerId: 'roxanne', result: 'lost' },
    ],
  }));
  ws = markWiped(ws, currentAttempt(ws).id, 5);
  const names = { area: (k: string) => ({ route102: 'Route 102', route104: 'Route 104' } as any)[k], trainer: (id: string) => ({ calvin: 'Youngster Calvin', roxanne: 'Leader Roxanne' } as any)[id] };
  const all = computeStats(attemptsFor(ws, 'profile'), names);
  assert.equal(all.attempts, 2);
  assert.equal(all.resets, 1);
  assert.equal(all.wipes, 1);
  assert.equal(all.furthest, 2);
  assert.equal(all.deaths, 2);
  assert.equal(all.losses, 1);
  assert.deepEqual(all.killers, [{ label: 'Poochyena', count: 2 }]);
  assert.deepEqual(all.deathAreas.map((c) => c.label), ['Route 102', 'Route 104']);
  assert.deepEqual(all.runEnders, [{ label: 'Leader Roxanne', count: 1 }]);
  assert.deepEqual(all.koLeaders, [{ label: 'Leafy (Treecko) · #1', count: 1 }]);
  assert.deepEqual(all.moves[0], { label: 'Absorb', count: 5 });
  assert.equal(computeStats(attemptsFor(ws, 'attempt'), names).deaths, 1);
  assert.equal(computeStats([{ ...currentAttempt(ws), run: emptyRun() }]).deaths, 0);
});

test('per-Pokémon, move, fight and species rankings come from the tallies', () => {
  let ws = initialWorkspace(1);
  const stat = (species: string, extra: object) => ({ species, turns: 0, fights: 0, kos: 0, dealt: 0, taken: 0, healed: 0, biggestDealt: 0, biggestTaken: 0, ohkos: 0, clutchKos: 0, closeCalls: 0, switchIns: 0, statusDealt: 0, statusTaken: 0, boosts: 0, itemsUsed: 0, superEffective: 0, sweeps: 0, ...extra });
  ws = updateRun(ws, currentAttempt(ws).id, (r) => ({
    ...r,
    starter: 'Treecko',
    monStats: { a: stat('Treecko', { turns: 9, dealt: 120, biggestDealt: 50, kos: 3 }), b: stat('Wingull', { turns: 4, dealt: 30, biggestDealt: 70 }) },
    moveStats: { Absorb: { uses: 6, damage: 90, biggest: 30 }, 'Wing Attack': { uses: 3, damage: 30, biggest: 70 } },
    itemUses: { 'Oran Berry': 2 },
    events: [
      { kind: 'fight', at: 2, startedAt: 1, trainerId: 'calvin', result: 'won', turns: 4, taken: 40, deaths: 0, dealt: 100, kos: 3 },
      { kind: 'fight', at: 4, startedAt: 3, trainerId: 'rick', result: 'won', turns: 9, taken: 90, deaths: 1, dealt: 50, kos: 1 },
    ],
  }));
  const st = computeStats(attemptsFor(ws, 'attempt'), { trainer: (id) => ({ calvin: 'Calvin', rick: 'Rick' } as any)[id] });
  const find = (id: string) => st.groups.flatMap((g) => g.rankings).find((r) => r.id === id)!.items;
  assert.equal(st.flawless, 1);
  assert.deepEqual(find('mon-turns')[0], { label: 'Treecko', count: 9 });
  assert.deepEqual(find('mon-biggestDealt')[0], { label: 'Wingull', count: 70 });
  assert.deepEqual(find('move-damage')[0], { label: 'Absorb', count: 90 });
  assert.deepEqual(find('move-biggest')[0], { label: 'Wing Attack', count: 70 });
  assert.deepEqual(find('items'), [{ label: 'Oran Berry', count: 2 }]);
  assert.deepEqual(find('longest')[0], { label: 'Rick', count: 9 });
  assert.deepEqual(find('fastest')[0], { label: 'Calvin', count: 4 });
  assert.deepEqual(find('toughest')[0], { label: 'Rick', count: 90 });
  assert.deepEqual(find('species-turns')[0], { label: 'Treecko', count: 9 });
});

test('levels gained, lifespan of the fallen, deaths per split, revives and rule breaks', () => {
  const run = {
    ...emptyRun(),
    monStats: { m1: { species: 'Treecko', fights: 7 } as any },
    events: [
      { kind: 'level', at: 1, monId: 'm1', species: 'Treecko', nickname: 'Leaf', from: 5, to: 7 },
      { kind: 'level', at: 2, monId: 'm1', species: 'Treecko', nickname: 'Leaf', from: 7, to: 8 },
      { kind: 'death', at: 3, monId: 'm1', species: 'Treecko', nickname: 'Leaf', level: 8, trainerId: 't1' },
      { kind: 'revive', at: 4, monId: 'm1', species: 'Treecko' },
      { kind: 'rule', at: 5, rule: 'dead-used', monId: 'm1', species: 'Treecko' },
    ],
  } as any;
  const stats = computeStats([{ status: 'active', number: 1, run }], { split: (id) => (id === 't1' ? 'Brawly' : undefined) });
  const rank = (id: string) => stats.groups.flatMap((g) => g.rankings).find((r) => r.id === id)!.items;
  assert.deepEqual(rank('levels'), [{ label: 'Leaf (Treecko)', count: 3 }]);
  assert.deepEqual(rank('lifespan'), [{ label: 'Leaf (Treecko)', count: 7 }]);
  assert.deepEqual(rank('death-splits'), [{ label: 'Brawly', count: 1 }]);
  assert.equal(stats.revives, 1);
  assert.deepEqual(rank('revived'), [{ label: 'Leaf (Treecko)', count: 1 }]);
  assert.equal(stats.ruleBreaks, 1);
});

test('estimated crits rank as their own marked categories; older stats without them still work', () => {
  const base = { turns: 1, fights: 1, kos: 0, dealt: 0, taken: 0, healed: 0, biggestDealt: 0, biggestTaken: 0, ohkos: 0, clutchKos: 0, closeCalls: 0, switchIns: 1, statusDealt: 0, statusTaken: 0, boosts: 0, itemsUsed: 0, superEffective: 0, sweeps: 0 };
  const run = { ...emptyRun(), monStats: { p1: { ...base, species: 'Treecko', critsLanded: 2, critsTaken: 1 }, p2: { ...base, species: 'Wurmple' } } };
  const stats = computeStats([{ status: 'active', number: 1, run } as any]);
  const all = stats.groups.flatMap((g) => g.rankings);
  const landed = all.find((r) => r.id === 'mon-critsLanded');
  assert.deepEqual(landed?.items, [{ label: 'Treecko', count: 2 }]);
  assert.equal(landed?.estimated, true);
  assert.deepEqual(all.find((r) => r.id === 'mon-critsTaken')?.items, [{ label: 'Treecko', count: 1 }]);
  assert.equal(all.find((r) => r.id === 'mon-turns')?.estimated, undefined);
});

test('attempt length: wins per attempt, furthest attempts and time in trainer fights', () => {
  const fight = (startedAt: number, at: number) => ({ kind: 'fight', startedAt, at, result: 'won', trainerId: 'x' + at });
  const attempts = [
    { status: 'wiped', number: 1, run: { ...emptyRun(), wins: { a: 1, b: 2, c: 3 }, events: [fight(0, 90_000), fight(100_000, 130_000)] } },
    { status: 'active', number: 2, run: { ...emptyRun(), wins: { a: 1 }, events: [fight(0, 60_000)] } },
  ] as any[];
  const stats = computeStats(attempts);
  assert.equal(stats.averageWins, 2);
  assert.equal('fightTime' in stats, false, 'owner: no time-based stats');
  const furthest = stats.groups.flatMap((g) => g.rankings).find((r) => r.id === 'furthest-runs');
  assert.deepEqual(furthest?.items, [{ label: 'Attempt 1', count: 3 }, { label: 'Attempt 2 (current)', count: 1 }]);
  // One attempt: no "furthest attempts" ranking.
  assert.equal(computeStats([attempts[0]]).groups.flatMap((g) => g.rankings).some((r) => r.id === 'furthest-runs'), false);
});

test('battle stats: finishing moves, defeated opponents, KO and killer move types, highest-level losses, KOs by species', () => {
  let ws = initialWorkspace(1);
  ws = updateRun(ws, currentAttempt(ws).id, (r) => ({
    ...r,
    monStats: {
      p1: { species: 'Treecko', nickname: 'Leafy', turns: 3, fights: 1, kos: 2 },
      p3: { species: 'Treecko', turns: 1, fights: 1, kos: 1 },
    } as any,
    events: [
      { kind: 'ko', at: 1, monId: 'p1', species: 'Treecko', move: 'Absorb', foe: 'Poochyena' },
      { kind: 'ko', at: 2, monId: 'p1', species: 'Treecko', move: 'Absorb', foe: 'Zigzagoon' },
      { kind: 'ko', at: 3, monId: 'p3', species: 'Treecko', move: 'Pound', foe: 'Poochyena' },
      { kind: 'ko', at: 4, monId: 'p3', species: 'Treecko', foe: 'Wurmple' },
      { kind: 'death', at: 5, monId: 'p2', species: 'Wurmple', level: 5, killer: { species: 'Poochyena', move: 'Bite' } },
      { kind: 'death', at: 6, monId: 'p4', species: 'Mudkip', nickname: 'Mud', level: 14, killer: { species: 'Shroomish', move: 'Absorb' } },
    ],
  }));
  const types: Record<string, string> = { Absorb: 'Grass', Pound: 'Normal', Bite: 'Dark' };
  const s = computeStats(attemptsFor(ws, 'attempt'), { moveType: (m) => types[m] });
  const rank = (id: string) => s.groups.flatMap((g) => g.rankings).find((r) => r.id === id)!.items;
  assert.deepEqual(rank('ko-moves'), [{ label: 'Absorb', count: 2 }, { label: 'Pound', count: 1 }]);
  assert.deepEqual(rank('ko-foes')[0], { label: 'Poochyena', count: 2 });
  assert.deepEqual(rank('ko-types'), [{ label: 'Grass', count: 2 }, { label: 'Normal', count: 1 }]);
  assert.deepEqual(rank('killer-types'), [{ label: 'Dark', count: 1 }, { label: 'Grass', count: 1 }]);
  assert.deepEqual(rank('fallen-levels'), [{ label: 'Mud (Mudkip)', count: 14 }, { label: 'Wurmple', count: 5 }]);
  assert.deepEqual(rank('species-kos'), [{ label: 'Treecko', count: 3 }]);
  // Without a move type lookup the type rankings stay empty instead of guessing.
  assert.deepEqual(computeStats(attemptsFor(ws, 'attempt')).groups.flatMap((g) => g.rankings).find((r) => r.id === 'ko-types')!.items, []);
});
