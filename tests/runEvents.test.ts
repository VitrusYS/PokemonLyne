import test from 'node:test';
import assert from 'node:assert/strict';
import { makeMon, type Battle, type Mon } from '../src/engine';
import { hpPoints, recordBattle, recordLevelUps, revive } from '../src/runEvents';
import { emptyRun, initialWorkspace, observe, currentAttempt } from '../src/workspace';

const mon = (species: string, id: string, hp = 100, extra: Partial<Mon> = {}) =>
  ({ ...makeMon(species, 'rnb', { level: 12 }), id, hp, ...extra }) as Mon;
const active = (team: Mon[], foes: Mon[], type: 'wild' | 'trainer', opponent = 0, turn = 1): Battle =>
  ({
    mode: 'rnb', team, foes, active: 0, opponent, turn, weather: '', terrain: '', doubles: false,
    trickRoom: false, gravity: false, playerSide: {}, foeSide: {},
    liveInfo: { session: 's1', sequence: 1, phase: 'active', battleType: type, unknown: [], warnings: [] },
  }) as any;
const exit = (team: Mon[], foes: Mon[], type: 'wild' | 'trainer'): Battle =>
  ({
    mode: 'rnb', team, foes: [], active: 0, opponent: 0, weather: '', terrain: '', doubles: false,
    trickRoom: false, gravity: false, playerSide: {}, foeSide: {},
    liveInfo: { session: 's1', sequence: 2, phase: 'outside', unknown: [], warnings: [], ending: { battleType: type, team, foes } },
  }) as any;
const T = 5000;
const calvin = { trainerId: 'calvin', trainerName: 'Youngster Calvin', trainerIndex: (id: string) => (id === 'calvin' ? 3 : -1), areaKey: 'route102' };

test('a trainer fight won by fainting every foe records the win and moves the next trainer', () => {
  const team = [mon('Treecko', 'p1')], foes = [mon('Poochyena', 'e1'), mon('Lillipup', 'e2')];
  let run = recordBattle(emptyRun(), active(team, foes, 'trainer'), calvin, T);
  assert.equal(run.currentFight?.trainerId, 'calvin');
  run = recordBattle(run, exit(team, foes.map((f) => ({ ...f, hp: 0 })), 'trainer'), calvin, T + 1);
  assert.equal(run.wins.calvin, T + 1);
  assert.equal(run.cursor, 4);
  assert.equal(run.currentFight, undefined);
  assert.deepEqual(run.events?.map((e) => e.kind + ':' + (e as any).result), ['fight:won']);
  // The reader repeats exit evidence until the next battle: it must not count twice.
  run = recordBattle(run, exit(team, foes.map((f) => ({ ...f, hp: 0 })), 'trainer'), calvin, T + 2);
  assert.equal(run.events?.length, 1);
});

test('a Pokémon fainting mid-fight dies to the foe in front of it, with the move it used', () => {
  const foes = [mon('Poochyena', 'e1', 100, { previousMove: 'Bite' })];
  let run = recordBattle(emptyRun(), active([mon('Treecko', 'p1'), mon('Wurmple', 'p2')], [mon('Poochyena', 'e1')], 'trainer', 0, 2), calvin, T);
  run = recordBattle(run, active([mon('Treecko', 'p1', 0), mon('Wurmple', 'p2')], foes, 'trainer', 0, 3), calvin, T + 1);
  const death = run.deaths?.p1;
  assert.equal(death?.species, 'Treecko');
  assert.deepEqual(death?.killer, { species: 'Poochyena', move: 'Bite', trainerName: 'Youngster Calvin' });
  assert.equal(death?.trainerId, 'calvin');
  assert.equal(death?.turn, 3);
  // Still at 0 HP on the next turn: recorded once.
  run = recordBattle(run, active([mon('Treecko', 'p1', 0), mon('Wurmple', 'p2')], foes, 'trainer', 0, 4), calvin, T + 2);
  assert.equal(run.events?.filter((e) => e.kind === 'death').length, 1);
});

test('losing a trainer fight records the loss and every death seen in the exit evidence', () => {
  const team = [mon('Treecko', 'p1'), mon('Wurmple', 'p2')], foes = [mon('Poochyena', 'e1')];
  let run = recordBattle(emptyRun(), active(team, foes, 'trainer'), calvin, T);
  run = recordBattle(run, exit(team.map((m) => ({ ...m, hp: 0 })), foes, 'trainer'), calvin, T + 1);
  assert.deepEqual(Object.keys(run.deaths ?? {}).sort(), ['p1', 'p2']);
  assert.equal(run.wins.calvin, undefined);
  assert.equal((run.events?.at(-1) as any).result, 'lost');
});

