import test from 'node:test';
import assert from 'node:assert/strict';
import { makeMon, type Battle, type Mon } from '../src/engine';
import { deathLocation, fightReplays, wildDeathReplays } from '../src/fightReplay';
import { recordBattle } from '../src/runEvents';
import { emptyRun } from '../src/workspace';

const mon = (species: string, id: string, hp = 100, extra: Partial<Mon> = {}) =>
  ({ ...makeMon(species, 'rnb', { level: 12 }), id, hp, ...extra }) as Mon;
const battle = (team: Mon[], foes: Mon[], turn: number, session = 's1'): Battle =>
  ({
    mode: 'rnb', team, foes, active: 0, opponent: 0, turn, weather: '', terrain: '', doubles: false,
    trickRoom: false, gravity: false, playerSide: {}, foeSide: {},
    liveInfo: { session, sequence: turn, phase: 'active', battleType: 'trainer', unknown: [], warnings: [] },
  }) as any;
const node = (id: string, b: Battle, at?: number, events: string[] = [], key = 'calvin') => ({ id, key, battle: b, events, ...(at === undefined ? {} : { at }) });
const fight = (startedAt: number, at: number, extra = {}) => ({ kind: 'fight' as const, startedAt, at, trainerId: 'calvin', result: 'won' as const, ...extra });

test('a recorded fight becomes rows: start, then each turn with what happened and who died on it', () => {
  const t = [mon('Treecko', 'p1'), mon('Wurmple', 'p2')], f = [mon('Poochyena', 'e1')];
  const run = {
    ...emptyRun(),
    events: [fight(1000, 9000, { session: 's1' })],
    deaths: { p1: { monId: 'p1', species: 'Treecko', level: 12, at: 5000, trainerId: 'calvin', turn: 2 } },
    recorded: {
      'obs-s1-1': [
        node('obs-s1-1', battle(t, f, 1), 1100),
        node('obs-s1-2', battle(t, [{ ...f[0], hp: 60 }], 2), 3000, ['Treecko · Pound']),
        node('obs-s1-3', battle([{ ...t[0], hp: 0 }, t[1]], [{ ...f[0], hp: 60 }], 3), 6000, ['Poochyena · Bite']),
      ],
    },
  } as any;
  const [replay] = fightReplays(run, 'calvin');
  assert.deepEqual(replay.turns.map((r) => r.turn), [0, 1, 2]);
  assert.deepEqual(replay.turns[1].events, ['Treecko · Pound']);
  assert.equal(replay.turns[1].foe?.hp, 60);
  assert.deepEqual(replay.turns[2].deaths.map((d) => d.monId), ['p1']);
  assert.deepEqual(deathLocation([replay], 'p1'), { fight: 0, turn: 2 });
  assert.equal(deathLocation([replay], 'p2'), undefined);
});

test('two fights against the same trainer get their own turns by session and time', () => {
  const t = [mon('Treecko', 'p1')], f = [mon('Poochyena', 'e1')];
  const run = {
    ...emptyRun(),
    events: [fight(1000, 2000, { session: 'a', result: 'lost' }), fight(10000, 20000, { session: 'b' })],
    recorded: {
      x: [node('x1', battle(t, f, 1, 'a'), 1100), node('x2', battle(t, f, 2, 'a'), 1500)],
      y: [node('y1', battle(t, f, 1, 'b'), 10100), node('y2', battle(t, f, 2, 'b'), 11000), node('y3', battle(t, f, 3, 'b'), 12000)],
      other: [node('o1', battle(t, f, 1, 'b'), 10100, [], 'roxanne')],
    },
  } as any;
  const [first, second] = fightReplays(run, 'calvin');
  assert.deepEqual(first.turns.map((r) => r.node.id), ['x1', 'x2']);
  assert.deepEqual(second.turns.map((r) => r.node.id), ['y1', 'y2', 'y3']);
});

test('a fight split over two lines (page reload) is joined, one row per turn', () => {
  const t = [mon('Treecko', 'p1')], f = [mon('Poochyena', 'e1')];
  const run = {
    ...emptyRun(),
    events: [fight(1000, 9000, { session: 's1' })],
    recorded: {
      a: [node('a1', battle(t, f, 1), 1100), node('a2', battle(t, f, 2), 2000)],
      b: [node('b2', battle(t, f, 2), 4000), node('b3', battle(t, f, 3), 5000)],
    },
  } as any;
  assert.deepEqual(fightReplays(run, 'calvin')[0].turns.map((r) => r.node.id), ['a1', 'b2', 'b3']);
});

test('older saves without times match one line per fight in order, and only then', () => {
  const t = [mon('Treecko', 'p1')], f = [mon('Poochyena', 'e1')];
  const base = { ...emptyRun(), events: [fight(1000, 2000)] } as any;
  const one = { ...base, recorded: { x: [node('x1', battle(t, f, 1)), node('x2', battle(t, f, 2))] } };
  assert.equal(fightReplays(one, 'calvin')[0].turns.length, 2);
  const two = { ...base, recorded: { x: [node('x1', battle(t, f, 1))], y: [node('y1', battle(t, f, 1))] } };
  assert.equal(fightReplays(two, 'calvin')[0].turns.length, 0);
});

