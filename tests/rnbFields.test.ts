// Run & Bun battle fields: the permanent overworld weather/effects a trainer fight starts with
// (Trainer Battles section notes, Mechanic Changes) and the leads' weather/terrain abilities.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import progression from '../src/data/progression.json' with { type: 'json' };
import { makeMon, type Battle, type Mon } from '../src/engine';
import { resolveTurn, type TurnAction } from '../src/turns';
import { liveBadges } from '../src/battle-pages.jsx';
import { RNB_TRAINER_FIELDS, startOfBattle } from '../src/rnbFields';
import { planFor } from '../src/planner/planFor.js';
import { pairing } from '../src/matchups';

const trainers = (progression as any).trainers as { id: string; name: string }[];
const trainer = (id: string) => trainers.find((t) => t.id === id)!;
const party = (species: string, level: number, opts = {}) => [makeMon(species, 'rnb', { level, moves: ['Tackle'], ...opts })];

test('every field entry names a real trainer', () => {
  const known = new Set(trainers.map((t) => t.id));
  assert.deepEqual(Object.keys(RNB_TRAINER_FIELDS).filter((id) => !known.has(id)), []);
});

test('Route 111 desert: Picnicker Irene’s battle starts in a sandstorm that never ends', () => {
  const b = planFor(trainer('flannery:route111:picnickerirene'), party('Swampert', 45));
  assert.equal(b.weather, 'Sand');
  assert.equal(b.effectTurns?.weather, undefined);
  // Route 111 North (Cool Trainer Wilton) has no sandstorm.
  assert.equal(planFor(trainer('flannery:route111:cooltrainerwilton'), party('Swampert', 45)).weather, '');
});

test('Cool Trainer Brooke: Vanilluxe leads with Snow Warning, so the battle starts in permanent hail', () => {
  const b = planFor(trainer('flannery:route111:cooltrainerbrooke'), party('Swampert', 45));
  assert.equal(b.foes[0].species, 'Vanilluxe');
  assert.equal(b.weather, 'Hail');
  assert.equal(b.effectTurns?.weather, undefined);
});

test('Rival on Cycling Road: Indeedee leads with Psychic Surge, so Psychic Terrain is up from the start', () => {
  const b = planFor(trainer('norman:route110:trainerrivalcyclingroadsceptile'), party('Swampert', 38));
  assert.equal(b.terrain, 'Psychic');
});

test('Route 119 East: the bridge rival fights in permanent rain and Electric Terrain', () => {
  const b = planFor(trainer('winona:route119:trainerrivalbridgesceptile:double'), party('Swampert', 66));
  assert.equal(b.weather, 'Rain');
  assert.equal(b.terrain, 'Electric');
});

test('a lead’s weather ability replaces the area weather; between two leads the slower one wins', () => {
  // Route 119 West rain, but your Drought lead turns it to sun.
  const sun = planFor(trainer('winona:route119:bugmaniactaylor'), party('Torkoal', 60, { ability: 'Drought' }));
  assert.equal(sun.weather, 'Sun');
  const base = planFor({ id: 'x', name: 'x', calculatorNames: [] }, party('Ninetales', 50, { ability: 'Drought' }));
  base.foes = [makeMon('Politoed', 'rnb', { level: 50, ability: 'Drizzle', moves: ['Surf'] })];
  const r = startOfBattle({ ...base, weather: '' });
  assert.equal(r.battle.weather, 'Rain', r.events.join('\n')); // Ninetales is faster, so Politoed's Drizzle comes last
  assert.match(r.events.join('\n'), /Drought[\s\S]*Drizzle/);
});

test('Mt. Pyre summit gives the opponent permanent Tailwind; Seafloor Cavern gives Aurora Veil except for Archie', () => {
  assert.equal(planFor(trainer('tate-liza:mtpyre:aqualeaderarchie'), party('Swampert', 76)).foeSide.isTailwind, true);
  assert.equal(planFor(trainer('tate-liza:mtpyre:teamaquagruntmtpyre1'), party('Swampert', 76)).foeSide.isTailwind, undefined);
  assert.equal(planFor(trainer('juan:seafloorcavern:aquaadminshelly'), party('Swampert', 89)).foeSide.isAuroraVeil, true);
  assert.equal(planFor(trainer('juan:seafloorcavern:aqualeaderarchie'), party('Swampert', 89)).foeSide.isAuroraVeil, undefined);
});