test('a wild battle ending without a catch uses the area unless it is a dupe', () => {
  const team = [mon('Treecko', 'p1')];
  const area = { areaKey: 'route101' };
  let run = recordBattle(emptyRun(), active(team, [mon('Zigzagoon', 'w1')], 'wild'), area, T);
  run = recordBattle(run, exit(team, [mon('Zigzagoon', 'w1', 0)], 'wild'), area, T + 1);
  assert.equal(run.claims.route101.outcome, 'Failed');
  assert.equal(run.claims.route101.reason, 'Fainted');

  let dupe = recordBattle(emptyRun(), active(team, [mon('Grovyle', 'w2')], 'wild'), area, T);
  dupe = recordBattle(dupe, exit(team, [mon('Grovyle', 'w2', 0)], 'wild'), { ...area, isDupe: () => true }, T + 1);
  assert.equal(dupe.claims.route101, undefined);

  let fled = recordBattle(emptyRun(), active(team, [mon('Wurmple', 'w3')], 'wild'), area, T);
  fled = recordBattle(fled, exit(team, [mon('Wurmple', 'w3', 80)], 'wild'), area, T + 1);
  assert.equal(fled.claims.route101.outcome, 'Failed');
  assert.equal(fled.claims.route101.reason, 'Ended without a catch');
});

test('exit evidence from a fight that was not watched is ignored', () => {
  const run = recordBattle(emptyRun(), exit([mon('Treecko', 'p1')], [mon('Poochyena', 'e9', 0)], 'trainer'), calvin, T);
  assert.deepEqual(run, emptyRun());
});

test('dead Pokémon stay dead in the team after healing until revived', () => {
  const foes = [mon('Poochyena', 'e1')];
  const save = (team: Mon[], phase = 'active') =>
    ({ ...active(team, foes, 'trainer'), pc: { status: 'unavailable' }, liveInfo: { ...active(team, foes, 'trainer').liveInfo, phase, saveKey: 'g' } }) as any;
  let ws = initialWorkspace(T);
  const step = (b: Battle) => {
    const r = observe(ws, b, T);
    const id = currentAttempt(r.ws).id;
    ws = { ...r.ws, profiles: r.ws.profiles.map((p) => ({ ...p, attempts: p.attempts.map((a) => (a.id === id ? { ...a, run: recordBattle(a.run, b, calvin, T) } : a)) })) };
  };
  step(save([mon('Treecko', 'p1'), mon('Wurmple', 'p2')]));
  step(save([mon('Treecko', 'p1', 0), mon('Wurmple', 'p2')]));
  step(save([mon('Treecko', 'p1', 100), mon('Wurmple', 'p2')], 'outside'));
  step(save([mon('Treecko', 'p1', 100), mon('Wurmple', 'p2')], 'outside'));
  assert.equal(currentAttempt(ws).run.party.find((m) => m.id === 'p1')?.dead, true);
  const revived = revive(currentAttempt(ws).run, 'p1', T);
  assert.equal(revived.deaths?.p1, undefined);
  assert.equal(revived.events?.at(-1)?.kind, 'revive');
});

test('KOs are credited to the active Pokémon and its move; moves count once per turn', () => {
  const own = (move?: string) => [mon('Treecko', 'p1', 100, { nickname: 'Leafy', previousMove: move })];
  let run = recordBattle(emptyRun(), active(own(), [mon('Poochyena', 'e1')], 'trainer', 0, 1), calvin, T);
  run = recordBattle(run, active(own('Absorb'), [mon('Poochyena', 'e1', 40)], 'trainer', 0, 2), calvin, T);
  run = recordBattle(run, active(own('Absorb'), [mon('Poochyena', 'e1', 40)], 'trainer', 0, 2), calvin, T);
  run = recordBattle(run, active(own('Pound'), [mon('Poochyena', 'e1', 0)], 'trainer', 0, 3), calvin, T);
  const ko = run.events?.find((e) => e.kind === 'ko') as any;
  assert.deepEqual([ko.species, ko.nickname, ko.move, ko.foe], ['Treecko', 'Leafy', 'Pound', 'Poochyena']);
  // Poochyena at level 12 has 34 HP: 60% is 20 HP, the last 40% is 14 HP.
  assert.deepEqual(run.moveStats, { Absorb: { uses: 1, damage: 20, biggest: 20 }, Pound: { uses: 1, damage: 14, biggest: 14 } });
  const leafy = run.monStats?.p1;
  assert.equal(leafy?.kos, 1);
  assert.equal(leafy?.dealt, 34);
  assert.equal(leafy?.biggestDealt, 20);
  assert.equal(leafy?.turns, 2);
  assert.equal(leafy?.fights, 1);
});

