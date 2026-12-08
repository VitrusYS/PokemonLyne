import test from 'node:test';
import assert from 'node:assert/strict';
import { makeMon, type Battle, type Mon } from '../src/engine';
import { recordBattle, revive } from '../src/runEvents';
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

test('a dead Pokémon sent into a later fight is a rule break, reported once per fight', () => {
  const dead = mon('Treecko', 'p1');
  let run = { ...emptyRun(), deaths: { p1: { monId: 'p1', species: 'Treecko', level: 12, at: T } } };
  run = recordBattle(run, fight([dead], [mon('Poochyena', 'e1')]), { trainerName: 'Youngster Calvin' }, T + 10);
  run = recordBattle(run, { ...fight([dead], [mon('Poochyena', 'e1')]), turn: 2 } as any, {}, T + 11);
  const breaks = (run.events ?? []).filter((e) => e.kind === 'rule');
  assert.equal(breaks.length, 1);
  assert.match(ruleWarnings(run)[0].text, /Treecko died earlier and was used in battle against Youngster Calvin/);
  // A living Pokémon is not flagged.
  const fine = recordBattle(emptyRun(), fight([mon('Treecko', 'p2')], [mon('Poochyena', 'e1')]), {}, T);
  assert.equal((fine.events ?? []).filter((e) => e.kind === 'rule').length, 0);
});

test('a catch in a used area or a duplicate catch is tagged Illegal and marked dead', () => {
  const ws0 = initialWorkspace(T), id = currentAttempt(ws0).id;
  const after = (party: Mon[]) => ({ ...fight(party, []), foes: [], liveInfo: { session: 's', sequence: 2, phase: 'outside', unknown: [], warnings: [] } }) as any;
  const used = { ...emptyRun(), party: [mon('Treecko', 'p1')], claims: { route101: { outcome: 'Caught', species: 'Zigzagoon', date: T } }, lastWild: { areaKey: 'route101', species: 'Wurmple', at: T } } as any;
  // trackEncounters reads the team the live feed already wrote into the run.
  const withTeam = (run: any, party: Mon[]) => updateRun(ws0, id, () => ({ ...run, party }));
  let ws = withTeam(used, [mon('Treecko', 'p1'), mon('Wurmple', 'w1')]);
  ws = trackEncounters(ws, id, used, after([mon('Treecko', 'p1'), mon('Wurmple', 'w1')]), undefined, T + 1);
  let run = currentAttempt(ws).run;
  assert.equal(run.claims.route101.species, 'Zigzagoon');
  assert.deepEqual(run.illegal, { w1: { rule: 'used-area', at: T + 1 } });
  assert.equal(run.deaths?.w1?.illegal, 'used-area');
  assert.equal(run.deaths?.w1?.areaKey, 'route101');
  // The tag replaces the warning, and the illegal "death" is not a death in the history.
  assert.equal(ruleWarnings(run).length, 0);
  assert.equal((run.events ?? []).filter((e) => e.kind === 'death').length, 0);
  assert.equal((run.events ?? []).filter((e) => e.kind === 'rule').length, 1);

  const free = { ...emptyRun(), party: [mon('Treecko', 'p1')], lastWild: { areaKey: 'route102', species: 'Grovyle', at: T } } as any;
  ws = withTeam(free, [mon('Treecko', 'p1'), mon('Grovyle', 'g1')]);
  ws = trackEncounters(ws, id, free, after([mon('Treecko', 'p1'), mon('Grovyle', 'g1')]), undefined, T + 2, () => true);
  run = currentAttempt(ws).run;
  // Owner's rule: an illegal catch changes nothing about the area; it stays free.
  assert.equal(run.claims.route102, undefined);
  assert.equal((run.events ?? []).filter((e) => e.kind === 'encounter').length, 0);
  assert.equal(run.lastWild, undefined);
  assert.equal(run.illegal?.g1?.rule, 'dupe-catch');
  assert.equal(run.deaths?.g1?.illegal, 'dupe-catch');

  // Bringing an illegal catch back removes the mark without counting as a revive.
  const back = revive(run, 'g1', T + 3);
  assert.equal(back.deaths?.g1, undefined);
  assert.equal((back.events ?? []).filter((e) => e.kind === 'revive').length, 0);

  // A legal catch gets neither.
  const legal = { ...free, lastWild: { areaKey: 'route103', species: 'Wingull', at: T } };
  ws = withTeam(legal, [mon('Treecko', 'p1'), mon('Wingull', 'x1')]);
  ws = trackEncounters(ws, id, legal, after([mon('Treecko', 'p1'), mon('Wingull', 'x1')]), undefined, T + 4, () => false);
  run = currentAttempt(ws).run;
  assert.equal(run.illegal?.x1, undefined);
  assert.equal(run.deaths?.x1, undefined);

  // The same Pokémon the player already entered by hand is not a second encounter.
  const manual = { ...used, claims: { route101: { outcome: 'Caught', species: 'Wurmple', date: T } } };
  ws = withTeam(manual, [mon('Treecko', 'p1'), mon('Wurmple', 'w1')]);
  ws = trackEncounters(ws, id, manual, after([mon('Treecko', 'p1'), mon('Wurmple', 'w1')]), undefined, T + 3);
  assert.equal(currentAttempt(ws).run.illegal, undefined);
  assert.equal(ruleWarnings(currentAttempt(ws).run).length, 0);
});