test('a death seen only at the battle exit goes on the last recorded turn; illegal deaths are left out', () => {
  const t = [mon('Treecko', 'p1')], f = [mon('Poochyena', 'e1')];
  const run = {
    ...emptyRun(),
    events: [fight(1000, 9000, { session: 's1' })],
    deaths: {
      p1: { monId: 'p1', species: 'Treecko', level: 12, at: 9000, trainerId: 'calvin' },
      p9: { monId: 'p9', species: 'Zigzagoon', level: 3, at: 5000, trainerId: 'calvin', illegal: 'dupe-catch' },
      p8: { monId: 'p8', species: 'Wurmple', level: 3, at: 50000, trainerId: 'calvin', turn: 1 },
    },
    recorded: { x: [node('x1', battle(t, f, 1), 1100), node('x2', battle(t, f, 2), 2000)] },
  } as any;
  const [replay] = fightReplays(run, 'calvin');
  assert.deepEqual(replay.deaths.map((d) => d.monId), ['p1']);
  assert.deepEqual(replay.turns[1].deaths.map((d) => d.monId), ['p1']);
});

test('a finished trainer fight keeps the game session it was watched in', () => {
  const t = [mon('Treecko', 'p1')], f = [mon('Poochyena', 'e1')];
  let run = recordBattle(emptyRun(), battle(t, f, 1, 'sess'), { trainerId: 'calvin', trainerName: 'Calvin' }, 1000);
  const exit = { ...battle(t, [], 1, 'sess'), liveInfo: { session: 'sess', sequence: 9, phase: 'outside', unknown: [], warnings: [], ending: { battleType: 'trainer', team: t, foes: [{ ...f[0], hp: 0 }] } } } as any;
  run = recordBattle(run, exit, { trainerId: 'calvin' }, 2000);
  assert.equal((run.events?.[0] as any).session, 'sess');
});

test('wild battles where a Pokémon died on a route become replays, matched by time; others are left out', () => {
  const t = [mon('Treecko', 'p1'), mon('Wurmple', 'p2')], f = [mon('Zigzagoon', 'w1')];
  const wild = (b: Battle) => ({ ...b, liveInfo: { ...b.liveInfo, battleType: 'wild' } }) as Battle;
  const run = {
    ...emptyRun(),
    deaths: {
      p1: { monId: 'p1', species: 'Treecko', level: 12, at: 3200, areaKey: 'route102', turn: 2, killer: { species: 'Zigzagoon', move: 'Headbutt' } },
      p2: { monId: 'p2', species: 'Wurmple', level: 12, at: 90000, areaKey: 'route103' },
      p3: { monId: 'p3', species: 'Ralts', level: 12, at: 3300, areaKey: 'route102', trainerId: 'calvin' },
      p4: { monId: 'p4', species: 'Seedot', level: 12, at: 3300, areaKey: 'route102', illegal: 'dupe-catch' },
    },
    recorded: {
      a: [
        node('a1', wild(battle(t, f, 1)), 1000, [], 'wild:zigzagoon'),
        node('a2', wild(battle(t, [{ ...f[0], hp: 70 }], 2)), 2000, ['Treecko · Pound'], 'wild:zigzagoon'),
        node('a3', wild(battle([{ ...t[0], hp: 0 }, t[1]], [{ ...f[0], hp: 70 }], 3)), 3100, ['Zigzagoon · Headbutt'], 'wild:zigzagoon'),
      ],
      b: [node('b1', wild(battle(t, f, 1)), 20000, [], 'wild:zigzagoon')],
    },
  } as any;
  const replays = wildDeathReplays(run, 'route102');
  assert.equal(replays.length, 1);
  assert.equal(replays[0].foe, 'Zigzagoon');
  assert.deepEqual(replays[0].turns.map((r) => r.node.id), ['a1', 'a2', 'a3']);
  assert.deepEqual(replays[0].turns[2].deaths.map((d) => d.monId), ['p1']);
  assert.deepEqual(deathLocation(replays, 'p1'), { fight: 0, turn: 2 });
  // A wild death without a recording still gets an entry, with no turns.
  const unrecorded = wildDeathReplays(run, 'route103');
  assert.equal(unrecorded.length, 1);
  assert.deepEqual(unrecorded[0].deaths.map((d) => d.monId), ['p2']);
  assert.equal(unrecorded[0].turns.length, 0);
});

test('a death seen at a wild battle exit stays with that battle when the next one starts right after', () => {
  const t = [mon('Treecko', 'p1')], f = [mon('Zigzagoon', 'w1')], g = [mon('Wurmple', 'w2')];
  const wild = (b: Battle) => ({ ...b, liveInfo: { ...b.liveInfo, battleType: 'wild' } }) as Battle;
  const run = {
    ...emptyRun(),
    deaths: { p1: { monId: 'p1', species: 'Treecko', level: 12, at: 9000, areaKey: 'route102' } },
    recorded: {
      a: [node('a1', wild(battle(t, f, 1)), 1000, [], 'wild:zigzagoon'), node('a2', wild(battle(t, f, 2)), 3000, [], 'wild:zigzagoon')],
      // The next encounter starts three seconds after the exit was seen.
      b: [node('b1', wild(battle(t, g, 1)), 12000, [], 'wild:wurmple')],
    },
  } as any;
  const replays = wildDeathReplays(run, 'route102');
  assert.equal(replays.length, 1);
  assert.equal(replays[0].foe, 'Zigzagoon');
  assert.deepEqual(replays[0].turns.map((r) => r.node.id), ['a1', 'a2']);
});
