// Juan's split and Mt. Chimney, double battles row by row (rnb-coverage).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeMon, type Battle, type Mon } from '../src/engine';
import { resolveTurn, type TurnAction, type TurnInput } from '../src/turns';
import { trainerRoster } from '../src/trainers';
import { startOfBattle } from '../src/rnbFields';
import { withDefaultLeads } from '../src/doubles';

const foesOf = (name: string, order: number[]) => {
  const r = trainerRoster(name) as unknown as { species: string; level: number; ability: string; item?: string; nature: string; moves: string[] }[];
  return order.map((i) => r[i]).map((m) => makeMon(m.species, 'rnb', { level: m.level, ability: m.ability, item: m.item ?? '', nature: m.nature, moves: m.moves, pp: [10, 10, 10, 10] }));
};
const own = (species: string, level: number, extra: Partial<Mon> = {}) => makeMon(species, 'rnb', { level, moves: ['Splash'], pp: [10], ...extra });
const start = (team: Mon[], foes: Mon[], id: string) => startOfBattle(withDefaultLeads({
  mode: 'rnb', turn: 1, team, foes, box: [], active: 0, opponent: 0, weather: '', terrain: '', doubles: true, trickRoom: false, gravity: false, playerSide: {}, foeSide: {},
} as unknown as Battle), id);
const act = (move: string, target?: ['player' | 'foe', 0 | 1]): TurnAction => ({ move, outcome: 'max', critical: false, manualDamage: 0, note: '', ...(target ? { target: { side: target[0], slot: target[1] } } : {}) } as TurnAction);
const skip = (): TurnAction => ({ move: '', outcome: 'skip', critical: false, manualDamage: 0, note: '' } as TurnAction);
const turn = (b: Battle, p: TurnAction, p2: TurnAction, f: TurnAction, f2: TurnAction) => {
  const r = resolveTurn(b, { player: p, player2: p2, foe: f, foe2: f2, first: 'auto', remaining: {} } as TurnInput);
  assert.equal(r.error, undefined, r.error);
  return r;
};
const texts = (r: { events: { text: string }[] }) => r.events.map((e) => e.text).join('\n');

const team = (level: number) => [own('Snorlax', level), own('Machamp', level), own('Pikachu', level)];

test('Mt. Chimney grunts: Expanding Force hits both of yours in Indeedee’s Psychic Terrain (0.75× each)', () => {
  const b = start(team(54), foesOf('Magma Grunt Mt Chimney #2 & Grunt One', [2, 3]), 'flannery:mtchimney:teammagmagruntmtchimney1teammagmagruntmtchimney2:double').battle;
  assert.equal(b.terrain, 'Psychic');
  const r = turn(b, skip(), skip(), act('Expanding Force', ['player', 0]), skip());
  assert.match(texts(r), /Expanding Force · max roll: \d+ HP \([\d.]+%\) to Snorlax/);
  assert.match(texts(r), /Expanding Force · max roll: \d+ HP \([\d.]+%\) to Machamp/);
  const plain = { ...b, terrain: '' } as Battle;
  const one = turn(plain, skip(), skip(), act('Expanding Force', ['player', 0]), skip());
  assert.equal(one.battle.team[1].hp, 100);
});

test('Tiffany & Olivia: Clanging Scales hits both, then lowers Kommo-o’s Defense once and sets off Throat Spray after the last hit', () => {
  const b = start([own('Snorlax', 91), own('Snorlax', 91)], foesOf('Beauty Tiffany & Olivia', [1, 0]), 'juan:sootopolisgym:beautytiffanybeautyolivia:double').battle;
  const r = turn(b, skip(), skip(), act('Clanging Scales'), skip());
  const t = texts(r);
  assert.equal(r.battle.team[0].hp, r.battle.team[1].hp);
  assert.match(t, /to Snorlax[^\n]*\n[^\n]*to Snorlax[^\n]*\nKommo-o's Defense -1 \(now -1\)\.\nKommo-o's Throat Spray/);
  assert.deepEqual([r.battle.foes[0].boosts.def, r.battle.foes[0].boosts.spa], [-1, 1]);
});

test('A Life Orb spread move costs its user 1/10 once, not once per target', () => {
  const b = start([own('Snorlax', 89), own('Snorlax', 89)], foesOf('Trainer Rival Bridge Swampert', [1, 0]), 'x').battle;
  const r = turn(b, skip(), skip(), act('Muddy Water'), skip());
  assert.equal((texts(r).match(/Life Orb/g) ?? []).length, 1);
  assert.ok(Math.abs(r.battle.foes[0].hp - 90) < 1, `${r.battle.foes[0].hp}`);
});

test('Roger & Koji: Grimmsnarl’s Prankster Swagger works on its Dark-type partner before Foul Play', () => {
  const b = start(team(89), foesOf('Fisherman Roger & Koji', [1, 2]), 'juan:route127:fishermanrogerblackbeltkoji:double').battle;
  const r = turn(b, skip(), skip(), act('Swagger', ['foe', 1]), skip());
  assert.equal(r.battle.foes[1].boosts.atk, 2);
});

test('Aidan & Athena: Feint hits through Protect and lifts it, so the partner’s Retaliate hits too', () => {
  const b = start([own('Snorlax', 89, { moves: ['Protect'], pp: [10] }), own('Machamp', 89), own('Pikachu', 89)], foesOf('Bird Keeper Aidan & Athena', [4, 2]), 'juan:route127:birdkeeperaidancooltrainerathena:double').battle;
  const r = turn(b, act('Protect'), skip(), act('Feint', ['player', 0]), act('Retaliate', ['player', 0]));
  const t = texts(r);
  assert.match(t, /Snorlax's protection is lifted by Feint/);
  assert.match(t, /Hitmonlee uses Retaliate · max roll/);
});

test('Drake (double): Dragapult’s Dragon Darts hits each of your two Pokémon once; with one able target it hits it twice', () => {
  const b = start(team(99), foesOf('Elite Four DrakeDouble', [0, 1]), 'league::elitefourdrake:double').battle;
  const r = turn(b, skip(), skip(), act('Dragon Darts', ['player', 0]), skip());
  const t = texts(r);
  assert.match(t, /Dragon Darts hits each opponent once/);
  assert.match(t, /Dragon Darts · max roll: \d+ HP \([\d.]+%\) to Snorlax/);
  assert.match(t, /Dragon Darts · max roll: \d+ HP \([\d.]+%\) to Machamp/);
  assert.equal(r.battle.dartsSplit, undefined);
  const fairy = start([own('Snorlax', 99), own('Clefable', 99)], foesOf('Elite Four DrakeDouble', [0, 1]), 'x').battle;
  assert.match(texts(turn(fairy, skip(), skip(), act('Dragon Darts', ['player', 0]), skip())), /max roll, 2 hits: \d+ HP/);
});

test('Cameron & Kindra: Thievul’s Psychic Seed is used at the start in Psychic Terrain and Unburden doubles its Speed', () => {
  const s = start(team(95), foesOf('Psychic Cameron & Kindra', [3, 2]), 'victory-road:route123optional:psychiccameronhexmaniackindra:double');
  assert.equal(s.battle.foes[1].abilityOn, true);
  assert.match(s.events.join(' '), /Thievul's Unburden: its Speed doubles/);
});