test('turn tally: damage taken, healing from the bag, status, boosts, consumed items, close calls, OHKO and fight summary', () => {
  const me = (hp: number, extra: Partial<Mon> = {}) => [mon('Treecko', 'p1', hp, { battleStats: { hp: 40, atk: 20, def: 20, spa: 20, spd: 20, spe: 20 }, item: 'Oran Berry', ...extra })];
  const foe = (hp: number, extra: Partial<Mon> = {}) => [mon('Poochyena', 'e1', hp, { battleStats: { hp: 20, atk: 20, def: 20, spa: 20, spd: 20, spe: 20 }, ...extra }), mon('Lillipup', 'e2')];
  const step = (b: Battle, readiness?: string) => ({ ...b, liveInfo: { ...b.liveInfo!, ...(readiness ? { readiness } : {}) } }) as Battle;
  let run = recordBattle(emptyRun(), active(me(100), foe(100), 'trainer', 0, 1), calvin, T);
  // Turn 1: took 20 of 40 HP, got burned, ate the berry, raised Attack by 1.
  run = recordBattle(run, step(active(me(50, { status: 'brn', item: '', boosts: { hp: 0, atk: 1, def: 0, spa: 0, spd: 0, spe: 0 } }), foe(100), 'trainer', 0, 2), 'bag'), calvin, T);
  // Turn 2: used a potion from the bag (+12 HP), no move.
  run = recordBattle(run, active(me(80, { status: 'brn', item: '', boosts: { hp: 0, atk: 1, def: 0, spa: 0, spd: 0, spe: 0 } }), foe(100), 'trainer', 0, 3), calvin, T);
  // Turn 3: one-hit KO with Pound, while being hit down to 10%.
  run = recordBattle(run, active(me(10, { status: 'brn', item: '', previousMove: 'Pound', boosts: { hp: 0, atk: 1, def: 0, spa: 0, spd: 0, spe: 0 } }), foe(0, { status: '' }), 'trainer', 0, 4), calvin, T);
  const s = run.monStats!.p1;
  assert.deepEqual(
    { taken: s.taken, healed: s.healed, statusTaken: s.statusTaken, boosts: s.boosts, itemsUsed: s.itemsUsed, ohkos: s.ohkos, clutch: s.clutchKos, close: s.closeCalls, kos: s.kos, dealt: s.dealt },
    { taken: 48, healed: 12, statusTaken: 1, boosts: 1, itemsUsed: 1, ohkos: 1, clutch: 1, close: 1, kos: 1, dealt: 20 },
  );
  assert.deepEqual(run.itemUses, { 'Oran Berry': 1 });
  assert.equal(run.bagUses, 1);
  run = recordBattle(run, exit(me(10), [mon('Poochyena', 'e1', 0), mon('Lillipup', 'e2', 0)], 'trainer'), calvin, T);
  const fight = run.events?.find((e) => e.kind === 'fight') as any;
  assert.deepEqual([fight.turns, fight.dealt, fight.taken, fight.deaths, fight.kos], [3, 20, 48, 0, 1]);
});

test('the final blow is counted even when the next foe is already in front', () => {
  const me = [mon('Treecko', 'p1', 100, { previousMove: 'Pound', battleStats: { hp: 40, atk: 1, def: 1, spa: 1, spd: 1, spe: 1 } })];
  const foes = (a: number, b: number) => [mon('Poochyena', 'e1', a, { battleStats: { hp: 20, atk: 1, def: 1, spa: 1, spd: 1, spe: 1 } }), mon('Lillipup', 'e2', b)];
  let run = recordBattle(emptyRun(), active(me, foes(50, 100), 'trainer', 0, 1), calvin, T);
  run = recordBattle(run, active(me, foes(0, 100), 'trainer', 1, 2), calvin, T);
  assert.equal(run.monStats?.p1.dealt, 10);
  assert.equal(run.monStats?.p1.kos, 1);
});

test('a level rise on the same Pokémon is recorded once, with the place it happened', () => {
  const before = [mon('Treecko', 'p1'), mon('Wurmple', 'p2')];
  const run = { ...emptyRun(), party: [{ ...before[0], level: 14 }, before[1], mon('Ralts', 'p3')] };
  const next = recordLevelUps(run, before, { areaKey: 'route102' }, T);
  assert.deepEqual(next.events?.map((e: any) => [e.kind, e.monId, e.from, e.to, e.areaKey]), [['level', 'p1', 12, 14, 'route102']]);
  // Same team again: nothing new.
  assert.equal(recordLevelUps(next, next.party, {}, T + 1).events?.length, 1);
});

test('HP points come from the calculated max HP when the reader sends no battle stats', () => {
  // Treecko at level 12 with default IVs; without battleStats the percentage must not be used as HP.
  const treecko = mon('Treecko', 'p1', 50);
  assert.equal(treecko.battleStats, undefined);
  const max = hpPoints({ ...treecko, hp: 100 });
  assert.ok(max > 20 && max < 60, `max HP ${max}`);
  assert.equal(hpPoints(treecko), Math.round(max / 2));
  assert.equal(hpPoints({ ...treecko, battleStats: { hp: 80 } as any }), 40);
});
