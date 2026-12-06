import test from 'node:test';
import assert from 'node:assert/strict';
import { makeMon, type Battle, type Mon } from '../src/engine';
import { recordBattle, revive } from '../src/runEvents';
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
  assert.deepEqual(run.moveUses, { Absorb: 1, Pound: 1 });
});
