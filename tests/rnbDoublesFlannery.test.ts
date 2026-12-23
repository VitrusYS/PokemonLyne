// Flannery's split, double battles row by row (rnb-coverage).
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


test('Tyra & Ivy: a Prankster Swagger fails against your Dark type but works on Klefki’s own Dark-type partner', () => {
  const b = start([own('Umbreon', 50), own('Snorlax', 50)], foesOf('Sr. And Jr. Tyra And Ivy', [0, 1, 2, 3]), 'flannery:route114:srandjrtyraandivy:double').battle;
  const foe = turn(b, skip(), skip(), act('Swagger', ['player', 0]), skip());
  assert.match(texts(foe), /Klefki uses Swagger · it doesn't affect Umbreon: Dark types ignore Prankster moves/);
  assert.equal(foe.battle.team[0].boosts.atk, 0);
  const ally = turn(b, skip(), skip(), act('Swagger', ['foe', 1]), skip());
  assert.equal(ally.battle.foes[1].boosts.atk, 2);
  assert.match(texts(ally), /Houndoom: confused/);
});

test('Tori & Tia: Bruxish’s Dazzling blocks priority moves at its partner too; Gothitelle’s Shadow Tag traps both of yours', () => {
  const b = start([own('Lopunny', 45, { moves: ['Fake Out'] }), own('Snorlax', 45), own('Pikachu', 45)], foesOf('Twins Tori And Tia', [1, 2, 0, 3]), 'flannery:route113:twinstoriandtia:double').battle;
  const r = turn(b, act('Fake Out', ['foe', 1]), skip(), skip(), skip());
  assert.match(texts(r), /Fake Out · it fails: Bruxish's Dazzling blocks priority moves/);
  const sw = resolveTurn(b, { player: skip(), player2: { ...skip(), outcome: 'switch', switchIndex: 2 }, foe: skip(), foe2: skip(), first: 'auto', remaining: {} } as TurnInput);
  assert.match(sw.error ?? '', /Shadow Tag/);
});

test('Bryant & Shayla: Torkoal’s Drought sets permanent sun; Venusaur’s Chlorophyll and Fire Weather Ball', () => {
  const s = start([own('Snorlax', 50), own('Swampert', 50)], foesOf('Kindler Bryant & Shayla', [0, 3, 1, 2]), 'flannery:route112:kindlerbryantaromaladyshayla:double');
  assert.equal(s.battle.weather, 'Sun');
  const r = turn(s.battle, skip(), skip(), skip(), act('Weather Ball', ['player', 0]));
  assert.match(texts(r), /Order: Venusaur/);
  assert.ok(r.battle.team[0].hp < 100);
});

test('Eric & Autumn: Stonjourner’s Power Spot makes its partner’s moves 1.3× as strong', () => {
  const hit = (spot: boolean) => {
    const foes = foesOf('Hiker Eric & Autumn', [0, 1, 2, 3, 4]);
    if (!spot) foes[1].ability = 'Sturdy';
    const b = start([own('Snorlax', 53), own('Snorlax', 53)], foes, 'flannery:jaggedpass:hikerericpicnickerautumn:double').battle;
    return 100 - turn(b, skip(), skip(), act('High Horsepower', ['player', 0]), skip()).battle.team[0].hp;
  };
  const ratio = hit(true) / hit(false);
  assert.ok(ratio > 1.2 && ratio < 1.4, `${ratio}`);
});

test('Leader Flannery: Mega Charizard Y’s Drought at the start; Talonflame’s Gale Wings Tailwind goes first', () => {
  const s = start([own('Snorlax', 58), own('Snorlax', 58)], foesOf('Leader Flannery', [4, 0, 1, 2, 3, 5]), 'flannery:lavaridgegym:leaderflannery:double');
  assert.equal(s.battle.weather, 'Sun');
  const r = turn(s.battle, skip(), skip(), act('Tailwind'), skip());
  assert.match(texts(r), /Tailwind: 4 turns/);
  assert.match(texts(r), /Order: Talonflame/);
});
