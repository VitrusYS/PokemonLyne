import test from 'node:test';
import assert from 'node:assert/strict';
import { makeMon, type Battle, type Mon } from '../src/engine';
import { recordBattle } from '../src/runEvents';
import { dismissWarning, ruleWarnings } from '../src/rules';
import { correctionOf, currentAttempt, emptyRun, initialWorkspace, trackEncounters, undoCorrection, updateRun } from '../src/workspace';
import { levelCapFor, trainers } from '../src/catalog';

const mon = (species: string, id: string, level = 12, extra: Partial<Mon> = {}) =>
  ({ ...makeMon(species, 'rnb', { level }), id, hp: 100, ...extra }) as Mon;
const fight = (team: Mon[], foes: Mon[], session = 's1'): Battle =>
  ({
    mode: 'rnb', team, foes, active: 0, opponent: 0, turn: 1, weather: '', terrain: '', doubles: false,
    trickRoom: false, gravity: false, playerSide: {}, foeSide: {},
    liveInfo: { session, sequence: 1, phase: 'active', battleType: 'trainer', unknown: [], warnings: [] },
  }) as any;
const T = 1000;

test('the level cap comes from the next trainer’s split section', () => {
  const first = levelCapFor(emptyRun());
  assert.equal(first?.cap, 12);
  const brawlyIndex = trainers.findIndex((t: any) => t.name === 'Leader Brawly');
  assert.equal(levelCapFor({ ...emptyRun(), cursor: brawlyIndex })?.cap, 21);
});

test('team members above the cap warn; dead ones and the box do not', () => {
  const run = {
    ...emptyRun(),
    party: [mon('Treecko', 'a', 13, { nickname: 'Leaf' }), mon('Wurmple', 'b', 12), mon('Zigzagoon', 'c', 15)],
    box: [mon('Poochyena', 'd', 30)],
    deaths: { c: { monId: 'c', species: 'Zigzagoon', level: 15, at: T } },
  };
  const warnings = ruleWarnings(run, { cap: 12, name: 'Aqua Grunt' });
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0].kind, 'over-cap');
  assert.match(warnings[0].text, /Leaf \(Treecko\) Lv\. 13/);
  assert.doesNotMatch(warnings[0].text, /Zigzagoon|Poochyena/);
  // Dismissed until someone else goes over.
  const dismissed = dismissWarning(run, warnings[0].id);
  assert.equal(ruleWarnings(dismissed, { cap: 12, name: 'Aqua Grunt' }).length, 0);
  const another = { ...dismissed, party: [...dismissed.party, mon('Ralts', 'e', 14)] };
  assert.equal(ruleWarnings(another, { cap: 12, name: 'Aqua Grunt' }).length, 1);
});

test('a dead Pokémon sent into a later fight is a rule break, reported once per fight', () => {
  const dead = mon('Treecko', 'p1');
  let run = { ...emptyRun(), deaths: { p1: { monId: 'p1', species: 'Treecko', level: 12, at: T } } };
  run = recordBattle(run, fight([dead], [mon('Poochyena', 'e1')]), { trainerName: 'Youngster Calvin' }, T + 10);
  run = recordBattle(run, { ...fight([dead], [mon('Poochyena', 'e1')]), turn: 2 } as any, {}, T + 11);
  const breaks = (run.events ?? []).filter((e) => e.kind === 'rule');
  assert.equal(breaks.length, 1);
  assert.match(ruleWarnings(run, undefined)[0].text, /Treecko died earlier and was used in battle against Youngster Calvin/);
  // A living Pokémon is not flagged.
  const fine = recordBattle(emptyRun(), fight([mon('Treecko', 'p2')], [mon('Poochyena', 'e1')]), {}, T);
  assert.equal((fine.events ?? []).filter((e) => e.kind === 'rule').length, 0);
});

test('a catch in a used area and a duplicate catch are recorded as rule breaks', () => {
  const ws0 = initialWorkspace(T), id = currentAttempt(ws0).id;
  const after = (party: Mon[]) => ({ ...fight(party, []), foes: [], liveInfo: { session: 's', sequence: 2, phase: 'outside', unknown: [], warnings: [] } }) as any;
  const used = { ...emptyRun(), party: [mon('Treecko', 'p1')], claims: { route101: { outcome: 'Caught', species: 'Zigzagoon', date: T } }, lastWild: { areaKey: 'route101', species: 'Wurmple', at: T } } as any;
  // trackEncounters reads the team the live feed already wrote into the run.
  const withTeam = (run: any, party: Mon[]) => updateRun(ws0, id, () => ({ ...run, party }));
  let ws = withTeam(used, [mon('Treecko', 'p1'), mon('Wurmple', 'w1')]);
  ws = trackEncounters(ws, id, used, after([mon('Treecko', 'p1'), mon('Wurmple', 'w1')]), undefined, T + 1);
  let run = currentAttempt(ws).run;
  assert.equal(run.claims.route101.species, 'Zigzagoon');
  assert.match(ruleWarnings(run, undefined, () => 'Route 101')[0].text, /Caught Wurmple on Route 101, but the area's encounter was already used/);

  const free = { ...emptyRun(), party: [mon('Treecko', 'p1')], lastWild: { areaKey: 'route102', species: 'Grovyle', at: T } } as any;
  ws = withTeam(free, [mon('Treecko', 'p1'), mon('Grovyle', 'g1')]);
  ws = trackEncounters(ws, id, free, after([mon('Treecko', 'p1'), mon('Grovyle', 'g1')]), undefined, T + 2, () => true);
  run = currentAttempt(ws).run;
  assert.equal(run.claims.route102.outcome, 'Caught');
  assert.equal(ruleWarnings(run, undefined)[0].kind, 'dupe-catch');

  // The same Pokémon the player already entered by hand is not a second encounter.
  const manual = { ...used, claims: { route101: { outcome: 'Caught', species: 'Wurmple', date: T } } };
  ws = withTeam(manual, [mon('Treecko', 'p1'), mon('Wurmple', 'w1')]);
  ws = trackEncounters(ws, id, manual, after([mon('Treecko', 'p1'), mon('Wurmple', 'w1')]), undefined, T + 3);
  assert.equal(ruleWarnings(currentAttempt(ws).run, undefined).length, 0);
});

test('undoing a correction reverts only what it changed', () => {
  const before = { ...emptyRun(), cursor: 2, wins: { a: T }, claims: { route101: { outcome: 'Caught' } }, events: [{ kind: 'revive', at: T, monId: 'x', species: 'Treecko' }] } as any;
  const after = { ...before, cursor: 5, wins: { ...before.wins, b: T + 1 }, claims: {}, events: [...before.events, { kind: 'revive', at: T + 1, monId: 'y', species: 'Ralts' }] };
  const correction = correctionOf(before, after);
  // Live tracking keeps recording in the meantime.
  const later = { ...after, wins: { ...after.wins, c: T + 2 }, events: [...after.events, { kind: 'revive', at: T + 2, monId: 'z', species: 'Wurmple' }] };
  const undone = undoCorrection(later, correction);
  assert.equal(undone.cursor, 2);
  assert.deepEqual(undone.wins, { a: T, c: T + 2 });
  assert.deepEqual(undone.claims, { route101: { outcome: 'Caught' } });
  assert.deepEqual(undone.events?.map((e: any) => e.monId), ['x', 'z']);
  // A field that did not exist before is removed again.
  const noDeaths = undoCorrection({ ...before, deaths: { q: {} } } as any, correctionOf(before, { ...before, deaths: { q: {} } } as any));
  assert.deepEqual(noDeaths.deaths, {});
});
