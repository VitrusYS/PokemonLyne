// Live in double battles shows the four-way doubles view (planner's DoublesDetail, read-only).
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { importLiveSnapshot } from '../src/live';
import { makeMon, pokemon } from '../src/engine';
(globalThis as unknown as { React: typeof React }).React = React;
const stats = (n: number) => ({ hp: n, atk: n, def: n, spa: n, spd: n, spe: n });
const ABILITY: Record<string, string> = { Treecko: 'Overgrow', Starly: 'Keen Eye', Lillipup: 'Vital Spirit', Poochyena: 'Rattled', Pidgey: 'Keen Eye' };
const MOVES: Record<string, string[]> = { Treecko: ['Pound', 'Leer', '', ''], Starly: ['Tackle', 'Growl', '', ''], Lillipup: ['Tackle', 'Bite', 'Sand Attack', ''], Poochyena: ['Bite', 'Quick Attack', 'Sand Attack', ''], Pidgey: ['Tackle', 'Sand Attack', '', ''] };
function rec(species: string, level: number, id: string, slot: number) {
  const set = makeMon(species, 'rnb', { level, nature: 'Hardy', ability: ABILITY[species], ivs: stats(31) as any, evs: stats(0) as any });
  const p = pokemon(set, 'rnb'); const maxHP = p.maxHP(); const moveNames = MOVES[species];
  return { id, slot, speciesName: species, level, hp: maxHP, maxHP, attack: p.rawStats.atk, defense: p.rawStats.def, speed: p.rawStats.spe, spAttack: p.rawStats.spa, spDefense: p.rawStats.spd,
    heldItem: 0, itemName: '', abilityName: ABILITY[species], natureName: 'Hardy', statusName: '', moveNames, pp: moveNames.map((m) => (m ? 20 : 0)), ivs: stats(31), evs: stats(0) };
}

test('Live double battle: all four Pokémon are shown with damage per target and the AI odds per move', async () => {
  const party = [rec('Treecko', 10, 'p1', 1), rec('Starly', 10, 'p2', 2)];
  const enemy = [rec('Lillipup', 10, 'e1', 1), rec('Poochyena', 10, 'e2', 2), rec('Pidgey', 10, 'e3', 3)];
  const battlers = [{ ...party[0], side: 'player', position: 0 }, { ...enemy[0], side: 'enemy', position: 1 }, { ...party[1], side: 'player', position: 2 }, { ...enemy[1], side: 'enemy', position: 3 }];
  const st: any = importLiveSnapshot({ schemaVersion: 1, kind: 'party', sessionId: 's1', profile: 'runbun-test', capturedAt: 1, sequence: 1, party,
    battle: { inBattle: true, phase: 'active', type: 'trainer', battlerCount: 4, battlers, enemyParty: enemy, turnCounter: 1, readiness: 'action' } });
  const b = st.battle;
  assert.equal(b.doubles, true);
  assert.deepEqual([b.active, b.active2, b.opponent, b.opponent2], [0, 1, 0, 1]);
  const { DoublesDetail } = await import('../src/planner/DoublesDetail.jsx');
  const text = renderToStaticMarkup(React.createElement(DoublesDetail, { battle: b, readOnly: true })).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  for (const who of ['Treecko Lv 10 · your left', 'Starly Lv 10 · your right', 'Lillipup Lv 10 · their left', 'Poochyena Lv 10 · their right']) assert.ok(text.includes(who), who);
  assert.match(text, /Bite Treecko \d+–\d+% [\d.]+–[\d.]+% \d+–\d+ HP \d+%/); // damage on the shown target, second target, AI odds
});

test('the Full calculator in a double battle also shows all four', async () => {
  const party = [rec('Treecko', 10, 'p1', 1), rec('Starly', 10, 'p2', 2)];
  const enemy = [rec('Lillipup', 10, 'e1', 1), rec('Poochyena', 10, 'e2', 2)];
  const battlers = [{ ...party[0], side: 'player', position: 0 }, { ...enemy[0], side: 'enemy', position: 1 }, { ...party[1], side: 'player', position: 2 }, { ...enemy[1], side: 'enemy', position: 3 }];
  const st: any = importLiveSnapshot({ schemaVersion: 1, kind: 'party', sessionId: 's1', profile: 'runbun-test', capturedAt: 1, sequence: 1, party,
    battle: { inBattle: true, phase: 'active', type: 'trainer', battlerCount: 4, battlers, enemyParty: enemy, turnCounter: 1, readiness: 'action' } });
  const { Calculator } = await import('../src/calculator.jsx');
  const noop = () => {};
  const text = renderToStaticMarkup(React.createElement(Calculator, { battle: st.battle, onChange: noop, crit: false, setCrit: noop, damageMode: 'high', setDamageMode: noop, actions: {}, setActions: noop })).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  assert.ok(text.includes('Poochyena Lv 10 · their right'), text.slice(0, 300));
});
