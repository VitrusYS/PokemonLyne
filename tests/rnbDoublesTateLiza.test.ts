// Tate & Liza's split, double battles row by row (rnb-coverage).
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

const team = (level: number, extra: Partial<Mon> = {}) => [own('Snorlax', level, { moves: ['Body Slam'], pp: [10] }), own('Machamp', level, extra), own('Pikachu', level)];

test('Jennifer & Callie: Sawk’s Coaching raises its partner’s Attack and Defense', () => {
  const b = start(team(78), foesOf('Cool Trainer Jennifer & Callie', [3, 4]), 'tate-liza:route120:cooltrainerjenniferbattlegirlcallie:double').battle;
  const r = turn(b, skip(), skip(), act('Coaching'), skip());
  assert.deepEqual([r.battle.foes[1].boosts.atk, r.battle.foes[1].boosts.def, r.battle.foes[0].boosts.atk], [1, 1, 0]);
});

test('Brian & Casey: Audino’s Heal Pulse heals Gengar by half; Follow Me draws your single-target move', () => {
  const b = start(team(78), foesOf('Young Couple Brian And Casey', [0, 1]), 'tate-liza:route121:youngcouplebrianandcasey:double').battle;
  b.foes[1].hp = 40;
  const healed = turn(b, skip(), skip(), act('Heal Pulse', ['foe', 1]), skip()).battle.foes[1].hp;
  assert.ok(Math.abs(healed - 90) < 1, `${healed}`);
  b.foes[1].hp = 100;
  const r = turn(b, act('Body Slam', ['foe', 1]), skip(), act('Follow Me'), skip());
  assert.match(texts(r), /Audino's Follow Me draws Body Slam to it/);
});

test('Grace & Declan: the slower Surge lead’s terrain stays; Self-Destruct hits its partner too, then Pincurchin faints', () => {
  const s = start(team(80), foesOf('Swimmer♀ Grace & Declan', [3, 4]), 'tate-liza:route124:swimmergraceswimmerdeclan:double');
  assert.equal(s.battle.terrain, 'Electric');
  const r = turn(s.battle, skip(), skip(), act('Self-Destruct'), skip());
  assert.ok(r.battle.foes[1].hp < 100);
  assert.equal(r.battle.foes[0].hp, 0);
});

test('Preston & Maura: Gardevoir’s Telepathy keeps Misty Explosion off it; Explosion doesn’t affect Ghost-type Drifblim', () => {
  const b = start(team(85), foesOf('Psychic Preston & Maura', [3, 1]), 'tate-liza:mossdeepgym:psychicprestonpsychicmaura:double').battle;
  const r = turn(b, skip(), skip(), act('Misty Explosion'), skip());
  assert.match(texts(r), /Gardevoir's Telepathy: Sylveon's Misty Explosion doesn't hit it/);
  assert.equal(r.battle.foes[1].hp, 100);
  const g = start(team(85), foesOf('Psychic Preston & Maura', [4, 5]), 'x').battle;
  assert.match(texts(turn(g, skip(), skip(), act('Explosion'), skip())), /Explosion doesn't affect Drifblim/);
});

test('Hannah & Sylvia: your Intimidate raises Meowstic’s Sp. Atk (Competitive) and nets Purugly +1 Attack (Defiant)', () => {
  const s = start(team(85, { ability: 'Intimidate' }), foesOf('Psychic Hannah & Sylvia', [0, 2]), 'tate-liza:mossdeepgym:psychichannahbattlegirlsylvia:double');
  assert.deepEqual([s.battle.foes[0].boosts.atk, s.battle.foes[0].boosts.spa, s.battle.foes[1].boosts.atk], [-1, 2, 1]);
});

test('Virgil & Nate: Mienshao’s Fling (Dark) at Gothitelle sets off its Weakness Policy and gives it the Salac Berry', () => {
  const b = start(team(85), foesOf('Psychic Virgil & Nate', [1, 3]), 'tate-liza:mossdeepgym:psychicvirgilgentlemannate:double').battle;
  const r = turn(b, skip(), skip(), act('Fling', ['foe', 1]), skip());
  assert.deepEqual([r.battle.foes[1].boosts.atk, r.battle.foes[1].boosts.spa, r.battle.foes[1].boosts.spe], [2, 2, 1]);
});

test('Blake & Samantha: Download at the start; Trick Room makes the slowest move first the next turn', () => {
  const s = start(team(85), foesOf('Psychic Blake & Samantha', [0, 3]), 'tate-liza:mossdeepgym:psychicblakepsychicsamantha:double');
  assert.equal(s.battle.foes[0].boosts.atk + s.battle.foes[0].boosts.spa, 1);
  const r = turn(s.battle, skip(), skip(), act('Trick Room'), skip());
  const next = turn(r.battle, skip(), skip(), skip(), skip());
  assert.match(texts(next), /Order: Snorlax[^\n]*Trick Room: slowest first/);
});

test('Clifford & Macey: Tauros’s Role Play copies its partner’s Huge Power', () => {
  const b = start(team(85), foesOf('Gentleman Clifford & Macey', [4, 3]), 'tate-liza:mossdeepgym:gentlemancliffordpsychicmacey:double').battle;
  const r = turn(b, skip(), skip(), act('Role Play', ['foe', 1]), skip());
  assert.equal(r.battle.foes[0].ability, 'Huge Power');
});

test('Mt. Pyre grunts #5 & #6: permanent opponent Tailwind; Helping Hand goes first; Raichu’s Lightning Rod takes your Electric move', () => {
  const s = start([own('Snorlax', 76, { moves: ['Thunderbolt'], pp: [10] }), own('Machamp', 76)], foesOf('Team Aqua Grunt Mt Pyre #5 & GruntMtPyre6', [0, 1]), 'tate-liza:mtpyre:teamaquagruntmtpyre5teamaquagruntmtpyre6:double');
  assert.equal(s.battle.foeSide.isTailwind, true);
  const r = turn(s.battle, act('Thunderbolt', ['foe', 0]), skip(), act('Helping Hand'), skip());
  assert.match(texts(r), /Order: Toxicroak/);
  assert.match(texts(r), /Raichu's Lightning Rod draws Thunderbolt to it/);
});

test('Kim & Iris and Dez & Luke: Light Clay screens last 8 turns (Aurora Veil in hail, Prankster Reflect)', () => {
  const k = start(team(85), foesOf('Sr. And Jr. Kim And Iris', [0, 1]), 'tate-liza:route124:srandjrkimandiris:double').battle;
  assert.match(texts(turn(k, skip(), skip(), act('Aurora Veil'), skip())), /Aurora Veil: 8 turns/);
  const d = start(team(76), foesOf('Young Couple Dez And Luke', [0, 1]), 'tate-liza:mtpyre:youngcoupledezandluke:double').battle;
  assert.match(texts(turn(d, skip(), skip(), skip(), act('Reflect'))), /Order: Meowstic[^\n]*\nMeowstic uses Reflect · Reflect: 8 turns/);
});

test('Kathleen & Nicholas: Togekiss’s Follow Me (+2) draws your move; Crobat’s Tailwind', () => {
  const b = start(team(85), foesOf('Hex Maniac Kathleen & Nicholas', [1, 0]), 'tate-liza:mossdeepgym:hexmaniackathleenpsychicnicholas:double').battle;
  const r = turn(b, act('Body Slam', ['foe', 1]), skip(), act('Follow Me'), act('Tailwind'));
  assert.match(texts(r), /Togekiss's Follow Me draws Body Slam to it/);
  assert.equal(r.battle.foes[1].hp, 100);
  assert.equal(r.battle.foeSide.isTailwind, true);
});
