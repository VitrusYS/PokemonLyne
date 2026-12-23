// One-hit KO moves (Fissure, Guillotine, Horn Drill, Sheer Cold): expansion Cmd_tryKO, Gen 7+.
import test from 'node:test';
import assert from 'node:assert/strict';
import { damage, makeMon, type Battle, type Mon } from '../src/engine';
import { resolveTurn, type TurnAction } from '../src/turns';

const mon = (species: string, level: number, moves: string[], extra: Record<string, unknown> = {}) => makeMon(species, 'rnb', { level, moves, ...extra });
const battle = (own: Mon, foe: Mon): Battle => ({
  mode: 'rnb', turn: 1, team: [own], foes: [foe], box: [], active: 0, opponent: 0,
  weather: '', terrain: '', doubles: false, trickRoom: false, gravity: false, playerSide: {}, foeSide: {},
} as unknown as Battle);
const act = (move: string, outcome: TurnAction['outcome'] = 'max'): TurnAction => ({ move, outcome, critical: false, manualDamage: 0, note: '' });
const texts = (r: { events: { text: string }[] }) => r.events.map((e) => e.text).join('\n');

test('a one-hit KO move takes all the target’s HP when it hits, with its chance to hit shown', () => {
  const b = battle(mon('Snorlax', 65, ['Growl']), mon('Wormadam-Sandy', 70, ['Fissure']));
  const d = damage(b, 'foe', 'Fissure');
  assert.equal(d.max, d.min);
  assert.equal(d.maxPercent, 100);
  const r = resolveTurn(b, { player: act('Growl', 'skip'), foe: act('Fissure'), first: 'auto', remaining: {} });
  assert.equal(r.battle.team[0].hp, 0);
  assert.match(texts(r), /Fissure knocks the target out if it hits \(35% chance to hit\)/);
});

test('no effect on a higher-level target, through Sturdy, on a Flying type or Levitate (Fissure), on Ice types (Sheer Cold)', () => {
  const cases: [Mon, Mon, string, RegExp][] = [
    [mon('Snorlax', 75, ['Growl']), mon('Vikavolt', 69, ['Guillotine']), 'Guillotine', /higher level/],
    [mon('Golem', 65, ['Growl'], { ability: 'Sturdy' }), mon('Wormadam-Sandy', 70, ['Fissure']), 'Fissure', /Sturdy/],
    [mon('Pidgeot', 65, ['Growl']), mon('Wormadam-Sandy', 70, ['Fissure']), 'Fissure', /doesn't affect/],
    [mon('Bronzong', 65, ['Growl'], { ability: 'Levitate' }), mon('Wormadam-Sandy', 70, ['Fissure']), 'Fissure', /isn't on the ground/],
    [mon('Glalie', 65, ['Growl']), mon('Lapras', 70, ['Sheer Cold']), 'Sheer Cold', /Ice types/],
  ];
  for (const [own, foe, move, why] of cases) {
    const r = resolveTurn(battle(own, foe), { player: act('Growl', 'skip'), foe: act(move), first: 'auto', remaining: {} });
    assert.equal(r.battle.team[0].hp, 100, move);
    assert.match(texts(r), why);
  }
  // Mold Breaker ignores Sturdy.
  const mold = resolveTurn(battle(mon('Golem', 65, ['Growl'], { ability: 'Sturdy' }), mon('Excadrill', 70, ['Fissure'], { ability: 'Mold Breaker' })), { player: act('Growl', 'skip'), foe: act('Fissure'), first: 'auto', remaining: {} });
  assert.equal(mold.battle.team[0].hp, 0);
});

test('Focus Sash still leaves 1 HP against a one-hit KO move from full HP', () => {
  const r = resolveTurn(battle(mon('Snorlax', 65, ['Growl'], { item: 'Focus Sash' }), mon('Wormadam-Sandy', 70, ['Fissure'])), { player: act('Growl', 'skip'), foe: act('Fissure'), first: 'auto', remaining: {} });
  assert.ok(r.battle.team[0].hp > 0);
});