test('warnings recorded before the Illegal tag existed still show', () => {
  const run = { ...emptyRun(), events: [{ kind: 'rule', rule: 'dupe-catch', at: T, species: 'Grovyle', monId: 'g1' }] } as any;
  assert.equal(ruleWarnings(run)[0].kind, 'dupe-catch');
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

test('a wild Pokémon that got away is forgotten once the player moves on, so a later gift is not a catch', () => {
  const ws0 = initialWorkspace(T), id = currentAttempt(ws0).id;
  const outside = (party: Mon[]) => ({ ...fight(party, []), foes: [], liveInfo: { session: 's', sequence: 3, phase: 'outside', unknown: [], warnings: [] } }) as any;
  const failed = {
    ...emptyRun(),
    party: [mon('Treecko', 'p1')],
    claims: { route101: { outcome: 'Failed', species: 'Wurmple', date: T, automatic: true, reason: 'Ended without a catch' } },
    lastWild: { areaKey: 'route101', species: 'Wurmple', at: T },
  } as any;
  // Walking into another area drops the remembered wild Pokémon.
  let ws = updateRun(ws0, id, () => failed);
  ws = trackEncounters(ws, id, failed, outside([mon('Treecko', 'p1')]), 'route102', T + 1);
  let run = currentAttempt(ws).run;
  assert.equal(run.lastWild, undefined);
  // A Wurmple received later (gift, trade, egg) changes nothing.
  const later = run;
  ws = updateRun(ws, id, (r) => ({ ...r, party: [mon('Treecko', 'p1'), mon('Wurmple', 'gift1')] }));
  ws = trackEncounters(ws, id, later, outside([mon('Treecko', 'p1'), mon('Wurmple', 'gift1')]), 'route102', T + 2);
  run = currentAttempt(ws).run;
  assert.equal(run.claims.route101.outcome, 'Failed');
  assert.equal(run.illegal, undefined);
  assert.equal(run.deaths, undefined);

  // A trainer battle also ends the wait for catch evidence.
  ws = updateRun(ws0, id, () => failed);
  ws = trackEncounters(ws, id, failed, fight([mon('Treecko', 'p1')], [mon('Poochyena', 'e1')]), 'route101', T + 3);
  assert.equal(currentAttempt(ws).run.lastWild, undefined);

  // Staying in the same area (nickname screen, sent to the PC) keeps waiting for the catch.
  ws = updateRun(ws0, id, () => failed);
  ws = trackEncounters(ws, id, failed, outside([mon('Treecko', 'p1')]), 'route101', T + 4);
  ws = trackEncounters(ws, id, failed, outside([mon('Treecko', 'p1')]), undefined, T + 5);
  assert.equal(currentAttempt(ws).run.lastWild?.species, 'Wurmple');
});

test('the Elite Four version an attempt does not use is hidden; singles stands in until chosen', async () => {
  const { trainers, nextTrainer, leagueHidden } = await import('../src/catalog.js');
  const sidney = trainers.findIndex((t: any) => t.id === 'league::elitefoursidney');
  const singles = trainers[sidney], doubles = trainers[sidney + 1];
  const run = (league?: string) => ({ cursor: sidney, wins: {}, league }) as any;
  assert.equal(nextTrainer(run()).id, singles.id);
  assert.equal(leagueHidden(doubles, run()), false, 'nothing hidden before choosing');
  assert.equal(leagueHidden(doubles, run('singles')), true);
  assert.equal(leagueHidden(singles, run('doubles')), true);
  assert.equal(nextTrainer(run('doubles')).id, doubles.id);
  assert.equal(nextTrainer({ ...run('singles'), cursor: sidney + 1 }).name, 'Elite Four Phoebe');
});