test('Magma Hideout final room: permanent Magma Storm binds your party (1/8 HP each turn, no switching)', () => {
  const b = planFor(trainer('tate-liza:magmahideout:magmaleadermaxie'), party('Swampert', 79));
  assert.equal(b.playerMagmaStorm, true);
  assert.equal(b.fieldNotes, undefined);
  const sw = (species: string, extra = {}) => makeMon(species, 'rnb', { level: 50, moves: ['Splash'], pp: [10], ...extra });
  const start = (lead: Mon) => startOfBattle({
    mode: 'rnb', turn: 1, team: [lead, sw('Pidgeot')], foes: [sw('Snorlax')], box: [], active: 0, opponent: 0, weather: '', terrain: '',
    doubles: false, trickRoom: false, gravity: false, playerSide: {}, foeSide: {},
  } as unknown as Battle, 'tate-liza:magmahideout:magmaleadermaxie');
  const act = (extra: Partial<TurnAction> = {}) => ({ move: 'Splash', outcome: 'max', critical: false, manualDamage: 0, note: '', ...extra } as TurnAction);
  const { battle, events } = start(sw('Machamp'));
  assert.match(events.join(' '), /Magma Storm on your party for good/);
  // End of turn: your Pokémon loses 1/8 of its max HP; the opponent doesn't.
  const r = resolveTurn(battle, { player: act(), foe: act(), first: 'auto', remaining: {} });
  assert.equal(r.error, undefined);
  assert.ok(Math.abs(r.battle.team[0].hp - 87.5) < 1, String(r.battle.team[0].hp));
  assert.equal(r.battle.foes[0].hp, 100);
  assert.match(r.events.map((e) => e.text).join('\n'), /Magma Storm \(this area\)/);
  // No switching out, except Ghost types and Shed Shell.
  assert.match(resolveTurn(battle, { player: act({ outcome: 'switch', switchIndex: 1 }), foe: act(), first: 'auto', remaining: {} }).error ?? '', /Magma Storm keeps your Pokémon from switching out/);
  for (const lead of [sw('Gengar'), sw('Machamp', { item: 'Shed Shell' })])
    assert.equal(resolveTurn(start(lead).battle, { player: act({ outcome: 'switch', switchIndex: 1 }), foe: act(), first: 'auto', remaining: {} }).error, undefined);
  // Magic Guard takes no damage from it.
  const guard = resolveTurn(start(sw('Clefable', { ability: 'Magic Guard' })).battle, { player: act(), foe: act(), first: 'auto', remaining: {} });
  assert.equal(guard.battle.team[0].hp, 100);
  assert.ok(liveBadges(battle, 'player').some((x: { text: string }) => x.text === 'Magma Storm · this area'));
  assert.ok(!liveBadges(battle, 'foe').some((x: { text: string }) => /Magma Storm/.test(x.text)));
});

test('matchups use the area field: a Rock type gets the sandstorm Sp. Def boost in the desert', () => {
  const own = makeMon('Gengar', 'rnb', { level: 45, moves: ['Shadow Ball'] });
  const foe = makeMon('Sudowoodo', 'rnb', { level: 45, moves: ['Rock Slide'] });
  const clear = pairing(own, foe);
  const sand = pairing(own, foe, RNB_TRAINER_FIELDS['flannery:route111:camperbeau']);
  assert.ok(sand.offense!.minPercent < clear.offense!.minPercent, `${sand.offense!.minPercent} < ${clear.offense!.minPercent}`);
});

test('Routes 120 and 123: every trainer on the route fights in permanent rain', () => {
  for (const t of trainers.filter((t) => /:route12[03]/.test(t.id)))
    assert.equal(RNB_TRAINER_FIELDS[t.id]?.weather, 'Rain', t.name);
});

test('timeline: trainers under the same permanent field share one band, named after it', async () => {
  const { fieldBands } = await import('../src/timelineLayout');
  const entry = (key: string, kind: 'trainer' | 'encounter' = 'trainer') => ({ key, kind, width: 100 });
  const placed = ['a', 'b', 'area', 'c', 'd', 'e'].map((k, i) => ({ entry: entry(k, k === 'area' ? 'encounter' : 'trainer'), x: i * 200 }));
  const fields: Record<string, { label: string; kind: string }> = { b: { label: 'Rain', kind: 'rain' }, c: { label: 'Rain', kind: 'rain' }, e: { label: 'Sandstorm', kind: 'sand' } };
  // b (x 200) and c (x 600) share the rain band across the encounter card; e gets its own.
  assert.deepEqual(fieldBands(placed, (e) => fields[e.key], 10), [
    { x: 190, width: 520, label: 'Rain', kind: 'rain' },
    { x: 990, width: 120, label: 'Sandstorm', kind: 'sand' },
  ]);
});
