// Norman's split, double battles row by row (rnb-coverage): Isabel & Kaleb, Rhett & Marcos, Amy & Liv.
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


test('Amy & Liv: Corviknight’s Reflect lasts 8 turns with Light Clay and cuts a spread hit to about 2/3 in doubles; Hypnosis then Dream Eater', () => {
  const b = start([own('Machamp', 40, { moves: ['Rock Slide'] }), own('Snorlax', 40)], foesOf('Twins Amy And Liv', [1, 0, 2, 3, 4]), 'norman:route103:twinsamyandliv:double').battle;
  const r = turn(b, skip(), skip(), act('Reflect'), act('Hypnosis', ['player', 1]));
  assert.match(texts(r), /Reflect: 8 turns/);
  assert.equal(r.battle.team[1].status, 'slp');
  const lost = (x: Battle) => 100 - turn(x, act('Rock Slide'), skip(), skip(), skip()).battle.foes[0].hp;
  const ratio = lost(r.battle) / lost(b);
  assert.ok(ratio > 0.6 && ratio < 0.72, `${ratio}`);
  const eat = turn(r.battle, skip(), skip(), skip(), act('Dream Eater', ['player', 1]));
  assert.ok(eat.battle.team[1].hp < 100);
});

test('Isabel & Kaleb: Kangaskhan’s Fake Out goes first; Lycanroc’s Howl raises its partner’s Attack too', () => {
  const b = start([own('Machamp', 38), own('Snorlax', 38)], foesOf('Pokéfan Isabel & Kaleb', [0, 2, 1, 3]), 'norman:route110:pokefanisabelpokefankaleb:double').battle;
  const r = turn(b, skip(), skip(), act('Howl'), act('Fake Out', ['player', 0]));
  assert.match(texts(r), /Machamp flinches/);
  assert.deepEqual([r.battle.foes[0].boosts.atk, r.battle.foes[1].boosts.atk], [1, 1]);
});

test('Rhett & Marcos: Tailwind doubles their Speed for 4 turns; Heracross’s Flame Orb then Guts Facade', () => {
  const b = start([own('Machamp', 38), own('Snorlax', 38)], foesOf('Black Belt Rhett & Marcos', [3, 1, 0, 2, 4]), 'norman:route103:blackbeltrhettguitaristmarcos:double').battle;
  const tw = turn(b, skip(), skip(), act('Tailwind'), act('Facade', ['player', 0]));
  assert.match(texts(tw), /Tailwind: 4 turns/);
  assert.equal(tw.battle.foes[1].status, 'brn');
  const first = 100 - tw.battle.team[0].hp;
  const next = turn(tw.battle, skip(), skip(), skip(), act('Facade', ['player', 1]));
  assert.match(texts(next), /Order: Crobat \(\d+\) → Heracross/);
  const order = /Crobat \((\d+)\)/.exec(texts(next))![1], before = /Crobat \((\d+)\)/.exec(texts(tw))![1];
  assert.equal(Number(order), Number(before) * 2);
  assert.ok(first > 0);
});
