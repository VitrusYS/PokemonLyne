// Run & Bun follows Gen 8 wherever Mechanic Changes says nothing: Gems ×1.3, Stench doesn't stack,
// Soul Dew is +1 Sp. Atk/Sp. Def (Mechanic Changes), and sleep restarts when a sleeping Pokémon enters.
import test from 'node:test';
import assert from 'node:assert/strict';
import { damage, makeMon, type Battle, type Mon } from '../src/engine';
import { resolveTurn, type TurnAction } from '../src/turns';
import { switchEntry } from '../src/battleEffects';

const act = (move: string, outcome: TurnAction['outcome'] = 'max'): TurnAction => ({ move, outcome, critical: false, manualDamage: 0, note: '' });
const mon = (species: string, moves: string[], extra: Partial<Mon> = {}) => makeMon(species, 'rnb', { level: 50, moves, pp: moves.map(() => 10), ...extra });
const battle = (team: Mon[], foes: Mon[]): Battle => ({
  mode: 'rnb', turn: 1, team, foes, box: [], active: 0, opponent: 0, weather: '', terrain: '', doubles: false,
  trickRoom: false, gravity: false, playerSide: {}, foeSide: {},
} as unknown as Battle);
const texts = (r: { events: { text: string }[] }) => r.events.map((e) => e.text).join('\n');

test('a Gem makes its move 1.3× stronger (Gen 6+), not 1.5×', () => {
  const plain = damage(battle([mon('Snorlax', ['Body Slam'])], [mon('Blissey', ['Calm Mind'])]), 'player', 'Body Slam');
  const gem = damage(battle([mon('Snorlax', ['Body Slam'], { item: 'Normal Gem' })], [mon('Blissey', ['Calm Mind'])]), 'player', 'Body Slam');
  const ratio = gem.max / plain.max;
  assert.ok(ratio > 1.25 && ratio < 1.35, `ratio ${ratio}`);
});

test('Soul Dew gives Latios +1 Sp. Atk and +1 Sp. Def, the same as a +1 stage', () => {
  const foe = [mon('Blissey', ['Calm Mind'])];
  const dew = damage(battle([mon('Latios', ['Psychic'], { item: 'Soul Dew' })], foe), 'player', 'Psychic');
  const stage = damage(battle([mon('Latios', ['Psychic'], { boosts: { hp: 0, atk: 0, def: 0, spa: 1, spd: 0, spe: 0 } })], foe), 'player', 'Psychic');
  assert.equal(dew.max, stage.max);
  // On top of +6 it stays +6 (a stage, not a multiplier).
  const six = { hp: 0, atk: 0, def: 0, spa: 6, spd: 0, spe: 0 };
  assert.equal(damage(battle([mon('Latios', ['Psychic'], { item: 'Soul Dew', boosts: six })], foe), 'player', 'Psychic').max,
    damage(battle([mon('Latios', ['Psychic'], { boosts: six })], foe), 'player', 'Psychic').max);
  const takes = damage(battle([mon('Blissey', ['Psychic'])], [mon('Latias', ['Calm Mind'], { item: 'Soul Dew' })]), 'player', 'Psychic');
  const plain = damage(battle([mon('Blissey', ['Psychic'])], [mon('Latias', ['Calm Mind'])]), 'player', 'Psychic');
  assert.ok(takes.max < plain.max);
});

test('Stench adds no extra flinch chance to a move that can already flinch (Gen 8)', () => {
  const b = battle([mon('Garbodor', ['Bite'], { ability: 'Stench' })], [mon('Blissey', ['Calm Mind'])]);
  const r = resolveTurn(b, { player: act('Bite'), foe: act('Calm Mind'), first: 'player', remaining: {} });
  assert.doesNotMatch(texts(r), /Stench/);
  const tackle = resolveTurn(battle([mon('Garbodor', ['Pound'], { ability: 'Stench' })], [mon('Blissey', ['Calm Mind'])]),
    { player: act('Pound'), foe: act('Calm Mind'), first: 'player', remaining: {} });
  assert.match(texts(tackle), /10% chance .* flinches \(Stench\)/);
});

test('a sleeping Pokémon that switches in starts its sleep count again', () => {
  const sleeper = mon('Snorlax', ['Rest'], { status: 'slp', sleepTurnsElapsed: 2, sleepTurnsRemaining: 1 } as Partial<Mon>);
  const b = battle([mon('Pikachu', ['Tackle']), sleeper], [mon('Blissey', ['Calm Mind'])]);
  const { battle: next } = switchEntry(b, 'player', 1);
  assert.equal(next.team[1].sleepTurnsElapsed, 0);
  assert.equal(next.team[1].sleepTurnsRemaining, undefined);
});
