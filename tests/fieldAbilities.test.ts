// Leftover list C: priority blockers (Queenly Majesty, Dazzling, Armor Tail) and Psychic Terrain, Bad Dreams,
// Primordial Sea / primal weather, Dark Aura (pokeemerald-expansion 1.6.0).
import test from 'node:test';
import assert from 'node:assert/strict';
import { damage, makeMon, type Battle, type Mon } from '../src/engine';
import { resolveTurn, type TurnAction } from '../src/turns';
import { startOfBattle } from '../src/rnbFields';

const act = (move: string, extra: Partial<TurnAction> = {}): TurnAction => ({ move, outcome: 'max', critical: false, manualDamage: 0, note: '', ...extra } as TurnAction);
const mon = (species: string, level: number, moves: string[], extra: Record<string, unknown> = {}) =>
  makeMon(species, 'rnb', { level, moves, pp: moves.map(() => 10), ...extra });
const battle = (team: Mon[], foes: Mon[], field: Partial<Battle> = {}): Battle => ({
  mode: 'rnb', turn: 1, team, foes, box: [], active: 0, opponent: 0, weather: '', terrain: '', doubles: false,
  trickRoom: false, gravity: false, playerSide: {}, foeSide: {}, ...field,
} as unknown as Battle);
const turn = (b: Battle, p: TurnAction, f: TurnAction) => {
  const r = resolveTurn(b, { player: p, foe: f, first: 'auto', remaining: {} });
  assert.equal(r.error, undefined, r.error);
  return r;
};
const texts = (r: { events: { text: string }[] }) => r.events.map((e) => e.text).join('\n');

test('Dazzling / Queenly Majesty stop priority moves, status moves with Prankster too', () => {
  const r1 = turn(battle([mon('Zigzagoon', 50, ['Quick Attack'])], [mon('Bruxish', 50, ['Splash'], { ability: 'Dazzling' })]), act('Quick Attack'), act('Splash'));
  assert.match(texts(r1), /Quick Attack · it fails: Bruxish's Dazzling blocks priority moves/);
  const r2 = turn(battle([mon('Sableye', 50, ['Thunder Wave'], { ability: 'Prankster' })], [mon('Tsareena', 50, ['Splash'], { ability: 'Queenly Majesty' })]), act('Thunder Wave'), act('Splash'));
  assert.equal(r2.battle.foes[0].status ?? '', '');
  // Mold Breaker ignores it.
  const r3 = turn(battle([mon('Pinsir', 50, ['Quick Attack'], { ability: 'Mold Breaker' })], [mon('Bruxish', 50, ['Splash'], { ability: 'Dazzling' })]), act('Quick Attack'), act('Splash'));
  assert.ok(r3.battle.foes[0].hp < 100);
});

test('Psychic Terrain stops priority moves on a grounded target, not on a Flying one', () => {
  const grounded = turn(battle([mon('Zigzagoon', 50, ['Quick Attack'])], [mon('Snorlax', 50, ['Splash'])], { terrain: 'Psychic' }), act('Quick Attack'), act('Splash'));
  assert.match(texts(grounded), /Psychic Terrain protects Snorlax/);
  const flying = turn(battle([mon('Zigzagoon', 50, ['Quick Attack'])], [mon('Pidgeot', 50, ['Splash'])], { terrain: 'Psychic' }), act('Quick Attack'), act('Splash'));
  assert.ok(flying.battle.foes[0].hp < 100);
});

test('Bad Dreams: a sleeping opponent loses 1/8 of its max HP at the end of the turn', () => {
  const sleeper = mon('Snorlax', 50, ['Snore']);
  sleeper.status = 'slp';
  sleeper.sleepTurnsElapsed = 0;
  const r = turn(battle([sleeper], [mon('Darkrai', 50, ['Nasty Plot'], { ability: 'Bad Dreams' })]), act('Snore'), act('Nasty Plot'));
  assert.match(texts(r), /Bad Dreams: −/);
});

test('Primordial Sea: heavy rain while Kyogre-Primal is out; Fire moves fail; it ends when Kyogre faints', () => {
  const b = battle([mon('Charizard', 80, ['Flamethrower', 'Thunder Punch'])], [mon('Kyogre-Primal', 40, ['Splash'], { ability: 'Primordial Sea' }), mon('Snorlax', 50, ['Rest'])]);
  const start = startOfBattle(b);
  assert.equal(start.battle.weather, 'Heavy Rain');
  const fire = turn(start.battle, act('Flamethrower'), act('Splash'));
  assert.equal(fire.battle.foes[0].hp, 100);
  const ko = { ...start.battle, foes: start.battle.foes.map((m, i) => (i ? m : { ...m, hp: 1 })) } as Battle;
  const r = turn(ko, act('Thunder Punch'), act('Splash'));
  assert.equal(r.battle.foes[0].hp, 0);
  assert.equal(r.battle.weather, '');
  assert.match(texts(r), /Heavy Rain ends/);
});

test('Dark Aura: Dark moves 1.33× (5448/4096) for either side', () => {
  const b = (ability: string) => battle([mon('Yveltal', 70, ['Dark Pulse'], { ability })], [mon('Snorlax', 70, ['Splash'])]);
  const plain = damage(b('Pressure'), 'player', 'Dark Pulse').max, aura = damage(b('Dark Aura'), 'player', 'Dark Pulse').max;
  assert.ok(aura / plain > 1.3 && aura / plain < 1.36, `${aura} vs ${plain}`);
});

test('Disguise: the first damaging hit breaks it with no damage (Run & Bun); the next one hits', () => {
  // Mimikyu is Ghost/Fairy: a Dark move.
  const b = battle([mon('Zigzagoon', 50, ['Crunch'])], [mon('Mimikyu', 50, ['Swords Dance'], { ability: 'Disguise' })]);
  const r1 = turn(b, act('Crunch'), act('Swords Dance'));
  assert.equal(r1.battle.foes[0].hp, 100);
  assert.equal(r1.battle.foes[0].species, 'Mimikyu-Busted');
  assert.match(texts(r1), /Disguise takes the hit and breaks/);
  const r2 = turn(r1.battle, act('Crunch'), act('Swords Dance'));
  assert.ok(r2.battle.foes[0].hp < 100);
});

test('Disguise: a multi-hit move loses only its first hit; Mold Breaker ignores it', () => {
  const multi = turn(battle([mon('Cinccino', 50, ['Bullet Seed'], { ability: 'Skill Link' })], [mon('Mimikyu', 50, ['Swords Dance'], { ability: 'Disguise' })]), act('Bullet Seed'), act('Swords Dance'));
  assert.ok(multi.battle.foes[0].hp < 100);
  assert.match(texts(multi), /Disguise takes the first hit/);
  const mold = turn(battle([mon('Pinsir', 50, ['Crunch'], { ability: 'Mold Breaker' })], [mon('Mimikyu', 50, ['Swords Dance'], { ability: 'Disguise' })]), act('Crunch'), act('Swords Dance'));
  assert.ok(mold.battle.foes[0].hp < 100);
  assert.equal(mold.battle.foes[0].species, 'Mimikyu');
});
