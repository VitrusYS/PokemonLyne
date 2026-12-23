// Every double battle in the game: each move of both of the trainer's leads resolves in a planned doubles turn
// (with the trainer's field from the Trainer Battles section notes) without an error or a simulation gap.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import progression from '../src/data/progression.json';
import { makeMon, type Battle } from '../src/engine';
import { resolveTurn, type TurnAction, type TurnInput } from '../src/turns';
import { trainerRoster } from '../src/trainers';
import { startOfBattle } from '../src/rnbFields';
import { withDefaultLeads } from '../src/doubles';

type Entry = { id: string; name: string; doubles?: boolean; calculatorNames: string[] };
const all: Entry[] = [];
const walk = (o: unknown) => {
  if (Array.isArray(o)) o.forEach(walk);
  else if (o && typeof o === 'object') {
    if ('calculatorNames' in o) all.push(o as Entry);
    Object.values(o).forEach(walk);
  }
};
walk(progression);
const GAPS = /isn't simulated|not simulated yet|not modeled/;
const skip: TurnAction = { move: '', outcome: 'skip', critical: false, manualDamage: 0, note: '' };

test('R&B doubles sweep: every lead move of every double battle resolves without a gap', () => {
  const doubles = all.filter((t) => t.doubles || t.id.includes(':double'));
  assert.ok(doubles.length >= 60, `${doubles.length}`);
  const problems: string[] = [];
  for (const t of doubles) {
    const name = t.calculatorNames[0] ?? t.name;
    const roster = trainerRoster(name) as unknown as { species: string; level: number; ability: string; item?: string; nature: string; moves: string[] }[];
    if (!roster) { problems.push(`${name}: no roster`); continue; }
    const level = Math.max(...roster.map((m) => m.level));
    for (const slot of [0, 1] as const)
      for (const move of roster[slot]?.moves ?? []) {
        const foes = roster.map((m) => makeMon(m.species, 'rnb', { level: m.level, ability: m.ability, item: m.item ?? '', nature: m.nature, moves: m.moves, pp: [10, 10, 10, 10] }));
        const team = ['Marshtomp', 'Ralts', 'Zigzagoon'].map((s) => makeMon(s, 'rnb', { level, moves: ['Growl'], pp: [10, 10, 10, 10] }));
        const b = startOfBattle(withDefaultLeads({ mode: 'rnb', turn: 1, team, foes, box: [], active: 0, opponent: 0, weather: '', terrain: '', doubles: true, trickRoom: false, gravity: false, playerSide: {}, foeSide: {} } as unknown as Battle), t.id).battle;
        const a: TurnAction = { move, outcome: 'max', critical: false, manualDamage: 0, note: '', target: { side: 'player', slot: 0 } };
        const r = resolveTurn(b, { player: skip, player2: skip, foe: slot === 0 ? a : skip, foe2: slot === 1 ? a : skip, first: 'auto', remaining: {} } as TurnInput);
        const where = `${name} ${roster[slot].species} ${move}`;
        if (r.error && !/cannot use Belch/.test(r.error)) problems.push(`${where}: ${r.error}`);
        const gap = r.events.find((e) => GAPS.test(e.text));
        if (gap) problems.push(`${where}: ${gap.text}`);
      }
  }
  assert.deepEqual(problems, []);
});
