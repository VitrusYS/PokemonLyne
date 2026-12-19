// Run & Bun "Mechanic Changes" document, rule by rule ("For any mechanic that's not described in
// here, assume Generation 8 mechanics"). Each test names the line of the document it checks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { battleSpeeds, damage, makeMon, type Battle, type Mon } from '../src/engine';
import { resolveTurn, type TurnAction } from '../src/turns';

const mon = (species: string, opts: Partial<Mon> = {}) => makeMon(species, 'rnb', { level: 50, pp: [10, 10, 10, 10], ...opts });
const battle = (player: Mon, foe: Mon, extra: Partial<Battle> = {}): Battle =>
  ({
    mode: 'rnb', turn: 1, team: [player, mon('Zigzagoon')], foes: [foe, mon('Wurmple')], box: [], active: 0, opponent: 0,
    weather: '', terrain: '', doubles: false, trickRoom: false, gravity: false, playerSide: {}, foeSide: {}, ...extra,
  }) as Battle;
const act = (move: string, outcome: TurnAction['outcome'] = 'min', extra: Partial<TurnAction> = {}): TurnAction =>
  ({ move, outcome, critical: false, manualDamage: 0, note: '', ...extra });

test('R&B mechanics: "Paralysis: Speed decreases by 75%"', () => {
  const free = battleSpeeds(battle(mon('Jolteon'), mon('Snorlax')))[0];
  const para = battleSpeeds(battle(mon('Jolteon', { status: 'par' }), mon('Snorlax')))[0];
  assert.equal(para, Math.floor(free * 0.25));
});

test('R&B mechanics: "Critical hit damage multiplier: 1.5"', () => {
  const b = battle(mon('Machop', { moves: ['Tackle'] }), mon('Snorlax'));
  const normal = damage(b, 'player', 'Tackle').max, crit = damage(b, 'player', 'Tackle', true).max;
  assert.ok(crit >= Math.floor(normal * 1.5) - 1 && crit <= Math.ceil(normal * 1.5) + 1, `${normal} → ${crit}`);
});

test('R&B mechanics: "Electric/Grassy/Psychic Terrains will boost damage of moves of the matching type by 50%"', () => {
  // Same damage as the move with 1.5× base power and no terrain (90 → 135).
  const stronger = damage(battle(mon('Pikachu', { moves: ['Thunderbolt'], moveEdits: { Thunderbolt: { basePower: 135 } } }), mon('Snorlax')), 'player', 'Thunderbolt');
  const terrain = damage(battle(mon('Pikachu', { moves: ['Thunderbolt'] }), mon('Snorlax'), { terrain: 'Electric' }), 'player', 'Thunderbolt');
  assert.deepEqual([terrain.min, terrain.max], [stronger.min, stronger.max]);
});

test('R&B mechanics: "Weather abilities: Will set Weather permanently"', () => {
  const b = battle(mon('Zigzagoon', { moves: ['Tackle'] }), mon('Snorlax', { moves: ['Tackle'] }));
  b.team.push(mon('Torkoal', { ability: 'Drought', item: 'Heat Rock', moves: ['Ember'] }));
  const r = resolveTurn(b, { player: act('', 'switch', { switchIndex: 2 }), foe: act('Tackle'), first: 'player', remaining: {} });
  assert.equal(r.battle.weather, 'Sun');
  assert.equal(r.battle.effectTurns?.weather, undefined);
  // It is still there many turns later.
  let next = r.battle;
  for (let i = 0; i < 9; i++) next = resolveTurn(next, { player: act('Ember', 'miss'), foe: act('Tackle', 'miss'), first: 'player', remaining: {} }).battle;
  assert.equal(next.weather, 'Sun');
});

test('R&B mechanics: "Terrain abilities: Will set Terrain permanently"', () => {
  const b = battle(mon('Zigzagoon', { moves: ['Tackle'] }), mon('Snorlax', { moves: ['Tackle'] }));
  b.team.push(mon('Rillaboom', { ability: 'Grassy Surge', item: 'Terrain Extender', moves: ['Wood Hammer'] }));
  const r = resolveTurn(b, { player: act('', 'switch', { switchIndex: 2 }), foe: act('Tackle'), first: 'player', remaining: {} });
  assert.equal(r.battle.terrain, 'Grassy');
  assert.equal(r.battle.effectTurns?.terrain, undefined);
  assert.match(r.events.map((e) => e.text).join('\n'), /Grassy Surge: Grassy Terrain for good/);
});

test('R&B mechanics: "Confuse inducing berries: Restore half HP, triggering at 1/4 HP"', () => {
  const b = battle(mon('Machop', { moves: ['Karate Chop'] }), mon('Zigzagoon', { item: 'Figy Berry', nature: 'Modest', hp: 90, moves: ['Splash'] }));
  const r = resolveTurn(b, { player: act('Karate Chop'), foe: act('Splash'), first: 'player', remaining: {} });
  const text = r.events.map((e) => e.text).join('\n');
  assert.match(text, /Figy Berry: \+56 HP/); // half of 113
  assert.match(text, /dislikes the flavor/); // still confuses a Pokémon that dislikes it
});

test('R&B mechanics: "Infatuation: Status condition not limited by gender"', () => {
  const b = battle(mon('Nidoking', { moves: ['Attract'] }), mon('Nidorino', { moves: ['Tackle'] }));
  const r = resolveTurn(b, { player: act('Attract'), foe: act('Tackle'), first: 'player', remaining: {} });
  assert.match(r.events.map((e) => e.text).join('\n'), /Nidorino: infatuated/);
});

test('Gen 8 (R&B default): Intimidate triggers Rattled', () => {
  const b = battle(mon('Zigzagoon', { moves: ['Tackle'] }), mon('Poochyena', { ability: 'Rattled', moves: ['Tackle'] }));
  b.team.push(mon('Mightyena', { ability: 'Intimidate', moves: ['Bite'] }));
  const r = resolveTurn(b, { player: act('', 'switch', { switchIndex: 2 }), foe: act('Tackle'), first: 'player', remaining: {} });
  assert.deepEqual([r.battle.foes[0].boosts.atk, r.battle.foes[0].boosts.spe], [-1, 1]);
});
