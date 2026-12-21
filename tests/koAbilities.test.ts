// Leftover list C, "On a KO": Moxie, Beast Boost, Chilling Neigh / Grim Neigh / As One, Soul-Heart
// (pokeemerald-expansion 1.6.0).
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeMon, type Battle, type Mon } from '../src/engine';
import { resolveTurn, type TurnAction, type TurnInput } from '../src/turns';
import { highestStat } from '../src/turnSteps';
import { withDefaultLeads } from '../src/doubles';

const act = (move: string, extra: Partial<TurnAction> = {}): TurnAction => ({ move, outcome: 'max', critical: false, manualDamage: 0, note: '', ...extra } as TurnAction);
const mon = (species: string, level: number, moves: string[], extra: Record<string, unknown> = {}) =>
  makeMon(species, 'rnb', { level, moves, pp: moves.map(() => 10), ...extra });
const battle = (player: Mon, foe: Mon): Battle => ({
  mode: 'rnb', turn: 1, team: [player, mon('Zigzagoon', 20, ['Tackle'])], foes: [foe, mon('Wurmple', 20, ['Tackle'])],
  box: [], active: 0, opponent: 0, weather: '', terrain: '', doubles: false, trickRoom: false, gravity: false, playerSide: {}, foeSide: {},
} as unknown as Battle);
const turn = (b: Battle, p: TurnAction, f: TurnAction) => {
  const r = resolveTurn(b, { player: p, foe: f, first: 'auto', remaining: {} });
  assert.equal(r.error, undefined, r.error);
  return r;
};
const texts = (r: { events: { text: string }[] }) => r.events.map((e) => e.text).join('\n');

test('Moxie: +1 Attack when its move knocks the target out', () => {
  const b = battle(mon('Krookodile', 80, ['Earthquake'], { ability: 'Moxie' }), mon('Magikarp', 5, ['Splash']));
  const r = turn(b, act('Earthquake'), act('Splash'));
  assert.equal(r.battle.foes[0].hp, 0);
  assert.equal(r.battle.team[0].boosts.atk, 1);
  assert.match(texts(r), /Moxie: /);
});

test('Moxie: no boost when the target survives', () => {
  const b = battle(mon('Krookodile', 20, ['Bite'], { ability: 'Moxie' }), mon('Snorlax', 80, ['Splash']));
  const r = turn(b, act('Bite'), act('Splash'));
  assert.ok(r.battle.foes[0].hp > 0);
  assert.equal(r.battle.team[0].boosts.atk ?? 0, 0);
});

test('Chilling Neigh and As One (Glastrier) raise Attack, Grim Neigh raises Special Attack', () => {
  for (const [ability, stat] of [['Chilling Neigh', 'atk'], ['As One (Glastrier)', 'atk'], ['Grim Neigh', 'spa']] as const) {
    const b = battle(mon('Garchomp', 80, ['Earthquake'], { ability }), mon('Magikarp', 5, ['Splash']));
    const r = turn(b, act('Earthquake'), act('Splash'));
    assert.equal(r.battle.team[0].boosts[stat], 1, ability);
  }
});

test('Beast Boost raises the highest stat; ties follow Atk, Def, Spe, SpA, SpD', () => {
  // Pheromosa: Attack and Speed far above the rest; Speed is the highest.
  const pheromosa = mon('Pheromosa', 80, ['Close Combat'], { ability: 'Beast Boost' });
  assert.equal(highestStat({ mode: 'rnb' } as Battle, pheromosa), 'spe');
  const b = battle(pheromosa, mon('Magikarp', 5, ['Splash']));
  const r = turn(b, act('Close Combat'), act('Splash'));
  assert.equal(r.battle.team[0].boosts.spe, 1);
  // Ties: equal stats go to the first in the game's order.
  const tied = { ...pheromosa, battleStats: { hp: 100, atk: 100, def: 100, spe: 100, spa: 100, spd: 100 } } as Mon;
  assert.equal(highestStat({ mode: 'rnb' } as Battle, tied), 'atk');
  const speFirst = { ...pheromosa, battleStats: { hp: 100, atk: 90, def: 90, spe: 120, spa: 120, spd: 90 } } as Mon;
  assert.equal(highestStat({ mode: 'rnb' } as Battle, speFirst), 'spe');
});

test('Soul-Heart: +1 Special Attack when the opponent faints, also from its own move', () => {
  const b = battle(mon('Magearna', 80, ['Flash Cannon'], { ability: 'Soul-Heart' }), mon('Magikarp', 5, ['Splash']));
  const r = turn(b, act('Flash Cannon'), act('Splash'));
  assert.equal(r.battle.team[0].boosts.spa, 1);
  assert.match(texts(r), /Soul-Heart \(Magikarp fainted\)/);
});

test('Soul-Heart: also when a Pokémon faints at the end of the turn', () => {
  const foe = mon('Magikarp', 50, ['Splash']);
  foe.hp = 5; // % of max HP; poison takes 1/8
  foe.status = 'psn';
  const b = battle(mon('Magearna', 80, ['Iron Defense'], { ability: 'Soul-Heart' }), foe);
  const r = turn(b, act('Iron Defense'), act('Splash'));
  assert.equal(r.battle.foes[0].hp, 0);
  assert.equal(r.battle.team[0].boosts.spa, 1);
});

test('Soul-Heart in doubles: counts every faint, its partner too', () => {
  const b = withDefaultLeads({
    mode: 'rnb', turn: 1,
    team: [mon('Garchomp', 80, ['Earthquake']), mon('Magikarp', 5, ['Splash'])],
    foes: [mon('Magearna', 80, ['Protect'], { ability: 'Soul-Heart' }), mon('Magikarp', 5, ['Splash'])],
    box: [], active: 0, opponent: 0, weather: '', terrain: '', doubles: true, trickRoom: false, gravity: false, playerSide: {}, foeSide: {},
  } as unknown as Battle);
  // Earthquake hits everyone but Garchomp: both Magikarp faint, Magearna protects.
  const r = resolveTurn(b, { player: act('Earthquake'), player2: act('Splash'), foe: act('Protect'), foe2: act('Splash'), first: 'auto', remaining: {} } as TurnInput);
  assert.equal(r.error, undefined, r.error);
  assert.equal(r.battle.team[1].hp, 0);
  assert.equal(r.battle.foes[1].hp, 0);
  assert.equal(r.battle.foes[0].boosts.spa, 2);
});
